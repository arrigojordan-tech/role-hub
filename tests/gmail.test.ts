import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyText, buildRaw, parseAddresses, replySubject, stripQuoted, type GmailMessage } from "../src/lib/gmail/mime";
import { buildQuery, domainMatchesCompany, isHumanSender, matchThread, mentions, normCompany, type MatchIndex, type ThreadMsg } from "../src/lib/gmail/match";

const enc = (s: string) => Buffer.from(s).toString("base64url");

test("parseAddresses handles names, quotes and commas", () => {
  assert.deepEqual(parseAddresses(`"Borg, Maria" <Maria@Kraken.com>, bob@x.io, Jane Doe <jane@y.com>`), [
    { name: "Borg, Maria", email: "maria@kraken.com" },
    { name: null, email: "bob@x.io" },
    { name: "Jane Doe", email: "jane@y.com" },
  ]);
  assert.deepEqual(parseAddresses("not an address"), []);
});

test("bodyText prefers text/plain and falls back to html", () => {
  const m: GmailMessage = { id: "1", threadId: "t", payload: { mimeType: "multipart/alternative", parts: [
    { mimeType: "text/html", body: { data: enc("<p>Hi <b>there</b></p>") } },
    { mimeType: "text/plain", body: { data: enc("Hi there\r\nThanks") } },
  ] } };
  assert.equal(bodyText(m), "Hi there\nThanks");
  const h: GmailMessage = { id: "2", threadId: "t", payload: { mimeType: "text/html", body: { data: enc("<div>Hello<br>World</div>") } } };
  assert.match(bodyText(h), /Hello\s+World/);
});

test("stripQuoted removes the quoted history", () => {
  assert.equal(stripQuoted("Sounds good.\n\nOn Mon, 7 Dec 2026 at 10:00 Jordan <j@x.com> wrote:\n> earlier"), "Sounds good.");
  assert.equal(stripQuoted("a\n> b\nc"), "a\nc");
});

test("buildRaw: headers are safe and non-ASCII is encoded", () => {
  const raw = Buffer.from(
    buildRaw({ from: { name: "Jordan Arrigo", email: "me@x.com" }, to: [{ name: null, email: "a@b.com" }], subject: "Re: Rôle\r\nBcc: evil@x.com", body: "Hi €\nThanks", inReplyTo: "<m1@x>", references: "<m0@x>" }),
    "base64url",
  ).toString("utf8");
  const [head, body] = raw.split("\r\n\r\n");
  assert.ok(!/^Bcc:/m.test(head), "no header injection");
  assert.match(head, /^Subject: =\?UTF-8\?B\?/m);
  assert.match(head, /^In-Reply-To: <m1@x>$/m);
  assert.match(head, /^References: <m0@x> <m1@x>$/m);
  const again = Buffer.from(buildRaw({ from: { name: null, email: "me@x.com" }, to: [{ name: null, email: "a@b.com" }], subject: "s", body: "b", inReplyTo: "<m1@x>", references: "<m0@x> <m1@x>" }), "base64url").toString();
  assert.match(again, /^References: <m0@x> <m1@x>\r$/m);
  assert.equal(Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8"), "Hi €\r\nThanks");
  assert.equal(replySubject("Re: Hello"), "Re: Hello");
  assert.equal(replySubject("Hello"), "Re: Hello");
});

test("company normalisation matches the SQL version", () => {
  assert.equal(normCompany("Kraken Labs Inc."), "kraken");
  assert.equal(normCompany("Swift Trading"), "swift trading");
  assert.ok(mentions("Your application to Kraken – next steps", "kraken"));
  assert.ok(!mentions("Krakenfest tickets", "kraken"));
  assert.ok(domainMatchesCompany("kraken.com", "kraken"));
  assert.ok(domainMatchesCompany("mail.swift-trading.io", "swift trading"));
  assert.ok(!domainMatchesCompany("gmail.com", "gmail"));
  assert.ok(!domainMatchesCompany("greenhouse.io", "greenhouse"));
});

test("isHumanSender", () => {
  assert.ok(isHumanSender({ name: "Maria", email: "maria@kraken.com" }));
  assert.ok(!isHumanSender({ name: null, email: "no-reply@greenhouse.io" }));
  assert.ok(!isHumanSender({ name: null, email: "notifications@ashbyhq.com" }));
});

const idx: MatchIndex = {
  apps: [
    { id: "app-kraken", company_name: "Kraken", company_norm: "kraken", contact_emails: [] },
    { id: "app-phantom", company_name: "Phantom", company_norm: "phantom", contact_emails: ["ana@gmail.com"] },
  ],
  contacts: new Map([
    ["ana@gmail.com", { id: "c-ana", name: "Ana", company_norm: "phantom" }],
    ["tom@other.com", { id: "c-tom", name: "Tom", company_norm: "other" }],
  ]),
  me: ["me@x.com"],
};
const msg = (from: string, subject: string, body = "", to = "me@x.com"): ThreadMsg => ({ from: parseAddresses(from)[0], to: parseAddresses(to), cc: [], subject, body });

test("matchThread: what counts as job-related", () => {
  assert.equal(matchThread([msg("Ana <ana@gmail.com>", "Lunch?")], idx)?.applicationId, "app-phantom");
  assert.equal(matchThread([msg("Maria <maria@kraken.com>", "Quick chat")], idx)?.applicationId, "app-kraken");
  assert.equal(matchThread([msg("no-reply@greenhouse.io", "Thank you for applying", "Thanks for applying to Kraken.")], idx)?.reason, "Application update via greenhouse.io");
  assert.equal(matchThread([msg("no-reply@greenhouse.io", "Thank you for applying", "Thanks for applying to Acme.")], idx), null);
  const tom = matchThread([msg("tom@other.com", "Intro to the Head of Growth role")], idx);
  assert.deepEqual([tom?.contactId, tom?.applicationId], ["c-tom", null]);
  assert.equal(matchThread([msg("tom@other.com", "Birthday drinks")], idx), null);
  assert.equal(matchThread([msg("Sam Lee <sam@recruitco.com>", "Kraken: Head of Growth role")], idx)?.applicationId, "app-kraken");
  assert.equal(matchThread([{ ...msg("Sam Lee <sam@cryptodaily.com>", "Kraken interview with the CEO"), bulk: true }], idx), null);
  assert.equal(matchThread([msg("news@cryptodaily.com", "Weekly digest")], idx), null);
  // Outbound thread: matched by recipient, not by me.
  assert.equal(matchThread([msg("me@x.com", "Hello", "", "maria@kraken.com")], idx)?.applicationId, "app-kraken");
});

test("buildQuery narrows by date, excludes promotions, includes companies and contacts", () => {
  const q = buildQuery(idx, 1700000000);
  assert.match(q, /^after:1700000000 /);
  assert.match(q, /-category:promotions/);
  assert.match(q, /"Kraken"/);
  assert.match(q, /from:ana@gmail\.com/);
});
