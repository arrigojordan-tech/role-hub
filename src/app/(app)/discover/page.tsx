import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Discover" };

export default async function Page() {
  await requireOwner();
  return (
    <Container wide>
      <PageHeader title="Discover" description="Roles from every source, ranked against your resume." />
      <Empty title="Coming in step 2">Greenhouse, Lever, Ashby and crypto job feeds, synced daily.</Empty>
    </Container>
  );
}
