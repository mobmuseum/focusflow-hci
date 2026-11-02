"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { track, flushTelemetry } from "@/lib/telemetry";
export function LoginForm() {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [error, setError] = useState("");
  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    const data = event
      ? Object.fromEntries(new FormData(event.currentTarget))
      : {};
    const action = event ? mode : "guest";
    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...data }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error);
      }
      track("auth_completed", {
        method: action === "login" ? "password" : action,
      });
      await flushTelemetry();
      window.location.assign("/dashboard");
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === "TimeoutError"
          ? "Sign-in took too long. Please try again. If you just created an account, choose Sign in."
          : cause instanceof Error
            ? cause.message
            : "Could not sign in. Please try again.",
      );
      setBusy(false);
    }
  }
  return (
    <section className="panel p-6 sm:p-9" aria-labelledby="login-title">
      <h2 id="login-title" className="text-2xl font-bold">
        {mode === "register" ? "Make yourself at home" : "Welcome back"}
      </h2>
      <p className="mt-2 text-muted-foreground">
        {mode === "register"
          ? "Create an account to keep your reading together."
          : "Pick up your reading where you left it."}
      </p>
      <form method="post" onSubmit={submit} className="mt-7 space-y-5">
        {mode === "register" && (
          <label className="block text-sm font-semibold">
            Name
            <input
              className="field mt-2"
              name="displayName"
              autoComplete="nickname"
              maxLength={60}
              disabled={!ready || busy}
              required
            />
          </label>
        )}
        <label className="block text-sm font-semibold">
          Email
          <input
            className="field mt-2"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            disabled={!ready || busy}
            required
          />
        </label>
        <label className="block text-sm font-semibold">
          Password
          <input
            className="field mt-2"
            name="password"
            type="password"
            autoComplete={
              mode === "register" ? "new-password" : "current-password"
            }
            minLength={10}
            maxLength={128}
            disabled={!ready || busy}
            required
          />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            At least 10 characters.
          </span>
        </label>
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
        <Button className="w-full" disabled={busy || !ready}>
          {busy
            ? "Opening your workspace…"
            : mode === "register"
              ? "Create account"
              : "Sign in"}
        </Button>
      </form>
      <Button
        variant="ghost"
        className="mt-3 w-full"
        disabled={busy || !ready}
        onClick={() => {
          setMode(mode === "register" ? "login" : "register");
          setError("");
        }}
      >
        {mode === "register"
          ? "Already have an account? Sign in"
          : "New here? Create an account"}
      </Button>
      <div className="my-5 border-t" />
      <Button
        variant="outline"
        className="w-full"
        disabled={busy || !ready}
        onClick={() => void submit()}
      >
        Continue on this device
      </Button>
      <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
        Device access lasts 30 days. Create an account if you want to sign back
        in after signing out.
      </p>
    </section>
  );
}
