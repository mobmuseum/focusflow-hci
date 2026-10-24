"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { advancePacing, type ActivitySignals } from "@/lib/adaptive-engine";

const emptySignals: ActivitySignals = {
  idleSeconds: 0,
  tabBlurs: 0,
  scrollReversals: 0,
};
export function useStudyActivity(enabled: boolean) {
  const clock = useRef({ lastTick: 0, checkinMs: 0, focusMs: 0 });
  const lastActivity = useRef(0);
  const blurs = useRef<number[]>([]);
  const reversals = useRef<number[]>([]);
  const away = useRef<number | null>(null);
  const breakStart = useRef<number | null>(null);
  const [snapshot, setSnapshot] = useState({
    checkinMs: 0,
    focusMs: 0,
    breakSeconds: 0,
    onBreak: false,
    signals: emptySignals,
  });
  const [returned, setReturned] = useState<{
    id: number;
    reason: "break" | "away";
  } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let focused = true;
    let lastY = window.scrollY;
    let direction = 0;
    let directionAt = 0;
    clock.current.lastTick = Date.now();
    lastActivity.current = Date.now();
    const tick = () => {
      const now = Date.now();
      clock.current = advancePacing(
        clock.current,
        now,
        lastActivity.current,
        focused &&
          document.visibilityState === "visible" &&
          breakStart.current === null,
      );
      blurs.current = blurs.current.filter((time) => time > now - 300000);
      reversals.current = reversals.current.filter(
        (time) => time > now - 300000,
      );
      setSnapshot({
        ...clock.current,
        onBreak: breakStart.current !== null,
        breakSeconds:
          breakStart.current === null
            ? 0
            : Math.min(86400, Math.floor((now - breakStart.current) / 1000)),
        signals: {
          idleSeconds: Math.min(
            86400,
            Math.floor(Math.max(0, now - lastActivity.current) / 1000),
          ),
          tabBlurs: Math.min(1000, blurs.current.length),
          scrollReversals: Math.min(1000, reversals.current.length),
        },
      });
    };
    const input = () => {
      clock.current = advancePacing(
        clock.current,
        Date.now(),
        lastActivity.current,
        focused &&
          document.visibilityState === "visible" &&
          breakStart.current === null,
      );
      lastActivity.current = Date.now();
    };
    const leave = () => {
      tick();
      focused = false;
      if (away.current === null) {
        away.current = Date.now();
        blurs.current.push(Date.now());
      }
    };
    const enter = () => {
      if (document.visibilityState !== "visible") return;
      if (
        away.current !== null &&
        Date.now() - away.current >= 60000 &&
        breakStart.current === null
      )
        setReturned({ id: Date.now(), reason: "away" });
      away.current = null;
      focused = true;
      lastActivity.current = Date.now();
      clock.current.lastTick = Date.now();
      tick();
    };
    const visibility = () =>
      document.visibilityState === "hidden" ? leave() : enter();
    const scroll = () => {
      input();
      const delta = window.scrollY - lastY;
      if (Math.abs(delta) < 48) return;
      const next = Math.sign(delta);
      if (
        direction !== 0 &&
        next !== direction &&
        Date.now() - directionAt >= 500
      ) {
        reversals.current.push(Date.now());
        directionAt = Date.now();
      }
      direction = next;
      lastY = window.scrollY;
    };
    document.addEventListener("pointerdown", input, { passive: true });
    document.addEventListener("keydown", input);
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("blur", leave);
    window.addEventListener("focus", enter);
    document.addEventListener("visibilitychange", visibility);
    const interval = setInterval(tick, 1000);
    tick();
    return () => {
      tick();
      clearInterval(interval);
      document.removeEventListener("pointerdown", input);
      document.removeEventListener("keydown", input);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", enter);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [enabled]);
  const resetCheckin = useCallback(() => {
    clock.current.checkinMs = 0;
  }, []);
  const resetBreak = useCallback((snoozeMinutes = 0, intervalMinutes = 25) => {
    clock.current.focusMs = snoozeMinutes
      ? Math.max(0, (intervalMinutes - snoozeMinutes) * 60000)
      : 0;
  }, []);
  const startBreak = useCallback(() => {
    breakStart.current = Date.now();
    setSnapshot((value) => ({ ...value, onBreak: true, breakSeconds: 0 }));
  }, []);
  const endBreak = useCallback(() => {
    const duration =
      breakStart.current === null
        ? 0
        : Math.min(86400, Math.floor((Date.now() - breakStart.current) / 1000));
    breakStart.current = null;
    clock.current.focusMs = 0;
    clock.current.lastTick = Date.now();
    lastActivity.current = Date.now();
    setSnapshot((value) => ({ ...value, onBreak: false, focusMs: 0 }));
    setReturned({ id: Date.now(), reason: "break" });
    return duration;
  }, []);
  return {
    ...snapshot,
    returned,
    resetCheckin,
    resetBreak,
    startBreak,
    endBreak,
  };
}
