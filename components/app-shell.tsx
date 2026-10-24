"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { track, flushTelemetry } from "@/lib/telemetry";
import { cn } from "@/lib/utils";
import { useSessionStore } from "@/stores/session";
import { conditionPolicy } from "@/lib/condition";
import { changeFocusMode } from "@/lib/focus-mode";
import { FocusModeToggle } from "@/components/focus-mode-toggle";
import { useAdaptive } from "@/components/adaptive/adaptive-provider";
import { DensityControls } from "@/components/adaptive/density-controls";
import { BreakPrompt } from "@/components/adaptive/break-prompt";
import { StudySessionBar } from "@/components/study/study-session-bar";
export function AppShell({ children }: { children: React.ReactNode }) {
  const { identity, ready, saveError, retry } = useApp();
  const path = usePathname();
  const adaptive = useAdaptive();
  const minimal = adaptive.density === "minimal";
  const focusMode = useSessionStore((state) => state.focusMode);
  const focused =
    conditionPolicy(identity.participant.condition).focusMode && focusMode;
  const previousPath = useRef(path);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!header.current) return;
    const element = header.current;
    const updateHeight = () =>
      document.documentElement.style.setProperty(
        "--header-height",
        `${Math.ceil(element.getBoundingClientRect().height)}px`,
      );
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(element);
    return () => observer.disconnect();
  }, [focused, minimal]);
  useEffect(() => {
    if (previousPath.current !== path && useSessionStore.getState().focusMode)
      changeFocusMode(
        false,
        previousPath.current.startsWith("/read/") ? "reader" : "tasks",
        "navigation",
      );
    previousPath.current = path;
  }, [path]);
  useEffect(() => {
    if (!focused) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        changeFocusMode(
          false,
          path.startsWith("/read/") ? "reader" : "tasks",
          "escape",
        );
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [focused, path]);
  useEffect(() => {
    track("page_viewed", {
      page: path.startsWith("/read/")
        ? "reader"
        : path === "/settings"
          ? "settings"
          : path.startsWith("/study")
            ? "study"
            : path.startsWith("/tasks")
              ? "tasks"
              : "dashboard",
    });
  }, [path]);
  async function signOut() {
    track("signed_out", {});
    await flushTelemetry();
    const response = await fetch("/api/auth", { method: "DELETE" });
    if (response.ok) window.location.assign("/login");
  }
  return (
    <>
      {focused || minimal ? (
        <header
          ref={header}
          className="sticky top-0 z-40 border-b bg-background"
        >
          <div className="mx-auto flex min-h-[76px] max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
            <span className="font-bold text-primary">
              FocusFlow · {focused ? "Focus mode" : "Minimal layout"}
            </span>
            <div className="flex flex-wrap gap-2">
              {minimal && (
                <Button
                  variant="outline"
                  disabled={adaptive.busy}
                  onClick={() => void adaptive.selectDensity("full", "escape")}
                >
                  Return to Full
                </Button>
              )}
              {focused && (
                <FocusModeToggle
                  page={path.startsWith("/read/") ? "reader" : "tasks"}
                  exit
                />
              )}
            </div>
          </div>
        </header>
      ) : (
        <header
          ref={header}
          className="sticky top-0 z-40 border-b bg-background"
        >
          <div className="mx-auto flex min-h-[76px] max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-8 lg:px-10">
            <Link
              href="/dashboard"
              className="flex min-h-11 items-center gap-2.5 text-xl font-bold tracking-tight text-primary sm:text-2xl"
            >
              <span className="rounded-md bg-primary p-2 text-primary-foreground">
                <Icon name="book" />
              </span>
              FocusFlow
            </Link>
            <nav
              aria-label="Main navigation"
              className="order-3 flex w-full flex-wrap items-center gap-x-5 gap-y-1 text-sm sm:order-none sm:w-auto sm:flex-1 sm:pl-4"
            >
              <Link
                href="/dashboard"
                aria-current={path === "/dashboard" ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center border-b-2 border-transparent",
                  path === "/dashboard"
                    ? "border-primary font-semibold text-primary"
                    : "text-muted-foreground",
                )}
              >
                My documents
              </Link>
              <Link
                href="/tasks"
                aria-current={path.startsWith("/tasks") ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center border-b-2 border-transparent",
                  path.startsWith("/tasks")
                    ? "border-primary font-semibold text-primary"
                    : "text-muted-foreground",
                )}
              >
                Tasks
              </Link>
              <Link
                href="/settings"
                aria-current={path === "/settings" ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center border-b-2 border-transparent",
                  path === "/settings"
                    ? "border-primary font-semibold text-primary"
                    : "text-muted-foreground",
                )}
              >
                Preferences
              </Link>
            </nav>
            <Link
              href={identity.researcher ? "/study/researcher" : "/study"}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary"
            >
              {identity.researcher ? "Researcher" : "Study"}
            </Link>
            <div className="flex items-center gap-2 sm:gap-4">
              <span className="hidden rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground sm:inline-flex">
                {identity.participant.condition === "baseline"
                  ? "Plain reader"
                  : "Your pace, your space"}
              </span>
              <span
                className="flex h-9 w-9 items-center justify-center rounded-full bg-tint text-sm font-bold text-primary"
                aria-label={`Signed in as ${identity.displayName}`}
              >
                {identity.displayName.slice(0, 2).toUpperCase()}
              </span>
              <Button
                variant="ghost"
                disabled={!ready}
                onClick={() => void signOut()}
                aria-label="Sign out"
                className="px-2.5"
              >
                <Icon name="logout" />
              </Button>
            </div>
          </div>
        </header>
      )}
      <DensityControls />
      <StudySessionBar />
      <BreakPrompt />
      {saveError && (
        <div
          className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3 text-sm"
          role="alert"
        >
          {saveError}
          <Button variant="outline" onClick={retry}>
            Retry save
          </Button>
        </div>
      )}
      {children}
    </>
  );
}
