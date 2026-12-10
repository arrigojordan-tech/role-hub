import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { structured } from "@/lib/ai/claude";
import type { Profile } from "@/lib/scoring/prompt";
import type { ResearchResult } from "@/lib/research/prompt";
import { replySubject, stripQuoted } from "./mime";
import { DRAFT_KINDS } from "@/lib/labels";
export { DRAFT_KINDS };

export type DraftKind = (typeof DRAFT_KINDS)[number][0];

const KIND_BRIEF: Record<DraftKind, string> = {
  outreach: "A first, cold message to someone at the company about the role: why the candidate fits, in two or three specifics, and a low-friction ask (a short call, or who to speak to).",
  follow_up: "A short, polite follow-up on an earlier message that got no reply. Do not repeat the earlier email; add one new, relevant point if there is one, and ask a simple question. No guilt-tripping.",
  reply: "A reply to the latest message in the thread. Answer what was asked, propose concrete next steps or times if relevant.",
  intro_request: "A message to a contact the candidate knows, asking for an introduction to the hiring team. Make it easy to forward: a short blurb about the candidate and the role they can paste.",
  thank_you: "A brief thank-you after an interview or call: one specific thing from the conversation if known, and continued interest.",
  other: "A short message as the instructions describe.",
};

const DRAFT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "body"],
  properties: {
    subject: { type: "string" },
    body: { type: "string", description: "plain text, with line breaks; ends with the candidate's first name as the sign-off" },
  },
} as const;
const DraftOut = z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(5000) });

const SYSTEM = `You draft emails for one candidate's job search. The candidate reviews and edits every draft and approves it before anything is sent.

Write like a capable, busy professional: plain, specific, warm but not effusive. No buzzwords, no "I hope this email finds you well", no exclamation marks, no flattery. Short paragraphs. Usually 60–150 words; never more than 200.
Use only facts given to you about the candidate, the role and the conversation. Never invent achievements, numbers, names, dates or prior contact. If a detail you'd want is missing, write around it.
Plain text only (no markdown). Sign off with the candidate's first name only.`;

export type DraftContext = {
  kind: DraftKind;
  instructions?: string | null;
  to: { name: string | null; email: string; position?: string | null };
  application?: { company_name: string; role_title: string; stage: string; url: string | null; research: ResearchResult | null; applied_at: string | null } | null;
  thread?: { subject: string | null; messages: { from: string; from_me: boolean; sent_at: string; body: string }[] } | null;
};

function profileBrief(p: Profile) {
  return [
    `Name: ${p.full_name}${p.headline ? `, ${p.headline}` : ""}`,
    p.base_location && `Based in: ${p.base_location}`,
    ...p.experience.slice(0, 4).map((e) => `- ${e.title}, ${e.company} (${e.start}–${e.end ?? "present"}): ${e.bullets.slice(0, 3).join("; ")}`),
    `Skills: ${p.skills.slice(0, 12).join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function generateDraft(db: SupabaseClient, ctx: DraftContext) {
  const { data: profile, error } = await db.from("profile").select("full_name, headline, base_location, summary, experience, education, skills, industries").eq("id", 1).single();
  if (error || !profile) throw new Error("Profile missing");
  const a = ctx.application;
  const r = a?.research;
  const thread = ctx.thread?.messages.slice(-6) ?? [];
  const user = `<candidate>
${profileBrief(profile as Profile)}
</candidate>

<email>
Type: ${ctx.kind}. ${KIND_BRIEF[ctx.kind]}
To: ${ctx.to.name ?? ctx.to.email}${ctx.to.position ? `, ${ctx.to.position}` : ""} <${ctx.to.email}>
${ctx.instructions ? `Candidate's instructions: ${ctx.instructions}` : ""}
</email>
${a ? `
<role>
${a.role_title} at ${a.company_name}. Stage: ${a.stage}${a.applied_at ? `, applied ${a.applied_at.slice(0, 10)}` : ""}.
${r ? `Company: ${r.company_summary}\nRequirements: ${r.requirements.join("; ")}\nAngle to lead with: ${r.resume_angle}` : ""}
</role>` : ""}
${thread.length ? `
<thread subject="${ctx.thread?.subject ?? ""}">
${thread.map((m) => `[${m.sent_at.slice(0, 10)}] ${m.from_me ? "Candidate" : m.from}:\n${stripQuoted(m.body).slice(0, 2500)}`).join("\n\n")}
</thread>` : ""}

Write the email.${ctx.kind === "reply" || ctx.kind === "follow_up" ? " Keep the thread's subject line." : ""}`;

  const res = await structured({ system: SYSTEM, user, jsonSchema: DRAFT_SCHEMA, schema: DraftOut, effort: "low", maxTokens: 3000 });
  const subject = ctx.thread?.subject && (ctx.kind === "reply" || ctx.kind === "follow_up") ? replySubject(ctx.thread.subject) : res.data.subject;
  return { subject, body: res.data.body, model: res.model };
}
