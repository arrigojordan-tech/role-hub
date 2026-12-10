"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Sparkles } from "lucide-react";
import { Button, Card, cx, inputCls } from "@/components/ui";
import { generateTailored, saveTailored } from "@/lib/tailor/actions";
import { applyEdits, type BulletEdit } from "@/lib/tailor/prompt";
import type { Profile } from "@/lib/scoring/prompt";

export function GenerateButton({ applicationId, hasSource, again }: { applicationId: string; hasSource: boolean; again?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-center gap-2">
      <Button
        variant={again ? "secondary" : "primary"}
        disabled={pending || !hasSource}
        title={hasSource ? undefined : "No posting text or research yet: run Research on this role in To apply first"}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await generateTailored(applicationId);
            if (r.error) setError(r.error);
            else router.push(`/tailor?application=${applicationId}&v=${r.id}`);
          })
        }
      >
        {pending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {pending ? "Tailoring…" : again ? "Generate again" : "Tailor for this role"}
      </Button>
      {!hasSource && <span className="text-xs text-muted">Run Research on this role first (To apply → Research).</span>}
      {error && <span className="max-w-sm text-xs text-rose-700">{error}</span>}
    </span>
  );
}

export function TailorEditor({ id, profile, summary: s0, coverNote: c0, edits }: { id: string; profile: Profile & { links: Record<string, string> }; summary: string; coverNote: string; edits: BulletEdit[] }) {
  const [summary, setSummary] = useState(s0);
  const [cover, setCover] = useState(c0);
  const [accepted, setAccepted] = useState(edits.map((e) => e.accepted));
  const [dirty, setDirty] = useState(false);
  const [saving, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const doc = useMemo(() => applyEdits(profile, summary, edits.map((e, i) => ({ ...e, accepted: accepted[i] }))), [profile, summary, edits, accepted]);
  const save = (then?: () => void) =>
    start(async () => {
      const r = await saveTailored(id, { summary, cover_note: cover, accepted });
      setMsg(r.error ?? "Saved");
      if (!r.error) {
        setDirty(false);
        then?.();
      }
    });
  const download = (doc: "resume" | "cover") => save(() => {
      // An API route that returns a file, not a page: a plain link click downloads it.
      const a = document.createElement("a");
      a.href = `/api/tailor/${id}/pdf${doc === "cover" ? "?doc=cover" : ""}`;
      a.click();
    });
  const changed = () => { setDirty(true); setMsg(null); };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="space-y-6">
        <Card className="p-5">
          <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">Summary</p>
          <textarea value={summary} onChange={(e) => { setSummary(e.target.value); changed(); }} rows={4} className={`${inputCls} leading-relaxed`} />
        </Card>
        <Card className="p-5">
          <p className="mb-3 text-xs font-medium tracking-wide text-muted uppercase">Suggested edits · {accepted.filter(Boolean).length} of {edits.length} kept</p>
          {edits.length === 0 && <p className="text-[13px] text-faint">No bullet changes suggested: your bullets already fit this role.</p>}
          <ul className="space-y-4">
            {edits.map((e, i) => {
              const exp = profile.experience[e.experience_index];
              return (
                <li key={i} className={cx("rounded-lg border p-3.5 transition", accepted[i] ? "border-border" : "border-dashed border-border opacity-60")}>
                  <label className="flex cursor-pointer items-start gap-3">
                    <input type="checkbox" className="mt-1" checked={accepted[i]} onChange={(ev) => { setAccepted(accepted.map((a, j) => (j === i ? ev.target.checked : a))); changed(); }} />
                    <span className="min-w-0 flex-1 text-[13.5px]">
                      <span className="text-xs text-muted">
                        {e.action === "edit" ? "Edit" : e.action === "add" ? "Add" : "Remove"} · {exp?.title}, {exp?.company}
                      </span>
                      {e.original && <span className={cx("mt-1 block", e.action === "remove" ? "line-through" : "text-muted line-through decoration-faint")}>{e.original}</span>}
                      {e.suggested && <span className="mt-1 block font-medium">{e.suggested}</span>}
                      <span className="mt-1 block text-xs text-faint">{e.why}</span>
                      {e.warning && <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">{e.warning}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card className="p-5">
          <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">Cover note</p>
          <textarea value={cover} onChange={(e) => { setCover(e.target.value); changed(); }} rows={10} className={`${inputCls} leading-relaxed`} />
        </Card>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-xs text-muted">{dirty ? "Unsaved changes" : msg}</span>
          <Button variant="secondary" disabled={saving} onClick={() => save()}>Save</Button>
          <Button variant="secondary" disabled={saving} onClick={() => download("cover")}><Download size={14} /> Cover note PDF</Button>
          <Button disabled={saving} onClick={() => download("resume")}><Download size={14} /> Resume PDF</Button>
        </div>
      </div>

      <Card className="h-fit p-5 text-[12.5px] leading-relaxed xl:sticky xl:top-6">
        <p className="mb-3 text-xs font-medium tracking-wide text-muted uppercase">Preview</p>
        <p className="font-serif text-2xl leading-tight">{doc.name}</p>
        <p className="text-muted">{[doc.headline, doc.location].filter(Boolean).join(" · ")}</p>
        <p className="mt-3">{doc.summary}</p>
        {doc.experience.map((e, i) => (
          <div key={i} className="mt-3">
            <p className="flex justify-between gap-2"><span className="font-semibold">{e.title}, {e.company}</span><span className="shrink-0 text-muted">{e.dates}</span></p>
            <ul className="mt-0.5 list-disc pl-4">{e.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>
          </div>
        ))}
      </Card>
    </div>
  );
}
