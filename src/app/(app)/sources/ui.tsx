"use client";
import { useActionState, useState, useTransition } from "react";
import { ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { Button, Pill, cx, inputCls } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { SECTORS, label } from "@/lib/labels";
import {
  addCompany, addFeed, deleteCompany, deleteFeed, fetchCompanyNow, resolveCompanyNow, setCompanyActive, updateCompany,
  type FormState,
} from "./actions";

export type CompanyRowData = {
  id: string; name: string; website: string | null; careers_url: string | null; sector: string | null;
  ats_type: string; board_token: string | null; resolve_status: string; active: boolean;
  last_fetched_at: string | null; last_fetch_count: number | null; last_error: string | null;
};
export type FeedRowData = { id: string; name: string; url: string; kind: string; active: boolean; last_fetched_at: string | null; last_error: string | null };

const small = "h-8 rounded-lg border border-border bg-surface px-2.5 text-[13px] outline-none focus:border-border-strong";
const ATS = ["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "other", "none", "unknown"];

function boardUrl(ats: string, token: string) {
  if (ats === "greenhouse") return `https://job-boards.greenhouse.io/${token}`;
  if (ats === "lever") return `https://jobs.lever.co/${token}`;
  if (ats === "ashby") return `https://jobs.ashbyhq.com/${token}`;
  if (ats === "smartrecruiters") return `https://jobs.smartrecruiters.com/${token}`;
  return null;
}

function CompanyFields({ c }: { c?: CompanyRowData }) {
  return (
    <>
      <input name="name" required placeholder="Company" defaultValue={c?.name} className={cx(small, "w-40")} />
      <input name="website" placeholder="Website" defaultValue={c?.website ?? ""} className={cx(small, "w-40")} />
      <input name="careers_url" placeholder="Careers URL" defaultValue={c?.careers_url ?? ""} className={cx(small, "w-52")} />
      <select name="sector" defaultValue={c?.sector ?? "exchange"} className={small}>
        {SECTORS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <select name="ats_type" defaultValue={c?.ats_type ?? "unknown"} className={small} aria-label="ATS">
        {ATS.map((a) => <option key={a} value={a}>{a === "unknown" ? "ATS: auto" : a}</option>)}
      </select>
      <input name="board_token" placeholder="Board token (optional)" defaultValue={c?.board_token ?? ""} className={cx(small, "w-44")} />
    </>
  );
}

export function AddCompanyForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addCompany, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3">
      <CompanyFields />
      <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add company"}</Button>
      {(state?.message || state?.error) && (
        <p className={cx("w-full px-1 text-[13px]", state.error ? "text-rose-600" : "text-muted")}>{state.error ?? state.message}</p>
      )}
    </form>
  );
}

const STATUS_TONE: Record<string, "green" | "blue" | "amber" | "red" | "neutral"> = {
  resolved: "green", manual: "blue", not_found: "amber", error: "red", pending: "neutral",
};

export function CompanyRow({ c }: { c: CompanyRowData }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const [state, action, saving] = useActionState<FormState, FormData>(async (s, f) => {
    const r = await updateCompany(c.id, s, f);
    if (r?.ok) setEditing(false);
    return r;
  }, undefined);
  const url = c.board_token ? boardUrl(c.ats_type, c.board_token) : null;

  if (editing) {
    return (
      <tr>
        <td colSpan={6} className="px-4 py-3">
          <form action={action} className="flex flex-wrap items-center gap-2">
            <CompanyFields c={c} />
            <Button type="submit" disabled={saving}>Save</Button>
            <Button type="button" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
            {state?.error && <span className="text-[13px] text-rose-600">{state.error}</span>}
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr className={cx(!c.active && "opacity-50", pending && "opacity-60")}>
      <td className="px-4 py-3">
        <p className="font-medium">{c.name}</p>
        {c.website && <p className="text-xs text-faint">{c.website.replace(/^https?:\/\//, "")}</p>}
      </td>
      <td className="px-4 py-3 text-muted">{label(SECTORS, c.sector)}</td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <Pill tone={STATUS_TONE[c.resolve_status] ?? "neutral"}>{c.resolve_status.replace("_", " ")}</Pill>
          {c.board_token && (
            url ? (
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-muted hover:text-fg">
                {c.ats_type}:{c.board_token} <ArrowUpRight size={12} />
              </a>
            ) : <span className="text-muted">{c.ats_type}:{c.board_token}</span>
          )}
        </div>
      </td>
      <td className="px-4 py-3 text-muted">
        {c.last_error ? (
          <span className="text-rose-600" title={c.last_error}>Error</span>
        ) : c.last_fetched_at ? (
          <>{c.last_fetch_count} roles · <RelativeTime iso={c.last_fetched_at} /></>
        ) : "—"}
        {note && <p className="text-xs text-fg">{note}</p>}
      </td>
      <td className="px-4 py-3">
        <input
          type="checkbox"
          checked={c.active}
          aria-label={`${c.name} active`}
          onChange={(e) => start(() => setCompanyActive(c.id, e.target.checked))}
          className="size-4 accent-[var(--primary)]"
        />
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center justify-end gap-1">
          {c.board_token ? (
            <Button variant="ghost" className="h-8 px-2" disabled={pending} onClick={() => start(async () => setNote(await fetchCompanyNow(c.id)))}>Fetch</Button>
          ) : null}
          <Button variant="ghost" className="h-8 px-2" disabled={pending} onClick={() => start(async () => setNote(await resolveCompanyNow(c.id)))}>Resolve</Button>
          <button type="button" onClick={() => setEditing(true)} className="p-1.5 text-faint hover:text-fg" aria-label={`Edit ${c.name}`}><Pencil size={14} /></button>
          <button
            type="button"
            onClick={() => confirm(`Remove ${c.name} from target companies? Its roles stay in Discover.`) && start(() => deleteCompany(c.id))}
            className="p-1.5 text-faint hover:text-rose-600"
            aria-label={`Delete ${c.name}`}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </td>
    </tr>
  );
}

export function AddFeedForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addFeed, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3">
      <input name="name" required placeholder="Name" className={cx(inputCls, "h-8 w-48 py-0")} />
      <input name="url" required type="url" placeholder="https://… RSS feed or job-board API URL" className={cx(inputCls, "h-8 flex-1 py-0")} />
      <Button type="submit" disabled={pending}>Add feed</Button>
      {(state?.message || state?.error) && <p className={cx("w-full px-1 text-[13px]", state.error ? "text-rose-600" : "text-muted")}>{state.error ?? state.message}</p>}
    </form>
  );
}

export function FeedRow({ f }: { f: FeedRowData }) {
  const [pending, start] = useTransition();
  return (
    <div className={cx("flex items-center gap-4 px-4 py-3 text-[13px]", pending && "opacity-60")}>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{f.name} {!f.active && <span className="font-normal text-faint">· paused</span>}</p>
        <p className="truncate text-xs text-faint">{f.kind === "email_alert" ? "Read from your LinkedIn job-alert emails during each Gmail sync" : f.url}</p>
      </div>
      <span className="text-muted">
        {f.last_error ? <span className="text-rose-600" title={f.last_error}>Error</span> : f.last_fetched_at ? <RelativeTime iso={f.last_fetched_at} /> : "Not fetched yet"}
      </span>
      <button type="button" onClick={() => confirm(`Remove ${f.name}?`) && start(() => deleteFeed(f.id))} className="p-1.5 text-faint hover:text-rose-600" aria-label={`Delete ${f.name}`}>
        <Trash2 size={14} />
      </button>
    </div>
  );
}
