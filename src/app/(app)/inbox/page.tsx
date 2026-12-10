import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Inbox" };

export default async function Page() {
  await requireOwner();
  return (
    <Container wide>
      <PageHeader title="Inbox" description="Job-related threads from Gmail." />
      <Empty title="Coming in step 5">Only threads matched to roles and recruiters are synced.</Empty>
    </Container>
  );
}
