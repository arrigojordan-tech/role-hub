import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Contacts" };

export default async function Page() {
  await requireOwner();
  return (
    <Container wide>
      <PageHeader title="Contacts" description="Your network, matched to companies in the pipeline." />
      <Empty title="Coming in step 6">Import your LinkedIn connections CSV to see who you know where.</Empty>
    </Container>
  );
}
