export const FUNNEL = ["applied", "replied", "recruiter_screen", "interview", "final", "offer"] as const;

/** Stage reached by each application, from its current stage and its stage history. */
export function furthestStage(current: string, history: string[], replied: boolean): number {
  let max = -1;
  for (const s of [current, ...history]) max = Math.max(max, FUNNEL.indexOf(s as (typeof FUNNEL)[number]));
  if (replied) max = Math.max(max, 1);
  return max;
}

export type FunnelStats = {
  applied: number;
  replyRate: number | null;
  steps: { from: string; to: string; reached: number; of: number; rate: number | null }[];
};

export function funnelStats(apps: { id: string; stage: string; last_reply_at: string | null }[], events: { application_id: string; from_stage: string | null; to_stage: string | null }[]): FunnelStats {
  const history = new Map<string, string[]>();
  for (const e of events) {
    const h = history.get(e.application_id) ?? [];
    if (e.from_stage) h.push(e.from_stage);
    if (e.to_stage) h.push(e.to_stage);
    history.set(e.application_id, h);
  }
  const reached = FUNNEL.map(() => 0);
  for (const a of apps) {
    const f = furthestStage(a.stage, history.get(a.id) ?? [], !!a.last_reply_at);
    for (let i = 0; i <= f; i++) reached[i]++;
  }
  const rate = (n: number, d: number) => (d ? n / d : null);
  return {
    applied: reached[0],
    replyRate: rate(reached[1], reached[0]),
    steps: FUNNEL.slice(1).map((to, i) => ({ from: FUNNEL[i], to, reached: reached[i + 1], of: reached[i], rate: rate(reached[i + 1], reached[i]) })),
  };
}
