import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Tailor" };

export default async function Page() {
  await requireOwner();
  return (
    <Container>
      <PageHeader title="Tailor" description="Targeted edits to your resume and a short cover note for one role." />
      <Empty title="Coming in step 7">Edits, not a rewrite. Exports to PDF.</Empty>
    </Container>
  );
}
