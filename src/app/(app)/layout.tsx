import { requireOwner } from "@/lib/auth";
import { getShellData } from "@/lib/data/shell";
import { Sidebar } from "@/components/sidebar";
import { ReplyToast } from "@/components/reply-toast";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const owner = await requireOwner();
  const shell = await getShellData();
  return (
    <div className="flex min-h-screen">
      <Sidebar email={owner.email} shell={shell} />
      <main className="min-w-0 flex-1">{children}</main>
      <ReplyToast />
    </div>
  );
}
