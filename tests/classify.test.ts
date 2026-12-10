import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyLocation, classifyFunction, classifySeniority } from "../src/lib/sources/classify";

const loc = (location_raw: string | null, extra: Partial<Parameters<typeof classifyLocation>[0]> = {}) =>
  classifyLocation({ location_raw, ats_remote_flag: null, workplace_type: null, description_text: "", ...extra }).type;

test("location: worldwide / EU / restricted / onsite", () => {
  assert.equal(loc("Remote"), "remote_worldwide");
  assert.equal(loc("Remote - Worldwide"), "remote_worldwide");
  assert.equal(loc("Anywhere"), "remote_worldwide");
  assert.equal(loc("Remote - Europe"), "remote_eu");
  assert.equal(loc("Remote (EMEA)"), "remote_eu");
  assert.equal(loc("Remote - PT"), "remote_restricted"); // unknown country code: conservative
  assert.equal(loc("Remote, Portugal"), "remote_eu");
  assert.equal(loc("Remote - US"), "remote_restricted");
  assert.equal(loc("United States", { ats_remote_flag: true, workplace_type: "remote" }), "remote_restricted");
  assert.equal(loc("Remote - Austin, TX"), "remote_restricted");
  assert.equal(loc("Remote - Canada"), "remote_restricted");
  assert.equal(loc("Remote - UK"), "remote_restricted");
  assert.equal(loc("Remote (UTC-5)"), "remote_restricted");
  assert.equal(loc("Remote - US | Remote - Europe"), "remote_eu");
  assert.equal(loc("Hybrid - New York, NY"), "onsite_hybrid");
  assert.equal(loc("London"), "onsite_hybrid");
  assert.equal(loc("Singapore", { workplace_type: "hybrid" }), "onsite_hybrid");
  assert.equal(loc(null), "unknown");
  assert.equal(loc("South Korea - Remote (Remote Non-EU)"), "remote_restricted");
  assert.equal(loc("Europe - Remote (Remote EU)"), "remote_eu");
  assert.equal(loc("Paris, France", { ats_remote_flag: true, workplace_type: "hybrid" }), "onsite_hybrid");
  assert.equal(loc("Poland (Remote)"), "remote_eu");
});

test("location: reason flags country lists without Malta", () => {
  const r = classifyLocation({ location_raw: "Germany (Remote)", ats_remote_flag: null, workplace_type: null, description_text: "" });
  assert.equal(r.type, "remote_eu");
  assert.match(r.reason, /Malta not listed/);
});

test("location: description overrides an open location", () => {
  const d = (description_text: string) => loc("Remote", { description_text });
  assert.equal(d("You must be based in the United States."), "remote_restricted");
  assert.equal(d("Applicants must be authorized to work in the US without sponsorship."), "remote_restricted");
  assert.equal(d("This role is US-only."), "remote_restricted");
  assert.equal(d("You'll need at least 4 hours overlap with EST."), "remote_restricted");
  assert.equal(d("Must be able to work US business hours"), "remote_restricted");
  assert.equal(d("You must be based in Europe."), "remote_eu");
  assert.equal(d("Work core hours in CET +/- 2"), "remote_worldwide");
  assert.equal(d("We are a fully distributed team across 30 countries."), "remote_worldwide");
});

test("function and seniority", () => {
  assert.equal(classifyFunction("Head of Growth"), "growth");
  assert.equal(classifyFunction("VIP Manager"), "retention_vip");
  assert.equal(classifyFunction("Business Development Lead - US"), "bd_partnerships");
  assert.equal(classifyFunction("Community Lead"), "community");
  assert.equal(classifyFunction("Senior Backend Engineer"), "engineering");
  assert.equal(classifyFunction("Go-To-Market Lead, EMEA"), "gtm");
  assert.equal(classifyFunction("Senior Talent Acquisition Manager"), "operations");
  assert.equal(classifySeniority("Co-Founder & Head of Growth"), "founder");
  assert.equal(classifySeniority("VP, Partnerships"), "vp");
  assert.equal(classifySeniority("Head of BD"), "head");
  assert.equal(classifySeniority("Growth Lead"), "lead");
  assert.equal(classifySeniority("Senior Growth Manager"), "manager");
  assert.equal(classifySeniority("Senior Associate"), "senior");
  assert.equal(classifySeniority("Growth Analyst"), "ic");
  assert.equal(classifySeniority("Assistant VIP Relationship Manager"), "ic");
  assert.equal(classifySeniority("BD Associate"), "ic");
  assert.equal(classifySeniority("Associate Director, Partnerships"), "director");
  assert.equal(classifySeniority("Junior Community Manager"), "ic");
});
