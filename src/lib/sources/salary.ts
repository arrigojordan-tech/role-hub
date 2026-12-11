// Salary parsing and normalisation to a yearly EUR figure, for the Discover salary filter.
// Rates are approximate and only used to compare roles; edit them here if they drift.

export type SalaryPeriod = "year" | "month" | "week" | "day" | "hour";

export type Salary = {
  min: number;
  max: number;
  currency: string; // ISO code
  period: SalaryPeriod;
};

export type NormalizedSalary = Salary & { min_eur: number; max_eur: number };

/** EUR per 1 unit of currency (approximate, December 2026). */
export const EUR_RATES: Record<string, number> = {
  EUR: 1, USD: 0.86, GBP: 1.15, CHF: 1.07, CAD: 0.62, AUD: 0.56, NZD: 0.51, SGD: 0.66, HKD: 0.11, AED: 0.23,
  PLN: 0.235, SEK: 0.091, NOK: 0.085, DKK: 0.134, CZK: 0.041, HUF: 0.0025, RON: 0.2, BGN: 0.51, INR: 0.0102,
  JPY: 0.0057, KRW: 0.00063, BRL: 0.16, MXN: 0.047, ZAR: 0.05, ILS: 0.24, TRY: 0.025, PHP: 0.015, NGN: 0.00056,
};

const PER_YEAR: Record<SalaryPeriod, number> = { year: 1, month: 12, week: 52, day: 220, hour: 2080 };
/** The largest plausible amount per period, in the posting's own currency (generous for weak currencies via EUR check). */
const PERIOD_MAX: Record<SalaryPeriod, number> = { year: Infinity, month: 40_000, week: 10_000, day: 3_000, hour: 200 };

/** Yearly EUR bounds, or null when the result is implausible (wrong parse, equity, volume figures). */
export function normalize(s: Salary | null | undefined): NormalizedSalary | null {
  if (!s || !(s.min > 0)) return null;
  const rate = EUR_RATES[s.currency];
  if (!rate) return null;
  const max = s.max >= s.min ? s.max : s.min;
  const min_eur = Math.round(s.min * PER_YEAR[s.period] * rate);
  const max_eur = Math.round(max * PER_YEAR[s.period] * rate);
  if (min_eur < 3_000 || max_eur > 1_000_000 || max_eur > min_eur * 4) return null;
  // Per-period amounts converted to EUR above these are yearly figures with a wrong period label.
  if (s.period !== "year" && (max * rate) > PERIOD_MAX[s.period]) return normalize({ ...s, max, period: "year" });
  return { ...s, max, min_eur, max_eur };
}

export function periodFrom(v: string | null | undefined): SalaryPeriod | null {
  const s = (v ?? "").toLowerCase();
  if (/hour|hr\b|hourly|wage/.test(s)) return "hour";
  if (/day|daily/.test(s)) return "day";
  if (/week/.test(s)) return "week";
  if (/month|\bmo\b|monthly/.test(s)) return "month";
  if (/year|annual|annum|\byr\b|yearly|salary|\bpa\b|p\.a\./.test(s)) return "year";
  return null;
}

const SYMBOLS: [RegExp, string][] = [
  [/(?:CA\$|C\$|CAD)/i, "CAD"],
  [/(?:A\$|AU\$|AUD)/i, "AUD"],
  [/(?:S\$|SGD)/i, "SGD"],
  [/(?:NZ\$|NZD)/i, "NZD"],
  [/(?:HK\$|HKD)/i, "HKD"],
  [/(?:US\$|USD)/i, "USD"],
  [/€|EUR\b|euros?\b/i, "EUR"],
  [/£|GBP\b/i, "GBP"],
  [/CHF\b/i, "CHF"],
  [/\b(?:AED|PLN|SEK|NOK|DKK|CZK|HUF|RON|BGN|INR|JPY|KRW|BRL|MXN|ZAR|ILS|TRY|PHP|NGN)\b/, ""],
  [/₹/, "INR"],
  [/¥/, "JPY"],
  [/\$/, "USD"],
];

function currencyOf(s: string): string | null {
  for (const [re, code] of SYMBOLS) {
    const m = s.match(re);
    if (m) return code || m[0].toUpperCase();
  }
  return null;
}

