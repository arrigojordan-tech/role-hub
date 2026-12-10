import type { LocationType, RawJob } from "./types";

// ---------------------------------------------------------------- Location
// The user is based in Malta (EU). Remote worldwide and remote EU/Europe are acceptable;
// remote locked to another region or timezone is "remote_restricted"; anything else is onsite/hybrid.

const EU_WORDS =
  /\b(europe|european|eu|eea|emea|cet|cest|eet|malta|germany|france|spain|portugal|italy|netherlands|belgium|ireland|austria|poland|czech|greece|sweden|denmark|finland|norway|switzerland|romania|bulgaria|croatia|cyprus|estonia|latvia|lithuania|luxembourg|hungary|slovakia|slovenia|berlin|paris|madrid|lisbon|amsterdam|dublin|warsaw|valletta|athens|vienna|prague|barcelona|milan)\b/i;
const WORLDWIDE_WORDS = /\b(worldwide|anywhere|global|globally|international|any location|all locations|work from anywhere|distributed)\b/i;
const REMOTE_WORDS = /\b(remote|remotely|wfh|work from home|home[- ]based|telecommute|distributed)\b/i;
const HYBRID_ONSITE = /\b(hybrid|on[- ]?site|in[- ]office|office[- ]based|in office)\b/i;

// Regions that lock out an EU-based candidate.
const NON_EU_REGION =
  /\b(us|u\.s\.?|usa|united states|americas?|north america|latam|latin america|south america|canada|canadian|mexico|brazil|argentina|colombia|apac|asia|asia[- ]pacific|singapore|hong kong|japan|korea|china|taiwan|india|australia|new zealand|philippines|vietnam|thailand|indonesia|malaysia|dubai|uae|middle east|israel|africa|nigeria|kenya|south africa|turkey|non_eu_region|uk|u\.k\.|united kingdom|great britain|england|london|est|edt|pst|pdt|cst|cdt|mst|eastern time|pacific time|central time|[a-z]+, ?(?:al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy))\b/i;

// Description phrases that restrict where the person must be, each with its own conflict test.
const DESC_RULES: { re: RegExp; label: string }[] = [
  { re: /\bmust (?:be|reside|live|currently (?:be|reside|live))(?: physically)? (?:based|located|residing|living)? ?in (?:the )?([A-Z][\w .,&/-]{1,60}?)(?:[.;,)\n]| and| or|$)/i, label: "must be based in" },
  { re: /\b(?:candidates?|applicants?) (?:must|should) be (?:based|located) in (?:the )?([A-Z][\w .,&/-]{1,60}?)(?:[.;,)\n]| and| or|$)/i, label: "must be located in" },
  { re: /\b(?:authori[sz]ed|eligible|legally (?:able|permitted)) to work in (?:the )?([A-Z][\w .&/-]{1,40}?)(?:[.;,)\n]| without| and| or|$)/i, label: "authorized to work in" },
  { re: /\b(US|U\.S\.|USA|United States|Canada|UK|LATAM|APAC)[- ]only\b/i, label: "only" },
  { re: /\bonly (?:open to|accepting|considering) (?:candidates|applicants)? ?(?:based |located |residing )?in (?:the )?([A-Z][\w .&/-]{1,40}?)(?:[.;,)\n]| and| or|$)/i, label: "only open to" },
  { re: /\b(?:remote|open) (?:within|in) (?:the )?(US|U\.S\.|USA|United States|Canada|North America|LATAM|APAC)\b/i, label: "remote within" },
];
const TZ_RULE =
  /\b(?:overlap|aligned?|work(?:ing)?|available|core hours)(?:[\w\s,-]{0,40}?)\b(EST|EDT|PST|PDT|CST|ET|PT|US (?:time ?zones?|hours|business hours)|Eastern|Pacific|Central (?:Time|Standard)|Americas? (?:time ?zones?|hours)|APAC (?:time ?zones?|hours)|SGT|HKT|AEST|JST|IST|UTC ?[-−–]\s?[4-9]|GMT ?[-−–]\s?[4-9]|UTC ?\+ ?(?:[5-9]|1[0-2])|GMT ?\+ ?(?:[5-9]|1[0-2]))\b/i;
