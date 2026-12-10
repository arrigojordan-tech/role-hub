"use client";
import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveProfile, type FormState } from "./actions";
import { Button, Card, Label, inputCls } from "@/components/ui";
import { Footer } from "./filters-form";

type Exp = { company: string; company_blurb?: string; title: string; start: string; end: string | null; bullets: string[] };
type Edu = { school: string; degree: string; start: string; end: string };
export type Profile = {
  full_name: string;
  headline: string | null;
  base_location: string | null;
  summary: string | null;
  skills: string[];
  industries: string[];
  experience: Exp[];
  education: Edu[];
};

export function ProfileForm({ profile }: { profile: Profile }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveProfile, undefined);
  const [exp, setExp] = useState<Exp[]>(profile.experience);
  const [edu, setEdu] = useState<Edu[]>(profile.education);
  const updExp = (i: number, patch: Partial<Exp>) => setExp((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const updEdu = (i: number, patch: Partial<Edu>) => setEdu((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="experience" value={JSON.stringify(exp.map((e) => ({ ...e, bullets: e.bullets.map((b) => b.trim()).filter(Boolean) })))} />
      <input type="hidden" name="education" value={JSON.stringify(edu)} />

      <Card className="grid grid-cols-2 gap-4 p-6">
        <label><Label>Name</Label><input name="full_name" defaultValue={profile.full_name} className={inputCls} /></label>
        <label><Label>Headline</Label><input name="headline" defaultValue={profile.headline ?? ""} className={inputCls} /></label>
        <label><Label>Based in</Label><input name="base_location" defaultValue={profile.base_location ?? ""} className={inputCls} /></label>
        <div />
        <label className="col-span-2"><Label>Summary</Label>
          <textarea name="summary" rows={3} defaultValue={profile.summary ?? ""} className={inputCls} />
        </label>
        <label className="col-span-2"><Label hint="comma-separated">Skills</Label>
          <textarea name="skills" rows={2} defaultValue={profile.skills.join(", ")} className={inputCls} />
        </label>
        <label className="col-span-2"><Label hint="comma-separated">Industries</Label>
          <input name="industries" defaultValue={profile.industries.join(", ")} className={inputCls} />
        </label>
      </Card>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-medium">Experience</h3>
          <Button type="button" variant="secondary" onClick={() => setExp((x) => [{ company: "", title: "", start: "", end: null, bullets: [] }, ...x])}>
            <Plus size={14} /> Add role
          </Button>
        </div>
        <div className="space-y-4">
          {exp.map((e, i) => (
            <Card key={i} className="grid grid-cols-6 gap-3 p-5">
              <label className="col-span-2"><Label>Company</Label><input value={e.company} onChange={(ev) => updExp(i, { company: ev.target.value })} className={inputCls} /></label>
              <label className="col-span-4"><Label>What they do</Label><input value={e.company_blurb ?? ""} onChange={(ev) => updExp(i, { company_blurb: ev.target.value })} className={inputCls} /></label>
              <label className="col-span-3"><Label>Title</Label><input value={e.title} onChange={(ev) => updExp(i, { title: ev.target.value })} className={inputCls} /></label>
              <label><Label>Start</Label><input value={e.start} placeholder="2024-01" onChange={(ev) => updExp(i, { start: ev.target.value })} className={inputCls} /></label>
              <label><Label>End</Label><input value={e.end ?? ""} placeholder="Present" onChange={(ev) => updExp(i, { end: ev.target.value || null })} className={inputCls} /></label>
              <div className="flex items-end justify-end">
                <button type="button" onClick={() => setExp((x) => x.filter((_, j) => j !== i))} className="mb-2 text-faint hover:text-rose-600" aria-label="Remove role"><Trash2 size={15} /></button>
              </div>
              <label className="col-span-6"><Label hint="one per line">Bullets</Label>
                <textarea rows={Math.max(3, e.bullets.length + 1)} value={e.bullets.join("\n")}
                  onChange={(ev) => updExp(i, { bullets: ev.target.value.split("\n") })}
                  onBlur={(ev) => updExp(i, { bullets: ev.target.value.split("\n").map((b) => b.trim()).filter(Boolean) })}
                  className={inputCls} />
              </label>
            </Card>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-medium">Education</h3>
          <Button type="button" variant="secondary" onClick={() => setEdu((x) => [...x, { school: "", degree: "", start: "", end: "" }])}>
            <Plus size={14} /> Add
          </Button>
        </div>
        {edu.map((e, i) => (
          <Card key={i} className="mb-3 grid grid-cols-6 gap-3 p-5">
            <label className="col-span-3"><Label>Degree</Label><input value={e.degree} onChange={(ev) => updEdu(i, { degree: ev.target.value })} className={inputCls} /></label>
            <label className="col-span-3"><Label>School</Label><input value={e.school} onChange={(ev) => updEdu(i, { school: ev.target.value })} className={inputCls} /></label>
            <label><Label>Start</Label><input value={e.start} onChange={(ev) => updEdu(i, { start: ev.target.value })} className={inputCls} /></label>
            <label><Label>End</Label><input value={e.end} onChange={(ev) => updEdu(i, { end: ev.target.value })} className={inputCls} /></label>
            <div className="col-span-4 flex items-end justify-end">
              <button type="button" onClick={() => setEdu((x) => x.filter((_, j) => j !== i))} className="mb-2 text-faint hover:text-rose-600" aria-label="Remove"><Trash2 size={15} /></button>
            </div>
          </Card>
        ))}
      </div>

      <Footer pending={pending} state={state} />
    </form>
  );
}
