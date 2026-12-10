/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export type ImportedContact = {
  first_name: string;
  last_name: string | null;
  linkedin_url: string | null;
  email: string | null;
  company: string | null;
  position: string | null;
  connected_on: string | null;
};

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

/** "05 Dec 2026" or "2026-12-05" → "2026-12-05". */
export function parseConnectedOn(v: string): string | null {
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = t.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4})$/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  return null;
}

const COLS: Record<keyof ImportedContact, RegExp> = {
  first_name: /^first ?name$/i,
  last_name: /^last ?name$/i,
  linkedin_url: /^(url|profile ?url|linkedin( ?url)?)$/i,
  email: /^e-?mail( ?address)?$/i,
  company: /^company$/i,
  position: /^(position|title|job ?title)$/i,
  connected_on: /^connected ?on$/i,
};

/**
 * LinkedIn's Connections.csv (Settings → Data privacy → Get a copy of your data → Connections).
 * The file starts with a few "Notes" lines before the header; the header row is found by name.
 */
export function parseLinkedInConnections(text: string): { contacts: ImportedContact[]; skipped: number; error?: string } {
  const rows = parseCsv(text);
  const headerIdx = rows.findIndex((r) => r.some((c) => COLS.first_name.test(c.trim())) && r.some((c) => COLS.last_name.test(c.trim())));
  if (headerIdx < 0) return { contacts: [], skipped: 0, error: "This doesn't look like LinkedIn's Connections.csv (no First Name / Last Name header)." };
  const header = rows[headerIdx].map((h) => h.trim());
  const col = Object.fromEntries(
    (Object.keys(COLS) as (keyof ImportedContact)[]).map((k) => [k, header.findIndex((h) => COLS[k].test(h))]),
  ) as Record<keyof ImportedContact, number>;
  const get = (r: string[], k: keyof ImportedContact) => (col[k] >= 0 ? (r[col[k]] ?? "").trim() : "");

  const contacts: ImportedContact[] = [];
  let skipped = 0;
  for (const r of rows.slice(headerIdx + 1)) {
    const first = get(r, "first_name");
    const last = get(r, "last_name");
    if (!first && !last) {
      skipped++;
      continue;
    }
    const url = get(r, "linkedin_url");
    const email = get(r, "email").toLowerCase();
    contacts.push({
      first_name: first || last,
      last_name: first ? last || null : null,
      linkedin_url: /^https?:\/\//i.test(url) ? url.replace(/\/+$/, "") : null,
      email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
      company: get(r, "company") || null,
      position: get(r, "position") || null,
      connected_on: parseConnectedOn(get(r, "connected_on")),
    });
  }
  return { contacts, skipped };
}
