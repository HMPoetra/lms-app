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