const EU_OK = /\b(europe|european|eu|eea|emea|cet|cest|eet|gmt\b(?! ?[-−–+])|uk or eu|utc ?[+±] ?[0-3]\b)/i;

const clip = (s: string) => (s.length > 90 ? s.slice(0, 87) + "…" : s);

function scanDescription(text: string): { restricted: boolean; eu: boolean; reason: string | null } {
  for (const rule of DESC_RULES) {
    const m = text.match(rule.re);
    if (!m) continue;
    const where = (m[1] ?? m[0]).trim();
    if (EU_OK.test(where) && !NON_EU_REGION.test(where.replace(EU_OK, ""))) {
      return { restricted: false, eu: true, reason: `Description: "${clip(m[0].trim())}"` };
    }
    if (NON_EU_REGION.test(where) || rule.label === "only") {
      return { restricted: true, eu: false, reason: `Description: "${clip(m[0].trim())}"` };
    }
  }
  const tz = text.match(TZ_RULE);
  if (tz) return { restricted: true, eu: false, reason: `Timezone: "${clip(tz[0].trim())}"` };
  return { restricted: false, eu: false, reason: null };
}

export function classifyLocation(job: Pick<RawJob, "location_raw" | "ats_remote_flag" | "workplace_type" | "description_text">): {
  type: LocationType;
  reason: string;
} {
  // "Non-EU" must not read as EU.
  const loc = (job.location_raw ?? "").trim().replace(/\bnon[- ]?eu\b/gi, "non_eu_region");
  const desc = job.description_text ?? "";
  const parts = loc.split(/\s*[|;/]\s*|\s+or\s+/i).filter(Boolean);

  // An explicit Hybrid/Onsite workplace type beats a remote flag (Ashby sets isRemote on hybrid roles).
  if (job.workplace_type === "hybrid" || job.workplace_type === "onsite") {
    return { type: "onsite_hybrid", reason: `${job.workplace_type === "hybrid" ? "Hybrid" : "Onsite"}: ${clip(loc || "location not given")}` };
  }
  const remoteSignal =
    job.workplace_type === "remote" ||
    job.ats_remote_flag === true ||
    REMOTE_WORDS.test(loc) ||
    (WORLDWIDE_WORDS.test(loc) && !HYBRID_ONSITE.test(loc));
  if (!remoteSignal) {
    if (HYBRID_ONSITE.test(loc)) {
      return { type: "onsite_hybrid", reason: `Location: ${loc || job.workplace_type}` };
    }
    if (!loc) {
      // No location at all: let the description decide, else unknown.
      const d = scanDescription(desc);
      if (d.restricted) return { type: "remote_restricted", reason: d.reason! };
      if (REMOTE_WORDS.test(desc.slice(0, 2000)) && WORLDWIDE_WORDS.test(desc)) return { type: "remote_worldwide", reason: "Description mentions remote, worldwide" };
      return { type: "unknown", reason: "No location given" };
    }
    return { type: "onsite_hybrid", reason: `Location: ${clip(loc)}` };
  }

  // Remote somewhere. Judge each listed location; the best one for an EU base wins.
  const verdicts = (parts.length ? parts : [loc]).map((p): LocationType => {
    const stripped = p.replace(REMOTE_WORDS, "").replace(/[()\-–,]/g, " ").trim();
    if (HYBRID_ONSITE.test(p) && !REMOTE_WORDS.test(p)) return "onsite_hybrid";
    if (!stripped || WORLDWIDE_WORDS.test(p)) return "remote_worldwide";
    if (EU_WORDS.test(p) && !/\buk\b|united kingdom|london/i.test(p)) return "remote_eu";
    if (NON_EU_REGION.test(p)) return "remote_restricted";
    if (!REMOTE_WORDS.test(p) && parts.length > 1) return "onsite_hybrid"; // a city listed next to a remote option
    return "remote_restricted"; // "Remote - <some other country>"
  });
  const rank: LocationType[] = ["remote_worldwide", "remote_eu", "remote_restricted", "onsite_hybrid"];
  let best = rank.find((r) => verdicts.includes(r)) ?? "unknown";
  let reason = `Location: ${clip(loc || "Remote")}`;
  if (best === "remote_eu" && !/\b(europe|european|eu|eea|emea|malta)\b/i.test(loc)) {
    reason = `Remote in listed countries only, Malta not listed: ${clip(loc)}`;
  }

  // Location says open; the description may still lock it down (or narrow worldwide to Europe).
  if (best === "remote_worldwide" || best === "remote_eu") {
    const d = scanDescription(desc);
    if (d.restricted) {
      best = "remote_restricted";
      reason = d.reason!;
    } else if (d.eu && best === "remote_worldwide") {
      best = "remote_eu";
      reason = d.reason!;
    }
  }
  return { type: best, reason };
}

