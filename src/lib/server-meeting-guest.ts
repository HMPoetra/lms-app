import { NextResponse } from "next/server";
import type { UserAccount } from "./lms-types";
import { resolveAuthenticatedUserFromRequest } from "./server-lms-service";

export const GUEST_MEETING_COOKIE = "lms_meeting_guest";

export interface MeetingGuestTokenPayload {
  guestId: string;
  displayName: string;
  exp: number;
}

export function isGuestActor(_actor: Pick<UserAccount, "id"> | null | undefined): boolean {
  return false;
}

export function readGuestMeetingTokenFromRequest(
  _request: Request
): MeetingGuestTokenPayload | null {
  return null;
}

export async function resolveMeetingActorFromRequest(request: Request): Promise<{
  actor: UserAccount;
  isGuest: boolean;
} | null> {
  const user = await resolveAuthenticatedUserFromRequest(request);
  if (user) {
    return { actor: user, isGuest: false };
  }
  return null;
}

export function attachGuestMeetingCookie(
  _response: NextResponse,
  _guestId: string,
  _displayName: string
): void {
  // No-op: guest cookies disabled; all Kelas Online participants must be authenticated.
}
