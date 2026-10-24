"use client";
import { useEffect, useRef } from "react";
import { useAdaptive } from "@/components/adaptive/adaptive-provider";
import { WorkloadCheckin } from "@/components/adaptive/workload-checkin";
import { Button } from "@/components/ui/button";
import { useSessionStore } from "@/stores/session";
import { track } from "@/lib/telemetry";
import {
  densityExplanations,
  type Density,
  type WorkloadItem,
} from "@/lib/adaptive-engine";

const densities: Density[] = ["full", "reduced", "minimal"];
export function DensityControls() {
  const adaptive = useAdaptive();
  const recoveryAvailable = useSessionStore((state) => state.recoveryAvailable);
  const pair = useRef(0);
  const previousOpen = useRef(false);
  useEffect(() => {
    if (previousOpen.current && !adaptive.checkinOpen) pair.current++;
    previousOpen.current = adaptive.checkinOpen;
  }, [adaptive.checkinOpen]);
  if (!adaptive.enabled || !adaptive.working) return null;
  const items: readonly WorkloadItem[] =
    pair.current % 2 === 0
      ? ["mentalDemand", "effort"]
      : ["frustration", "fatigue"];
  return (
    <div className="border-b bg-background" data-density={adaptive.density}>
      <div className="mx-auto max-w-[1440px] px-4 py-3 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Layout density"
          >
            <span className="mr-1 text-xs font-semibold">Layout</span>
            {densities.map((value) => (
              <Button
                key={value}
                data-density-option={value}
                variant={adaptive.density === value ? "default" : "outline"}
                aria-pressed={adaptive.density === value}
                disabled={adaptive.busy && adaptive.density !== value}
                onClick={() => {
                  if (!adaptive.busy) void adaptive.selectDensity(value);
                }}
                className="px-3 capitalize"
              >
                {value[0]!.toUpperCase() + value.slice(1)}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {recoveryAvailable && (
              <Button
                variant="outline"
                onClick={() => {
                  const card = document.getElementById("reading-recovery");
                  card?.scrollIntoView({ block: "start", behavior: "instant" });
                  card?.focus({ preventScroll: true });
                  const docId = useSessionStore.getState().documentId;
                  if (docId)
                    track("recovery_action", { docId, action: "view" });
                }}
              >
                View welcome-back card
              </Button>
            )}
            <Button
              variant="ghost"
              data-offer-break
              disabled={adaptive.activity.onBreak}
              onClick={() =>
                window.dispatchEvent(new Event("focusflow:offer-break"))
              }
            >
              Take a break
            </Button>
            <Button
              variant="ghost"
              disabled={
                adaptive.busy ||
                adaptive.checkinOpen ||
                adaptive.activity.onBreak
              }
              onClick={() => adaptive.openCheckin()}
            >
              Check in now
            </Button>
            <details className="relative">
              <summary className="flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-sm font-semibold">
                Why this layout?
              </summary>
              <div className="absolute left-0 z-50 mt-2 w-[min(320px,85vw)] rounded-lg border bg-card p-4 text-sm shadow-calm sm:left-auto sm:right-0">
                <p>
                  {adaptive.preferences.mode === "automatic"
                    ? "Automatic changes are on."
                    : "You control the layout. Automatic changes are off."}
                </p>
                <p className="mt-2">
                  {densityExplanations[adaptive.recommendation.reason]}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Activity uses counts only. It cannot tell whether you are
                  paying attention. Automatic changes wait at least two minutes;
                  new check-ins apply immediately.
                </p>
                <Button
                  variant="outline"
                  className="mt-3"
                  disabled={adaptive.busy}
                  onClick={() =>
                    void adaptive.selectDensity(
                      adaptive.recommendation.density,
                      "recommendation",
                    )
                  }
                >
                  Use suggestion: {adaptive.recommendation.density}
                </Button>
                <Button
                  variant="ghost"
                  className="mt-2"
                  disabled={adaptive.busy}
                  onClick={() =>
                    void adaptive.savePreferences({
                      ...adaptive.preferences,
                      mode:
                        adaptive.preferences.mode === "automatic"
                          ? "manual"
                          : "automatic",
                      density: adaptive.density,
                    })
                  }
                >
                  {adaptive.preferences.mode === "automatic"
                    ? "Pause automatic changes"
                    : "Enable automatic changes"}
                </Button>
              </div>
            </details>
          </div>
        </div>
        <p className="sr-only" role="status">
          {adaptive.density} layout.{" "}
          {adaptive.preferences.mode === "automatic"
            ? densityExplanations[adaptive.recommendation.reason]
            : "Manual layout selected."}
        </p>
        {adaptive.hasRecentCheckin &&
          adaptive.preferences.mode === "manual" &&
          adaptive.recommendation.density !== adaptive.density && (
            <p
              className="mt-2 flex flex-wrap items-center gap-2 text-sm"
              role="status"
            >
              Suggested layout: {adaptive.recommendation.density}.
              <Button
                variant="outline"
                disabled={adaptive.busy}
                onClick={() =>
                  void adaptive.selectDensity(
                    adaptive.recommendation.density,
                    "recommendation",
                  )
                }
              >
                Use suggested layout
              </Button>
            </p>
          )}
        {adaptive.error && !adaptive.checkinOpen && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {adaptive.error}
          </p>
        )}
        {adaptive.checkinOpen && (
          <div className="mt-3">
            <WorkloadCheckin key={pair.current} items={items} />
          </div>
        )}
      </div>
    </div>
  );
}
