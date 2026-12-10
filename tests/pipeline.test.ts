import { test } from "node:test";
import assert from "node:assert/strict";
import { funnelStats, furthestStage } from "../src/lib/pipeline/funnel";
import { detectInputKind, normalizeInput } from "../src/lib/research/prompt";

test("furthest stage uses history, so rejected-after-interview still counts as interviewed", () => {
  assert.equal(furthestStage("rejected", ["saved", "applied", "applied", "interview"], false), 4 - 1);
  assert.equal(furthestStage("saved", [], false), -1);
  assert.equal(furthestStage("applied", ["saved"], true), 1); // a reply counts as Replied
});

test("funnel: reply rate and stage conversion", () => {
  const apps = [
    { id: "a", stage: "applied", last_reply_at: null },
    { id: "b", stage: "rejected", last_reply_at: "2026-12-01" },
    { id: "c", stage: "interview", last_reply_at: null },
    { id: "d", stage: "saved", last_reply_at: null },
  ];
  const events = [
    { application_id: "b", from_stage: "saved", to_stage: "applied" },
    { application_id: "b", from_stage: "applied", to_stage: "rejected" },
    { application_id: "c", from_stage: "applied", to_stage: "recruiter_screen" },
    { application_id: "c", from_stage: "recruiter_screen", to_stage: "interview" },
  ];
  const s = funnelStats(apps, events);
  assert.equal(s.applied, 3);
  assert.equal(s.replyRate, 2 / 3); // b replied, c moved past replied
  const screen = s.steps.find((x) => x.to === "recruiter_screen")!;
  assert.deepEqual([screen.reached, screen.of], [1, 2]);
  assert.equal(s.steps.find((x) => x.to === "offer")!.rate, null); // nobody reached Final yet
  assert.equal(s.steps.find((x) => x.to === "interview")!.rate, 1);
  assert.equal(funnelStats([], []).replyRate, null);
});

test("check-a-role input kinds", () => {
  const k = (s: string) => detectInputKind(normalizeInput(s).url);
  assert.equal(k("https://jobs.ashbyhq.com/kraken.com/1a2b3c"), "job_url");
  assert.equal(k("jobs.lever.co/wintermute-trading"), "careers_page");
  assert.equal(k("https://boards.greenhouse.io/easygo/jobs/123"), "job_url");
  assert.equal(k("https://www.linkedin.com/jobs/view/123"), "linkedin");
  assert.equal(k("https://x.com/foo/status/1"), "x");
  assert.equal(k("https://hyperliquid.xyz/careers"), "careers_page");
  assert.equal(k("https://example.com/careers/head-of-growth"), "job_url");
  assert.equal(k("phantom.app"), "company_site");
  assert.equal(k("Hyperliquid, Head of Growth"), "company_name");
  assert.equal(k("Kraken"), "company_name");
  assert.equal(normalizeInput("phantom.app").input, "https://phantom.app/");
});
