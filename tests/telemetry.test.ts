import { afterEach, beforeEach, expect, it, vi } from "vitest";
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("window", {});
});
afterEach(() => {
  vi.unstubAllGlobals();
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
