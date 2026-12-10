"use client";
import { useActionState, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send, Sparkles } from "lucide-react";
import { Button, Card, Label, Pill, inputCls } from "@/components/ui";
import { DRAFT_KINDS } from "@/lib/labels";
import { approveAndSend, createDraft, discardDraft, regenerateDraft, saveDraft, type DraftState, type SaveResult } from "@/lib/gmail/actions";
import type { DraftRow } from "@/lib/data/email";

type C = { id: string; full_name: string; email: string | null };
type AppOpt = { id: string; company_name: string; role_title: string; stage: string; contact: C | null; intro: C | null };

export function ComposeForm({
  apps,
  contacts,
  initial,
}: {
  apps: AppOpt[];
  contacts: { id: string; full_name: string; email: string; company: string | null; position: string | null }[];
  initial: { application: string; kind: string; thread: string; to: string; threadSubject: string | null };
}) {
  const [state, action, pending] = useActionState<DraftState, FormData>(createDraft, {});
  const [appId, setAppId] = useState(initial.application);
  const app = apps.find((a) => a.id === appId) ?? null;
  const suggested = useMemo(() => {
    const list: C[] = [];
    if (app?.contact?.email) list.push(app.contact);
    if (app?.intro?.email && app.intro.id !== app.contact?.id) list.push(app.intro);
    return list;
  }, [app]);
  const [contactId, setContactId] = useState("");
  const [to, setTo] = useState(initial.to || suggested[0]?.email || "");
  const [kind, setKind] = useState(initial.kind || (initial.thread ? "follow_up" : app?.intro && app.stage === "saved" ? "intro_request" : "outreach"));
  const [mode, setMode] = useState<"ai" | "blank">("ai");

  const pickContact = (id: string) => {
    setContactId(id);
    const c = [...suggested, ...contacts].find((x) => x.id === id);
    if (c?.email) setTo(c.email);
  };

  return (
    <Card className="p-6">
      <form action={action} className="grid grid-cols-2 gap-x-3 gap-y-4">
        <input type="hidden" name="thread_id" value={initial.thread} />
        <input type="hidden" name="contact_id" value={contactId} />
        <label className="col-span-2">
          <Label>Role</Label>
          <select name="application_id" value={appId} onChange={(e) => { setAppId(e.target.value); setContactId(""); }} className={inputCls}>
            <option value="">No specific role</option>
            {apps.map((a) => <option key={a.id} value={a.id}>{a.company_name} · {a.role_title}</option>)}
          </select>
        </label>
        {initial.threadSubject && <p className="col-span-2 -mt-2 text-xs text-muted">Continues the thread “{initial.threadSubject}”.</p>}
        <label>
          <Label>Type</Label>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
            {DRAFT_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label>
          <Label>Contact</Label>
          <select value={contactId} onChange={(e) => pickContact(e.target.value)} className={inputCls}>
            <option value="">{suggested.length || contacts.length ? "Choose a contact" : "No contacts with email"}</option>
            {suggested.length > 0 && <optgroup label="On this role">{suggested.map((c) => <option key={`s-${c.id}`} value={c.id}>{c.full_name}</option>)}</optgroup>}
            {contacts.length > 0 && <optgroup label="All contacts">{contacts.map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.company ? ` · ${c.company}` : ""}</option>)}</optgroup>}
          </select>
        </label>
        <label className="col-span-2">
          <Label>To</Label>
          <input name="to_email" type="email" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} placeholder="name@company.com" required />
        </label>
        <label className="col-span-2">
          <Label hint="optional">What should it say?</Label>
          <textarea name="instructions" rows={3} className={inputCls} placeholder="e.g. Mention I ran VIP retention at Shuffle; ask for 20 minutes next week" />
        </label>
        <div className="col-span-2 flex items-center justify-end gap-2">
          {state.error && <span className="mr-auto text-[13px] text-rose-700">{state.error}</span>}
          <Button type="submit" name="mode" value="blank" variant="secondary" disabled={pending} onClick={() => setMode("blank")}>Write it myself</Button>
          <Button type="submit" name="mode" value="ai" disabled={pending} onClick={() => setMode("ai")}>
            {pending && mode === "ai" ? <><Loader2 size={14} className="animate-spin" /> Drafting…</> : <><Sparkles size={14} /> Draft with Claude</>}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function DraftEditor({ draft, canSend }: { draft: DraftRow; canSend: boolean }) {
  const router = useRouter();
  const locked = draft.status === "sent" || draft.status === "sending";
  const [review, setReview] = useState<SaveResult["review"] | null>(null);
  const [error, setError] = useState<string | null>(draft.status === "failed" ? draft.error : null);
  const [saving, startSave] = useTransition();
  const [sending, startSend] = useTransition();
  const [regen, startRegen] = useTransition();
  const [instructions, setInstructions] = useState(draft.instructions ?? "");
  const [dirty, setDirty] = useState(false);

  if (locked) {
    return (
      <Card className="p-6">
        <div className="flex items-center justify-between">
          <p className="text-[13px] text-muted">To {draft.to_email}{draft.cc_emails.length ? `, cc ${draft.cc_emails.join(", ")}` : ""}</p>
          <Pill tone={draft.status === "sent" ? "green" : "amber"} className="capitalize">{draft.status}</Pill>
        </div>
        <h2 className="mt-3 font-serif text-2xl">{draft.subject}</h2>
        <div className="mt-4 text-[14px] leading-relaxed whitespace-pre-wrap">{draft.body}</div>
        {draft.error && <p className="mt-4 text-xs text-amber-700">{draft.error}</p>}
      </Card>
    );
  }

  const save = (form: HTMLFormElement, then?: (r: SaveResult) => void) =>
    startSave(async () => {
      setError(null);
      const r = await saveDraft(draft.id, new FormData(form));
      if (r.error) setError(r.error);
      else {
        setDirty(false);
        then?.(r);
      }
    });

  return (
    <div className="space-y-5">
      <Card className="p-6">
        <form
          id="draft-form"
          onChange={() => { setDirty(true); setReview(null); }}
          onSubmit={(e) => { e.preventDefault(); save(e.currentTarget, (r) => setReview(r.review!)); }}
          className="space-y-4"
        >
          <div className="flex items-center justify-between gap-3 text-xs text-muted">
            <span>
              {DRAFT_KINDS.find(([k]) => k === draft.kind)?.[1]}
              {draft.application && ` · ${draft.application.company_name}, ${draft.application.role_title}`}
              {draft.ai_generated && " · drafted by Claude"}
            </span>
            <Pill tone={draft.status === "failed" ? "red" : "neutral"} className="capitalize">{draft.status === "approved" ? "draft" : draft.status}</Pill>
          </div>
          <label className="block"><Label>To</Label><input name="to_email" defaultValue={draft.to_email} className={inputCls} required /></label>
          <label className="block"><Label hint="comma-separated">Cc</Label><input name="cc" defaultValue={draft.cc_emails.join(", ")} className={inputCls} /></label>
          <label className="block"><Label>Subject</Label><input name="subject" defaultValue={draft.subject} className={inputCls} required /></label>
          <label className="block"><Label>Message</Label><textarea name="body" defaultValue={draft.body} rows={14} className={`${inputCls} leading-relaxed`} required /></label>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" onClick={() => startSave(() => discardDraft(draft.id))}>Discard</Button>
            <span className="ml-auto text-xs text-faint">{dirty ? "Unsaved changes" : ""}</span>
            <Button type="button" variant="secondary" disabled={saving} onClick={(e) => save(e.currentTarget.form!, () => router.refresh())}>Save draft</Button>
            <Button type="submit" disabled={saving || !canSend}>{saving ? "Saving…" : "Review and send"}</Button>
          </div>
          {!canSend && <p className="text-right text-xs text-muted">Connect Gmail to send.</p>}
          {error && <p className="text-[13px] text-rose-700 dark:text-rose-400">{error}</p>}
        </form>
      </Card>

      {review && (
        <Card className="border-fg/30 p-6 shadow-sm">
          <p className="text-xs font-medium tracking-wide text-muted uppercase">Review before sending</p>
          <dl className="mt-3 grid grid-cols-[60px_1fr] gap-y-1 text-[13.5px]">
            <dt className="text-muted">To</dt><dd className="font-medium">{review.to_email}</dd>
            {review.cc_emails.length > 0 && (<><dt className="text-muted">Cc</dt><dd>{review.cc_emails.join(", ")}</dd></>)}
            <dt className="text-muted">Subject</dt><dd>{review.subject}</dd>
          </dl>
          <div className="mt-4 rounded-lg bg-subtle/60 p-4 text-[14px] leading-relaxed whitespace-pre-wrap">{review.body}</div>
          <div className="mt-4 flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setReview(null)}>Keep editing</Button>
            <Button
              disabled={sending}
              onClick={() =>
                startSend(async () => {
                  setError(null);
                  const r = await approveAndSend(draft.id, review.hash);
                  if (r.error) {
                    setError(r.error);
                    setReview(null);
                  }
                  router.refresh();
                })
              }
            >
              {sending ? <><Loader2 size={14} className="animate-spin" /> Sending…</> : <><Send size={14} /> Approve and send</>}
            </Button>
          </div>
          <p className="mt-2 text-right text-xs text-faint">Sends from your Gmail exactly as shown.</p>
        </Card>
      )}

      <Card className="p-4">
        <div className="flex gap-2">
          <input value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Ask Claude to rewrite it (e.g. shorter, warmer, mention the Miracle volume)" className={inputCls} />
          <Button
            variant="secondary"
            disabled={regen}
            onClick={() =>
              startRegen(async () => {
                setError(null);
                setReview(null);
                const r = await regenerateDraft(draft.id, instructions);
                if (r.error) setError(r.error);
                router.refresh();
              })
            }
          >
            {regen ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Rewrite
          </Button>
        </div>
      </Card>
    </div>
  );
}
