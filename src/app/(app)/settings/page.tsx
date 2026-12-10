import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Container, PageHeader } from "@/components/ui";
import { ProfileForm, type Profile } from "./profile-form";
import { FiltersForm, type Filters } from "./filters-form";
import { GmailCard } from "./gmail";
import { getGmailStatus } from "@/lib/data/email";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gmail?: string; reason?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const gmail = await getGmailStatus();
  const supabase = await createClient();
  const [p, s] = await Promise.all([
    supabase.from("profile").select("*").eq("id", 1).maybeSingle(),
    supabase.from("settings").select("*").eq("id", 1).maybeSingle(),
  ]);
  return (
    <Container>
      <PageHeader title="Settings" description="Your profile, the hard filters used by Discover and scoring, and Gmail." />
      {!p.data || !s.data ? (
        <p className="text-sm text-muted">Profile or settings row missing. Run supabase/seed.sql.</p>
      ) : (
        <div className="space-y-12">
          <section id="gmail">
            <h2 className="mb-4 font-serif text-[28px]">Gmail</h2>
            <GmailCard status={gmail} result={sp.gmail} reason={sp.reason} />
          </section>
          <section>
            <h2 className="mb-4 font-serif text-[28px]">Hard filters</h2>
            <FiltersForm filters={s.data as Filters} />
          </section>
          <section>
            <h2 className="mb-4 font-serif text-[28px]">Profile</h2>
            <ProfileForm profile={p.data as Profile} />
          </section>
        </div>
      )}
    </Container>
  );
}
