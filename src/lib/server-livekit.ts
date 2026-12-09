import {
  AccessToken,
  DataPacket_Kind,
  RoomServiceClient,
  TrackSource,
  TrackType,
} from "livekit-server-sdk";
import type { LiveKitDataPacket, VirtualParticipantRole } from "./meeting-types";

export interface LiveKitServerConfig {
  configured: boolean;
  wsUrl: string;
  httpUrl: string;
  apiKey: string;
  apiSecret: string;
  missingVars: string[];
}

function normalizeWsUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (trimmed.startsWith("wss://") || trimmed.startsWith("ws://")) {
    return trimmed;
  }
  if (trimmed.startsWith("https://")) {
    return `wss://${trimmed.slice("https://".length)}`;
  }
  if (trimmed.startsWith("http://")) {
    return `ws://${trimmed.slice("http://".length)}`;
  }
  return `wss://${trimmed}`;
}

function toHttpUrl(wsUrl: string): string {
  if (!wsUrl) return "";
  if (wsUrl.startsWith("wss://")) return `https://${wsUrl.slice("wss://".length)}`;
  if (wsUrl.startsWith("ws://")) return `http://${wsUrl.slice("ws://".length)}`;
  return wsUrl;
}

export function getLiveKitConfig(): LiveKitServerConfig {
  const rawUrl = (
    process.env.LIVEKIT_URL ||
    process.env.NEXT_PUBLIC_LIVEKIT_URL ||
    ""
  ).trim();
  const apiKey = (process.env.LIVEKIT_API_KEY || "").trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET || "").trim();

  const missingVars: string[] = [];
  if (!rawUrl) missingVars.push("LIVEKIT_URL");
  if (!apiKey) missingVars.push("LIVEKIT_API_KEY");
  if (!apiSecret) missingVars.push("LIVEKIT_API_SECRET");

  const wsUrl = normalizeWsUrl(rawUrl);
  const httpUrl = toHttpUrl(wsUrl);
  const configured = missingVars.length === 0 && Boolean(wsUrl);

  return {
    configured,
    wsUrl,
    httpUrl,
    apiKey,
    apiSecret,
    missingVars,
  };
}

export function getPublicLiveKitStatus(): {
  configured: boolean;
  wsUrl: string | null;
  missingVars: string[];
} {
  const cfg = getLiveKitConfig();
  return {
    configured: cfg.configured,
    wsUrl: cfg.configured ? cfg.wsUrl : null,
    missingVars: cfg.missingVars,
  };
}

export function getLiveKitRoomService(): RoomServiceClient | null {
  const cfg = getLiveKitConfig();
  if (!cfg.configured) return null;
  return new RoomServiceClient(cfg.httpUrl, cfg.apiKey, cfg.apiSecret);
}

export interface IssueMeetingTokenParams {
  providerRoomName: string;
  identity: string;
  displayName: string;
  participantRole: VirtualParticipantRole;
  lmsRole: string;
  canShareScreen: boolean;
  ttlSeconds?: number;
}

export async function generateLiveKitMeetingToken(
  params: IssueMeetingTokenParams
): Promise<{ ok: true; token: string; wsUrl: string; expiresInSeconds: number } | { ok: false; error: string }> {
  const cfg = getLiveKitConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      error: `Konfigurasi LiveKit belum lengkap (${cfg.missingVars.join(", ")}). Lengkapi variabel environment LiveKit pada .env.local.`,
    };
  }

  const ttlSeconds = Math.min(Math.max(params.ttlSeconds ?? 7200, 300), 14400);
  const isPrivileged =
    params.participantRole === "host" || params.participantRole === "moderator";

  const publishSources: TrackSource[] = [
    TrackSource.CAMERA,
    TrackSource.MICROPHONE,
  ];
  if (isPrivileged || params.canShareScreen) {
    publishSources.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  }

  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: params.identity,
    name: params.displayName,
    ttl: ttlSeconds,
    metadata: JSON.stringify({
      participantRole: params.participantRole,
      lmsRole: params.lmsRole,
      canShareScreen: isPrivileged || params.canShareScreen,
    }),
  });

  at.addGrant({
    room: params.providerRoomName,
    roomJoin: true,
    roomCreate: isPrivileged,
    roomAdmin: isPrivileged,
    canPublish: true,
    canPublishSources: publishSources,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: false,
  });

  const token = await at.toJwt();
  return {
    ok: true,
    token,
    wsUrl: cfg.wsUrl,
    expiresInSeconds: ttlSeconds,
  };
}

