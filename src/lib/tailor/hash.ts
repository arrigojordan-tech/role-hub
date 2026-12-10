import { createHash } from "node:crypto";
import type { Profile } from "@/lib/scoring/prompt";

/** Changes when the parts of the profile that tailoring uses change. */
export const profileHash = (p: Profile) => createHash("sha256").update(JSON.stringify([p.summary, p.experience, p.skills, p.education])).digest("hex").slice(0, 16);
