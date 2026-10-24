export const METRIC_VERSION = "study-metrics-v1";
export interface ActivityObservation {
  at: number;
  tabId: string;
  active: boolean;
}
export function focusMetrics(
  observations: ActivityObservation[],
  start: number,
  end: number,
) {
  const byTab = new Map<string, ActivityObservation[]>();
  for (const item of observations) {
    if (!Number.isFinite(item.at) || item.at < start || item.at > end) continue;
    const values = byTab.get(item.tabId) ?? [];
    values.push(item);
    byTab.set(item.tabId, values);
  }
  const intervals: [number, number][] = [];
  let cappedGaps = 0;
  for (const values of byTab.values()) {
    values.sort((a, b) => a.at - b.at || Number(a.active) - Number(b.active));
    values.forEach((value, index) => {
      if (!value.active) return;
      const next = values[index + 1]?.at ?? Math.min(end, value.at + 5000);
      if (next - value.at > 15000) cappedGaps++;
      const until = Math.min(end, next, value.at + 15000);
      if (until > value.at) intervals.push([value.at, until]);
    });
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const bouts: [number, number][] = [];
  for (const interval of intervals) {
    const previous = bouts.at(-1);
    if (previous && interval[0] <= previous[1])
      previous[1] = Math.max(previous[1], interval[1]);
    else bouts.push([...interval]);
  }
  const durations = bouts.map(([from, to]) => to - from);
  return {
    activeMs: durations.reduce((sum, value) => sum + value, 0),
    longestFocusMs: Math.max(0, ...durations),
    focusBouts: durations.length,
    meanFocusMs: durations.length
      ? Math.round(
          durations.reduce((sum, value) => sum + value, 0) / durations.length,
        )
      : 0,
    cappedGaps,
    observations: observations.length,
  };
}
export interface StepSnapshot {
  id: string;
  completed: boolean;
}
export function completionMetrics(
  initial: StepSnapshot[],
  final: StepSnapshot[],
) {
  const eligible = initial.filter((step) => !step.completed);
  const completed = eligible.filter((step) =>
    final.some((last) => last.id === step.id && last.completed),
  ).length;
  return {
    eligibleSteps: eligible.length,
    completedSteps: completed,
    removedSteps: eligible.filter(
      (step) => !final.some((last) => last.id === step.id),
    ).length,
    completionRate: eligible.length ? completed / eligible.length : null,
  };
}
