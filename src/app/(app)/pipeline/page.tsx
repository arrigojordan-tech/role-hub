import { Plus, Search } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { ButtonLink, Card, Container, Empty, PageHeader, Pill, inputCls } from "@/components/ui";
import { Tabs } from "@/components/tabs";
import { TIER_TONE } from "@/components/research-view";
import { CHANNELS, STAGES, STAGE_TONE, label } from "@/lib/labels";
import { getApplication, getContactsLite, getPipeline, type FunnelStats } from "@/lib/data/applications";
import { ClickableRow, Drawer, LocalDate } from "@/components/drawer";
import { ApplicationDetail, NewApplicationForm } from "./detail";

export const metadata = { title: "Pipeline" };
export const maxDuration = 300;

type Params = { stage?: string; q?: string; open?: string; new?: string };

const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

function Stats({ s }: { s: FunnelStats }) {
  return (
    <Card className="mb-6 flex divide-x divide-border overflow-x-auto">
      <div className="min-w-[120px] px-5 py-4">
        <p className="text-xs text-muted">Applied</p>
        <p className="mt-1 font-serif text-3xl tabular-nums">{s.applied}</p>
      </div>
      <div className="min-w-[120px] px-5 py-4">
        <p className="text-xs text-muted">Reply rate</p>
        <p className="mt-1 font-serif text-3xl tabular-nums">{pct(s.replyRate)}</p>
      </div>
      {s.steps.slice(1).map((st) => (
        <div key={st.to} className="min-w-[130px] px-5 py-4" title={`${st.reached} of ${st.of} reached ${label(STAGES, st.to)}`}>
          <p className="truncate text-xs text-muted">
            {label(STAGES, st.from)} → {label(STAGES, st.to)}
          </p>
          <p className="mt-1 font-serif text-3xl tabular-nums">{pct(st.rate)}</p>
          <p className="text-[11px] text-faint tabular-nums">{st.reached} of {st.of}</p>
        </div>
      ))}
    </Card>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  await requireOwner();
  const params = await searchParams;
  const stage = params.stage && STAGES.some(([k]) => k === params.stage) ? params.stage : "all";
  const [d, detail, contacts] = await Promise.all([
    getPipeline({ stage, q: params.q }),
    params.open ? getApplication(params.open) : Promise.resolve(null),
    params.open || params.new ? getContactsLite() : Promise.resolve([]),
  ]);

  const qs = (patch: Partial<Params>) => {
    const sp = new URLSearchParams(
      Object.entries({ stage: stage === "all" ? undefined : stage, q: params.q, ...patch }).filter(([, v]) => v) as [string, string][],
    );
    const s = sp.toString();
    return s ? `/pipeline?${s}` : "/pipeline";
  };
  const closeHref = qs({});

  return (
    <Container wide>
      <PageHeader
        title="Pipeline"
        description="Every application, from saved to offer."
        actions={<ButtonLink href={qs({ new: "1" })} scroll={false}><Plus size={14} /> New</ButtonLink>}
      />
      <Stats s={d.stats} />

      <div className="flex items-end justify-between gap-6">
        <div className="min-w-0 flex-1">
          <Tabs
            active={stage}
            items={[
              { key: "all", label: "All", href: qs({ stage: undefined }), count: d.counts.all ?? 0 },
              ...STAGES.map(([k, l]) => ({ key: k, label: l, href: qs({ stage: k }), count: d.counts[k] ?? 0 })),
            ]}
          />
        </div>
        <form action="/pipeline" className="relative mb-2 w-60 shrink-0">
          {stage !== "all" && <input type="hidden" name="stage" value={stage} />}
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input name="q" defaultValue={params.q} placeholder="Search company, role, notes" className={`${inputCls} h-9 pl-8`} />
        </form>
      </div>

      <div className="mt-5">
        {d.rows.length === 0 ? (
          <Empty title={params.q ? "No matches" : "Nothing here yet"}>
            {params.q ? "Try another search." : "Roles you save from Discover or Check a role, or add with + New, appear here."}
          </Empty>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-border text-xs text-muted">
                  {["Company", "Role", "Contact", "Stage", "Channel", "Last contact", "Next step", "Comp", "Score"].map((h) => (
                    <th key={h} className="px-4 py-2.5 font-medium whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.rows.map((a) => (
                  <ClickableRow key={a.id} href={qs({ open: a.id })} active={a.id === params.open}>
                    <td className="px-4 py-3 font-medium whitespace-nowrap">{a.company_name}</td>
                    <td className="max-w-[260px] truncate px-4 py-3" title={a.role_title}>{a.role_title}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">{a.contact?.full_name ?? (a.intro_contact ? `Intro: ${a.intro_contact.full_name}` : "—")}</td>
                    <td className="px-4 py-3"><Pill tone={STAGE_TONE[a.stage]}>{label(STAGES, a.stage)}</Pill></td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">{a.channel ? label(CHANNELS, a.channel) : "—"}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">{a.last_contact_at ? <LocalDate iso={a.last_contact_at} /> : "—"}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted" title={a.next_step ?? undefined}>{a.next_step_at ? <LocalDate iso={a.next_step_at} dateOnly /> : a.next_step ? "Set" : "—"}</td>
                    <td className="max-w-[140px] truncate px-4 py-3 text-muted" title={a.comp_text ?? undefined}>{a.comp_text ?? "—"}</td>
                    <td className="px-4 py-3">{a.score !== null && a.tier ? <Pill tone={TIER_TONE[a.tier]} className="tabular-nums">{a.score}</Pill> : <span className="text-faint">—</span>}</td>
                  </ClickableRow>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      {params.new && (
        <Drawer closeHref={closeHref} title="New application">
          <NewApplicationForm contacts={contacts} closeHref={closeHref} openHref={qs({ open: "__ID__" })} />
        </Drawer>
      )}
      {params.open && (
        <Drawer closeHref={closeHref} title={detail ? detail.app.company_name : "Not found"}>
          {detail ? (
            <ApplicationDetail key={detail.app.id} detail={detail} contacts={contacts} closeHref={closeHref} />
          ) : (
            <p className="text-sm text-muted">This application no longer exists.</p>
          )}
        </Drawer>
      )}
    </Container>
  );
}
