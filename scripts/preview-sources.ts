// Fetches every resolved seed board and prints classification stats. No database needed.
// Run: npx tsx scripts/preview-sources.ts
import { readFileSync } from "node:fs";
import { fetchAts } from "../src/lib/sources/ats";
import { classifyLocation, classifyFunction, classifySeniority } from "../src/lib/sources/classify";
import type { AtsType } from "../src/lib/sources/types";

const sql = readFileSync("supabase/seed_companies.sql", "utf8");
const boards = [...sql.matchAll(/\('([^']+)', '[^']*', (?:null|'[^']*'), '[^']*', '(greenhouse|lever|ashby)', '([^']+)'/g)].map((m) => ({
  name: m[1], ats: m[2] as AtsType, token: m[3],
}));
const TARGET = new Set(["growth", "bd_partnerships", "retention_vip", "community", "gtm"]);
const SEN = ["ic", "senior", "manager", "lead", "head", "director", "vp", "c_level", "founder"];

async function main() {
  const counts: Record<string, number> = {};
  const fits: string[] = [];
  const restricted: string[] = [];
  let total = 0;
  for (const b of boards) {
    try {
      const jobs = await fetchAts(b.ats, b.token, b.name);
      total += jobs.length;
      for (const j of jobs) {
        const l = classifyLocation(j);
        counts[l.type] = (counts[l.type] ?? 0) + 1;
        const fn = classifyFunction(j.title, j.department);
        const sen = classifySeniority(j.title);
        const fit = TARGET.has(fn) && SEN.indexOf(sen) >= SEN.indexOf("manager");
        if (fit && (l.type === "remote_worldwide" || l.type === "remote_eu")) fits.push(`${l.type.padEnd(17)} ${b.name.padEnd(16)} ${j.title}  [${j.location_raw}]`);
        if (fit && l.type === "remote_restricted") restricted.push(`${b.name.padEnd(16)} ${j.title} — ${l.reason}`);
      }
    } catch (e) {
      console.log("ERR", b.name, (e as Error).message);
    }
  }
  console.log(`\n${boards.length} boards, ${total} jobs`, counts);
  console.log(`\nTarget function + seniority, remote OK (${fits.length}):\n` + fits.join("\n"));
  console.log(`\nTarget function + seniority, restricted (${restricted.length}, first 25):\n` + restricted.slice(0, 25).join("\n"));
}
main();
