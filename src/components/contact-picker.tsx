"use client";
import { useMemo, useState, useTransition } from "react";
import { Button, cx, inputCls } from "@/components/ui";
import { createContact } from "@/lib/applications/actions";
import type { ContactLite } from "@/lib/data/applications";

/**
 * Pick a contact (people at the same company first) or add a new one.
 * Calls onPick with the chosen id; the caller saves it.
 */
export function ContactPicker({
  contacts,
  company,
  onPick,
  onCancel,
}: {
  contacts: ContactLite[];
  company: string;
  onPick: (id: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const companyNorm = company.toLowerCase();

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const match = (c: ContactLite) => !needle || `${c.full_name} ${c.company ?? ""} ${c.position ?? ""}`.toLowerCase().includes(needle);
    const atCompany = (c: ContactLite) => {
      const co = (c.company ?? "").trim().toLowerCase();
      return !!co && (co.includes(companyNorm) || companyNorm.includes(co));
    };
    return contacts.filter(match).sort((a, b) => Number(atCompany(b)) - Number(atCompany(a))).slice(0, 8).map((c) => ({ ...c, here: atCompany(c) }));
  }, [contacts, q, companyNorm]);

  if (adding) {
    return (
      <form
        className="grid grid-cols-2 gap-2"
        action={(fd) =>
          start(async () => {
            setError(null);
            const r = await createContact(fd);
            if (r.error || !r.id) setError(r.error ?? "Could not add");
            else await onPick(r.id);
          })
        }
      >
        <input name="first_name" placeholder="First name" className={inputCls} required autoFocus />
        <input name="last_name" placeholder="Last name" className={inputCls} />
        <input name="position" placeholder="Position" className={inputCls} />
        <input name="company" placeholder="Company" defaultValue={company} className={inputCls} />
        <input name="email" type="email" placeholder="Email (optional)" className={inputCls} />
        <input name="linkedin_url" type="url" placeholder="LinkedIn URL (optional)" className={inputCls} />
        <div className="col-span-2 flex items-center justify-end gap-2">
          {error && <span className="mr-auto text-xs text-rose-700">{error}</span>}
          <Button type="button" variant="ghost" onClick={() => setAdding(false)}>Back</Button>
          <Button disabled={pending}>{pending ? "Saving…" : "Add contact"}</Button>
        </div>
      </form>
    );
  }

  return (
    <div>
      <div className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contacts" className={inputCls} autoFocus />
        <Button type="button" variant="secondary" onClick={() => setAdding(true)}>New contact</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      <ul className="mt-2 divide-y divide-border">
        {list.length === 0 && <li className="py-2 text-[13px] text-faint">{contacts.length ? "No match." : "No contacts yet. Add one, or import your LinkedIn connections in Contacts."}</li>}
        {list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              disabled={pending}
              onClick={() => start(async () => { await onPick(c.id); })}
              className={cx("flex w-full items-center justify-between gap-3 py-2 text-left text-[13px] hover:text-fg", pending && "opacity-50")}
            >
              <span>
                <span className="font-medium">{c.full_name}</span>
                <span className="text-muted">{[c.position, c.company].filter(Boolean).length ? ` · ${[c.position, c.company].filter(Boolean).join(", ")}` : ""}</span>
              </span>
              {c.here && <span className="text-xs text-emerald-700 dark:text-emerald-400">At {company}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
