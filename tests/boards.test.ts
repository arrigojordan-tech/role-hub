import { test } from "node:test";
import assert from "node:assert/strict";
import { boardKindFromUrl, himalayasLocation } from "../src/lib/sources/boards";
import { classifyLocation } from "../src/lib/sources/classify";
import { splitTitle } from "../src/lib/sources/rss";

const loc = (location_raw: string, description_text = "") =>
  classifyLocation({ location_raw, ats_remote_flag: true, workplace_type: "remote", description_text }).type;

test("board API URLs are recognised", () => {
  assert.equal(boardKindFromUrl("https://remotive.com/api/remote-jobs?category=sales"), "remotive");
  assert.equal(boardKindFromUrl("https://remoteok.com/api"), "remoteok");
  assert.equal(boardKindFromUrl("https://himalayas.app/jobs/api/search?q=growth&country=MT"), "himalayas");
  assert.equal(boardKindFromUrl("https://jobicy.com/api/v2/remote-jobs?count=100"), "jobicy");
  assert.equal(boardKindFromUrl("https://www.workingnomads.com/api/exposed_jobs/"), "workingnomads");
  assert.equal(boardKindFromUrl("https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss"), null);
});

test("Himalayas country lists become a location the classifier understands", () => {
  assert.equal(himalayasLocation([]), "Remote: Worldwide");
  const europe = ["Malta", "Italy", "Spain", ...Array.from({ length: 30 }, (_, i) => `Country ${i}`)];
  assert.match(himalayasLocation(europe), /Europe/);
  assert.equal(loc(himalayasLocation([])), "remote_worldwide");
  assert.equal(loc(himalayasLocation(europe)), "remote_eu");
  assert.equal(loc(himalayasLocation(["Malta", "Italy", "Spain"])), "remote_eu");
  assert.equal(loc(himalayasLocation(["United States", "Canada"])), "remote_restricted");
});

test("board locations", () => {
  assert.equal(loc("Remote: Worldwide"), "remote_worldwide");
  assert.equal(loc("Remote: Anywhere"), "remote_worldwide");
  assert.equal(loc("Remote: Europe"), "remote_eu");
  assert.equal(loc("Remote: EMEA"), "remote_eu");
  assert.equal(loc("Remote: USA"), "remote_restricted");
  assert.equal(loc("Remote: UK Only"), "remote_restricted");
  assert.equal(loc("Remote"), "remote_worldwide");
});

test("We Work Remotely titles", () => {
  assert.deepEqual(splitTitle("Cosella: Sales Closer"), { role: "Sales Closer", company: "Cosella" });
  assert.deepEqual(splitTitle("Head of Growth at Kraken"), { role: "Head of Growth", company: "Kraken" });
});
