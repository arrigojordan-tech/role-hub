import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Container, PageHeader } from "@/components/ui";
import { ProfileForm, type Profile } from "./profile-form";
import { FiltersForm, type Filters } from "./filters-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireOwner();
  const supabase = await createClient();
  const [p, s] = await Promise.all([
    supabase.from("profile").select("*").eq("id", 1).maybeSingle(),
    supabase.from("settings").select("*").eq("id", 1).maybeSingle(),
  ]);
  return (
    <Container>
      <PageHeader title="Settings" description="Your profile and the hard filters used by Discover and scoring." />
      {!p.data || !s.data ? (
        <p className="text-sm text-muted">Profile or settings row missing. Run supabase/seed.sql.</p>
      ) : (
        <div className="space-y-12">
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
