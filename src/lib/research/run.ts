import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { claude, MODEL, RefusalError } from "@/lib/ai/claude";
import { applyHardCaps, buildSystemPrompt, MAX_DESCRIPTION_CHARS } from "@/lib/scoring/prompt";
import { loadContext } from "@/lib/scoring/score";
import {
  BLOCKED_DOMAINS,
  buildResearchMessage,
  detectInputKind,
  normalizeInput,
  RESEARCH_INSTRUCTIONS,
  RESEARCH_JSON_SCHEMA,
  ResearchOutput,
  type InputKind,
  type ResearchResult,
} from "./prompt";

const MAX_TURNS = 5;

/** Same rule as public.norm_url in SQL. */
export const normUrl = (u: string) => u.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$|\/+$/g, "") || null;

export type Research = {
  input: string;
  kind: InputKind;
  jobId: string | null;
  result: ResearchResult;
  model: string;
  usage: { input_tokens: number; output_tokens: number; web_searches: number; web_fetches: number };
};

/**
 * Researches a role or company with Claude's web search and web fetch, then scores it with the same
 * rules as Discover (hard caps applied in code). LinkedIn is never fetched.
 */
export async function researchRole(db: SupabaseClient, rawInput: string, opts: { jobId?: string | null } = {}): Promise<Research> {
  const { input, url } = normalizeInput(rawInput);
  if (!input) throw new Error("Paste a link or type a company name.");
  const kind = detectInputKind(url);

  // A posting already in the database is used as-is: no fetch needed and the description is complete.
  let known: { id: string; title: string; company_name: string; description_text: string | null; location_type: string; location_reason: string | null } | null = null;
  const cols = "id, title, company_name, description_text, location_type, location_reason";
  if (opts.jobId) {
    known = (await db.from("jobs").select(cols).eq("id", opts.jobId).maybeSingle()).data;
  } else if (url) {
    const key = normUrl(input);
    if (key) known = (await db.from("jobs").select(cols).eq("url_norm", key).limit(1).maybeSingle()).data;
  }

  const { profile, filters, removed } = await loadContext(db);
  const system = `${buildSystemPrompt(profile, filters, removed)}\n\n${RESEARCH_INSTRUCTIONS}`;
  const desc = (known?.description_text ?? "").slice(0, MAX_DESCRIPTION_CHARS);
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content: buildResearchMessage(input, kind, known ? { title: known.title, company: known.company_name, description: desc } : null),
    },
  ];

  const usage = { input_tokens: 0, output_tokens: 0, web_searches: 0, web_fetches: 0 };
  let model: string = MODEL;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const res = await claude().beta.messages.create({
      model: MODEL,
      max_tokens: 12000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools: [
        { type: "web_search_20260318", name: "web_search", max_uses: 5, blocked_domains: BLOCKED_DOMAINS },
        { type: "web_fetch_20260318", name: "web_fetch", max_uses: 4, blocked_domains: BLOCKED_DOMAINS },
        {
          name: "submit_research",
          description: "Submit the finished research and fit score. Call exactly once, at the end.",
          strict: true,
          input_schema: RESEARCH_JSON_SCHEMA as unknown as Anthropic.Beta.BetaTool.InputSchema,
        },
      ],
      messages,
    });
    model = res.model;
    usage.input_tokens += res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
    usage.output_tokens += res.usage.output_tokens;
    usage.web_searches += res.usage.server_tool_use?.web_search_requests ?? 0;
    usage.web_fetches += res.usage.server_tool_use?.web_fetch_requests ?? 0;

    if (res.stop_reason === "refusal") throw new RefusalError("Claude declined to research this");
    if (res.stop_reason === "max_tokens") throw new Error("Claude ran out of output tokens before finishing");

    const submit = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === "submit_research");
    if (submit) {
      const parsed = ResearchOutput.safeParse(submit.input);
      if (!parsed.success) throw new Error(`Research output failed validation: ${parsed.error.issues[0]?.message ?? "unknown"}`);
      const out = parsed.data;
      // Location: the classifier's reading of a known posting wins over the model's.
      const capped = applyHardCaps(out, {
        location_type: known?.location_type ?? out.location_type,
        location_reason: known ? known.location_reason : out.location_note,
      });
      const { location_conflict: _lc, below_min_seniority: _bm, ...rest } = out;
      void _lc;
      void _bm;
      return {
        input,
        kind,
        jobId: known?.id ?? null,
        model,
        usage,
        result: { ...rest, ...capped, location_type: known?.location_type ?? out.location_type, posting_url: out.posting_url ?? (kind === "job_url" ? input : null) } as ResearchResult,
      };
    }

    messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });
    // pause_turn: the server paused a long tool turn; sending the turn back lets it continue.
    if (res.stop_reason !== "pause_turn") {
      messages.push({ role: "user", content: "Call submit_research now with what you have found." });
    }
  }
  throw new Error("Research did not finish; try again.");
}