// ---------------------------------------------------------------- Function and seniority

const FUNCTION_RULES: [string, RegExp][] = [
  ["engineering", /\b(engineer|engineering|developer|devops|sre|architect|data scientist|machine learning|ml |security researcher|qa|blockchain dev|solidity|smart contract)\b/i],
  ["retention_vip", /\b(vip|retention|player value|crm|lifecycle|loyalty|high[- ]value|key account|player (?:experience|relations)|user manager|customer success)\b/i],
  ["bd_partnerships", /\b(business development|bd\b|partnerships?|partner manager|affiliates?|alliances|institutional sales|listings?|ecosystem (?:lead|manager)|integrations? manager)\b/i],
  ["growth", /\b(growth|user acquisition|acquisition|performance marketing|activation|monetization)\b/i],
  ["community", /\b(community|ambassador|discord|social media|devrel|developer relations)\b/i],
  ["gtm", /\b(go[- ]to[- ]market|gtm|market expansion|country manager|launch|regional (?:lead|manager|director)|general manager|expansion)\b/i],
  ["marketing", /\b(marketing|brand|content|copywriter|pr\b|communications|seo|creative)\b/i],
  ["product", /\b(product manager|product owner|product lead|head of product|product design|designer|ux|ui)\b/i],
  ["operations", /\b(operations|ops\b|compliance|legal|counsel|finance|accountant|risk|aml|kyc|hr\b|people|recruit|talent|support|treasury|audit|tax|payroll|office)\b/i],
];

export function classifyFunction(title: string, department?: string | null): string {
  if (/\b(talent acquisition|recruit(?:er|ing|ment)?|people partner)\b/i.test(title)) return "operations";
  for (const [fn, re] of FUNCTION_RULES) if (re.test(title)) return fn;
  for (const [fn, re] of FUNCTION_RULES) if (department && re.test(department)) return fn;
  return "other";
}

export function classifySeniority(title: string): string {
  const t = title.toLowerCase();
  if (/\b(co[- ]?founder|founder|founding (?:member|team|growth|bd))\b/.test(t)) return "founder";
  if (/\b(chief|ceo|coo|cmo|cgo|cro|cbo|cto|cfo|cpo)\b/.test(t)) return "c_level";
  if (/\b(vp|svp|evp|vice president)\b/.test(t)) return "vp";
  if (/\bdirector\b/.test(t)) return "director";
  if (/\bhead\b/.test(t)) return "head";
  if (/\b(assistant|junior|jr\.?|intern|internship|trainee|graduate|apprentice)\b/.test(t)) return "ic";
  if (/\bassociate\b/.test(t) && !/\b(manager|senior|sr\.?)\b/.test(t)) return "ic";
  if (/\b(lead|principal|staff)\b/.test(t)) return "lead";
  if (/\b(manager|mgr|general manager)\b/.test(t)) return "manager";
  if (/\b(senior|sr\.?)\b/.test(t)) return "senior";
  return "ic";
}

const FN_LABEL: Record<string, string> = {
  growth: "Growth", bd_partnerships: "BD / Partnerships", retention_vip: "Retention / VIP", community: "Community",
  gtm: "GTM", marketing: "Marketing", product: "Product", engineering: "Engineering", operations: "Operations",
};

export function buildTags(job: RawJob, fn: string): string[] {
  const tags: string[] = [];
  if (FN_LABEL[fn]) tags.push(FN_LABEL[fn]);
  if (job.department && job.department.length < 40 && !tags.includes(job.department)) tags.push(job.department);
  const et = job.employment_type?.replace(/([a-z])([A-Z])/g, "$1-$2");
  if (et && et.length < 30) tags.push(et);
  if (job.comp_text) tags.push(job.comp_text.length > 40 ? job.comp_text.slice(0, 40) + "…" : job.comp_text);
  return tags.slice(0, 5);
}
