import { requirePageIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { AppProvider } from "@/components/app-provider";
import { AppShell } from "@/components/app-shell";
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const identity = await requirePageIdentity();
  return (
    <AppProvider
      identity={identity}
      initialSettings={repository.settings(identity.userId)}
    >
      <AppShell>{children}</AppShell>
    </AppProvider>
  );
}
