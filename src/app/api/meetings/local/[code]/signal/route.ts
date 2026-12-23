import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import {
  emitLocalRoomSignal,
  LocalSignalEnvelope,
  LocalSignalKind,
  readLocalRoomSignalsSince,
  subscribeLocalRoomSignals,
} from "@/lib/local-meeting-signal";
import {
  resolveLocalRoomSignalContext,
  touchParticipantHeartbeat,
} from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

const CLIENT_ALLOWED_SIGNAL_KINDS = new Set<LocalSignalKind>([
  "hello",
  "bye",
  "offer",
  "answer",
  "ice",
  "media_state",
  "reaction",
  "raise_hand",
]);

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan untuk sinyal Kelas Online Local." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { code } = await context.params;
  const ctx = await resolveLocalRoomSignalContext(code, actor);
  if (!ctx.ok) {
    return NextResponse.json(
      { ok: false, error: ctx.error },
      { status: ctx.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode");
  const sinceParam = searchParams.get("since") || undefined;

  if (mode === "poll") {
    const signals = await readLocalRoomSignalsSince({
      roomId: ctx.roomId,
      roomCode: ctx.roomCode,
      viewerUserId: actor.id,
      afterIso: sinceParam,
    });
    return NextResponse.json(
      { ok: true, signals, serverTime: new Date().toISOString() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const encoder = new TextEncoder();
  const seenIds = new Set<string>();
  let lastCursor = sinceParam || new Date(Date.now() - 3_000).toISOString();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const sendRaw = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const pushSignal = (sig: LocalSignalEnvelope) => {
        if (closed || seenIds.has(sig.id)) return;
        if (
          sig.toUserId &&
          sig.toUserId !== actor.id &&
          sig.fromUserId !== actor.id
        ) {
          return;
        }
        seenIds.add(sig.id);
        if (seenIds.size > 1000) {
          const first = seenIds.values().next().value;
          if (first) seenIds.delete(first);
        }
        if (sig.createdAt > lastCursor) {
          lastCursor = sig.createdAt;
        }
        sendRaw(`event: signal\ndata: ${JSON.stringify(sig)}\n\n`);
      };

      sendRaw("retry: 2000\n\n");
      sendRaw(
        `event: ready\ndata: ${JSON.stringify({
          ok: true,
          roomCode: ctx.roomCode,
          serverTime: new Date().toISOString(),
        })}\n\n`
      );

      const unsubscribe = subscribeLocalRoomSignals(ctx.roomCode, pushSignal);

      // Catch-up initial signals
      void readLocalRoomSignalsSince({
        roomId: ctx.roomId,
        roomCode: ctx.roomCode,
        viewerUserId: actor.id,
        afterIso: lastCursor,
      }).then((rows) => {
        for (const sig of rows) {
          pushSignal(sig);
        }
      });

      // Fallback delta poll every 2.2s so multi-instance hosts also receive events reliably
      const dbPollTimer = setInterval(() => {
        if (closed) return;
        void readLocalRoomSignalsSince({
          roomId: ctx.roomId,
          roomCode: ctx.roomCode,
          viewerUserId: actor.id,
          afterIso: lastCursor,
        }).then((rows) => {
          for (const sig of rows) {
            pushSignal(sig);
          }
        });
      }, 2200);

      const heartbeatTimer = setInterval(() => {
        if (closed) return;
        sendRaw(`: keepalive ${Date.now()}\n\n`);
      }, 12_000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(dbPollTimer);
        clearInterval(heartbeatTimer);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      request.signal.addEventListener("abort", cleanup, { once: true });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan." },
      { status: 401 }
    );
  }

  const { code } = await context.params;
  const rl = rateLimiter.check(`local-sig:${actor.id}:${code.toUpperCase()}`, 180, 30_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Frekuensi sinyal WebRTC terlalu tinggi." },
      { status: 429 }
    );
  }

  const ctx = await resolveLocalRoomSignalContext(code, actor);
  if (!ctx.ok) {
    return NextResponse.json({ ok: false, error: ctx.error }, { status: ctx.status });
  }
  if (ctx.roomStatus === "ended") {
    return NextResponse.json(
      { ok: false, error: "Kelas Online Local telah diakhiri." },
      { status: 410 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const kindRaw = String(parsed.data.kind || "").trim();
  if (kindRaw === "heartbeat") {
    await touchParticipantHeartbeat(ctx.roomId, actor.id);
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  if (!CLIENT_ALLOWED_SIGNAL_KINDS.has(kindRaw as LocalSignalKind)) {
    return NextResponse.json(
      { ok: false, error: "Jenis sinyal WebRTC lokal tidak valid." },
      { status: 400 }
    );
  }

  const toUserId =
    typeof parsed.data.toUserId === "string" && parsed.data.toUserId.trim()
      ? parsed.data.toUserId.trim()
      : null;
  const payload =
    parsed.data.payload &&
    typeof parsed.data.payload === "object" &&
    !Array.isArray(parsed.data.payload)
      ? (parsed.data.payload as Record<string, unknown>)
      : {};

  const signal = await emitLocalRoomSignal({
    roomId: ctx.roomId,
    roomCode: ctx.roomCode,
    kind: kindRaw as LocalSignalKind,
    fromUserId: actor.id,
    toUserId,
    payload,
  });

  return NextResponse.json({ ok: true, signal }, { status: 200 });
}
