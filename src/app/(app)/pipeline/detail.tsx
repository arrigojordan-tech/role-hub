"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Loader2, Mail, RefreshCw, Trash2, FileText } from "lucide-react";
import { Button, ButtonLink, Label, Pill, cx, inputCls } from "@/components/ui";
import { ContactPicker } from "@/components/contact-picker";
import { ResearchView, ScoreBadge } from "@/components/research-view";
import { CHANNELS, STAGES, STAGE_TONE, label } from "@/lib/labels";
import {
  addNote,
  createApplication,
  logContact,
  removeApplication,
  rerunResearch,
  updateApplication,
  type ActionState,
} from "@/lib/applications/actions";
import type { AppEvent, AppRow, ContactLite } from "@/lib/data/applications";
import { LocalDate } from "@/components/drawer";

type Detail = {
  app: AppRow;
  events: AppEvent[];
  matches: { contact_id: string; full_name: string; position: string | null; email: string | null; linkedin_url: string | null }[];
};

const pad = (n: number) => String(n).padStart(2, "0");
function toLocalInput(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Adds the browser's time-zone offset so the server can read datetime-local values. */
const withTz = (fn: (fd: FormData) => void) => (fd: FormData) => {
  fd.set("tz", String(new Date().getTimezoneOffset()));
  fn(fd);
};

function Fields({ app, contacts }: { app?: AppRow; contacts: ContactLite[] }) {
  const [stage, setStage] = useState(app?.stage ?? "saved");
  const [contactId, setContactId] = useState(app?.contact?.id ?? "");
  const [picking, setPicking] = useState(false);
  const [extra, setExtra] = useState<ContactLite[]>([]);
  const interviewRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  useEffect(() => {
    // Local time is only known in the browser.
    if (interviewRef.current && app?.interview_at) interviewRef.current.value = toLocalInput(app.interview_at);
  }, [app?.interview_at]);
  const all = [...contacts, ...extra.filter((x) => !contacts.some((c) => c.id === x.id))];

  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4">
      <label className="col-span-1"><Label>Company</Label><input name="company_name" defaultValue={app?.company_name} className={inputCls} required /></label>
      <label className="col-span-1"><Label>Role</Label><input name="role_title" defaultValue={app?.role_title} className={inputCls} required /></label>
      <label className="col-span-2"><Label>Posting URL</Label><input name="url" type="url" defaultValue={app?.url ?? ""} className={inputCls} placeholder="https://" /></label>
      <label>
        <Label>Stage</Label>
        <select name="stage" value={stage} onChange={(e) => setStage(e.target.value)} className={inputCls}>
          {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label>
        <Label>Channel</Label>
        <select name="channel" defaultValue={app?.channel ?? ""} className={inputCls}>
          <option value="">—</option>
          {CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      {stage === "rejected" && (
        <label className="col-span-2"><Label>Rejection reason</Label><input name="rejection_reason" defaultValue={app?.rejection_reason ?? ""} className={inputCls} placeholder="What they said, or your read" /></label>
      )}
      {stage !== "rejected" && <input type="hidden" name="rejection_reason" value={app?.rejection_reason ?? ""} />}
      <div className="col-span-2">
        <Label>Contact</Label>
        {picking ? (
          <div className="rounded-lg bg-subtle/60 p-3">
            <ContactPicker
              contacts={all}
              company={app?.company_name ?? ""}
              onCancel={() => setPicking(false)}
              onPick={(id) => {
                if (!all.some((c) => c.id === id)) {
                  setExtra([...extra, { id, full_name: "New contact", email: null, position: null, company: null, linkedin_url: null }]);
                  router.refresh();
                }
                setContactId(id);
                setPicking(false);
              }}
            />
          </div>
        ) : (
          <div className="flex gap-2">
            <select name="contact_id" value={contactId} onChange={(e) => setContactId(e.target.value)} className={inputCls}>
              <option value="">None</option>
              {all.map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.company ? ` · ${c.company}` : ""}</option>)}
            </select>
            <Button type="button" variant="secondary" onClick={() => setPicking(true)}>Find or add</Button>
          </div>
        )}
        {picking && <input type="hidden" name="contact_id" value={contactId} />}
      </div>
      <label className="col-span-2"><Label>Comp</Label><input name="comp_text" defaultValue={app?.comp_text ?? ""} className={inputCls} placeholder="e.g. €120–140k + tokens" /></label>
      <label><Label>Next step</Label><input name="next_step" defaultValue={app?.next_step ?? ""} className={inputCls} placeholder="e.g. Send case study" /></label>
      <label><Label>Next step date</Label><input name="next_step_at" type="date" defaultValue={app?.next_step_at ?? ""} className={inputCls} /></label>
      <label className="col-span-2"><Label hint="shows on Home">Interview</Label><input ref={interviewRef} name="interview_at" type="datetime-local" className={inputCls} /></label>
      <label className="col-span-2"><Label>Notes</Label><textarea name="notes" defaultValue={app?.notes ?? ""} rows={4} className={inputCls} /></label>
    </div>
  );
}

