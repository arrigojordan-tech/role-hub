"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { FUNCTIONS, SECTORS, SENIORITY } from "@/lib/labels";

export type FormState = { ok?: boolean; error?: string } | undefined;

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

const Experience = z.array(
  z.object({
    company: z.string().trim().min(1),
    company_blurb: z.string().trim().optional().default(""),
    title: z.string().trim().min(1),
    start: z.string().trim().regex(/^\d{4}(-\d{2})?$/, "Dates look like 2024-01"),
    end: z.string().trim().regex(/^\d{4}(-\d{2})?$/).nullable(),
    bullets: z.array(z.string().trim().min(1)),
  }),
);
const Education = z.array(
  z.object({ school: z.string().trim(), degree: z.string().trim(), start: z.string().trim(), end: z.string().trim() }),
);

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  try {
    const experience = Experience.parse(JSON.parse(String(form.get("experience") ?? "[]")));
    const education = Education.parse(JSON.parse(String(form.get("education") ?? "[]")));
    const full_name = String(form.get("full_name") ?? "").trim();
    if (!full_name) return { error: "Name is required." };
    const supabase = await createClient();
    const { error } = await supabase
      .from("profile")
      .update({
        full_name,
        headline: String(form.get("headline") ?? "").trim() || null,
        base_location: String(form.get("base_location") ?? "").trim() || null,
        summary: String(form.get("summary") ?? "").trim() || null,
        skills: list(form.get("skills")),
        industries: list(form.get("industries")),
        experience,
        education,
      })
      .eq("id", 1);
    if (error) return { error: error.message };
  } catch (e) {
    return { error: e instanceof z.ZodError ? e.issues[0]?.message ?? "Invalid input" : "Couldn't read the form." };
  }
  revalidatePath("/settings");
  return { ok: true };
}

const keys = <T extends readonly (readonly [string, string])[]>(l: T) => l.map(([k]) => k) as [string, ...string[]];

const Filters = z.object({
  accepted_locations: z.array(z.enum(["remote_worldwide", "remote_eu"])),
  show_restricted: z.boolean(),
  min_seniority: z.enum(keys(SENIORITY)),
  target_functions: z.array(z.enum(keys(FUNCTIONS))),
  target_sectors: z.array(z.enum(keys(SECTORS))),
  comp_floor: z.number().int().positive().nullable(),
  comp_currency: z.string().trim().length(3),
});

export async function saveFilters(_: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const floor = String(form.get("comp_floor") ?? "").replace(/[^\d]/g, "");
  const parsed = Filters.safeParse({
    accepted_locations: form.getAll("accepted_locations").map(String),
    show_restricted: form.get("show_restricted") === "on",
    min_seniority: String(form.get("min_seniority")),
    target_functions: form.getAll("target_functions").map(String),
    target_sectors: form.getAll("target_sectors").map(String),
    comp_floor: floor ? Number(floor) : null,
    comp_currency: String(form.get("comp_currency") ?? "EUR").toUpperCase(),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const supabase = await createClient();
  const { error } = await supabase.from("settings").update(parsed.data).eq("id", 1);
  if (error) return { error: error.message };
  revalidatePath("/settings");
  return { ok: true };
}