// An amount: "$120,000", "€80k", "120K", "1.5m", "95 000", "USD 150000".
const AMOUNT = String.raw`(?:[A-Z]{3}\s?|[A-Z]{1,2}\$|[$€£₹¥])?\s?\d{1,3}(?:[,.\s]\d{3})+(?:\.\d+)?\s?[kKmM]?|(?:[A-Z]{3}\s?|[A-Z]{1,2}\$|[$€£₹¥])?\s?\d+(?:\.\d+)?\s?[kKmM]?`;
const RANGE = new RegExp(String.raw`(${AMOUNT})(?:\s*(?:[A-Z]{3}))?\s*(?:-|–|—|to|and)\s*(${AMOUNT})(?:\s*([A-Z]{3}))?`, "g");
const SINGLE = new RegExp(String.raw`(${AMOUNT})(?:\s*([A-Z]{3}))?`, "g");

function amount(raw: string): number | null {
  let s = raw.replace(/[A-Z]{3}|[A-Z]{1,2}\$|[$€£₹¥]/g, "").trim();
  const mult = /m$/i.test(s) ? 1_000_000 : /k$/i.test(s) ? 1_000 : 1;
  s = s.replace(/[kKmM]$/, "").trim();
  // "120,000" / "120.000" / "120 000" are thousands separators; "1.5" (before k/m) is a decimal.
  if (/^\d{1,3}(?:[,.\s]\d{3})+$/.test(s)) s = s.replace(/[,.\s]/g, "");
  else s = s.replace(/,/g, ".");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n * mult : null;
}

// Words that make a number in free text a salary rather than a volume, headcount or year.
const PAY_CONTEXT = /\b(salary|salaries|compensation|pay(?: range| band| scale)?|base(?: pay| salary)?|OTE|on[- ]target|per (?:year|annum|month|hour)|annual(?:ly)?|gross|range|remuneration|\/\s?(?:yr|year|hr|hour|mo|month))\b/i;

/**
 * Finds a salary in text. `trusted` text is a compensation field (any amount counts);
 * otherwise only amounts near pay words are taken, so "$8B volume" isn't read as pay.
 */
export function parseSalary(text: string | null | undefined, opts: { trusted?: boolean; defaultCurrency?: string } = {}): Salary | null {
  if (!text) return null;
  const t = text.replace(/ /g, " ");
  const windows: string[] = [];
  if (opts.trusted) windows.push(t.slice(0, 400));
  else {
    const re = new RegExp(PAY_CONTEXT.source, "gi");
    for (let m = re.exec(t); m && windows.length < 6; m = re.exec(t)) windows.push(t.slice(Math.max(0, m.index - 120), m.index + 160));
  }
  for (const w of windows) {
    for (const m of w.matchAll(RANGE)) {
      const r = build(m[1], m[2], m[3], w, opts.defaultCurrency);
      if (r) return r;
    }
  }
  for (const w of windows) {
    for (const m of w.matchAll(SINGLE)) {
      const r = build(m[1], m[1], m[2], w, opts.defaultCurrency);
      if (r) return r;
    }
  }
  return null;
}

function build(a: string, b: string, code: string | undefined, ctx: string, fallbackCurrency?: string): Salary | null {
  const currency = currencyOf(a) ?? currencyOf(b) ?? (code ? currencyOf(code) : null) ?? (fallbackCurrency ?? null);
  if (!currency) return null; // a bare number is too often something else
  let min = amount(a);
  let max = amount(b);
  if (!min || !max) return null;
  // "80-100k": the k on the upper bound applies to both.
  if (/k\s*$/i.test(b) && !/k\s*$/i.test(a) && min < 1000) min *= 1000;
  if (max < min) [min, max] = [max, min];
  const after = ctx.slice(ctx.indexOf(b) + b.length, ctx.indexOf(b) + b.length + 40);
  const guess: SalaryPeriod = max >= 10_000 ? "year" : max <= 300 ? "hour" : max <= 25_000 ? "month" : "year";
  let period = periodFrom(after) ?? periodFrom(ctx) ?? guess;
  // A period word nearby ("in your first month") can be about something else: amounts too big for it are yearly.
  if (max > PERIOD_MAX[period]) period = "year";
  return normalize({ min, max, currency, period }) ? { min, max, currency, period } : null;
}

/** "€80–100k/yr", "≈€80–100k/yr (USD 90–110k)". */
export function formatSalary(s: { min_eur: number | null; max_eur: number | null; currency?: string | null } | null): string | null {
  if (!s?.min_eur) return null;
  const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
  const range = s.max_eur && s.max_eur !== s.min_eur ? `${k(s.min_eur)}–${k(s.max_eur)}` : k(s.min_eur);
  return `${s.currency && s.currency !== "EUR" ? "≈" : ""}€${range}/yr`;
}
