import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConnectedOn, parseCsv, parseLinkedInConnections } from "../src/lib/contacts/csv";

test("parseCsv handles quotes, commas, newlines and CRLF", () => {
  assert.deepEqual(parseCsv('a,"b, c","d ""e"""\r\n"multi\nline",2,\n'), [["a", "b, c", 'd "e"'], ["multi\nline", "2", ""]]);
});

test("LinkedIn Connections.csv with the notes preamble", () => {
  const csv = `﻿Notes:
"When exporting your connection data, you may notice that some of the email addresses are missing. You will only see email addresses for connections who have allowed their connections to see or download their email address."

First Name,Last Name,URL,Email Address,Company,Position,Connected On
Maria,Borg,https://www.linkedin.com/in/mariaborg/,Maria@Kraken.com,"Kraken Digital Asset Exchange","Head of BD, EMEA",05 Dec 2026
Tom,,https://www.linkedin.com/in/tom,,Phantom,Recruiter,1 Jan 2025
,,,,,,
`;
  const r = parseLinkedInConnections(csv);
  assert.equal(r.error, undefined);
  assert.equal(r.contacts.length, 2);
  assert.deepEqual(r.contacts[0], {
    first_name: "Maria", last_name: "Borg", linkedin_url: "https://www.linkedin.com/in/mariaborg", email: "maria@kraken.com",
    company: "Kraken Digital Asset Exchange", position: "Head of BD, EMEA", connected_on: "2026-12-05",
  });
  assert.equal(r.contacts[1].email, null);
  assert.equal(r.contacts[1].connected_on, "2025-01-01");
  assert.ok(parseLinkedInConnections("a,b\n1,2").error);
  assert.equal(parseConnectedOn("2024-03-09"), "2024-03-09");
  assert.equal(parseConnectedOn("garbage"), null);
});
