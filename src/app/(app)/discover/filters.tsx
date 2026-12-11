"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { Search } from "lucide-react";
import { cx } from "@/components/ui";
import { FUNCTIONS, LOCATION_TYPES, SECTORS, SENIORITY } from "@/lib/labels";
import type { DiscoverParams } from "@/lib/data/discover";

const PAY_STEPS = [40000, 60000, 80000, 100000, 120000, 150000, 200000];

const selectCls =
  "h-9 rounded-lg border border-border bg-surface pl-2.5 pr-7 text-[13px] text-fg outline-none focus:border-border-strong";

export function DiscoverFilters({
  params: serverParams, removedCount, restrictedCount, showRestricted,
}: { params: DiscoverParams; removedCount: number; restrictedCount: number; showRestricted: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  // Controls reflect a change immediately; the server render catches up.
  const [params, setParams] = useOptimistic(serverParams);
  const [q, setQ] = useState(serverParams.q ?? "");

  const set = (patch: Partial<DiscoverParams>) => {
    const next = { ...params, ...patch, page: undefined };
    const sp = new URLSearchParams(Object.entries(next).filter(([, v]) => v !== undefined && v !== "") as [string, string][]);
    start(() => {
      setParams(next);
      router.push(`${pathname}?${sp}`);
    });
  };

  // Debounced search.
  useEffect(() => {
    if ((params.q ?? "") === q) return;
    const t = setTimeout(() => set({ q: q || undefined }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const removed = params.removed === "1";
  return (
    <div className={cx("rounded-xl border border-border bg-surface p-3 transition", pending && "opacity-70")}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-48">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search title or company"
            className="h-9 w-full rounded-lg border border-border bg-surface pr-3 pl-8 text-[13px] outline-none placeholder:text-faint focus:border-border-strong"
          />
        </label>
        <select aria-label="Source" className={selectCls} value={params.source ?? ""} onChange={(e) => set({ source: e.target.value || undefined })}>
          <option value="">All sources</option>
          <option value="greenhouse">Greenhouse</option>
          <option value="lever">Lever</option>
          <option value="ashby">Ashby</option>
          <option value="smartrecruiters">SmartRecruiters</option>
          <option value="boards">Job boards</option>
        </select>
        <select aria-label="Function" className={selectCls} value={params.fn ?? "target"} onChange={(e) => set({ fn: e.target.value === "target" ? undefined : e.target.value })}>
          <option value="target">Target functions</option>
          <option value="all">All functions</option>
          {FUNCTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select aria-label="Seniority" className={selectCls} value={params.sen ?? "min"} onChange={(e) => set({ sen: e.target.value === "min" ? undefined : e.target.value })}>
          <option value="min">Min seniority and up</option>
          <option value="all">Any seniority</option>
          {SENIORITY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select aria-label="Location" className={selectCls} value={params.loc ?? "accepted"} onChange={(e) => set({ loc: e.target.value === "accepted" ? undefined : e.target.value })}>
          <option value="accepted">Remote: worldwide + EU</option>
          <option value="all">Any location</option>
          {LOCATION_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select aria-label="Minimum salary" className={selectCls} value={params.pay ?? ""} onChange={(e) => set({ pay: e.target.value || undefined })}>
          <option value="">Any salary</option>
          {PAY_STEPS.map((n) => <option key={n} value={n}>€{n / 1000}k+ / year</option>)}
        </select>
        <select aria-label="Company type" className={selectCls} value={params.type ?? ""} onChange={(e) => set({ type: e.target.value || undefined })}>
          <option value="">All company types</option>
          {SECTORS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-[13px]">
        <Check
          label="Hide roles already in the hub"
          checked={params.hub !== "show"}
          disabled={removed}
          onChange={(v) => set({ hub: v ? undefined : "show" })}
        />
        <Check
          label={`Show remote, restricted (${restrictedCount})`}
          checked={params.restricted ? params.restricted === "1" : showRestricted}
          disabled={removed || (!!params.loc && params.loc !== "accepted")}
          onChange={(v) => set({ restricted: v ? "1" : "0" })}
        />
        <Check
          label="Only roles with a salary listed"
          checked={params.nopay === "hide"}
          disabled={removed}
          onChange={(v) => set({ nopay: v ? "hide" : undefined })}
        />
        <Check label={`Removed (${removedCount})`} checked={removed} onChange={(v) => set({ removed: v ? "1" : undefined })} />
        {params.tier && (
          <button type="button" onClick={() => set({ tier: undefined })} className="text-muted hover:text-fg">
            Tier: {params.tier} ✕
          </button>
        )}
      </div>
    </div>
  );
}

function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx("flex items-center gap-2", disabled ? "text-faint" : "cursor-pointer text-muted hover:text-fg")}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-3.5 accent-[var(--primary)]" />
      {label}
    </label>
  );
}
