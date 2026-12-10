import Link from "next/link";
import { Search } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Container, Empty, PageHeader, Pill, inputCls } from "@/components/ui";
import { Tabs } from "@/components/tabs";
import { ClickableRow, Drawer, LocalDate } from "@/components/drawer";
import { TIER_TONE } from "@/components/research-view";
import { STAGES, STAGE_TONE, label } from "@/lib/labels";
import { CONTACTS_PAGE, getContact, getContacts, getHunterInfo, getJobMatches, type ContactsFilter } from "@/lib/data/contacts";
import { hunterEnabled } from "@/lib/hunter";
import { AddContactButton, ContactEditor, HunterPanel, ImportButton, IntroActions, SaveJobButton } from "./ui";

export const metadata = { title: "Contacts" };

type Params = { q?: string; filter?: string; page?: string; open?: string; add?: string };

/** Best guess at each pipeline company's email domain, for Hunter. */
async function domainGuesses() {
  const supabase = await createClient();
  const [apps, companies, contacts] = await Promise.all([
    supabase.from("applications").select("company_name, company_norm").not("stage", "in", "(rejected,withdrawn)").limit(200),
    supabase.from("target_companies").select("name_norm, website"),
    supabase.from("contacts").select("company_norm, email").not("email", "is", null).limit(3000),
  ]);
  const site = new Map((companies.data ?? []).filter((c) => c.website).map((c) => [c.name_norm, c.website as string]));
  const emailDomain = new Map<string, string>();
  for (const c of contacts.data ?? []) {
    const d = c.email?.split("@")[1];
    if (c.company_norm && d && !/gmail|outlook|hotmail|yahoo|icloud|proton/.test(d)) emailDomain.set(c.company_norm, d);
  }
  const seen = new Set<string>();
  return (apps.data ?? [])
    .filter((a) => a.company_norm && !seen.has(a.company_norm) && seen.add(a.company_norm))
    .map((a) => {
      const fromSite = site.get(a.company_norm!)?.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
      return { company: a.company_name, domain: emailDomain.get(a.company_norm!) ?? fromSite ?? `${a.company_norm!.replace(/\s+/g, "")}.com` };
    });
}

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  await requireOwner();
  const params = await searchParams;
  const filter: ContactsFilter = params.filter === "pipeline" || params.filter === "email" ? params.filter : "all";
  const page = Math.max(1, Number(params.page) || 1);
  const hunter = hunterEnabled();
  const [d, jobs, open, hunterInfo, guesses] = await Promise.all([
    getContacts({ q: params.q, filter, page }),
    getJobMatches(8),
    params.open ? getContact(params.open) : Promise.resolve(null),
    hunter ? getHunterInfo() : Promise.resolve(null),
    hunter ? domainGuesses() : Promise.resolve([]),
  ]);
  const qs = (p: Partial<Params>) => {
    const sp = new URLSearchParams(Object.entries({ q: params.q, filter: filter === "all" ? undefined : filter, page: page > 1 ? String(page) : undefined, ...p }).filter(([, v]) => v) as [string, string][]);
    return sp.size ? `/contacts?${sp}` : "/contacts";
  };
  const pages = Math.max(1, Math.ceil(d.total / CONTACTS_PAGE));

  return (
    <Container wide>
      <PageHeader
        title="Contacts"
        description="Your network, matched to the companies you're pursuing."
        actions={<><ImportButton /><AddContactButton href={qs({ add: "1" })} /></>}
      />

      {(d.knowAt.length > 0 || jobs.length > 0) && (
        <div className="mb-10 grid gap-5 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="font-serif text-2xl">You know someone at</h2>
            <p className="mb-3 text-[13px] text-muted">Companies in your pipeline where you have a connection.</p>
            {d.knowAt.length === 0 ? (
              <p className="text-[13px] text-faint">None yet. Import your LinkedIn connections to find them.</p>
            ) : (
              <ul className="divide-y divide-border">
                {d.knowAt.slice(0, 8).map((g) => (
                  <li key={g.application_id} className="py-3">
                    <div className="flex items-center justify-between gap-3">
                      <Link href={`/pipeline?open=${g.application_id}`} className="min-w-0 truncate text-[13.5px] hover:underline">
                        <span className="font-medium">{g.company_name}</span> <span className="text-muted">· {g.role_title}</span>
                      </Link>
                      <Pill tone={STAGE_TONE[g.stage]}>{label(STAGES, g.stage)}</Pill>
                    </div>
                    <IntroActions applicationId={g.application_id} saved={g.stage === "saved"} people={g.people} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <h2 className="font-serif text-2xl">Open roles where you know someone</h2>
            <p className="mb-3 text-[13px] text-muted">Strong and Possible fits in Discover, not yet in your hub.</p>
            {jobs.length === 0 ? (
              <p className="text-[13px] text-faint">None right now.</p>
            ) : (
              <ul className="divide-y divide-border">
                {jobs.map((j) => (
                  <li key={j.job_id} className="flex items-center gap-3 py-3">
                    <Pill tone={TIER_TONE[j.tier]} className="shrink-0 tabular-nums">{j.score}</Pill>
                    <div className="min-w-0 flex-1">
                      <a href={j.url} target="_blank" rel="noreferrer" className="block truncate text-[13.5px] font-medium hover:underline">{j.title}</a>
                      <p className="truncate text-xs text-muted">{j.company_name} · you know {j.names.join(", ")}{j.contacts > j.names.length ? ` +${j.contacts - j.names.length}` : ""}</p>
                    </div>
                    <SaveJobButton jobId={j.job_id} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {hunter && hunterInfo && <HunterPanel credits={hunterInfo.credits} checkedAt={hunterInfo.checkedAt} guesses={guesses} />}

      <div className="flex items-end justify-between gap-6">
        <div className="min-w-0 flex-1">
          <Tabs
            active={filter}
            items={[
              { key: "all", label: "All", href: qs({ filter: undefined, page: undefined }), count: d.counts.all },
              { key: "pipeline", label: "At pipeline companies", href: qs({ filter: "pipeline", page: undefined }), count: d.counts.pipeline },
              { key: "email", label: "With email", href: qs({ filter: "email", page: undefined }), count: d.counts.email },
            ]}
          />
        </div>
        <form action="/contacts" className="relative mb-2 w-64 shrink-0">
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input name="q" defaultValue={params.q} placeholder="Search name, company, title" className={`${inputCls} h-9 pl-8`} />
        </form>
      </div>

      <div className="mt-5">
        {d.rows.length === 0 ? (
          <Empty title={d.counts.all ? "No matches" : "No contacts yet"}>
            {d.counts.all ? "Try another search or filter." : "Import your LinkedIn connections (Settings → Data privacy → Get a copy of your data → Connections) or add people by hand."}
          </Empty>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-border text-xs text-muted">
                  {["Name", "Position", "Company", "Email", "Connected", "Source"].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.rows.map((c) => (
                  <ClickableRow key={c.id} href={qs({ open: c.id })} active={c.id === params.open}>
                    <td className="px-4 py-2.5 font-medium whitespace-nowrap">{c.full_name}</td>
                    <td className="max-w-[260px] truncate px-4 py-2.5 text-muted" title={c.position ?? undefined}>{c.position ?? "—"}</td>
                    <td className="max-w-[200px] truncate px-4 py-2.5">{c.company ?? "—"}</td>
                    <td className="px-4 py-2.5 text-muted">{c.email ?? "—"}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-muted">{c.connected_on ? <LocalDate iso={c.connected_on} dateOnly /> : "—"}</td>
                    <td className="px-4 py-2.5 text-muted">{c.source === "linkedin_csv" ? "LinkedIn" : c.source === "hunter" ? `Hunter${c.hunter_confidence ? ` ${c.hunter_confidence}%` : ""}` : c.source === "manual" ? "Added" : c.source}</td>
                  </ClickableRow>
                ))}
              </tbody>
            </table>
          </Card>
        )}
        {pages > 1 && (
          <div className="mt-4 flex items-center justify-between text-[13px] text-muted">
            <span>Page {page} of {pages} · {d.total.toLocaleString()} contacts</span>
            <span className="flex gap-3">
              {page > 1 && <Link href={qs({ page: String(page - 1) })} className="hover:text-fg">Previous</Link>}
              {page < pages && <Link href={qs({ page: String(page + 1) })} className="hover:text-fg">Next</Link>}
            </span>
          </div>
        )}
      </div>

      {params.open && (
        <Drawer closeHref={qs({ open: undefined })} title={open?.full_name ?? "Not found"}>
          {open ? <ContactEditor key={open.id} contact={open} closeHref={qs({ open: undefined })} /> : <p className="text-sm text-muted">This contact no longer exists.</p>}
        </Drawer>
      )}
      {params.add && (
        <Drawer closeHref={qs({ add: undefined })} title="New contact">
          <ContactEditor closeHref={qs({ add: undefined })} openHref={qs({ add: undefined, open: "__ID__" })} />
        </Drawer>
      )}
    </Container>
  );
}
