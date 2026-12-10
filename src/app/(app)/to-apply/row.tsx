"use client";
import { useState, useTransition } from "react";
import { ArrowUpRight, Check, Loader2, Mail, RefreshCw, Trash2, UserPlus, FileText } from "lucide-react";
import { Button, ButtonLink, Card, Pill, cx } from "@/components/ui";
import { ContactPicker } from "@/components/contact-picker";
import { RelativeTime } from "@/components/relative-time";
import { ResearchView, ScoreBadge } from "@/components/research-view";
import { CHANNELS, label } from "@/lib/labels";
import { markApplied, removeApplication, rerunResearch, setIntroContact } from "@/lib/applications/actions";
import type { AppRow, ContactLite } from "@/lib/data/applications";

type Panel = null | "intro" | "applied" | "research" | "remove";
const APPLY_CHANNELS = CHANNELS.filter(([k]) => k !== "recruiter_inbound");

export function ToApplyRow({ app, matches, contacts }: { app: AppRow; matches: { contact_id: string; full_name: string; position: string | null }[]; contacts: ContactLite[] }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [pending, start] = useTransition();
  const [researching, startResearch] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  if (gone) return null;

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

  const saved = app.stage === "saved";
  const r = app.research;
  const reason = r ? (r.cap_reason ?? r.reason) : null;

  return (
    <Card className={cx("p-5 transition", (pending || researching) && "opacity-70")}>
      <div className="flex items-start gap-5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold">{app.role_title}</h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            <span className="font-medium text-fg/80">{app.company_name}</span>
            <span className="text-faint">·</span>
            {saved ? (
              <span>Saved <RelativeTime iso={app.created_at} /></span>
            ) : (
              <span>
                Applied {app.applied_at && <RelativeTime iso={app.applied_at} />}
                {app.channel && ` · ${label(CHANNELS, app.channel)}`}
              </span>
            )}
            {app.origin !== "manual" && (
              <>
                <span className="text-faint">·</span>
                <span>{app.origin === "check" ? "From Check a role" : app.origin === "autopilot" ? "Added by Autopilot" : "From Discover"}</span>
              </>
            )}
          </p>
          {reason && (
            <p className={cx("mt-2 line-clamp-1 text-[13px]", r?.cap_reason ? "text-amber-700 dark:text-amber-400" : "text-muted")} title={reason}>{reason}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px]">
            {app.intro_contact ? (
              <Pill tone="green">Intro via {app.intro_contact.full_name}</Pill>
            ) : (
              matches.length > 0 && (
                <Pill tone="blue" title={matches.map((m) => `${m.full_name}${m.position ? `, ${m.position}` : ""}`).join("\n")}>
                  You know {matches[0].full_name}{matches.length > 1 ? ` +${matches.length - 1}` : ""} at {app.company_name}
                </Pill>
              )
            )}
            {r && (
              <button type="button" onClick={() => setPanel(panel === "research" ? null : "research")} className="text-xs text-faint hover:text-fg">
                {panel === "research" ? "Hide research" : "Research"}
                {app.research_at && <> · <RelativeTime iso={app.research_at} /></>}
              </button>
            )}
          </div>
        </div>
        <ScoreBadge score={app.score} tier={app.tier} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {app.url && (
          <a href={app.url} target="_blank" rel="noreferrer" className={cx(
              "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-[13px] font-medium transition",
              saved ? "border-primary bg-primary text-primary-fg hover:opacity-90" : "border-border bg-surface text-fg hover:border-border-strong",
            )}>
            {saved ? "Apply" : "Posting"} <ArrowUpRight size={14} />
          </a>
        )}
        {saved && (
          <>
            <Button variant="secondary" onClick={() => setPanel(panel === "intro" ? null : "intro")}>
              <UserPlus size={14} /> {app.intro_contact ? "Change intro" : "I can intro"}
            </Button>
            <ButtonLink variant="secondary" href={`/send?application=${app.id}`}><Mail size={14} /> Email</ButtonLink>
            <ButtonLink variant="secondary" href={`/tailor?application=${app.id}`}><FileText size={14} /> Tailor</ButtonLink>
            <Button variant="secondary" onClick={() => setPanel(panel === "applied" ? null : "applied")}><Check size={14} /> Mark as applied</Button>
          </>
        )}
        {!saved && (
          <>
            <ButtonLink variant="secondary" href={`/send?application=${app.id}`}><Mail size={14} /> Email</ButtonLink>
            <ButtonLink variant="secondary" href={`/pipeline?open=${app.id}`}>Open in Pipeline</ButtonLink>
          </>
        )}
        <Button
          variant="secondary"
          disabled={researching}
          title="Search the web again for the company, role, hiring contacts and fit"
          onClick={() =>
            startResearch(async () => {
              setError(null);
              const res = await rerunResearch(app.id);
              if (res.error) setError(res.error);
              else setPanel("research");
            })
          }
        >
          {researching ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {researching ? "Researching…" : r ? "Re-run research" : "Research"}
        </Button>
        <Button variant="ghost" className="ml-auto" onClick={() => setPanel(panel === "remove" ? null : "remove")}><Trash2 size={14} /> Remove</Button>
      </div>

      {error && <p className="mt-2 text-[13px] text-rose-700 dark:text-rose-400">{error}</p>}

      {panel === "intro" && (
        <div className="mt-4 rounded-lg bg-subtle/60 p-3">
          <p className="mb-2 text-xs text-muted">Who can introduce you at {app.company_name}?</p>
          <ContactPicker
            contacts={contacts}
            company={app.company_name}
            onCancel={() => setPanel(null)}
            onPick={(id) => run(() => setIntroContact(app.id, id), () => setPanel(null))}
          />
          {app.intro_contact && (
            <button type="button" className="mt-2 text-xs text-faint hover:text-fg" onClick={() => run(() => setIntroContact(app.id, null), () => setPanel(null))}>
              Clear intro contact
            </button>
          )}
        </div>
      )}

      {panel === "applied" && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-subtle/60 p-3">
          <span className="mr-1 text-xs text-muted">How did you apply?</span>
          {APPLY_CHANNELS.map(([k, l]) => (
            <Button
              key={k}
              variant={k === (app.intro_contact ? "intro" : "direct") ? "primary" : "secondary"}
              disabled={pending}
              onClick={() => run(() => markApplied(app.id, k), () => setGone(true))}
            >
              {l}
            </Button>
          ))}
        </div>
      )}

      {panel === "remove" && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-subtle/60 p-3 text-[13px]">
          <span className="text-muted">
            Remove this role from Role Hub?{app.job_id ? " It goes back to Discover." : ""} Its notes and history are deleted.
          </span>
          <Button variant="secondary" onClick={() => setPanel(null)}>Keep</Button>
          <Button disabled={pending} onClick={() => run(() => removeApplication(app.id), () => setGone(true))}>Remove</Button>
        </div>
      )}

      {panel === "research" && r && (
        <div className="mt-4 border-t border-border pt-4">
          <ResearchView r={r} compact />
        </div>
      )}
      {panel === "research" && !r && <p className="mt-3 text-[13px] text-muted">No research yet.</p>}
      {!saved && app.next_step && (
        <p className="mt-3 text-[13px] text-muted">
          Next: {app.next_step}
          {app.next_step_at && ` · ${new Date(app.next_step_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`}
        </p>
      )}
    </Card>
  );
}
