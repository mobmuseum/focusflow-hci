import { requirePageIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { AppProvider } from "@/components/app-provider";
import { AppShell } from "@/components/app-shell";
import { AdaptiveProvider } from "@/components/adaptive/adaptive-provider";
import { adaptiveRepository } from "@/lib/server/adaptive-repository";
import { StudyProvider } from "@/components/study/study-provider";
import { studyRepository } from "@/lib/server/study-repository";
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const identity = await requirePageIdentity();
  const studyStatus = await studyRepository.status(identity);
  return (
    <AppProvider
      identity={identity}
      initialSettings={await repository.settings(identity.userId)}
      initialStudyStatus={studyStatus}
    >
      <AdaptiveProvider
        initialPreferences={await adaptiveRepository.preferences(
          identity.userId,
        )}
      >
        <StudyProvider>
          <AppShell>{children}</AppShell>
        </StudyProvider>
      </AdaptiveProvider>
    </AppProvider>
  );
}
