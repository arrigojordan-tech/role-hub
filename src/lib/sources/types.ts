export type AtsType = "greenhouse" | "lever" | "ashby";

/** A role as fetched from a source, before classification. */
export type RawJob = {
  source: AtsType | "rss";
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
};
