const RESERVED_MEETING_SEGMENTS = new Set(["create", "manage", "join"]);

/**
 * Matches `/meetings/[code]` and `/meetings/[code]/live` while keeping
 * `/meetings`, `/meetings/create`, `/meetings/manage`, `/meetings/join` protected.
 */
export function isPublicGuestMeetingPage(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const match = pathname.match(/^\/meetings\/([^/]+)(\/live)?\/?$/);
  if (!match) return false;
  const segment = decodeURIComponent(match[1] || "").trim().toLowerCase();
  if (!segment || RESERVED_MEETING_SEGMENTS.has(segment)) return false;
  return true;
}

/**
 * Matches `/quiz/play` and `/quiz/play/[code]` for no-login Quiz / Games / TTS access.
 */
export function isPublicGuestQuizPage(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === "/quiz/play" || pathname.startsWith("/quiz/play/");
}

/**
 * Allows unauthenticated access ONLY to specific room-scoped meeting endpoints
 * (where room handlers still enforce `roomVisibility === "public"` and block
 * private rooms & host moderation actions for non-authenticated guests).
 */
export function isPublicGuestMeetingApi(
  pathname: string,
  method: string
): boolean {
  const upperMethod = method.toUpperCase();
  const baseMatch = pathname.match(/^\/api\/meetings\/([^/]+)$/);
  if (baseMatch) {
    const codeSeg = decodeURIComponent(baseMatch[1] || "").toLowerCase();
    if (!codeSeg || codeSeg === "bulk-delete") return false;
    return upperMethod === "GET";
  }

  const subMatch = pathname.match(
    /^\/api\/meetings\/([^/]+)\/(token|participants|messages|leave|events)(?:\/([^/]+))?$/
  );
  if (!subMatch) return false;
  const subResource = subMatch[2];
  const subId = subMatch[3];

  if (subId) {
    return subResource === "participants" && upperMethod === "POST";
  }

  if (subResource === "participants") return upperMethod === "GET";
  if (subResource === "messages") return upperMethod === "GET" || upperMethod === "POST";
  if (subResource === "token" || subResource === "leave" || subResource === "events") {
    return upperMethod === "POST";
  }
  return false;
}
