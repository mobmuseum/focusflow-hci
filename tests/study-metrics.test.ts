import { expect, it } from "vitest";
import { completionMetrics, focusMetrics } from "@/lib/study-metrics";
it("merges overlapping tabs, stops at off-task transitions and caps missing heartbeats", () => {
  const metrics = focusMetrics(
    [
      { at: 0, tabId: "a", active: true },
      { at: 5000, tabId: "a", active: true },
      { at: 10000, tabId: "a", active: false },
      { at: 4000, tabId: "b", active: true },
      { at: 9000, tabId: "b", active: false },
      { at: 20000, tabId: "a", active: true },
      { at: 60000, tabId: "a", active: false },
    ],
    0,
    60000,
  );
  expect(metrics).toMatchObject({
    activeMs: 25000,
    longestFocusMs: 15000,
    focusBouts: 2,
    cappedGaps: 1,
  });
});
it("excludes already-finished and newly-added steps; removed steps cannot inflate completion", () => {
  expect(
    completionMetrics(
      [
        { id: "old", completed: true },
        { id: "a", completed: false },
        { id: "b", completed: false },
      ],
      [
        { id: "old", completed: true },
        { id: "a", completed: true },
        { id: "new", completed: true },
      ],
    ),
  ).toEqual({
    eligibleSteps: 2,
    completedSteps: 1,
    removedSteps: 1,
    completionRate: 0.5,
  });
  expect(completionMetrics([], []).completionRate).toBeNull();
});
