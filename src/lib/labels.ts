export const STAGES = [
  ["saved", "Saved"],
  ["applied", "Applied"],
  ["replied", "Replied"],
  ["recruiter_screen", "Recruiter screen"],
  ["interview", "Interview"],
  ["final", "Final"],
  ["offer", "Offer"],
  ["rejected", "Rejected"],
  ["withdrawn", "Withdrawn"],
] as const;
export type Stage = (typeof STAGES)[number][0];

export const FUNCTIONS = [
  ["growth", "Growth"],
  ["bd_partnerships", "BD / Partnerships"],
  ["retention_vip", "User / VIP Retention"],
  ["community", "Community"],
  ["gtm", "Go-to-Market"],
  ["marketing", "Marketing"],
  ["product", "Product"],
  ["engineering", "Engineering"],
  ["operations", "Operations"],
  ["other", "Other"],
] as const;
export const TARGETABLE_FUNCTIONS = FUNCTIONS.slice(0, 5);

export const SECTORS = [
  ["exchange", "Crypto exchanges"],
  ["perp_dex", "Perp DEXs"],
  ["wallet", "Wallets"],
  ["crypto_gaming", "Crypto gaming"],
  ["igaming", "iGaming"],
  ["fintech", "Fintech"],
  ["trading_platform", "Trading platforms"],
  ["infra", "Infrastructure"],
  ["crypto_data", "Crypto data & media"],
  ["tech", "Tech / SaaS"],
  ["ai", "AI"],
  ["other", "Other"],
] as const;

export const SENIORITY = [
  ["ic", "Individual contributor"],
  ["senior", "Senior"],
  ["manager", "Manager"],
  ["lead", "Lead"],
  ["head", "Head of"],
  ["director", "Director"],
  ["vp", "VP"],
  ["c_level", "C-level"],
  ["founder", "Founder"],
] as const;
export type Seniority = (typeof SENIORITY)[number][0];
export const seniorityRank = (s: string | null | undefined) => SENIORITY.findIndex(([k]) => k === s);

export const LOCATION_TYPES = [
  ["remote_worldwide", "Remote worldwide"],
  ["remote_eu", "Remote EU"],
  ["remote_restricted", "Remote, restricted"],
  ["onsite_hybrid", "Hybrid / onsite"],
  ["unknown", "Unknown"],
] as const;

export function label(list: readonly (readonly [string, string])[], key: string | null | undefined) {
  return list.find(([k]) => k === key)?.[1] ?? key ?? "—";
}

export const CHANNELS = [
  ["direct", "Applied directly"],
  ["referral", "Referral"],
  ["intro", "Intro"],
  ["cold_email", "Cold email"],
  ["recruiter_inbound", "Recruiter reached out"],
  ["linkedin", "LinkedIn"],
  ["other", "Other"],
] as const;

export const STAGE_TONE: Record<string, "neutral" | "blue" | "amber" | "green" | "red" | "solid"> = {
  saved: "neutral",
  applied: "blue",
  replied: "blue",
  recruiter_screen: "amber",
  interview: "amber",
  final: "amber",
  offer: "green",
  rejected: "red",
  withdrawn: "neutral",
};

export const DRAFT_KINDS = [
  ["outreach", "Outreach"],
  ["follow_up", "Follow-up"],
  ["reply", "Reply"],
  ["intro_request", "Intro request"],
  ["thank_you", "Thank you"],
  ["other", "Other"],
] as const;
