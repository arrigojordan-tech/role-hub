"use client";
import { useActionState } from "react";
import { saveFilters, type FormState } from "./actions";
import { Button, Card, inputCls } from "@/components/ui";
import { SECTORS, SENIORITY, TARGETABLE_FUNCTIONS } from "@/lib/labels";

export type Filters = {
  accepted_locations: string[];
  show_restricted: boolean;
  min_seniority: string;
  target_functions: string[];
  target_sectors: string[];
  comp_floor: number | null;
  comp_currency: string;
};

export function FiltersForm({ filters }: { filters: Filters }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveFilters, undefined);
  return (
    <form action={action}>
      <Card className="divide-y divide-border">
        <Row title="Location" hint="Fully remote only. Based in Malta (EU).">
          <Check name="accepted_locations" value="remote_worldwide" label="Remote worldwide" checked={filters.accepted_locations.includes("remote_worldwide")} />
          <Check name="accepted_locations" value="remote_eu" label="Remote EU / Europe" checked={filters.accepted_locations.includes("remote_eu")} />
          <Check name="show_restricted" label="Show “Remote, restricted” roles (US-only, timezone-locked…) by default" checked={filters.show_restricted} />
          <p className="pt-1 text-xs text-faint">Hybrid, onsite and relocation roles are always excluded.</p>
        </Row>
        <Row title="Minimum seniority" hint="Roles below this cap at Weak.">
          <select name="min_seniority" defaultValue={filters.min_seniority} className={inputCls + " max-w-60"}>
            {SENIORITY.map(([k, l]) => (
              <option key={k} value={k}>{l}{k !== "founder" ? " and above" : ""}</option>
            ))}
          </select>
        </Row>
        <Row title="Target functions">
          <div className="grid grid-cols-2 gap-y-2">
            {TARGETABLE_FUNCTIONS.map(([k, l]) => (
              <Check key={k} name="target_functions" value={k} label={l} checked={filters.target_functions.includes(k)} />
            ))}
          </div>
        </Row>
        <Row title="Target sectors">
          <div className="grid grid-cols-2 gap-y-2">
            {SECTORS.filter(([k]) => k !== "other").map(([k, l]) => (
              <Check key={k} name="target_sectors" value={k} label={l} checked={filters.target_sectors.includes(k)} />
            ))}
          </div>
        </Row>
        <Row title="Comp floor" hint="Optional, annual base.">
          <div className="flex max-w-72 gap-2">
            <input name="comp_floor" inputMode="numeric" placeholder="None" defaultValue={filters.comp_floor ?? ""} className={inputCls} />
            <input name="comp_currency" defaultValue={filters.comp_currency} maxLength={3} className={inputCls + " w-20 uppercase"} />
          </div>
        </Row>
      </Card>
      <Footer pending={pending} state={state} />
    </form>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[180px_1fr] gap-6 px-6 py-5">
      <div>
        <p className="text-sm font-medium">{title}</p>
        {hint && <p className="mt-0.5 text-xs text-faint">{hint}</p>}
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Check({ name, value, label, checked }: { name: string; value?: string; label: string; checked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} className="size-4 accent-[var(--primary)]" />
      {label}
    </label>
  );
}

export function Footer({ pending, state }: { pending: boolean; state: FormState }) {
  return (
    <div className="mt-4 flex items-center gap-3">
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      {state?.ok && <span className="text-sm text-muted">Saved.</span>}
      {state?.error && <span className="text-sm text-rose-600">{state.error}</span>}
    </div>
  );
}

