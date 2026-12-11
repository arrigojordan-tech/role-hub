// Second daily pass at 05:20 UTC: the same run as /api/cron/sources, which only fetches sources the 05:00 run didn't reach.
export { GET } from "../sources/route";
export const maxDuration = 300;
