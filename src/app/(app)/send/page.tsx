import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Send email" };

export default async function Page() {
  await requireOwner();
  return (
    <Container>
      <PageHeader title="Send email" description="AI drafts you review and approve before anything is sent." />
      <Empty title="Coming in step 5">Nothing is sent without your explicit approval.</Empty>
    </Container>
  );
}
