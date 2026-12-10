import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Follow-ups" };

export default async function Page() {
  await requireOwner();
  return (
    <Container wide>
      <PageHeader title="Follow-ups" description="Roles with no reply seven days after your last contact." />
      <Empty title="Coming in step 5">Drafted nudges, ready for your approval.</Empty>
    </Container>
  );
}
