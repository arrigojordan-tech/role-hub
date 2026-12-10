import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";

export const MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;
export function claude(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ maxRetries: 3 });
  return client;
}

export class RefusalError extends Error {}

export type StructuredResult<T> = { data: T; model: string; usage: Anthropic.Beta.BetaUsage };

/**
 * One Claude call that must return JSON matching `schema`. The stable `system` text is cached.
 * A safety refusal is retried server-side on Anthropic's recommended fallback model (fallbacks: "default").
 */
export async function structured<S extends z.ZodTypeAny>(opts: {
  system: string;
  user: string;
  jsonSchema: Record<string, unknown>;
  schema: S;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
}): Promise<StructuredResult<z.output<S>>> {
  const res = await claude().beta.messages.create({
    model: MODEL,
    max_tokens: opts.maxTokens ?? 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: {
      effort: opts.effort ?? "low",
      format: { type: "json_schema", schema: opts.jsonSchema },
    },
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: opts.user }],
  });

  if (res.stop_reason === "refusal") {
    throw new RefusalError(`Claude declined${res.stop_details?.category ? ` (${res.stop_details.category})` : ""}`);
  }
  if (res.stop_reason === "max_tokens") throw new Error("Claude ran out of output tokens before finishing");

  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("Claude returned invalid JSON");
  }
  const parsed = opts.schema.safeParse(json);
  if (!parsed.success) throw new Error(`Claude output failed validation: ${parsed.error.issues[0]?.message ?? "unknown"}`);
  return { data: parsed.data, model: res.model, usage: res.usage };
}
