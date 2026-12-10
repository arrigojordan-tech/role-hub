import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFeed, splitTitle } from "../src/lib/sources/rss";

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:job="https://example.com/job">
<channel><title>Jobs</title>
<item><title>Head of Growth at Kraken</title><link>https://example.com/j/1</link><guid>j1</guid>
<pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate><category>Remote</category><category>Full-time</category>
<description>&lt;p&gt;Lead growth. &lt;b&gt;Must be based in the United States.&lt;/b&gt;&lt;/p&gt;</description></item>
<item><title>VIP Manager</title><link>https://example.com/j/2</link><job:company>Stake</job:company><job:location>Remote - Europe</job:location></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>X</title>
<entry><title>Phantom | BD Lead</title><link href="https://example.com/a/1"/><id>a1</id><updated>2026-12-01T00:00:00Z</updated><summary>Remote worldwide</summary></entry>
</feed>`;

test("rss 2.0", () => {
  const jobs = parseFeed(RSS, "Feed");
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].title, "Head of Growth");
  assert.equal(jobs[0].company_name, "Kraken");
  assert.equal(jobs[0].location_raw, "Remote");
  assert.equal(jobs[0].employment_type, "Full-time");
  assert.match(jobs[0].description_text!, /Must be based in the United States/);
  assert.equal(jobs[0].posted_at, "2026-12-07T10:00:00.000Z");
  assert.equal(jobs[1].company_name, "Stake");
  assert.equal(jobs[1].location_raw, "Remote - Europe");
});

test("atom", () => {
  const [j] = parseFeed(ATOM, "Feed");
  assert.equal(j.url, "https://example.com/a/1");
  assert.equal(j.company_name, "Phantom");
  assert.equal(j.title, "BD Lead");
});

test("splitTitle", () => {
  assert.deepEqual(splitTitle("Kraken is hiring a Head of Growth"), { role: "Head of Growth", company: "Kraken" });
  assert.deepEqual(splitTitle("Growth Lead — Bybit"), { role: "Growth Lead", company: "Bybit" });
});
