import { requireOwner } from "@/lib/auth";
import { Container, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Pipeline" };

export default async function Page() {
  await requireOwner();
  return (
    <Container wide>
      <PageHeader title="Pipeline" description="Every application, from saved to offer." />
      <Empty title="Coming in step 4">Stages, conversion rates and a timeline per role.</Empty>
    </Container>
  );
}
