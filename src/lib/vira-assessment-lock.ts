"use client";

import type { QuizAttemptSession } from "./lms-types";

const ACTIVE_LOCK_KEYS = new Set<string>();
export const VIRA_ASSESSMENT_LOCK_EVENT = "vira:assessment-lock";

export function isAssessmentRoutePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === "/quiz/play" || pathname.startsWith("/quiz/play/");
}

export function setViraAssessmentLock(key: string, active: boolean): void {
  if (typeof window === "undefined") return;
  const cleanKey = String(key || "").trim();
  if (!cleanKey) return;
  if (active) {
    ACTIVE_LOCK_KEYS.add(cleanKey);
  } else {
    ACTIVE_LOCK_KEYS.delete(cleanKey);
  }
  window.dispatchEvent(
    new CustomEvent<{ active: boolean; keys: string[] }>(VIRA_ASSESSMENT_LOCK_EVENT, {
      detail: {
        active: ACTIVE_LOCK_KEYS.size > 0,
        keys: Array.from(ACTIVE_LOCK_KEYS),
      },
    })
  );
}

export function hasLocalViraAssessmentLock(): boolean {
  return ACTIVE_LOCK_KEYS.size > 0;
}

export function hasActiveQuizAttemptSession(
  sessions: QuizAttemptSession[] | undefined,
  userId: string | undefined | null
): boolean {
  if (!userId || !Array.isArray(sessions) || sessions.length === 0) return false;
  const nowMs = Date.now();
  return sessions.some((s) => {
    if (s.traineeId !== userId || s.status !== "active") return false;
    const expMs = Date.parse(s.expiresAt);
    return !Number.isFinite(expMs) || expMs > nowMs;
  });
}
