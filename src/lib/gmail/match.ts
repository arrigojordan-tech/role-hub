import type { Address } from "./mime";

/**
 * Which Gmail threads count as job-related, and which application they belong to.
 * Only matched threads are stored; everything else in the mailbox is ignored.
 */

export const ATS_MAIL_DOMAINS = [
  "greenhouse.io", "greenhouse-mail.io", "us.greenhouse-mail.io", "lever.co", "hire.lever.co", "ashbyhq.com",
  "workablemail.com", "workable.com", "smartrecruiters.com", "teamtailor.com", "teamtailor-mail.com", "recruitee.com",
  "bamboohr.com", "breezy.hr", "personio.de", "personio.com", "myworkday.com", "workday.com", "jobvite.com", "icims.com",
];

const PERSONAL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com",
  "proton.me", "protonmail.com", "aol.com", "gmx.com", "gmx.de", "mail.com", "yandex.com", "zoho.com", "hey.com",
]);

const JOB_WORDS = /\b(application|applied|apply|interview|interviewing|role|position|opportunit(y|ies)|candidac|candidate|offer|recruit|hiring|job|vacanc|career|intro(duction)?|referral|chat|call)\w*/i;

export type MatchApp = { id: string; company_name: string; company_norm: string | null; contact_emails: string[] };
export type MatchIndex = {
  apps: MatchApp[];
  /** Contacts by lowercase email. */
  contacts: Map<string, { id: string; name: string; company_norm: string | null }>;
  /** The mailbox owner's addresses. */
  me: string[];
};
/** bulk: the message carries List-Unsubscribe or Precedence: bulk (newsletters, marketing). */
export type ThreadMsg = { from: Address | null; to: Address[]; cc: Address[]; subject: string; body: string; bulk?: boolean };
export type Match = { applicationId: string | null; contactId: string | null; reason: string };

export const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";
const isAts = (domain: string) => ATS_MAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));

/** Same as SQL norm_company (lowercase, punctuation to spaces, legal suffixes and generic words dropped). */
export function normCompany(name: string | null | undefined): string | null {
  const s = (name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(inc|ltd|llc|limited|gmbh|ag|sa|plc|corp|corporation|co|company|labs?|technologies|technology|holdings|group|foundation|io|xyz|exchange|the)\b/g, "")
    .trim();
  return s || null;
}

/** Whole-word match of a company name in text (after the same normalisation). */
export function mentions(text: string, companyNorm: string | null): boolean {
  if (!companyNorm || companyNorm.length < 2) return false;
  const t = ` ${(text ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `;
  return t.includes(` ${companyNorm.replace(/\s+/g, " ")} `);
}

/** "kraken.com" → "kraken"; "mail.phantom.app" → "phantom"; matches a company whose name collapses to the same token. */
export function domainMatchesCompany(domain: string, companyNorm: string | null): boolean {
  if (!companyNorm || PERSONAL_DOMAINS.has(domain) || isAts(domain)) return false;
  const labels = domain.split(".");
  const base = labels.length >= 2 ? labels[labels.length - 2] : labels[0];
  const collapsed = companyNorm.replace(/\s+/g, "");
  return base.replace(/-/g, "") === collapsed;
}

/** A message from a person (not an automated sender). */
export function isHumanSender(a: Address | null): boolean {
  if (!a) return false;
  const local = a.email.split("@")[0];
  return !/^(no-?reply|do-?not-?reply|notifications?|mailer-daemon|postmaster|jobs|careers|talent-noreply|hello|info|support|bounce)/i.test(local);
}

export function matchThread(msgs: ThreadMsg[], idx: MatchIndex): Match | null {
  const me = new Set(idx.me.map((e) => e.toLowerCase()));
  const people = new Map<string, Address>();
  for (const m of msgs) for (const a of [m.from, ...m.to, ...m.cc]) if (a && !me.has(a.email)) people.set(a.email, a);
  const emails = [...people.keys()];
  const subject = msgs[0]?.subject ?? "";
  const text = msgs.map((m) => `${m.subject}\n${m.from?.name ?? ""}\n${m.body.slice(0, 3000)}`).join("\n");

  // 1. A contact tied to an application.
  for (const app of idx.apps) {
    const hit = emails.find((e) => app.contact_emails.includes(e));
    if (hit) return { applicationId: app.id, contactId: idx.contacts.get(hit)?.id ?? null, reason: `With your contact ${people.get(hit)?.name ?? hit}` };
  }
  // 2. Someone at a pipeline company (by email domain).
  for (const e of emails) {
    const app = idx.apps.find((a) => domainMatchesCompany(domainOf(e), a.company_norm));
    if (app) return { applicationId: app.id, contactId: idx.contacts.get(e)?.id ?? null, reason: `From ${domainOf(e)} (${app.company_name})` };
  }
  // 3. An applicant-tracking system writing about a pipeline company.
  const ats = emails.find((e) => isAts(domainOf(e)));
  if (ats) {
    const app = idx.apps.find((a) => mentions(text, a.company_norm));
    if (app) return { applicationId: app.id, contactId: null, reason: `Application update via ${domainOf(ats)}` };
  }
  // 4. A known contact (not yet tied to a role): job-related if the subject reads like it.
  const contactEmail = emails.find((e) => idx.contacts.has(e));
  if (contactEmail && JOB_WORDS.test(subject)) {
    const c = idx.contacts.get(contactEmail)!;
    const app = idx.apps.find((a) => a.company_norm && a.company_norm === c.company_norm) ?? null;
    return { applicationId: app?.id ?? null, contactId: c.id, reason: `With your contact ${c.name}` };
  }
  // 5. Subject names a pipeline company and reads like a job conversation, from a person (not a newsletter).
  if (JOB_WORDS.test(subject) && msgs.some((m) => !m.bulk && (isHumanSender(m.from) || idx.me.includes(m.from?.email ?? "")))) {
    const app = idx.apps.find((a) => mentions(subject, a.company_norm));
    if (app) return { applicationId: app.id, contactId: null, reason: `Subject mentions ${app.company_name}` };
  }
  return null;
}

/** Gmail search query that narrows the mailbox to likely job threads; matchThread decides. */
export function buildQuery(idx: MatchIndex, afterEpochSec: number): string {
  const quote = (s: string) => `"${s.replace(/"/g, "")}"`;
  const names = [...new Set(idx.apps.map((a) => a.company_name.trim()).filter((n) => n.length >= 2))].slice(0, 60);
  const contactEmails = [...new Set([...idx.apps.flatMap((a) => a.contact_emails), ...idx.contacts.keys()])].slice(0, 80);
  const terms = [
    ...ATS_MAIL_DOMAINS.map((d) => `from:${d}`),
    ...contactEmails.flatMap((e) => [`from:${e}`, `to:${e}`]),
    ...names.map(quote),
  ];
  return `after:${afterEpochSec} -in:chats -category:promotions -category:social -category:forums {${terms.join(" ")}}`;
}
