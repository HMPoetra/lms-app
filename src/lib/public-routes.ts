/**
 * All Kelas Online routes (`/meetings/[code]`, `/meetings/[code]/live`, etc.)
 * now require authenticated login. Kept returning false for compatibility.
 */
export function isPublicGuestMeetingPage(_pathname: string | null | undefined): boolean {
  return false;
}

/**
 * Matches ONLY the `/quiz/play` code-entry / QR-scan landing page so users can
 * input a code first before being redirected to `/login?next=/quiz/play/[code]`.
 * `/quiz/play/[code]` itself always requires authentication.
 */
export function isPublicQuizCodeEntryPage(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === "/quiz/play" || pathname === "/quiz/play/";
}

/**
 * Alias retained for callers checking whether a quiz route allows unauthenticated
 * shell access (strictly `/quiz/play` code input only; never `/quiz/play/[code]`).
 */
export function isPublicGuestQuizPage(pathname: string | null | undefined): boolean {
  return isPublicQuizCodeEntryPage(pathname);
}

/**
 * All Kelas Online API endpoints now require an authenticated user session.
 */
export function isPublicGuestMeetingApi(
  _pathname: string,
  _method: string
): boolean {
  return false;
}