export async function livekitEnsureRoom(
  providerRoomName: string,
  maxParticipants: number,
  roomTitle: string
): Promise<void> {
  const svc = getLiveKitRoomService();
  if (!svc) return;
  try {
    await svc.createRoom({
      name: providerRoomName,
      maxParticipants,
      emptyTimeout: 30 * 60,
      departureTimeout: 60,
      metadata: JSON.stringify({ title: roomTitle }),
    });
  } catch (err) {
    console.warn("[LIVEKIT_CREATE_ROOM_WARN]", err instanceof Error ? err.message : err);
  }
}

export async function livekitDeleteRoom(providerRoomName: string): Promise<void> {
  const svc = getLiveKitRoomService();
  if (!svc) return;
  try {
    await svc.deleteRoom(providerRoomName);
  } catch (err) {
    console.warn("[LIVEKIT_DELETE_ROOM_WARN]", err instanceof Error ? err.message : err);
  }
}

export async function livekitRemoveParticipant(
  providerRoomName: string,
  identity: string
): Promise<void> {
  const svc = getLiveKitRoomService();
  if (!svc) return;
  try {
    await svc.removeParticipant(providerRoomName, identity);
  } catch (err) {
    console.warn("[LIVEKIT_REMOVE_PARTICIPANT_WARN]", err instanceof Error ? err.message : err);
  }
}

export async function livekitMuteParticipantAudio(
  providerRoomName: string,
  identity: string
): Promise<number> {
  const svc = getLiveKitRoomService();
  if (!svc) return 0;
  let mutedCount = 0;
  try {
    const participant = await svc.getParticipant(providerRoomName, identity);
    for (const track of participant.tracks || []) {
      if (track.type === TrackType.AUDIO && track.sid && !track.muted) {
        await svc.mutePublishedTrack(providerRoomName, identity, track.sid, true);
        mutedCount += 1;
      }
    }
  } catch (err) {
    console.warn("[LIVEKIT_MUTE_AUDIO_WARN]", err instanceof Error ? err.message : err);
  }
  return mutedCount;
}

export async function livekitMuteAllParticipantsAudio(
  providerRoomName: string,
  excludeIdentities: Set<string>
): Promise<number> {
  const svc = getLiveKitRoomService();
  if (!svc) return 0;
  let mutedCount = 0;
  try {
    const participants = await svc.listParticipants(providerRoomName);
    for (const p of participants) {
      if (excludeIdentities.has(p.identity)) continue;
      for (const track of p.tracks || []) {
        if (track.type === TrackType.AUDIO && track.sid && !track.muted) {
          try {
            await svc.mutePublishedTrack(providerRoomName, p.identity, track.sid, true);
            mutedCount += 1;
          } catch {
            // ignore per-track race if participant disconnected mid-loop
          }
        }
      }
    }
  } catch (err) {
    console.warn("[LIVEKIT_MUTE_ALL_WARN]", err instanceof Error ? err.message : err);
  }
  return mutedCount;
}

export async function livekitUpdateParticipantPermissions(params: {
  providerRoomName: string;
  identity: string;
  participantRole: VirtualParticipantRole;
  lmsRole: string;
  canShareScreen: boolean;
}): Promise<void> {
  const svc = getLiveKitRoomService();
  if (!svc) return;
  const isPrivileged =
    params.participantRole === "host" || params.participantRole === "moderator";
  const publishSources: TrackSource[] = [
    TrackSource.CAMERA,
    TrackSource.MICROPHONE,
  ];
  if (isPrivileged || params.canShareScreen) {
    publishSources.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  }
  try {
    await svc.updateParticipant(params.providerRoomName, params.identity, {
      metadata: JSON.stringify({
        participantRole: params.participantRole,
        lmsRole: params.lmsRole,
        canShareScreen: isPrivileged || params.canShareScreen,
      }),
      permission: {
        canPublish: true,
        canPublishSources: publishSources,
        canSubscribe: true,
        canPublishData: true,
        canUpdateMetadata: false,
      },
    });
  } catch (err) {
    console.warn(
      "[LIVEKIT_UPDATE_PERMISSIONS_WARN]",
      err instanceof Error ? err.message : err
    );
  }
}

export async function livekitBroadcastPacket(
  providerRoomName: string,
  packet: LiveKitDataPacket,
  destinationIdentities?: string[]
): Promise<void> {
  const svc = getLiveKitRoomService();
  if (!svc) return;
  try {
    const encoded = new TextEncoder().encode(JSON.stringify(packet));
    await svc.sendData(providerRoomName, encoded, DataPacket_Kind.RELIABLE, {
      topic: "mv_meeting_signal",
      ...(destinationIdentities && destinationIdentities.length > 0
        ? { destinationIdentities }
        : {}),
    });
  } catch (err) {
    console.warn("[LIVEKIT_SEND_DATA_WARN]", err instanceof Error ? err.message : err);
  }
}
