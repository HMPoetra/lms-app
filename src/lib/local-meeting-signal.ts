import crypto from "node:crypto";
import { supabaseDelete, supabaseInsert, supabaseSelectLimited } from "./supabase-admin";

export type LocalSignalKind =
  | "hello"
  | "bye"
  | "offer"
  | "answer"
  | "ice"
  | "media_state"
  | "reaction"
  | "raise_hand"
  | "chat"
  | "control";

export interface LocalSignalEnvelope {
  id: string;
  roomId: string;
  roomCode: string;
  kind: LocalSignalKind;
  fromUserId: string;
  toUserId: string | null; // null = broadcast to all room participants
  payload: Record<string, unknown>;
  createdAt: string;
}

type SignalListener = (signal: LocalSignalEnvelope) => void;

interface GlobalLocalBus {
  listenersByRoom: Map<string, Set<SignalListener>>;
  recentByRoom: Map<string, LocalSignalEnvelope[]>;
  lastPruneAt: number;
}

const globalBusStore = globalThis as typeof globalThis & {
  __mvLocalMeetingBus?: GlobalLocalBus;
};

function getGlobalBus(): GlobalLocalBus {
  if (!globalBusStore.__mvLocalMeetingBus) {
    globalBusStore.__mvLocalMeetingBus = {
      listenersByRoom: new Map(),
      recentByRoom: new Map(),
      lastPruneAt: 0,
    };
  }
  return globalBusStore.__mvLocalMeetingBus;
}

export function isLocalRoomProvider(providerRoomName: string | null | undefined): boolean {
  const clean = String(providerRoomName || "").trim();
  return clean.startsWith("local__") || clean.startsWith("local-");
}

export function parseLocalProviderMeta(providerRoomName: string): {
  roomId: string;
  roomCode: string;
} | null {
  if (!providerRoomName.startsWith("local__")) return null;
  const parts = providerRoomName.split("__");
  if (parts.length < 3 || !parts[1] || !parts[2]) return null;
  return { roomId: parts[1], roomCode: parts[2] };
}

export function subscribeLocalRoomSignals(
  roomCode: string,
  listener: SignalListener
): () => void {
  const key = roomCode.toUpperCase();
  const bus = getGlobalBus();
  let set = bus.listenersByRoom.get(key);
  if (!set) {
    set = new Set();
    bus.listenersByRoom.set(key, set);
  }
  set.add(listener);
  return () => {
    const cur = bus.listenersByRoom.get(key);
    if (!cur) return;
    cur.delete(listener);
    if (cur.size === 0) {
      bus.listenersByRoom.delete(key);
    }
  };
}

export async function emitLocalRoomSignal(params: {
  roomId: string;
  roomCode: string;
  kind: LocalSignalKind;
  fromUserId: string;
  toUserId?: string | null;
  payload: Record<string, unknown>;
}): Promise<LocalSignalEnvelope> {
  const createdAt = new Date().toISOString();
  const signal: LocalSignalEnvelope = {
    id: `sig_${crypto.randomUUID()}`,
    roomId: params.roomId,
    roomCode: params.roomCode.toUpperCase(),
    kind: params.kind,
    fromUserId: params.fromUserId,
    toUserId: params.toUserId ? String(params.toUserId) : null,
    payload: params.payload || {},
    createdAt,
  };

  // 1. Instant in-process delivery (<5ms on localhost / LAN single server)
  const bus = getGlobalBus();
  const roomKey = signal.roomCode;
  const ring = bus.recentByRoom.get(roomKey) || [];
  ring.push(signal);
  if (ring.length > 250) {
    ring.splice(0, ring.length - 250);
  }
  bus.recentByRoom.set(roomKey, ring);

  const listeners = bus.listenersByRoom.get(roomKey);
  if (listeners) {
    for (const fn of listeners) {
      try {
        fn(signal);
      } catch {
        // ignore isolated SSE write drop
      }
    }
  }

  // 2. Persist transient signal to Supabase/Postgres for multi-instance serverless fallback
  await supabaseInsert(
    "virtual_room_events",
    [
      {
        id: signal.id,
        room_id: signal.roomId,
        actor_id: signal.fromUserId,
        event_type: "rtc_signal",
        event_payload: JSON.stringify({
          kind: signal.kind,
          toUserId: signal.toUserId,
          payload: signal.payload,
        }),
        created_at: signal.createdAt,
      },
    ],
    { returnRepresentation: false }
  ).catch(() => undefined);

  // Best-effort occasional cleanup of expired WebRTC signaling envelopes (>3 minutes old)
  const nowMs = Date.now();
  if (nowMs - bus.lastPruneAt > 60_000) {
    bus.lastPruneAt = nowMs;
    const cutoffIso = new Date(nowMs - 180_000).toISOString();
    void supabaseDelete("virtual_room_events", [
      ["event_type", "eq.rtc_signal"],
      ["created_at", `lt.${cutoffIso}`],
    ]).catch(() => undefined);
  }

  return signal;
}

export async function readLocalRoomSignalsSince(params: {
  roomId: string;
  roomCode: string;
  viewerUserId: string;
  afterIso?: string;
}): Promise<LocalSignalEnvelope[]> {
  const afterIso = params.afterIso || new Date(Date.now() - 15_000).toISOString();
  const roomKey = params.roomCode.toUpperCase();

  // Read from Postgres (works across serverless instances AND survives restarts)
  const rows = await supabaseSelectLimited<{
    id: string;
    room_id: string;
    actor_id: string | null;
    event_type: string;
    event_payload: string;
    created_at: string;
  }>("virtual_room_events", {
    filters: [
      ["room_id", `eq.${params.roomId}`],
      ["event_type", "eq.rtc_signal"],
      ["created_at", `gt.${afterIso}`],
    ],
    order: "created_at.asc",
    limit: 200,
  }).catch(() => []);

  const parsed: LocalSignalEnvelope[] = [];
  const seenIds = new Set<string>();

  for (const r of rows) {
    let body: { kind?: LocalSignalKind; toUserId?: string | null; payload?: Record<string, unknown> } = {};
    try {
      body = typeof r.event_payload === "string" ? JSON.parse(r.event_payload) : r.event_payload || {};
    } catch {
      body = {};
    }
    const toUserId = body.toUserId ? String(body.toUserId) : null;
    const fromUserId = String(r.actor_id || "");
    if (toUserId && toUserId !== params.viewerUserId && fromUserId !== params.viewerUserId) {
      continue;
    }
    seenIds.add(r.id);
    parsed.push({
      id: r.id,
      roomId: r.room_id,
      roomCode: roomKey,
      kind: (body.kind || "control") as LocalSignalKind,
      fromUserId,
      toUserId,
      payload: body.payload || {},
      createdAt: r.created_at,
    });
  }

  // Merge any ultra-fresh in-memory signals not yet flushed from another concurrent request
  const busRing = getGlobalBus().recentByRoom.get(roomKey) || [];
  for (const sig of busRing) {
    if (seenIds.has(sig.id)) continue;
    if (sig.createdAt <= afterIso) continue;
    if (
      sig.toUserId &&
      sig.toUserId !== params.viewerUserId &&
      sig.fromUserId !== params.viewerUserId
    ) {
      continue;
    }
    parsed.push(sig);
  }

  parsed.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return parsed;
}
