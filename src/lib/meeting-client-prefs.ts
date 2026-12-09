import type { PreJoinPreferences } from "./meeting-types";

const STORAGE_PREFIX = "mv_meeting_prejoin_v1:";

export function savePreJoinPreferences(
  roomCode: string,
  prefs: PreJoinPreferences
): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      `${STORAGE_PREFIX}${roomCode.toUpperCase()}`,
      JSON.stringify(prefs)
    );
  } catch {
    // ignore quota errors
  }
}

export function loadPreJoinPreferences(
  roomCode: string
): PreJoinPreferences | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(
      `${STORAGE_PREFIX}${roomCode.toUpperCase()}`
    );
    if (!raw) return null;
    return JSON.parse(raw) as PreJoinPreferences;
  } catch {
    return null;
  }
}

export function clearPreJoinPasscode(roomCode: string): void {
  const existing = loadPreJoinPreferences(roomCode);
  if (!existing) return;
  const { passcode: _drop, ...rest } = existing;
  void _drop;
  savePreJoinPreferences(roomCode, rest);
}

export function buildMeetingInviteUrl(roomCode: string): string {
  if (typeof window === "undefined") {
    return `/meetings/${encodeURIComponent(roomCode)}`;
  }
  return `${window.location.origin}/meetings/${encodeURIComponent(roomCode)}`;
}
