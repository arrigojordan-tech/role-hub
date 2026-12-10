import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEdits, MAX_EDITS, normalizeEdits } from "../src/lib/tailor/prompt";
import type { Profile } from "../src/lib/scoring/prompt";

const profile = {
  full_name: "Jordan Example",
  headline: "Growth lead",
  base_location: "Malta",
  summary: "Base summary",
  experience: [
    { title: "Head of Growth", company: "Miracle", company_blurb: null, start: "2023-01", end: null, bullets: ["Grew volume to $8B", "Built a team of 10"] },
    { title: "BD Manager", company: "Acme", company_blurb: "payments", start: "2020-03", end: "2022-12", bullets: ["Signed 30 partners", "Ran events"] },
  ],
  education: [{ degree: "BA", school: "Uni", start: "2014", end: "2017" }],
  skills: ["BD"],
  industries: ["crypto"],
} as unknown as Profile;

test("normalizeEdits takes the original from the resume and drops bad indexes and duplicates", () => {
  const out = normalizeEdits(
    [
      { experience_index: 0, bullet_index: 0, action: "edit", suggested: "Scaled exchange volume to $8B", why: "w" },
      { experience_index: 0, bullet_index: 0, action: "edit", suggested: "Duplicate", why: "w" },
      { experience_index: 5, bullet_index: 0, action: "edit", suggested: "x", why: "w" },
      { experience_index: 1, bullet_index: 9, action: "remove", suggested: null, why: "w" },
      { experience_index: 1, bullet_index: 1, action: "edit", suggested: "Ran events", why: "unchanged" },
      { experience_index: 1, bullet_index: 1, action: "remove", suggested: "ignored", why: "w" },
    ],
    profile,
  );
  assert.equal(out.length, 2);
  assert.equal(out[0].original, "Grew volume to $8B");
  assert.equal(out[0].accepted, true);
  assert.equal(out[0].warning, null);
  assert.deepEqual([out[1].action, out[1].original, out[1].suggested], ["remove", "Ran events", null]);
});

test("normalizeEdits flags invented figures and leaves them unticked", () => {
  const [e] = normalizeEdits([{ experience_index: 1, bullet_index: null, action: "add", suggested: "Lifted revenue 340%", why: "w" }], profile);
  assert.equal(e.accepted, false);
  assert.match(e.warning!, /340%/);
  const [ok] = normalizeEdits([{ experience_index: 1, bullet_index: 0, action: "edit", suggested: "Closed 30 exchange partnerships", why: "w" }], profile);
  assert.equal(ok.accepted, true);
});

test("normalizeEdits caps the number of edits", () => {
  const raw = Array.from({ length: 20 }, () => ({ experience_index: 0, bullet_index: null, action: "add" as const, suggested: "Led growth", why: "w" }));
  assert.equal(normalizeEdits(raw, profile).length, MAX_EDITS);
});

test("applyEdits applies only accepted edits", () => {
  const edits = normalizeEdits(
    [
      { experience_index: 0, bullet_index: 1, action: "edit", suggested: "Hired and led a team of 10", why: "w" },
      { experience_index: 1, bullet_index: 1, action: "remove", suggested: null, why: "w" },
      { experience_index: 1, bullet_index: null, action: "add", suggested: "Grew revenue 99%", why: "w" },
    ],
    profile,
  );
  const doc = applyEdits(profile, "Tailored", edits);
  assert.equal(doc.summary, "Tailored");
  assert.deepEqual(doc.experience[0].bullets, ["Grew volume to $8B", "Hired and led a team of 10"]);
  assert.deepEqual(doc.experience[1].bullets, ["Signed 30 partners"]);
  assert.equal(doc.experience[0].dates, "Jan 2023 – Present");
  edits[2].accepted = true;
  assert.deepEqual(applyEdits(profile, "x", edits).experience[1].bullets, ["Signed 30 partners", "Grew revenue 99%"]);
});
