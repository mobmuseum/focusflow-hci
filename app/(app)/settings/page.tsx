import { ConditionControl } from "@/components/condition-control";
import { SettingsWorkspace } from "@/components/reader/settings-workspace";
import { AdaptiveSettings } from "@/components/adaptive/adaptive-settings";
export default function SettingsPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-6xl px-4 py-10 sm:px-8"
    >
      <p className="eyebrow text-secondary">Make room for your reading</p>
      <h1 className="mt-3 text-3xl font-bold">Reading preferences</h1>
      <p className="mt-3 text-muted-foreground">
        Your preferences are saved to your local profile.
      </p>
      <SettingsWorkspace />
      <AdaptiveSettings />
      <ConditionControl
        enabled={process.env.ALLOW_CONDITION_SWITCH === "true"}
      />
    </main>
  );
}
