import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyHardCaps, buildJobMessage, buildSystemPrompt, inputHash, ruleBasedScore, tierFor, ScoreOutput,
  MAX_DESCRIPTION_CHARS, type Profile, type Filters, type ScoreJob,
} from "../src/lib/scoring/prompt";

const profile: Profile = {
  full_name: "Test", headline: "Business Lead", base_location: "Malta (EU)", summary: null,
  experience: [{ company: "Miracle", title: "Co-Founder", start: "2025-04", end: null, bullets: ["Scaled to $8B volume"] }],
  education: [], skills: ["growth strategy"], industries: ["DeFi"],
};
const filters: Filters = {
  accepted_locations: ["remote_worldwide", "remote_eu"], min_seniority: "manager",
  target_functions: ["growth", "bd_partnerships"], target_sectors: ["exchange", "perp_dex"], comp_floor: null, comp_currency: "EUR",
};
const job: ScoreJob = {
  id: "1", title: "Head of Growth", company_name: "Kraken", company_type: "exchange", location_type: "remote_eu",
  location_raw: "Remote - Europe", location_reason: "Location: Remote - Europe", function: "growth", seniority: "head",
  comp_text: null, description_text: "Own growth.",
};
const out = (o: Partial<ScoreOutput> = {}) =>
  ScoreOutput.parse({ score: 88, tier: "strong", reason: "Direct match.", gaps: [], red_flags: [], location_conflict: false, below_min_seniority: false, ...o });

test("tiers follow the score", () => {
  assert.equal(tierFor(75), "strong");
  assert.equal(tierFor(74), "possible");
  assert.equal(tierFor(50), "possible");
  assert.equal(tierFor(49), "weak");
});

test("model output is clamped and trimmed", () => {
  assert.equal(out({ score: 140 }).score, 100);
  assert.equal(out({ score: -3 }).score, 0);
  assert.equal(out({ reason: "x".repeat(300) }).reason.length, 158);
});

test("no cap when nothing conflicts; tier recomputed from score", () => {
  const f = applyHardCaps(out({ score: 62, tier: "strong" }), job);
  assert.equal(f.capped, false);
  assert.equal(f.tier, "possible");
  assert.equal(f.score, 62);
});

test("restricted location caps at Weak with reason, even if the model missed it", () => {
  const f = applyHardCaps(out(), { location_type: "remote_restricted", location_reason: "Location: Remote - US" });
  assert.equal(f.capped, true);
  assert.equal(f.tier, "weak");
  assert.equal(f.score, 49);
  assert.match(f.cap_reason!, /Remote, restricted: Remote - US/);
  assert.equal(f.red_flags[0], "Remote, restricted: Remote - US");
});

test("model-detected location conflict or low seniority caps", () => {
  assert.match(applyHardCaps(out({ location_conflict: true }), job).cap_reason!, /Location conflicts/);
  const s = applyHardCaps(out({ below_min_seniority: true, score: 30 }), job);
  assert.equal(s.score, 30);
  assert.match(s.cap_reason!, /Below minimum seniority/);
});

test("rule-based scores skip the model for onsite and engineering", () => {
  assert.equal(ruleBasedScore({ ...job, location_type: "onsite_hybrid" })?.tier, "weak");
  assert.equal(ruleBasedScore({ ...job, function: "engineering" })?.tier, "weak");
  assert.equal(ruleBasedScore(job), null);
  assert.equal(ruleBasedScore({ ...job, location_type: "remote_restricted" }), null); // still scored, then capped
});

test("prompt carries filters and removal feedback", () => {
  const sys = buildSystemPrompt(profile, filters, ["VIP Host at Stake: \"Too junior\""]);
  assert.match(sys, /Below the minimum: ic, senior/);
  assert.match(sys, /Growth, Business Development \/ Partnerships/);
  assert.match(sys, /Too junior/);
  assert.doesNotMatch(buildSystemPrompt(profile, filters, []), /removed_roles/);
});

test("long descriptions are shortened and marked", () => {
  const m = buildJobMessage({ ...job, description_text: "a".repeat(MAX_DESCRIPTION_CHARS + 500) });
  assert.match(m, /\[Description shortened\]/);
});

test("cache hash: stable, changes with job or filters, ignores nothing material", () => {
  const h = inputHash(profile, filters, job);
  assert.equal(h, inputHash(profile, filters, { ...job }));
  assert.notEqual(h, inputHash(profile, filters, { ...job, description_text: "Changed." }));
  assert.notEqual(h, inputHash(profile, { ...filters, min_seniority: "head" }, job));
});
