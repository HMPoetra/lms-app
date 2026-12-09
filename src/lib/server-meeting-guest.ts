import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { UserAccount } from "./lms-types";
import { resolveAuthenticatedUserFromRequest } from "./server-lms-service";
import { getSigningSecret } from "./server-security";

export const GUEST_MEETING_COOKIE = "lms_meeting_guest";
const GUEST_TOKEN_TTL_SECONDS = 12 * 60 * 60;

export interface MeetingGuestTokenPayload {
  guestId: string;
  displayName: string;
  exp: number;
}

export function isGuestActor(actor: Pick<UserAccount, "id"> | null | undefined): boolean {
  return Boolean(actor && typeof actor.id === "string" && actor.id.startsWith("guest_"));
}

export function createGuestActorAccount(
  guestId: string,
  displayName: string
): UserAccount {
  return {
    id: guestId,
    fullName: displayName,
    email: "",
    phoneNumber: "",
    role: "trainee",
    gender: "Male",
    companyId: 0,
    placementId: 0,
    jobPositionId: 0,
    jobLevelId: 0,
    isActive: true,
    createdAt: "",
  };
}

export function createNewGuestId(): string {
  return `guest_${crypto.randomBytes(8).toString("hex")}`;
}

export function signGuestMeetingToken(guestId: string, displayName: string): string {
  const payload: MeetingGuestTokenPayload = {
    guestId,
    displayName,
    exp: Math.floor(Date.now() / 1000) + GUEST_TOKEN_TTL_SECONDS,
  };
  const encodedBody = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedBody)
    .digest("base64url");
  return `${encodedBody}.${sig}`;
}

export function verifyGuestMeetingToken(token: string): MeetingGuestTokenPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedBody, providedSig] = parts;
  if (!encodedBody || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac("sha256", getSigningSecret())
      .update(encodedBody)
      .digest("base64url");
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const decoded = JSON.parse(
      Buffer.from(encodedBody, "base64url").toString("utf8")
    ) as Partial<MeetingGuestTokenPayload>;
    if (
      typeof decoded.guestId !== "string" ||
      !decoded.guestId.startsWith("guest_") ||
      typeof decoded.displayName !== "string" ||
      !decoded.displayName.trim() ||
      typeof decoded.exp !== "number" ||
      decoded.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return {
      guestId: decoded.guestId,
      displayName: decoded.displayName.trim(),
      exp: decoded.exp,
    };
  } catch {
    return null;
  }
}

function readCookieFromHeader(request: Request, cookieName: string): string {
  const raw = request.headers.get("cookie") || "";
  if (!raw) return "";
  const prefix = `${cookieName}=`;
  const parts = raw.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return "";
}

export function readGuestMeetingTokenFromRequest(
  request: Request
): MeetingGuestTokenPayload | null {
  const token = readCookieFromHeader(request, GUEST_MEETING_COOKIE);
  if (!token) return null;
  return verifyGuestMeetingToken(token);
}

export async function resolveMeetingActorFromRequest(request: Request): Promise<{
  actor: UserAccount;
  isGuest: boolean;
} | null> {
  const user = await resolveAuthenticatedUserFromRequest(request);
  if (user) {
    return { actor: user, isGuest: false };
  }
  const guest = readGuestMeetingTokenFromRequest(request);
  if (guest) {
    return {
      actor: createGuestActorAccount(guest.guestId, guest.displayName),
      isGuest: true,
    };
  }
  return null;
}

export function attachGuestMeetingCookie(
  response: NextResponse,
  guestId: string,
  displayName: string
): void {
  const token = signGuestMeetingToken(guestId, displayName);
  response.cookies.set(GUEST_MEETING_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: GUEST_TOKEN_TTL_SECONDS,
  });
}
