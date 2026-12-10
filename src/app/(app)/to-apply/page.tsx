import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "To apply" };

export default async function Page() {
  await requireOwner();
  return (
    <Container wide>
      <PageHeader title="To apply" description="Saved roles waiting for an application or an intro." />
      <Empty title="Coming in step 4">Strong fits from Discover and Autopilot land here.</Empty>
    </Container>
  );
}
