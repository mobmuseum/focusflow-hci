import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { randomUUID, webcrypto } from "node:crypto";
import { telemetryEventSchema } from "@/lib/telemetry-schema";
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("window", {});
  const { setTelemetrySession } = await import("@/lib/telemetry");
  setTelemetrySession(randomUUID());
});
afterEach(() => {
  vi.unstubAllGlobals();
});
it("sends valid authentication events when randomUUID is unavailable", async () => {
  vi.stubGlobal("crypto", {
    getRandomValues: webcrypto.getRandomValues.bind(webcrypto),
  });
  const fetchMock = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
  const { track, flushTelemetry } = await import("@/lib/telemetry");
  expect(() => track("auth_completed", { method: "register" })).not.toThrow();
  expect(() => track("auth_completed", { method: "guest" })).not.toThrow();
  expect(await flushTelemetry()).toBe(true);
  const events = JSON.parse(fetchMock.mock.calls[0]?.[1].body).events;
  expect(events).toHaveLength(2);
  for (const event of events) {
    expect(telemetryEventSchema.safeParse(event).success).toBe(true);
    expect(event.id[14]).toBe("4");
    expect(event.id[19]).toMatch(/[89ab]/);
  }
  expect(events[0].id).not.toBe(events[1].id);
});
it("does not interrupt an action when browser crypto is unavailable", async () => {
  vi.stubGlobal("crypto", undefined);
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const { track, flushTelemetry } = await import("@/lib/telemetry");
  expect(() => track("auth_completed", { method: "guest" })).not.toThrow();
  expect(await flushTelemetry()).toBe(true);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("allowlists user import metadata and excludes account details", async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
  const { track, flushTelemetry } = await import("@/lib/telemetry");
  track("study_users_import", { action: "create", format: "csv", count: 2 });
  await flushTelemetry();
  const event = JSON.parse(fetchMock.mock.calls[0]![1].body).events[0];
  expect(event.payload).toEqual({ action: "create", format: "csv", count: 2 });
  for (const field of ["email", "displayName", "password", "text", "fileName"])
    expect(
      telemetryEventSchema.safeParse({
        ...event,
        payload: { ...event.payload, [field]: "private" },
      }).success,
    ).toBe(false);
});
it("does not collect before a study session and clears queued events on withdrawal", async () => {
  const send = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", send);
  const { setTelemetrySession, track, flushTelemetry } =
    await import("@/lib/telemetry");
  setTelemetrySession(null);
  track("page_viewed", { page: "reader" });
  await flushTelemetry();
  expect(send).not.toHaveBeenCalled();
  setTelemetrySession(randomUUID());
  track("page_viewed", { page: "reader" });
  setTelemetrySession(null);
  await flushTelemetry();
  expect(send).not.toHaveBeenCalled();
});
it("aligns event timestamps to server time when the device clock differs", async () => {
  const send = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", send);
  const { setTelemetryClock, track, flushTelemetry } =
    await import("@/lib/telemetry");
  const expected = Date.now() - 3600000;
  setTelemetryClock(expected);
  track("page_viewed", { page: "study" });
  await flushTelemetry();
  const actual = JSON.parse(send.mock.calls[0]![1].body).events[0].timestamp;
  expect(Math.abs(Date.parse(actual) - expected)).toBeLessThan(1000);
});
it("drains every queued batch before a condition can change", async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
  const { track, flushTelemetry } = await import("@/lib/telemetry");
  for (let index = 0; index < 45; index++)
    track("page_viewed", { page: "reader" });
  expect(await flushTelemetry()).toBe(true);
  const batches = fetchMock.mock.calls.map(
    (call) => JSON.parse(call[1].body).events,
  );
  expect(batches.map((batch) => batch.length)).toEqual([20, 20, 5]);
  expect(new Set(batches.flat().map((event) => event.id)).size).toBe(45);
});
it("retains event IDs on network failure and retries successfully", async () => {
  const fetchMock = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
  const { track, flushTelemetry } = await import("@/lib/telemetry");
  track("page_viewed", { page: "settings" });
  expect(await flushTelemetry()).toBe(false);
  expect(await flushTelemetry()).toBe(true);
  expect(fetchMock.mock.calls[0]?.[1].body).toBe(
    fetchMock.mock.calls[1]?.[1].body,
  );
});
it("flushes all queued pagehide batches using metadata-only beacons", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  const beacon = vi.fn().mockReturnValue(true);
  vi.stubGlobal("navigator", { sendBeacon: beacon });
  const { track, flushTelemetry } = await import("@/lib/telemetry");
  for (let index = 0; index < 60; index++)
    track("page_viewed", { page: "reader" });
  await flushTelemetry();
  expect(await flushTelemetry(true)).toBe(true);
  const batches = await Promise.all(
    beacon.mock.calls.map(
      async (call) => JSON.parse(await (call[1] as Blob).text()).events,
    ),
  );
  expect(batches.map((batch) => batch.length)).toEqual([40, 20]);
  expect(JSON.stringify(batches)).not.toContain("document text");
});

it("keeps personal document activity out of study events while retaining off-task observations and assessment events", async () => {
  const send = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", send);
  const studyDoc = randomUUID();
  const personalDoc = randomUUID();
  const location = { pathname: `/read/${personalDoc}` };
  vi.stubGlobal("window", { location });
  const { setTelemetrySession, track, flushTelemetry } =
    await import("@/lib/telemetry");
  const id = randomUUID();
  setTelemetrySession(id, { docId: studyDoc, taskId: null, status: "active" });
  track("workspace_condition_changed", {
    condition: "focusflow",
    source: "personal",
  });
  track("page_viewed", { page: "reader" });
  track("study_activity", {
    tabId: randomUUID(),
    active: false,
    reason: "outside",
  });
  location.pathname = `/read/${studyDoc}`;
  track("page_viewed", { page: "reader" });
  setTelemetrySession(id, {
    docId: studyDoc,
    taskId: null,
    status: "assessment",
  });
  track("workspace_condition_changed", {
    condition: "focusflow",
    source: "personal",
  });
  location.pathname = "/study";
  track("study_tlx_submitted", {});
  await flushTelemetry();
  const events = JSON.parse(send.mock.calls[0]![1].body).events;
  expect(events.map((event: { type: string }) => event.type)).toEqual([
    "study_activity",
    "page_viewed",
    "study_tlx_submitted",
  ]);
  expect(JSON.stringify(events)).not.toContain(personalDoc);
});
