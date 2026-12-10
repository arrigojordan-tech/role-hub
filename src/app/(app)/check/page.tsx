import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Check a role" };

export default async function Page() {
  await requireOwner();
  return (
    <Container>
      <PageHeader title="Check a role" description="Paste a posting, careers page or company name for a fit read." />
      <Empty title="Coming in step 3">Company summary, requirements, fit score, gaps and a resume angle.</Empty>
    </Container>
  );
}
