import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  listUserNotificationsFromStore,
  markUserNotificationsReadInStore,
} from "@/lib/server-enhancement-store";
import { isSameOriginRequest, rateLimiter, readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi diperlukan." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  const rl = rateLimiter.check(`notifications-get:${actor.id}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, error: "Terlalu banyak permintaan." }, { status: 429 });
  }
  const notifications = await listUserNotificationsFromStore(actor.id, 60);
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  return NextResponse.json(
    { ok: true, notifications, unreadCount },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Sesi autentikasi diperlukan." }, { status: 401 });
  }
  const parsed = await readJsonBodyBounded(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const mode = parsed.data.all === true ? "all" : null;
  const ids = Array.isArray(parsed.data.ids)
    ? parsed.data.ids.map((x) => String(x)).filter(Boolean)
    : [];
  await markUserNotificationsReadInStore(actor.id, mode || ids);
  const notifications = await listUserNotificationsFromStore(actor.id, 60);
  return NextResponse.json(
    {
      ok: true,
      notifications,
      unreadCount: notifications.filter((n) => !n.isRead).length,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
