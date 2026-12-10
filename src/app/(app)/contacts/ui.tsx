"use client";
import { useActionState, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, Mail, Plus, Search, Upload } from "lucide-react";
import { Button, ButtonLink, Card, Label, Pill, inputCls } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { createContact, setIntroContact } from "@/lib/applications/actions";
import { addToApply } from "@/app/(app)/discover/actions";
import {
  checkHunterCredits,
  deleteContact,
  hunterSearch,
  importLinkedIn,
  saveHunterContact,
  updateContact,
  type EditState,
  type HunterState,
  type ImportState,
} from "@/lib/contacts/actions";
import type { ContactRow } from "@/lib/data/contacts";

export function ImportButton() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importLinkedIn, {});
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <span className="relative">
      <form ref={formRef} action={action}>
        <label className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 text-[13px] font-medium hover:border-border-strong ${pending ? "pointer-events-none opacity-50" : ""}`}>
          {pending ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {pending ? "Importing…" : "Import LinkedIn CSV"}
          <input type="file" name="file" accept=".csv,text/csv" className="sr-only" onChange={() => formRef.current?.requestSubmit()} />
        </label>
      </form>
      {(state.error || state.result) && (
        <span className={`absolute top-full right-0 z-10 mt-1.5 w-max max-w-xs text-right text-xs ${state.error ? "text-rose-700" : "text-muted"}`}>
          {state.error ??
            `${state.result!.added} added · ${state.result!.updated} updated · ${state.result!.unchanged} unchanged${state.result!.withEmail ? ` · ${state.result!.withEmail} with email` : ""}`}
        </span>
      )}
    </span>
  );
}

export function AddContactButton({ href }: { href: string }) {
  return <ButtonLink href={href} scroll={false}><Plus size={14} /> Add contact</ButtonLink>;
}

export function IntroActions({ applicationId, saved, people }: { applicationId: string; saved: boolean; people: { contact_id: string; full_name: string; position: string | null; email: string | null }[] }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState<string | null>(null);
  return (
    <ul className="mt-1.5 space-y-1">
      {people.slice(0, 4).map((p) => (
        <li key={p.contact_id} className="flex items-center justify-between gap-3 text-[13px]">
          <span className="min-w-0 truncate">
            {p.full_name}
            {p.position && <span className="text-muted">, {p.position}</span>}
          </span>
          <span className="flex shrink-0 gap-3 text-xs">
            {saved &&
              (done === p.contact_id ? (
                <span className="text-emerald-700 dark:text-emerald-400">Intro contact set</span>
              ) : (
                <button type="button" disabled={pending} className="text-muted hover:text-fg" onClick={() => start(async () => { await setIntroContact(applicationId, p.contact_id); setDone(p.contact_id); })}>
                  Use for intro
                </button>
              ))}
            {p.email && (
              <Link href={`/send?${new URLSearchParams({ application: applicationId, kind: "intro_request", to: p.email })}`} className="inline-flex items-center gap-1 text-muted hover:text-fg">
                <Mail size={12} /> Ask for an intro
              </Link>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SaveJobButton({ jobId }: { jobId: string }) {
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  if (saved) return <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><Check size={13} /> In To apply</span>;
  return (
    <Button variant="secondary" className="h-8 px-2.5 text-xs" disabled={pending} onClick={() => start(async () => { await addToApply(jobId); setSaved(true); })}>
      <Plus size={13} /> To apply
    </Button>
  );
}

export function HunterPanel({ credits, checkedAt, guesses }: { credits: number | null; checkedAt: string | null; guesses: { company: string; domain: string }[] }) {
  const [state, action, pending] = useActionState<HunterState, FormData>(hunterSearch, {});
  const [domain, setDomain] = useState("");
  const [company, setCompany] = useState("");
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [checking, startCheck] = useTransition();
  const [count, setCount] = useState<number | null>(credits);
  const shown = state.credits !== undefined ? state.credits : count;
  return (
    <Card className="mb-10 p-5">
      <div className="flex items-start justify-between gap-6">
        <div>
          <h2 className="font-serif text-2xl">Find emails with Hunter</h2>
          <p className="text-[13px] text-muted">On demand only. Each new domain uses one search credit; repeats within 30 days are free.</p>
        </div>
        <div className="text-right">
          <p className="font-serif text-3xl tabular-nums">{shown ?? "—"}</p>
          <p className="text-xs text-muted">
            credits left{checkedAt && <> · <RelativeTime iso={checkedAt} /></>}{" "}
            <button type="button" className="underline-offset-2 hover:text-fg hover:underline" disabled={checking} onClick={() => startCheck(async () => setCount(await checkHunterCredits()))}>
              {checking ? "checking…" : "check"}
            </button>
          </p>
        </div>
      </div>
      <form action={action} className="mt-4 flex flex-wrap gap-2">
        {guesses.length > 0 && (
          <select
            className={`${inputCls} w-56`}
            value={company}
            onChange={(e) => {
              setCompany(e.target.value);
              const g = guesses.find((x) => x.company === e.target.value);
              if (g) setDomain(g.domain);
            }}
          >
            <option value="">Pipeline company…</option>
            {guesses.map((g) => <option key={g.company} value={g.company}>{g.company}</option>)}
          </select>
        )}
        <input type="hidden" name="company" value={company} />
        <input name="domain" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="company.com" className={`${inputCls} w-56`} required />
        <Button disabled={pending}>{pending ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Search</Button>
      </form>
      {state.error && <p className="mt-2 text-[13px] text-rose-700">{state.error}</p>}
      {state.result && (
        <div className="mt-4">
          <p className="mb-2 text-xs text-muted">
            {state.result.organization ?? state.result.domain} · {state.result.emails.length} people{state.cached ? " · from a recent search (no credit used)" : ""}
            {state.result.pattern && ` · pattern ${state.result.pattern}@${state.result.domain}`}
          </p>
          {state.result.emails.length === 0 ? (
            <p className="text-[13px] text-faint">Hunter has no named people for this domain.</p>
          ) : (
            <ul className="divide-y divide-border">
              {state.result.emails.slice(0, 15).map((e) => (
                <li key={e.value} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{[e.first_name, e.last_name].filter(Boolean).join(" ") || e.value}</span>
                    {e.position && <span className="text-muted">, {e.position}</span>}
                    <span className="text-faint"> · {e.value}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {e.confidence !== null && <Pill tone={e.confidence >= 90 ? "green" : e.confidence >= 70 ? "amber" : "neutral"}>{e.confidence}%</Pill>}
                    {saved[e.value] ? (
                      <span className="text-xs text-emerald-700 dark:text-emerald-400">Saved</span>
                    ) : (
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs"
                        onClick={async () => {
                          const r = await saveHunterContact(e, state.company ?? state.result?.organization ?? null);
                          setSaved((s) => ({ ...s, [e.value]: r.error ?? "ok" }));
                        }}
                      >
                        Save contact
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

export function ContactEditor({ contact, closeHref, openHref }: { contact?: ContactRow; closeHref: string; openHref?: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<EditState, FormData>(
    contact
      ? updateContact.bind(null, contact.id)
      : async (_: EditState, fd: FormData) => {
          const r = await createContact(fd);
          if (r.error) return { error: r.error };
          router.push((openHref ?? closeHref).replace("__ID__", r.id!), { scroll: false });
          return { ok: true };
        },
    {},
  );
  const [confirm, setConfirm] = useState(false);
  const [deleting, startDelete] = useTransition();
  return (
    <div className="space-y-6">
      <form action={action} className="grid grid-cols-2 gap-x-3 gap-y-4">
        <label><Label>First name</Label><input name="first_name" defaultValue={contact?.first_name ?? ""} className={inputCls} required /></label>
        <label><Label>Last name</Label><input name="last_name" defaultValue={contact?.last_name ?? ""} className={inputCls} /></label>
        <label className="col-span-2"><Label>Position</Label><input name="position" defaultValue={contact?.position ?? ""} className={inputCls} /></label>
        <label className="col-span-2"><Label>Company</Label><input name="company" defaultValue={contact?.company ?? ""} className={inputCls} /></label>
        <label className="col-span-2"><Label>Email</Label><input name="email" type="email" defaultValue={contact?.email ?? ""} className={inputCls} /></label>
        <label className="col-span-2"><Label>LinkedIn URL</Label><input name="linkedin_url" type="url" defaultValue={contact?.linkedin_url ?? ""} className={inputCls} /></label>
        {contact && <label className="col-span-2"><Label>Notes</Label><textarea name="notes" defaultValue={contact.notes ?? ""} rows={4} className={inputCls} /></label>}
        <div className="col-span-2 flex items-center justify-end gap-3">
          {state.error && <span className="mr-auto text-[13px] text-rose-700">{state.error}</span>}
          {state.ok && !pending && contact && <span className="mr-auto text-[13px] text-muted">Saved</span>}
          <Button disabled={pending}>{pending ? "Saving…" : contact ? "Save" : "Add contact"}</Button>
        </div>
      </form>
      {contact && (
        <div className="space-y-3 border-t border-border pt-5 text-[13px]">
          <div className="flex flex-wrap gap-2">
            {contact.email && <ButtonLink variant="secondary" href={`/send?${new URLSearchParams({ to: contact.email })}`}><Mail size={14} /> Email</ButtonLink>}
            {contact.linkedin_url && <a href={contact.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg border border-border bg-surface px-3.5 font-medium hover:border-border-strong">LinkedIn profile</a>}
          </div>
          {confirm ? (
            <div className="flex items-center gap-2">
              <span className="text-muted">Delete this contact?</span>
              <Button variant="secondary" onClick={() => setConfirm(false)}>Keep</Button>
              <Button disabled={deleting} onClick={() => startDelete(async () => { await deleteContact(contact.id); router.push(closeHref, { scroll: false }); })}>Delete</Button>
            </div>
          ) : (
            <Button variant="ghost" onClick={() => setConfirm(true)}>Delete contact</Button>
          )}
        </div>
      )}
    </div>
  );
}
