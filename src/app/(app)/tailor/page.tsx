import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Container, Empty, PageHeader, Pill, cx } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { STAGES, STAGE_TONE, label } from "@/lib/labels";
import { type BulletEdit } from "@/lib/tailor/prompt";
import { profileHash } from "@/lib/tailor/hash";
import { PROFILE_COLS } from "@/lib/tailor/run";
import type { Profile } from "@/lib/scoring/prompt";
import { GenerateButton, TailorEditor } from "./ui";

export const metadata = { title: "Tailor" };
export const maxDuration = 300;

export default async function Page({ searchParams }: { searchParams: Promise<{ application?: string; v?: string }> }) {
  await requireOwner();
  const { application, v } = await searchParams;
  const supabase = await createClient();
  const [{ data: apps }, { data: profile }] = await Promise.all([
    supabase.from("applications").select("id, company_name, role_title, stage, job_id, research").not("stage", "in", "(rejected,withdrawn)").order("updated_at", { ascending: false }).limit(200),
    supabase.from("profile").select(PROFILE_COLS).eq("id", 1).single(),
  ]);
  const list = apps ?? [];
  const current = list.find((a) => a.id === application) ?? null;
  const versions = current
    ? ((await supabase.from("tailored_resumes").select("id, summary, bullet_edits, cover_note, model, created_at, updated_at, base_hash").eq("application_id", current.id).order("created_at", { ascending: false }).limit(10)).data ?? [])
    : [];
  const t = versions.find((x) => x.id === v) ?? versions[0] ?? null;
  const p = profile as (Profile & { links: Record<string, string> }) | null;

  return (
    <Container wide>
      <PageHeader title="Tailor" description="A tailored summary, targeted bullet edits and a cover note for one role. Edits, not a rewrite." />
      <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside>
          <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">Roles</p>
          {list.length === 0 ? (
            <p className="text-[13px] text-faint">Save a role to To apply first.</p>
          ) : (
            <ul className="space-y-1">
              {list.map((a) => (
                <li key={a.id}>
                  <Link href={`/tailor?application=${a.id}`} className={cx("block rounded-lg px-3 py-2 hover:bg-subtle", a.id === current?.id && "bg-subtle")}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium">{a.company_name}</span>
                      <Pill tone={STAGE_TONE[a.stage]} className="shrink-0">{label(STAGES, a.stage)}</Pill>
                    </span>
                    <span className="block truncate text-xs text-muted">{a.role_title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <div>
          {!current ? (
            <Empty title="Pick a role">Choose a role on the left. Claude suggests a summary, up to 8 bullet edits and a cover note; you keep what you like and export a PDF.</Empty>
          ) : !p ? (
            <Empty title="Profile missing">Add your profile in Settings first.</Empty>
          ) : !t ? (
            <Card className="p-8 text-center">
              <p className="font-serif text-2xl">{current.role_title}</p>
              <p className="mt-1 text-[14px] text-muted">{current.company_name}</p>
              <div className="mt-5 flex justify-center"><GenerateButton applicationId={current.id} hasSource={!!current.job_id || !!current.research} /></div>
            </Card>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-3xl leading-tight">{current.role_title}</h2>
                  <p className="text-[14px] text-muted">
                    {current.company_name} · made <RelativeTime iso={t.created_at} />
                    {t.base_hash && t.base_hash !== profileHash(p) && <span className="text-amber-700 dark:text-amber-400"> · your profile changed since; generate again to use it</span>}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {versions.length > 1 && (
                    <span className="text-xs text-muted">
                      Version{" "}
                      {versions.map((x, i) => (
                        <Link key={x.id} href={`/tailor?application=${current.id}&v=${x.id}`} className={cx("ml-1", x.id === t.id ? "font-medium text-fg" : "hover:text-fg")}>{versions.length - i}</Link>
                      ))}
                    </span>
                  )}
                  <GenerateButton applicationId={current.id} hasSource again />
                </div>
              </div>
              <TailorEditor key={t.id} id={t.id} profile={p} summary={t.summary} coverNote={t.cover_note ?? ""} edits={t.bullet_edits as BulletEdit[]} />
            </>
          )}
        </div>
      </div>
    </Container>
  );
}
