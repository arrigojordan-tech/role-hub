import { NextResponse, type NextRequest } from "next/server";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { applyEdits, type BulletEdit } from "@/lib/tailor/prompt";
import { coverPdf, resumePdf } from "@/lib/tailor/pdf";
import { PROFILE_COLS } from "@/lib/tailor/run";
import type { Profile } from "@/lib/scoring/prompt";

export const runtime = "nodejs";

const slug = (s: string) => s.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** PDF of the tailored resume (accepted edits only), or ?doc=cover for the cover note. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await requireOwner();
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: t }, { data: profile }] = await Promise.all([
    supabase.from("tailored_resumes").select("summary, bullet_edits, cover_note, application:applications(company_name, role_title)").eq("id", id).maybeSingle(),
    supabase.from("profile").select(PROFILE_COLS).eq("id", 1).single(),
  ]);
  if (!t || !profile) return NextResponse.json({ error: "not found" }, { status: 404 });
  const app = t.application as unknown as { company_name: string; role_title: string } | null;
  const doc = applyEdits(profile as Profile & { links: Record<string, string> }, t.summary, t.bullet_edits as BulletEdit[]);
  const cover = request.nextUrl.searchParams.get("doc") === "cover";
  if (cover && !t.cover_note) return NextResponse.json({ error: "no cover note" }, { status: 404 });
  const buf = cover
    ? await coverPdf(doc, t.cover_note!, { company: app?.company_name ?? "", role: app?.role_title ?? "" })
    : await resumePdf(doc);
  const name = `${slug(doc.name)}-${cover ? "Cover-note" : "Resume"}${app ? `-${slug(app.company_name)}` : ""}.pdf`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "private, no-store",
    },
  });
}
