import type { Salary } from "./salary";

export type AtsType = "greenhouse" | "lever" | "ashby" | "smartrecruiters";
/** JSON job-board APIs, stored in feeds.kind. */
export type BoardKind = "remotive" | "remoteok" | "himalayas" | "jobicy" | "workingnomads";

/** A role as fetched from a source, before classification. */
export type RawJob = {
  source: AtsType | "rss" | "board" | "email_alert";
  source_job_id: string;
  company_name: string;
  title: string;
  url: string | null;
  location_raw: string | null;
  /** Explicit remote signal from the ATS (isRemote / workplaceType), when there is one. */
  ats_remote_flag: boolean | null;
  /** "remote" | "hybrid" | "onsite" when the ATS states it. */
  workplace_type: "remote" | "hybrid" | "onsite" | null;
  department: string | null;
  employment_type: string | null;
  comp_text: string | null;
  description_text: string | null;
  posted_at: string | null;
  /** Structured pay from the source, when it gives one; otherwise parsed from comp_text or the description. */
  salary?: Salary | null;
};

export type LocationType = "remote_worldwide" | "remote_eu" | "remote_restricted" | "onsite_hybrid" | "unknown";

/** A role ready to upsert. */
export type Job = RawJob & {
  company_id: string | null;
  feed_id: string | null;
  location_type: LocationType;
  location_reason: string;
  function: string;
  seniority: string;
  company_type: string | null;
  tags: string[];
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  salary_min_eur: number | null;
  salary_max_eur: number | null;
};