export function NewApplicationForm({ contacts, closeHref, openHref }: { contacts: ContactLite[]; closeHref: string; openHref: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<ActionState, FormData>(createApplication, {});
  useEffect(() => {
    if (state.ok && state.id) router.push(openHref.replace("__ID__", state.id), { scroll: false });
  }, [state, router, openHref]);
  return (
    <form action={withTz(action)}>
      <Fields contacts={contacts} />
      <div className="mt-6 flex items-center justify-end gap-2">
        {state.error && <span className="mr-auto text-[13px] text-rose-700">{state.error}</span>}
        <ButtonLink href={closeHref} variant="secondary" scroll={false}>Cancel</ButtonLink>
        <Button disabled={pending}>{pending ? "Adding…" : "Add"}</Button>
      </div>
    </form>
  );
}

function eventText(e: AppEvent) {
  switch (e.kind) {
    case "created":
      return `Added as ${label(STAGES, e.to_stage)}`;
    case "stage_change":
      return `${label(STAGES, e.from_stage)} → ${label(STAGES, e.to_stage)}`;
    case "note":
      return e.body ?? "";
    case "research":
      return e.body ?? "Research updated";
    case "follow_up":
      return e.body ?? "Followed up";
    case "email_sent":
      return e.body ?? "Email sent";
    case "email_received":
      return e.body ?? "Reply received";
    default:
      return e.body ?? e.kind;
  }
}

function ContactCard({ title, c }: { title: string; c: { full_name: string; position: string | null; email: string | null; linkedin_url: string | null } }) {
  return (
    <div className="text-[13px]">
      <p className="text-xs text-muted">{title}</p>
      <p className="font-medium">{c.full_name}{c.position && <span className="font-normal text-muted">, {c.position}</span>}</p>
      <p className="flex gap-3 text-muted">
        {c.email && <a href={`mailto:${c.email}`} className="hover:text-fg">{c.email}</a>}
        {c.linkedin_url && <a href={c.linkedin_url} target="_blank" rel="noreferrer" className="hover:text-fg">LinkedIn</a>}
      </p>
    </div>
  );
}

export function ApplicationDetail({ detail, contacts, closeHref }: { detail: Detail; contacts: ContactLite[]; closeHref: string }) {
  const { app, events, matches } = detail;
  const router = useRouter();
  const [state, action, saving] = useActionState<ActionState, FormData>(updateApplication.bind(null, app.id), {});
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [researching, startResearch] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showResearch, setShowResearch] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const run = (fn: () => Promise<unknown>, after?: () => void) =>
    start(async () => {
      setError(null);
      try {
        await fn();
        after?.();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <div className="space-y-8">
      <section className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">{app.role_title}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <Pill tone={STAGE_TONE[app.stage]}>{label(STAGES, app.stage)}</Pill>
            {app.applied_at && <span>Applied <LocalDate iso={app.applied_at} /></span>}
            {app.url && (
              <a href={app.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-fg">Posting <ArrowUpRight size={12} /></a>
            )}
          </div>
        </div>
        <ScoreBadge score={app.score} tier={app.tier} />
      </section>

      {(app.contact || app.intro_contact || matches.length > 0) && (
        <section className="grid grid-cols-2 gap-4 rounded-lg bg-subtle/60 p-4">
          {app.contact && <ContactCard title="Contact" c={app.contact} />}
          {app.intro_contact && <ContactCard title="Intro via" c={app.intro_contact} />}
          {matches
            .filter((m) => m.contact_id !== app.contact?.id && m.contact_id !== app.intro_contact?.id)
            .slice(0, 4)
            .map((m) => <ContactCard key={m.contact_id} title={`You know at ${app.company_name}`} c={m} />)}
        </section>
      )}

      <section className="flex flex-wrap gap-2">
        <ButtonLink variant="secondary" href={`/send?application=${app.id}`}><Mail size={14} /> Email</ButtonLink>
        <ButtonLink variant="secondary" href={`/tailor?application=${app.id}`}><FileText size={14} /> Tailor</ButtonLink>
        <Button
          variant="secondary"
          disabled={researching}
          onClick={() =>
            startResearch(async () => {
              setError(null);
              const r = await rerunResearch(app.id);
              if (r.error) setError(r.error);
              else setShowResearch(true);
            })
          }
        >
          {researching ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {researching ? "Researching…" : app.research ? "Re-run research" : "Research"}
        </Button>
        {app.research && (
          <Button variant="ghost" onClick={() => setShowResearch(!showResearch)}>{showResearch ? "Hide research" : "Show research"}</Button>
        )}
      </section>
      {error && <p className="-mt-5 text-[13px] text-rose-700 dark:text-rose-400">{error}</p>}
      {showResearch && app.research && (
        <section className="rounded-lg border border-border p-4">
          <ResearchView r={app.research} compact />
        </section>
      )}

      <form action={withTz(action)}>
        <Fields app={app} contacts={contacts} />
        <div className="mt-4 flex items-center justify-end gap-3">
          {state.error && <span className="mr-auto text-[13px] text-rose-700">{state.error}</span>}
          {state.ok && !saving && <span className="mr-auto text-[13px] text-muted">Saved</span>}
          <Button disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </div>
      </form>

      <section>
        <h3 className="mb-3 font-serif text-xl">Timeline</h3>
        <div className="mb-4 flex gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" className={inputCls}
            onKeyDown={(e) => {
              if (e.key === "Enter" && note.trim()) {
                e.preventDefault();
                run(() => addNote(app.id, note), () => setNote(""));
              }
            }}
          />
          <Button type="button" variant="secondary" disabled={pending || !note.trim()} onClick={() => run(() => addNote(app.id, note), () => setNote(""))}>Add</Button>
          <Button type="button" variant="ghost" disabled={pending} title="Record a call or message made outside Role Hub; restarts the 7-day follow-up clock"
            onClick={() => run(() => logContact(app.id, note), () => setNote(""))}>Log contact</Button>
        </div>
        <ol className="space-y-3 border-l border-border pl-4">
          {events.map((e) => (
            <li key={e.id} className="relative text-[13px]">
              <span className={cx("absolute top-1.5 -left-[20.5px] size-2 rounded-full border border-bg", e.kind === "stage_change" || e.kind === "created" ? "bg-fg" : "bg-border-strong")} />
              <p className={cx(e.kind === "note" ? "whitespace-pre-wrap" : "", e.kind === "stage_change" && "font-medium")}>{eventText(e)}</p>
              <p className="text-xs text-faint"><LocalDate iso={e.occurred_at} withTime /></p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-border pt-5">
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="text-muted">Delete this application and its timeline?{app.job_id ? " The role goes back to Discover." : ""}</span>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Keep</Button>
            <Button disabled={pending} onClick={() => run(() => removeApplication(app.id), () => router.push(closeHref, { scroll: false }))}>Delete</Button>
          </div>
        ) : (
          <Button variant="ghost" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete application</Button>
        )}
      </section>
    </div>
  );
}
