import crypto from "node:crypto";
import { hasPermission } from "./lms-rbac";
import { UserAccount, UserRole } from "./lms-types";
import { appendSingleAuditEntryInDb, formatPostgrestInList } from "./server-db";
import { hashPasswordScrypt, verifyPasswordScryptAsync } from "./server-security";
import {
  escapePostgrestIlikeExact,
  supabaseCount,
  supabaseDelete,
  supabaseInsert,
  SupabaseRequestError,
  supabaseSelectAll,
  supabaseSelectLimited,
  supabaseSelectSingle,
  supabaseUpdate,
  supabaseUpsert,
} from "./supabase-admin";
import { isGuestActor } from "./server-meeting-guest";
import {
  MEETING_REACTIONS,
  MeetingAttendanceIntervalDTO,
  MeetingParticipantAttendanceDTO,
  MeetingReactionKey,
  MeetingSessionDetailDTO,
  MeetingSessionTimelineEventDTO,
  VirtualMessageDTO,
  VirtualMessageType,
  VirtualParticipantDTO,
  VirtualParticipantRole,
  VirtualParticipantStatus,
  VirtualRoomDTO,
  VirtualRoomEngine,
  VirtualRoomStatus,
  VirtualRoomVisibility,
} from "./meeting-types";
import type { LiveKitDataPacket } from "./meeting-types";
import {
  generateLiveKitMeetingToken,
  livekitBroadcastPacket as _lkBroadcastPacket,
  livekitDeleteRoom as _lkDeleteRoom,
  livekitEnsureRoom as _lkEnsureRoom,
  livekitMuteAllParticipantsAudio as _lkMuteAllParticipantsAudio,
  livekitMuteParticipantAudio as _lkMuteParticipantAudio,
  livekitRemoveParticipant as _lkRemoveParticipant,
  livekitUpdateParticipantPermissions as _lkUpdateParticipantPermissions,
} from "./server-livekit";
import {
  emitLocalRoomSignal,
  isLocalRoomProvider,
  LocalSignalKind,
  parseLocalProviderMeta,
} from "./local-meeting-signal";

async function livekitEnsureRoom(
  providerRoomName: string,
  maxParticipants: number,
  roomName: string
): Promise<void> {
  if (isLocalRoomProvider(providerRoomName)) return;
  await _lkEnsureRoom(providerRoomName, maxParticipants, roomName);
}

async function livekitDeleteRoom(providerRoomName: string): Promise<void> {
  if (isLocalRoomProvider(providerRoomName)) {
    const meta = parseLocalProviderMeta(providerRoomName);
    if (meta) {
      await emitLocalRoomSignal({
        roomId: meta.roomId,
        roomCode: meta.roomCode,
        kind: "control",
        fromUserId: "system",
        payload: {
          type: "control",
          action: "room_ended",
          timestamp: Date.now(),
        },
      });
    }
    return;
  }
  await _lkDeleteRoom(providerRoomName);
}

async function livekitUpdateParticipantPermissions(params: {
  providerRoomName: string;
  identity: string;
  participantRole: VirtualParticipantRole;
  lmsRole: string;
  canShareScreen: boolean;
}): Promise<void> {
  if (isLocalRoomProvider(params.providerRoomName)) {
    const meta = parseLocalProviderMeta(params.providerRoomName);
    if (meta) {
      await emitLocalRoomSignal({
        roomId: meta.roomId,
        roomCode: meta.roomCode,
        kind: "control",
        fromUserId: "system",
        payload: {
          type: "control",
          action: "participants_changed",
          targetUserId: params.identity,
          timestamp: Date.now(),
        },
      });
    }
    return;
  }
  await _lkUpdateParticipantPermissions(params);
}

async function livekitRemoveParticipant(
  providerRoomName: string,
  identity: string
): Promise<void> {
  if (isLocalRoomProvider(providerRoomName)) return;
  await _lkRemoveParticipant(providerRoomName, identity);
}

async function livekitMuteParticipantAudio(
  providerRoomName: string,
  identity: string
): Promise<void> {
  if (isLocalRoomProvider(providerRoomName)) return;
  await _lkMuteParticipantAudio(providerRoomName, identity);
}

async function livekitMuteAllParticipantsAudio(
  providerRoomName: string,
  excludeUserIds: Set<string>
): Promise<number> {
  if (isLocalRoomProvider(providerRoomName)) {
    const meta = parseLocalProviderMeta(providerRoomName);
    if (!meta) return 0;
    const active = await supabaseSelectAll<{ user_id: string }>("virtual_room_participants", {
      select: "user_id",
      filters: [
        ["room_id", `eq.${meta.roomId}`],
        ["participant_status", "eq.joined"],
      ],
    }).catch(() => []);
    return active.filter((p) => !excludeUserIds.has(p.user_id)).length;
  }
  return _lkMuteAllParticipantsAudio(providerRoomName, excludeUserIds);
}

async function livekitBroadcastPacket(
  providerRoomName: string,
  packet: LiveKitDataPacket,
  destinationIdentities?: string[]
): Promise<void> {
  if (isLocalRoomProvider(providerRoomName)) {
    const meta = parseLocalProviderMeta(providerRoomName);
    if (!meta) return;
    const fromUserId =
      packet.type === "chat"
        ? packet.message.senderId || "system"
        : packet.type === "control"
          ? packet.actorId || "system"
          : packet.type === "reaction"
            ? packet.senderId || "system"
            : packet.userId || "system";
    const kind = packet.type as LocalSignalKind;
    const targets =
      destinationIdentities && destinationIdentities.length > 0
        ? destinationIdentities
        : [null];
    for (const toUserId of targets) {
      await emitLocalRoomSignal({
        roomId: meta.roomId,
        roomCode: meta.roomCode,
        kind,
        fromUserId,
        toUserId,
        payload: packet as unknown as Record<string, unknown>,
      });
    }
    return;
  }
  await _lkBroadcastPacket(providerRoomName, packet, destinationIdentities);
}

interface RoomRow {
  id: string;
  room_name: string;
  room_description: string;
  room_code: string;
  provider_room_name: string;
  created_by: string;
  host_user_id: string;
  room_status: VirtualRoomStatus;
  room_visibility: VirtualRoomVisibility;
  passcode_hash: string | null;
  allowed_user_ids_json: string;
  max_participants: number;
  waiting_room_enabled: number;
  is_locked: number;
  allow_participant_screen_share: number;
  allow_participant_chat: number;
  scheduled_for: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  created_by_name?: string;
  host_name?: string;
}

interface ParticipantRow {
  id: string;
  room_id: string;
  user_id: string;
  display_name: string;
  participant_role: VirtualParticipantRole;
  participant_status: VirtualParticipantStatus;
  is_hand_raised: number;
  hand_raised_at: string | null;
  can_share_screen: number;
  is_muted_by_host: number;
  joined_at: string | null;
  left_at: string | null;
  updated_at: string;
  full_name?: string;
  email?: string;
  lms_role?: UserRole;
}

interface MessageRow {
  id: string;
  room_id: string;
  sender_id: string | null;
  sender_name: string;
  sender_role: string;
  message_content: string;
  message_type: VirtualMessageType;
  created_at: string;
}

interface RoomEventRow {
  id: string;
  room_id: string;
  actor_id: string | null;
  event_type: string;
  event_payload: string;
  created_at: string;
}

interface UserSummary {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
}

export function sanitizePlainText(raw: string, maxLength: number): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[<>]/g, (ch) => (ch === "<" ? "‹" : "›"))
    .trim()
    .slice(0, maxLength);
}

function generateRoomCode(prefix: "MV" | "LCL" = "MV"): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(8);
  let part1 = "";
  let part2 = "";
  for (let i = 0; i < 4; i++) {
    part1 += alphabet[bytes[i] % alphabet.length];
    part2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `${prefix}-${part1}-${part2}`;
}

function safeParseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => String(item || "").trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function mapParticipantRow(row: ParticipantRow): VirtualParticipantDTO {
  const email = row.email || "";
  const username = email.includes("@") ? email.split("@")[0] : row.user_id;
  return {
    id: row.id,
    roomId: row.room_id,
    userId: row.user_id,
    username,
    fullName: row.full_name || row.display_name,
    displayName: row.display_name,
    lmsRole: (row.lms_role as UserRole) || "trainee",
    participantRole: row.participant_role,
    participantStatus: row.participant_status,
    isHandRaised: Boolean(row.is_hand_raised),
    handRaisedAt: row.hand_raised_at || null,
    canShareScreen: Boolean(row.can_share_screen),
    isMutedByHost: Boolean(row.is_muted_by_host),
    joinedAt: row.joined_at || null,
    leftAt: row.left_at || null,
    updatedAt: row.updated_at,
  };
}

const JOIN_LEAVE_CHAT_PATTERNS = [
  /bergabung ke dalam (?:meeting|kelas online)\.?$/i,
  /meninggalkan (?:meeting|kelas online)\.?$/i,
  /dikeluarkan dari (?:meeting|kelas online) oleh/i,
];

function isJoinLeaveSystemMessage(row: {
  message_type?: string | null;
  message_content?: string | null;
}): boolean {
  if (row.message_type !== "system" && row.message_type !== "notification") {
    return false;
  }
  const content = (row.message_content || "").trim();
  if (!content) return false;
  return JOIN_LEAVE_CHAT_PATTERNS.some((pattern) => pattern.test(content));
}

function mapMessageRow(row: MessageRow): VirtualMessageDTO {
  return {
    id: row.id,
    roomId: row.room_id,
    senderId: row.sender_id || null,
    senderName: row.sender_name,
    senderRole: row.sender_role,
    messageContent: row.message_content,
    messageType: row.message_type,
    createdAt: row.created_at,
  };
}

async function fetchUserSummaryMap(
  userIds: ReadonlyArray<string | null | undefined>
): Promise<Map<string, UserSummary>> {
  const unique = Array.from(
    new Set(
      userIds
        .map((id) => String(id || "").trim())
        .filter((id) => Boolean(id) && !id.startsWith("guest_"))
    )
  );
  if (unique.length === 0) return new Map();

  const rows = await supabaseSelectAll<UserSummary>("users", {
    select: "id,full_name,email,role",
    filters: [["id", formatPostgrestInList(unique)]],
  });
  return new Map(rows.map((u) => [String(u.id), u]));
}

const GUEST_META_PREFIX = "vrm_guests:";

function getGuestMetaKey(roomId: string): string {
  return `${GUEST_META_PREFIX}${roomId}`.slice(0, 64);
}

async function readGuestFallbackRows(roomId: string): Promise<ParticipantRow[]> {
  try {
    const meta = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${getGuestMetaKey(roomId)}`]],
    });
    if (!meta?.meta_value) return [];
    const parsed = JSON.parse(meta.meta_value);
    return Array.isArray(parsed) ? (parsed as ParticipantRow[]) : [];
  } catch {
    return [];
  }
}

async function saveGuestFallbackRows(
  roomId: string,
  rows: ParticipantRow[]
): Promise<void> {
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: getGuestMetaKey(roomId),
        meta_value: JSON.stringify(rows),
        updated_at: new Date().toISOString(),
      },
    ],
    "meta_key"
  );
}

async function upsertGuestFallbackRow(row: ParticipantRow): Promise<void> {
  const existing = await readGuestFallbackRows(row.room_id);
  const next = existing.filter(
    (r) => r.user_id !== row.user_id && r.id !== row.id
  );
  next.push(row);
  await saveGuestFallbackRows(row.room_id, next);
}

async function insertParticipantSafe(row: ParticipantRow): Promise<void> {
  try {
    await supabaseInsert("virtual_room_participants", [
      {
        id: row.id,
        room_id: row.room_id,
        user_id: row.user_id,
        display_name: row.display_name,
        participant_role: row.participant_role,
        participant_status: row.participant_status,
        is_hand_raised: row.is_hand_raised,
        hand_raised_at: row.hand_raised_at,
        can_share_screen: row.can_share_screen,
        is_muted_by_host: row.is_muted_by_host,
        joined_at: row.joined_at,
        left_at: row.left_at,
        updated_at: row.updated_at,
      },
    ]);
  } catch (err) {
    if (
      isGuestActor({ id: row.user_id }) &&
      err instanceof SupabaseRequestError &&
      err.code === "23503"
    ) {
      await upsertGuestFallbackRow({ ...row, id: `vrp_fb_${row.user_id}` });
      return;
    }
    throw err;
  }
}

async function updateParticipantSafe(
  roomId: string,
  target: ParticipantRow,
  patch: Partial<ParticipantRow>
): Promise<void> {
  if (target.id.startsWith("vrp_fb_")) {
    const rows = await readGuestFallbackRows(roomId);
    const next = rows.map((r) =>
      r.id === target.id || r.user_id === target.user_id ? { ...r, ...patch } : r
    );
    await saveGuestFallbackRows(roomId, next);
    return;
  }
  await supabaseUpdate("virtual_room_participants", [["id", `eq.${target.id}`]], patch);
}

async function getRoomRowByCode(roomCode: string): Promise<RoomRow | null> {
  const raw = roomCode.trim();
  const normalized = raw.toUpperCase();
  if (!normalized) return null;

  const escNorm = escapePostgrestIlikeExact(normalized);
  const byCodeOrId = await supabaseSelectLimited<RoomRow>("virtual_rooms", {
    filters: [["or", `(room_code.ilike.${escNorm},id.eq.${raw})`]],
    limit: 5,
  });

  const row =
    byCodeOrId.find((r) => r.room_code.toUpperCase() === normalized || r.id === raw) ||
    null;
  if (!row) return null;

  const userMap = await fetchUserSummaryMap([row.created_by, row.host_user_id]);
  return {
    ...row,
    created_by_name: userMap.get(row.created_by)?.full_name || row.created_by,
    host_name: userMap.get(row.host_user_id)?.full_name || row.host_user_id,
  };
}

async function getParticipantRow(
  roomId: string,
  userId: string
): Promise<ParticipantRow | null> {
  if (isGuestActor({ id: userId })) {
    const [dbRow, fbRows] = await Promise.all([
      supabaseSelectSingle<ParticipantRow>("virtual_room_participants", {
        filters: [
          ["room_id", `eq.${roomId}`],
          ["user_id", `eq.${userId}`],
        ],
      }),
      readGuestFallbackRows(roomId),
    ]);
    const found = dbRow || fbRows.find((r) => r.user_id === userId) || null;
    if (!found) return null;
    return {
      ...found,
      full_name: found.display_name,
      lms_role: "trainee",
    };
  }

  const [row, userMap] = await Promise.all([
    supabaseSelectSingle<ParticipantRow>("virtual_room_participants", {
      filters: [
        ["room_id", `eq.${roomId}`],
        ["user_id", `eq.${userId}`],
      ],
    }),
    fetchUserSummaryMap([userId]),
  ]);

  if (!row) return null;
  const u = userMap.get(row.user_id);
  return {
    ...row,
    full_name: u?.full_name,
    email: u?.email,
    lms_role: u?.role,
  };
}

export function isRoomModeratorOrHost(
  room: RoomRow,
  actor: UserAccount,
  participant?: Pick<ParticipantRow, "participant_role" | "participant_status"> | null
): boolean {
  if (isGuestActor(actor)) return false;
  if (room.host_user_id === actor.id || room.created_by === actor.id) return true;
  if (actor.role === "kepala_admin" || actor.role === "admin") return true;
  if (
    participant &&
    (participant.participant_role === "host" ||
      participant.participant_role === "moderator")
  ) {
    return true;
  }
  if (actor.role === "trainer") {
    if (room.room_visibility === "public") return true;
    if (
      participant &&
      participant.participant_status !== "removed" &&
      participant.participant_status !== "rejected"
    ) {
      return true;
    }
    const allowed = safeParseStringArray(room.allowed_user_ids_json);
    if (allowed.includes(actor.id)) return true;
  }
  return false;
}

export function isRoomHost(
  room: RoomRow,
  actor: UserAccount,
  participant?: Pick<ParticipantRow, "participant_role" | "participant_status"> | null
): boolean {
  if (isGuestActor(actor)) return false;
  if (
    room.host_user_id === actor.id ||
    room.created_by === actor.id ||
    actor.role === "kepala_admin" ||
    actor.role === "admin"
  ) {
    return true;
  }
  if (actor.role === "trainer") {
    return canUserAccessPrivateRoom(room, actor, participant);
  }
  return false;
}

function isJoinedUserPrivilegedHost(params: {
  room: Pick<RoomRow, "host_user_id" | "created_by">;
  userId: string;
  participantRole: VirtualParticipantRole;
  lmsRole?: string;
}): boolean {
  if (params.userId === params.room.host_user_id || params.userId === params.room.created_by) {
    return true;
  }
  if (params.participantRole === "host" || params.participantRole === "moderator") {
    return true;
  }
  return (
    params.lmsRole === "trainer" ||
    params.lmsRole === "admin" ||
    params.lmsRole === "kepala_admin"
  );
}

async function checkRoomHasActiveHost(room: Pick<RoomRow, "id" | "host_user_id" | "created_by">): Promise<boolean> {
  const joinedRows = await supabaseSelectAll<{
    user_id: string;
    participant_role: VirtualParticipantRole;
  }>("virtual_room_participants", {
    select: "user_id,participant_role",
    filters: [
      ["room_id", `eq.${room.id}`],
      ["participant_status", "eq.joined"],
    ],
  });
  if (joinedRows.length === 0) return false;
  const userMap = await fetchUserSummaryMap(joinedRows.map((r) => r.user_id));
  return joinedRows.some((r) =>
    isJoinedUserPrivilegedHost({
      room,
      userId: r.user_id,
      participantRole: r.participant_role,
      lmsRole: userMap.get(r.user_id)?.role,
    })
  );
}

export function evaluateParticipantJoinAccess(params: {
  roomStatus: VirtualRoomStatus;
  isLocked: boolean;
  isPrivileged: boolean;
  hasActiveHost: boolean;
  participantStatus?: VirtualParticipantStatus | null;
}): { allowed: true } | { allowed: false; status: number; code: string; error: string } {
  if (params.roomStatus === "ended") {
    return {
      allowed: false,
      status: 410,
      code: "ROOM_ENDED",
      error: "Sesi Kelas Online telah diakhiri dan otomatis dikunci oleh Trainer/Host.",
    };
  }
  if (params.participantStatus === "removed" && !params.isPrivileged) {
    return {
      allowed: false,
      status: 403,
      code: "PARTICIPANT_REMOVED",
      error: "Anda telah dikeluarkan dari meeting ini oleh Host/Moderator.",
    };
  }
  if (params.participantStatus === "rejected" && !params.isPrivileged) {
    return {
      allowed: false,
      status: 403,
      code: "WAITING_REJECTED",
      error: "Permintaan bergabung Anda ditolak oleh Host.",
    };
  }
  if (params.isLocked && !params.isPrivileged) {
    return {
      allowed: false,
      status: 423,
      code: "ROOM_LOCKED",
      error: "Sesi ruangan sedang dikunci oleh Trainer/Host. Trainee tidak dapat masuk atau bergabung ulang.",
    };
  }
  if (!params.isPrivileged && !params.hasActiveHost) {
    return {
      allowed: false,
      status: 423,
      code: "ROOM_NO_HOST_LOCKED",
      error: "Sesi terkunci karena tidak ada Trainer / Host aktif di dalam kelas. Trainee tidak dapat masuk sendirian.",
    };
  }
  return { allowed: true };
}

export function canUserDeleteRoom(room: RoomRow, actor: UserAccount): boolean {
  if (isGuestActor(actor)) return false;
  return (
    room.host_user_id === actor.id ||
    room.created_by === actor.id ||
    actor.role === "kepala_admin" ||
    actor.role === "admin"
  );
}

function canUserAccessPrivateRoom(
  room: RoomRow,
  actor: UserAccount,
  participant?: Pick<ParticipantRow, "participant_role" | "participant_status"> | null
): boolean {
  if (room.room_visibility === "public") return true;
  if (isGuestActor(actor)) return false;
  if (isRoomModeratorOrHost(room, actor, participant)) return true;
  if (
    participant &&
    participant.participant_status !== "removed" &&
    participant.participant_status !== "rejected"
  ) {
    return true;
  }
  const allowed = safeParseStringArray(room.allowed_user_ids_json);
  return allowed.includes(actor.id);
}

async function mapRoomRowToDTO(
  room: RoomRow,
  actor: UserAccount,
  prefetched?: {
    myParticipant?: Pick<ParticipantRow, "participant_role" | "participant_status"> | null;
    activeCount?: number;
    waitingCount?: number;
    hasActiveHost?: boolean;
    messageCount?: number;
  }
): Promise<VirtualRoomDTO> {
  let myParticipant = prefetched?.myParticipant;
  let activeCount = prefetched?.activeCount;
  let waitingCount = prefetched?.waitingCount;
  let hasActiveHost = prefetched?.hasActiveHost;
  let messageCount = prefetched?.messageCount;

  if (
    myParticipant === undefined ||
    activeCount === undefined ||
    waitingCount === undefined ||
    hasActiveHost === undefined ||
    messageCount === undefined
  ) {
    const [fetchedPart, activeC, waitingC, computedHost, msgC, fbRows] = await Promise.all([
      myParticipant === undefined
        ? getParticipantRow(room.id, actor.id)
        : Promise.resolve(myParticipant),
      activeCount === undefined
        ? supabaseCount("virtual_room_participants", [
            ["room_id", `eq.${room.id}`],
            ["participant_status", "eq.joined"],
          ])
        : Promise.resolve(activeCount),
      waitingCount === undefined
        ? supabaseCount("virtual_room_participants", [
            ["room_id", `eq.${room.id}`],
            ["participant_status", "eq.waiting"],
          ])
        : Promise.resolve(waitingCount),
      hasActiveHost === undefined
        ? checkRoomHasActiveHost(room)
        : Promise.resolve(hasActiveHost),
      messageCount === undefined
        ? supabaseSelectAll<{ message_type: VirtualMessageType; message_content: string }>(
            "virtual_room_messages",
            {
              select: "message_type,message_content",
              filters: [["room_id", `eq.${room.id}`]],
            }
          ).then((rows) => rows.filter((m) => !isJoinLeaveSystemMessage(m)).length)
        : Promise.resolve(messageCount),
      activeCount === undefined || waitingCount === undefined
        ? readGuestFallbackRows(room.id)
        : Promise.resolve([] as ParticipantRow[]),
    ]);
    myParticipant = fetchedPart;
    const fbJoined = fbRows.filter((r) => r.participant_status === "joined").length;
    const fbWaiting = fbRows.filter((r) => r.participant_status === "waiting").length;
    activeCount = Number(activeC || 0) + (prefetched?.activeCount === undefined ? fbJoined : 0);
    waitingCount = Number(waitingC || 0) + (prefetched?.waitingCount === undefined ? fbWaiting : 0);
    hasActiveHost = computedHost;
    messageCount = msgC;
  }

  const canModerate = isRoomModeratorOrHost(room, actor, myParticipant);
  const canDelete = canUserDeleteRoom(room, actor);
  const allowedUserIds = safeParseStringArray(room.allowed_user_ids_json);

  return {
    id: room.id,
    roomName: room.room_name,
    roomDescription: room.room_description,
    roomCode: room.room_code,
    providerRoomName: room.provider_room_name,
    roomEngine: isLocalRoomProvider(room.provider_room_name) ? "local" : "livekit",
    createdBy: room.created_by,
    createdByName: room.created_by_name || room.created_by,
    hostUserId: room.host_user_id,
    hostName: room.host_name || room.host_user_id,
    roomStatus: room.room_status,
    roomVisibility: room.room_visibility,
    hasPassword: Boolean(room.passcode_hash),
    allowedUserIds: canModerate ? allowedUserIds : [],
    maxParticipants: room.max_participants,
    waitingRoomEnabled: Boolean(room.waiting_room_enabled),
    isLocked: Boolean(room.is_locked) || room.room_status === "ended",
    allowParticipantScreenShare: Boolean(room.allow_participant_screen_share),
    allowParticipantChat: Boolean(room.allow_participant_chat),
    scheduledFor: room.scheduled_for || null,
    createdAt: room.created_at,
    startedAt: room.started_at || null,
    endedAt: room.ended_at || null,
    activeParticipantCount: Number(activeCount || 0),
    waitingParticipantCount: canModerate ? Number(waitingCount || 0) : 0,
    hasActiveHost: Boolean(hasActiveHost),
    messageCount: Number(messageCount || 0),
    myRole: myParticipant
      ? myParticipant.participant_role
      : room.host_user_id === actor.id
        ? "host"
        : null,
    myStatus: myParticipant ? myParticipant.participant_status : null,
    canModerate,
    canDelete,
  };
}

export async function recordRoomEvent(
  roomId: string,
  actorId: string | null,
  eventType: string,
  payload: Record<string, unknown> = {}
): Promise<void> {
  const id = `evt_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const isGuest = Boolean(actorId && actorId.startsWith("guest_"));
  const safePayload = isGuest ? { ...payload, guestActorId: actorId } : payload;
  await supabaseInsert(
    "virtual_room_events",
    [
      {
        id,
        room_id: roomId,
        actor_id: isGuest ? null : actorId,
        event_type: eventType,
        event_payload: JSON.stringify(safePayload),
        created_at: now,
      },
    ],
    { returnRepresentation: false }
  );
}

export async function insertRoomMessage(params: {
  roomId: string;
  senderId: string | null;
  senderName: string;
  senderRole: string;
  messageContent: string;
  messageType: VirtualMessageType;
}): Promise<VirtualMessageDTO> {
  const id = `msg_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  const cleanName = sanitizePlainText(params.senderName, 120) || "Sistem";
  const cleanContent = sanitizePlainText(params.messageContent, 1500);

  await supabaseInsert(
    "virtual_room_messages",
    [
      {
        id,
        room_id: params.roomId,
        sender_id: params.senderId,
        sender_name: cleanName,
        sender_role: params.senderRole,
        message_content: cleanContent,
        message_type: params.messageType,
        created_at: createdAt,
      },
    ],
    { returnRepresentation: false }
  );

  return {
    id,
    roomId: params.roomId,
    senderId: params.senderId,
    senderName: cleanName,
    senderRole: params.senderRole,
    messageContent: cleanContent,
    messageType: params.messageType,
    createdAt,
  };
}

export async function listVisibleRoomsForUser(
  actor: UserAccount
): Promise<VirtualRoomDTO[]> {
  const rawRooms = await supabaseSelectLimited<RoomRow>("virtual_rooms", {
    order: "created_at.desc",
    limit: 200,
  });

  const statusOrder: Record<VirtualRoomStatus, number> = {
    active: 0,
    scheduled: 1,
    ended: 2,
  };
  const sortedRooms = [...rawRooms]
    .sort((a, b) => {
      const sa = statusOrder[a.room_status] ?? 3;
      const sb = statusOrder[b.room_status] ?? 3;
      if (sa !== sb) return sa - sb;
      return b.created_at.localeCompare(a.created_at);
    })
    .slice(0, 100);

  if (sortedRooms.length === 0) return [];

  const roomIds = sortedRooms.map((r) => r.id);
  const userIds = sortedRooms.flatMap((r) => [r.created_by, r.host_user_id]);

  const [userMap, partRows, msgRows] = await Promise.all([
    fetchUserSummaryMap(userIds),
    supabaseSelectAll<{
      room_id: string;
      user_id: string;
      participant_role: VirtualParticipantRole;
      participant_status: VirtualParticipantStatus;
    }>("virtual_room_participants", {
      select: "room_id,user_id,participant_role,participant_status",
      filters: [["room_id", formatPostgrestInList(roomIds)]],
    }),
    supabaseSelectAll<{
      room_id: string;
      message_type: VirtualMessageType;
      message_content: string;
    }>("virtual_room_messages", {
      select: "room_id,message_type,message_content",
      filters: [["room_id", formatPostgrestInList(roomIds)]],
    }),
  ]);

  const joinedParticipantUserIds = partRows
    .filter((p) => p.participant_status === "joined")
    .map((p) => p.user_id);
  const [partUserMap] = await Promise.all([
    joinedParticipantUserIds.length > 0
      ? fetchUserSummaryMap(joinedParticipantUserIds)
      : Promise.resolve(new Map<string, UserSummary>()),
  ]);
  const roomOwnerById = new Map(sortedRooms.map((r) => [r.id, r]));

  const myPartByRoom = new Map<
    string,
    Pick<ParticipantRow, "participant_role" | "participant_status">
  >();
  const activeCountByRoom = new Map<string, number>();
  const waitingCountByRoom = new Map<string, number>();
  const hasActiveHostByRoom = new Map<string, boolean>();

  for (const p of partRows) {
    if (p.user_id === actor.id) {
      myPartByRoom.set(p.room_id, {
        participant_role: p.participant_role,
        participant_status: p.participant_status,
      });
    }
    if (p.participant_status === "joined") {
      activeCountByRoom.set(p.room_id, (activeCountByRoom.get(p.room_id) || 0) + 1);
      const roomRef = roomOwnerById.get(p.room_id);
      if (
        roomRef &&
        isJoinedUserPrivilegedHost({
          room: roomRef,
          userId: p.user_id,
          participantRole: p.participant_role,
          lmsRole: partUserMap.get(p.user_id)?.role,
        })
      ) {
        hasActiveHostByRoom.set(p.room_id, true);
      }
    } else if (p.participant_status === "waiting") {
      waitingCountByRoom.set(p.room_id, (waitingCountByRoom.get(p.room_id) || 0) + 1);
    }
  }

  const msgCountByRoom = new Map<string, number>();
  for (const m of msgRows) {
    if (!isJoinLeaveSystemMessage(m)) {
      msgCountByRoom.set(m.room_id, (msgCountByRoom.get(m.room_id) || 0) + 1);
    }
  }

  const results: VirtualRoomDTO[] = [];
  for (const raw of sortedRooms) {
    const r: RoomRow = {
      ...raw,
      created_by_name: userMap.get(raw.created_by)?.full_name || raw.created_by,
      host_name: userMap.get(raw.host_user_id)?.full_name || raw.host_user_id,
    };
    const myParticipant = myPartByRoom.get(r.id) || null;
    if (canUserAccessPrivateRoom(r, actor, myParticipant)) {
      results.push(
        await mapRoomRowToDTO(r, actor, {
          myParticipant,
          activeCount: activeCountByRoom.get(r.id) || 0,
          waitingCount: waitingCountByRoom.get(r.id) || 0,
          hasActiveHost: Boolean(hasActiveHostByRoom.get(r.id)),
          messageCount: msgCountByRoom.get(r.id) || 0,
        })
      );
    }
  }

  return results;
}

export async function listInvitableUsers(actor: UserAccount): Promise<
  Array<{
    id: string;
    fullName: string;
    email: string;
    role: UserRole;
    jobPositionId?: number;
    jobLevelId?: number;
    department?: string;
    jobLevelName?: string;
  }>
> {
  if (!hasPermission(actor.role, "create_virtual_meeting")) {
    return [];
  }
  const [rows, posRows, levelRows] = await Promise.all([
    supabaseSelectLimited<
      UserSummary & {
        job_position_id?: number;
        job_level_id?: number;
        division?: string | null;
      }
    >("users", {
      select: "id,full_name,email,role,job_position_id,job_level_id,division",
      filters: [["is_active", "eq.1"]],
      order: "full_name.asc",
      limit: 1000,
    }),
    supabaseSelectAll<{ id: number; department?: string }>("job_positions", {
      select: "id,department",
    }).catch(() => []),
    supabaseSelectAll<{ id: number; level_name?: string }>("job_levels", {
      select: "id,level_name",
    }).catch(() => []),
  ]);
  const posDeptMap = new Map(posRows.map((p) => [Number(p.id), String(p.department || "").trim()]));
  const lvlNameMap = new Map(levelRows.map((l) => [Number(l.id), String(l.level_name || "").trim()]));

  return rows.map((u) => {
    const posId = Number(u.job_position_id || 0);
    const lvlId = Number(u.job_level_id || 0);
    const dept = (u.division ? String(u.division).trim() : "") || posDeptMap.get(posId) || "";
    return {
      id: u.id,
      fullName: u.full_name,
      email: u.email,
      role: u.role,
      jobPositionId: posId || undefined,
      jobLevelId: lvlId || undefined,
      department: dept || undefined,
      jobLevelName: lvlNameMap.get(lvlId) || undefined,
    };
  });
}

export interface CreateRoomInput {
  roomName: string;
  roomDescription?: string;
  roomVisibility?: VirtualRoomVisibility;
  roomEngine?: VirtualRoomEngine;
  passcode?: string;
  allowedUserIds?: string[];
  maxParticipants?: number;
  waitingRoomEnabled?: boolean;
  allowParticipantScreenShare?: boolean;
  allowParticipantChat?: boolean;
  scheduledFor?: string | null;
  startImmediately?: boolean;
}

export async function createVirtualRoom(
  actor: UserAccount,
  input: CreateRoomInput
): Promise<
  { ok: true; room: VirtualRoomDTO } | { ok: false; status: number; error: string }
> {
  if (!hasPermission(actor.role, "create_virtual_meeting")) {
    return {
      ok: false,
      status: 403,
      error: "Peran Anda tidak memiliki izin untuk membuat Kelas Online baru.",
    };
  }

  const roomName = sanitizePlainText(input.roomName || "", 150);
  if (roomName.length < 3) {
    return {
      ok: false,
      status: 400,
      error: "Nama ruang Kelas Online minimal 3 karakter.",
    };
  }

  const roomDescription = sanitizePlainText(input.roomDescription || "", 500);
  const roomVisibility: VirtualRoomVisibility =
    input.roomVisibility === "private" ? "private" : "public";
  const maxParticipants = Number.isFinite(Number(input.maxParticipants))
    ? Math.min(Math.max(Math.floor(Number(input.maxParticipants)), 2), 200)
    : 50;
  const waitingRoomEnabled = Boolean(input.waitingRoomEnabled);
  const allowParticipantScreenShare = input.allowParticipantScreenShare !== false;
  const allowParticipantChat = input.allowParticipantChat !== false;

  const rawPasscode = (input.passcode || "").trim();
  if (rawPasscode && (rawPasscode.length < 4 || rawPasscode.length > 32)) {
    return {
      ok: false,
      status: 400,
      error: "Password ruangan opsional harus 4 hingga 32 karakter.",
    };
  }
  const passcodeHash = rawPasscode ? hashPasswordScrypt(rawPasscode) : null;

  const allowedSet = new Set<string>([actor.id]);
  if (Array.isArray(input.allowedUserIds)) {
    for (const uid of input.allowedUserIds) {
      const clean = String(uid || "").trim();
      if (clean) allowedSet.add(clean);
    }
  }

  const roomEngine: VirtualRoomEngine =
    input.roomEngine === "local" ? "local" : "livekit";
  const codePrefix = roomEngine === "local" ? "LCL" : "MV";
  let roomCode = generateRoomCode(codePrefix);
  for (let attempt = 0; attempt < 6; attempt++) {
    const exists = await supabaseSelectSingle<{ id: string }>("virtual_rooms", {
      select: "id",
      filters: [["room_code", `eq.${roomCode}`]],
    });
    if (!exists) break;
    roomCode = generateRoomCode(codePrefix);
  }

  const roomId = `vrm_${crypto.randomUUID()}`;
  const providerRoomName =
    roomEngine === "local"
      ? `local__${roomId}__${roomCode}`
      : `mv-${roomCode.toLowerCase()}-${crypto.randomBytes(3).toString("hex")}`;
  const now = new Date().toISOString();
  const status: VirtualRoomStatus = input.startImmediately ? "active" : "scheduled";
  const scheduledFor =
    input.scheduledFor && !Number.isNaN(Date.parse(input.scheduledFor))
      ? new Date(input.scheduledFor).toISOString()
      : null;

  await supabaseInsert("virtual_rooms", [
    {
      id: roomId,
      room_name: roomName,
      room_description: roomDescription,
      room_code: roomCode,
      provider_room_name: providerRoomName,
      created_by: actor.id,
      host_user_id: actor.id,
      room_status: status,
      room_visibility: roomVisibility,
      passcode_hash: passcodeHash,
      allowed_user_ids_json: JSON.stringify([...allowedSet]),
      max_participants: maxParticipants,
      waiting_room_enabled: waitingRoomEnabled ? 1 : 0,
      is_locked: 0,
      allow_participant_screen_share: allowParticipantScreenShare ? 1 : 0,
      allow_participant_chat: allowParticipantChat ? 1 : 0,
      scheduled_for: scheduledFor,
      created_at: now,
      started_at: status === "active" ? now : null,
      ended_at: null,
    },
  ]);

  try {
    await supabaseInsert("virtual_room_participants", [
      {
        id: `vrp_${crypto.randomUUID()}`,
        room_id: roomId,
        user_id: actor.id,
        display_name: actor.fullName,
        participant_role: "host",
        participant_status: "admitted",
        is_hand_raised: 0,
        hand_raised_at: null,
        can_share_screen: 1,
        is_muted_by_host: 0,
        joined_at: null,
        left_at: null,
        updated_at: now,
      },
    ]);
  } catch (err) {
    try {
      await supabaseDelete("virtual_rooms", [["id", `eq.${roomId}`]]);
    } catch {
      // best-effort rollback
    }
    throw err;
  }

  await Promise.all([
    recordRoomEvent(roomId, actor.id, "room_created", {
      roomCode,
      roomVisibility,
      maxParticipants,
      waitingRoomEnabled,
    }),
    insertRoomMessage({
      roomId,
      senderId: null,
      senderName: "Sistem Meeting",
      senderRole: "system",
      messageContent: `Ruang virtual "${roomName}" dibuat oleh ${actor.fullName}.`,
      messageType: "notification",
    }),
  ]);

  try {
    await appendSingleAuditEntryInDb({
      id: Date.now(),
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.role,
      actionType: "CREATE",
      targetTable: "virtual_rooms",
      entityId: roomCode,
      oldValues: "{}",
      newValues: JSON.stringify({ roomName, roomCode, roomVisibility, maxParticipants }),
      createdAt: now,
    });
  } catch {
    // non-fatal audit log warning
  }

  await livekitEnsureRoom(providerRoomName, maxParticipants, roomName);

  const createdRow = (await getRoomRowByCode(roomCode))!;
  return { ok: true, room: await mapRoomRowToDTO(createdRow, actor) };
}

export async function getRoomParticipantsList(
  room: RoomRow,
  actor: UserAccount
): Promise<{ active: VirtualParticipantDTO[]; waiting: VirtualParticipantDTO[] }> {
  const [dbRows, fbRows, myPart] = await Promise.all([
    supabaseSelectAll<ParticipantRow>("virtual_room_participants", {
      filters: [
        ["room_id", `eq.${room.id}`],
        ["participant_status", 'in.("joined","waiting")'],
      ],
    }),
    readGuestFallbackRows(room.id),
    getParticipantRow(room.id, actor.id),
  ]);

  const seenUserIds = new Set(dbRows.map((r) => r.user_id));
  const mergedRows = [
    ...dbRows,
    ...fbRows.filter(
      (r) =>
        (r.participant_status === "joined" || r.participant_status === "waiting") &&
        !seenUserIds.has(r.user_id)
    ),
  ];

  const userMap = await fetchUserSummaryMap(mergedRows.map((r) => r.user_id));
  const roleOrder: Record<VirtualParticipantRole, number> = {
    host: 0,
    moderator: 1,
    participant: 2,
  };

  const enriched = mergedRows
    .map((r) => {
      const u = userMap.get(r.user_id);
      return {
        ...r,
        full_name: u?.full_name || r.display_name,
        email: u?.email,
        lms_role: u?.role || (isGuestActor({ id: r.user_id }) ? "trainee" : undefined),
      };
    })
    .sort((a, b) => {
      const ra = roleOrder[a.participant_role] ?? 3;
      const rb = roleOrder[b.participant_role] ?? 3;
      if (ra !== rb) return ra - rb;
      if (b.is_hand_raised !== a.is_hand_raised) {
        return Number(b.is_hand_raised) - Number(a.is_hand_raised);
      }
      const ha = a.hand_raised_at || "";
      const hb = b.hand_raised_at || "";
      if (ha !== hb) return ha.localeCompare(hb);
      return (a.joined_at || "").localeCompare(b.joined_at || "");
    });

  const canModerate = isRoomModeratorOrHost(room, actor, myPart);
  const active: VirtualParticipantDTO[] = [];
  const waiting: VirtualParticipantDTO[] = [];

  for (const r of enriched) {
    const mapped = mapParticipantRow(r);
    if (r.participant_status === "joined") {
      active.push(mapped);
    } else if (r.participant_status === "waiting" && canModerate) {
      waiting.push(mapped);
    }
  }
  return { active, waiting };
}

export async function getRoomDetailForUser(
  roomCode: string,
  actor: UserAccount
): Promise<
  | {
      ok: true;
      room: VirtualRoomDTO;
      participants: VirtualParticipantDTO[];
      waitingParticipants: VirtualParticipantDTO[];
    }
  | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return {
      ok: false,
      status: 404,
      error: "Ruang meeting tidak ditemukan. Periksa kembali Room ID atau tautan meeting.",
    };
  }

  if (isGuestActor(actor) && room.room_visibility !== "public") {
    return {
      ok: false,
      status: 401,
      error: "Ruang meeting ini bersifat Privat. Silakan login akun LMS terlebih dahulu.",
    };
  }

  const myPart = await getParticipantRow(room.id, actor.id);
  if (!canUserAccessPrivateRoom(room, actor, myPart)) {
    return {
      ok: false,
      status: 403,
      error: "Ruang ini bersifat Private dan akun Anda belum terdaftar dalam daftar undangan.",
    };
  }

  const [dto, lists] = await Promise.all([
    mapRoomRowToDTO(room, actor, { myParticipant: myPart }),
    getRoomParticipantsList(room, actor),
  ]);

  return {
    ok: true,
    room: dto,
    participants: lists.active,
    waitingParticipants: dto.canModerate ? lists.waiting : [],
  };
}

export async function joinRoomAndIssueToken(params: {
  roomCode: string;
  actor: UserAccount;
  displayName?: string;
  passcode?: string;
}): Promise<
  | {
      ok: true;
      status: "joined";
      token: string;
      wsUrl: string;
      expiresInSeconds: number;
      room: VirtualRoomDTO;
      participant: VirtualParticipantDTO;
    }
  | {
      ok: true;
      status: "waiting";
      room: VirtualRoomDTO;
      message: string;
    }
  | { ok: false; status: number; code?: string; error: string }
> {
  const { roomCode, actor } = params;
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return {
      ok: false,
      status: 404,
      code: "ROOM_NOT_FOUND",
      error: "Ruang meeting tidak ditemukan.",
    };
  }

  if (room.room_status === "ended") {
    return {
      ok: false,
      status: 410,
      code: "ROOM_ENDED",
      error: "Meeting ini telah berakhir oleh Host.",
    };
  }

  if (isGuestActor(actor) && room.room_visibility !== "public") {
    return {
      ok: false,
      status: 401,
      code: "LOGIN_REQUIRED",
      error: "Ruang meeting ini bersifat Privat. Silakan login akun LMS terlebih dahulu.",
    };
  }

  if (isGuestActor(actor)) {
    const cleanGuestName = sanitizePlainText(params.displayName || actor.fullName || "", 80);
    if (cleanGuestName.length < 2) {
      return {
        ok: false,
        status: 400,
        code: "DISPLAY_NAME_REQUIRED",
        error: "Masukkan nama tampilan Anda (minimal 2 karakter) untuk bergabung.",
      };
    }
  }

  const existing = await getParticipantRow(room.id, actor.id);
  const isPrivileged = isRoomModeratorOrHost(room, actor, existing);

  if (!canUserAccessPrivateRoom(room, actor, existing)) {
    return {
      ok: false,
      status: 403,
      code: "PRIVATE_ROOM_DENIED",
      error: "Anda tidak memiliki izin untuk memasuki Private Room ini.",
    };
  }

  const hasActiveHost = isPrivileged ? true : await checkRoomHasActiveHost(room);
  const accessCheck = evaluateParticipantJoinAccess({
    roomStatus: room.room_status,
    isLocked: Boolean(room.is_locked),
    isPrivileged,
    hasActiveHost,
    participantStatus: existing?.participant_status || null,
  });
  if (!accessCheck.allowed) {
    return {
      ok: false,
      status: accessCheck.status,
      code: accessCheck.code,
      error: accessCheck.error,
    };
  }

  if (
    room.passcode_hash &&
    !isPrivileged &&
    existing?.participant_status !== "admitted" &&
    existing?.participant_status !== "joined"
  ) {
    const provided = (params.passcode || "").trim();
    if (!provided) {
      return {
        ok: false,
        status: 401,
        code: "PASSCODE_REQUIRED",
        error: "Ruangan ini memerlukan password meeting untuk bergabung.",
      };
    }
    const validPass = await verifyPasswordScryptAsync(provided, room.passcode_hash);
    if (!validPass) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_PASSCODE",
        error: "Password meeting salah. Silakan periksa kembali.",
      };
    }
  }

  const [dbActiveOtherCount, fbRowsCount] = await Promise.all([
    supabaseCount("virtual_room_participants", [
      ["room_id", `eq.${room.id}`],
      ["participant_status", "eq.joined"],
      ["user_id", `neq.${actor.id}`],
    ]),
    readGuestFallbackRows(room.id),
  ]);
  const fbActiveOtherCount = fbRowsCount.filter(
    (r) => r.participant_status === "joined" && r.user_id !== actor.id
  ).length;
  const activeOtherCount = dbActiveOtherCount + fbActiveOtherCount;
  if (activeOtherCount >= room.max_participants && !isPrivileged) {
    return {
      ok: false,
      status: 409,
      code: "ROOM_FULL",
      error: `Kapasitas ruangan penuh (${room.max_participants} peserta maksimum).`,
    };
  }

  const displayName =
    sanitizePlainText(params.displayName || "", 80) || actor.fullName;
  const now = new Date().toISOString();

  if (
    room.waiting_room_enabled &&
    !isPrivileged &&
    existing?.participant_status !== "admitted" &&
    existing?.participant_status !== "joined"
  ) {
    if (existing) {
      await updateParticipantSafe(room.id, existing, {
        display_name: displayName,
        participant_status: "waiting",
        updated_at: now,
      });
    } else {
      await insertParticipantSafe({
        id: `vrp_${crypto.randomUUID()}`,
        room_id: room.id,
        user_id: actor.id,
        display_name: displayName,
        participant_role: "participant",
        participant_status: "waiting",
        is_hand_raised: 0,
        hand_raised_at: null,
        can_share_screen: room.allow_participant_screen_share ? 1 : 0,
        is_muted_by_host: 0,
        joined_at: null,
        left_at: null,
        updated_at: now,
      });
    }

    await recordRoomEvent(room.id, actor.id, "participant_waiting", { displayName });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "participants_changed",
      actorId: actor.id,
      actorName: displayName,
      note: `${displayName} menunggu di Waiting Room.`,
      timestamp: Date.now(),
    });

    const updatedRoom = (await getRoomRowByCode(room.room_code))!;
    return {
      ok: true,
      status: "waiting",
      room: await mapRoomRowToDTO(updatedRoom, actor),
      message: "Anda berada di Waiting Room. Menunggu Host mengizinkan masuk...",
    };
  }

  const resolvedRole: VirtualParticipantRole =
    room.host_user_id === actor.id
      ? "host"
      : existing?.participant_role === "moderator" || actor.role === "kepala_admin"
        ? "moderator"
        : "participant";

  const canShareScreen =
    resolvedRole === "host" || resolvedRole === "moderator"
      ? true
      : existing
        ? Boolean(existing.can_share_screen) && Boolean(room.allow_participant_screen_share)
        : Boolean(room.allow_participant_screen_share);

  const isLocalEngine = isLocalRoomProvider(room.provider_room_name);
  let issuedToken = "local";
  let issuedWsUrl = "";
  let issuedExpiresInSeconds = 14400;

  if (!isLocalEngine) {
    const tokenResult = await generateLiveKitMeetingToken({
      providerRoomName: room.provider_room_name,
      identity: actor.id,
      displayName,
      participantRole: resolvedRole,
      lmsRole: actor.role,
      canShareScreen,
    });

    if (!tokenResult.ok) {
      return {
        ok: false,
        status: 503,
        code: "LIVEKIT_NOT_CONFIGURED",
        error: tokenResult.error,
      };
    }
    issuedToken = tokenResult.token;
    issuedWsUrl = tokenResult.wsUrl;
    issuedExpiresInSeconds = tokenResult.expiresInSeconds;
  }

  const wasAlreadyJoined = existing?.participant_status === "joined";

  if (room.room_status === "scheduled" || !room.started_at) {
    await supabaseUpdate(
      "virtual_rooms",
      [["id", `eq.${room.id}`]],
      {
        room_status: room.room_status === "scheduled" ? "active" : room.room_status,
        started_at: room.started_at || now,
      }
    );
  }

  if (existing) {
    await updateParticipantSafe(room.id, existing, {
      display_name: displayName,
      participant_role: resolvedRole,
      participant_status: "joined",
      can_share_screen: canShareScreen ? 1 : 0,
      joined_at: existing.joined_at || now,
      left_at: null,
      updated_at: now,
    });
  } else {
    await insertParticipantSafe({
      id: `vrp_${crypto.randomUUID()}`,
      room_id: room.id,
      user_id: actor.id,
      display_name: displayName,
      participant_role: resolvedRole,
      participant_status: "joined",
      is_hand_raised: 0,
      hand_raised_at: null,
      can_share_screen: canShareScreen ? 1 : 0,
      is_muted_by_host: 0,
      joined_at: now,
      left_at: null,
      updated_at: now,
    });
  }

  if (!wasAlreadyJoined) {
    await recordRoomEvent(room.id, actor.id, "participant_joined", {
      displayName,
      role: resolvedRole,
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "participants_changed",
      actorId: actor.id,
      actorName: displayName,
      note: `${displayName} bergabung ke kelas online.`,
      timestamp: Date.now(),
    });
  }

  await livekitEnsureRoom(room.provider_room_name, room.max_participants, room.room_name);

  const [updatedRoom, updatedParticipant] = await Promise.all([
    getRoomRowByCode(room.room_code),
    getParticipantRow(room.id, actor.id),
  ]);

  return {
    ok: true,
    status: "joined",
    token: issuedToken,
    wsUrl: issuedWsUrl,
    expiresInSeconds: issuedExpiresInSeconds,
    room: await mapRoomRowToDTO(updatedRoom!, actor),
    participant: mapParticipantRow(updatedParticipant!),
  };
}

export async function leaveVirtualRoom(
  roomCode: string,
  actor: UserAccount,
  options?: { lockOnLeave?: boolean }
): Promise<{ ok: true; roomLocked?: boolean } | { ok: false; status: number; error: string }> {
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  const existing = await getParticipantRow(room.id, actor.id);
  if (!existing) {
    return { ok: true };
  }
  if (existing.participant_status === "left" || existing.participant_status === "removed") {
    return { ok: true };
  }

  const now = new Date().toISOString();
  await updateParticipantSafe(room.id, existing, {
    participant_status: "left",
    is_hand_raised: 0,
    hand_raised_at: null,
    left_at: now,
    updated_at: now,
  });

  await recordRoomEvent(room.id, actor.id, "participant_left", {
    displayName: existing.display_name,
  });

  if (existing.participant_status === "joined") {
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "participants_changed",
      actorId: actor.id,
      actorName: existing.display_name,
      timestamp: Date.now(),
    });
  }

  // If leaving user is Trainer / Host / Moderator and NO other Trainer / Host / Moderator remains inside,
  // automatically lock the room so Trainees cannot stay alone or re-enter alone.
  const actorWasHostOrTrainer =
    actor.role === "trainer" ||
    isRoomHost(room, actor, existing) ||
    existing.participant_role === "host" ||
    existing.participant_role === "moderator";

  let roomLocked = Boolean(room.is_locked);
  if (actorWasHostOrTrainer && room.room_status !== "ended" && options?.lockOnLeave) {
    const stillHasHost = await checkRoomHasActiveHost(room);
    if (!stillHasHost) {
      await supabaseUpdate(
        "virtual_rooms",
        [["id", `eq.${room.id}`]],
        { is_locked: 1 }
      );
      roomLocked = true;

      // Explicit Trainer/Host leave with lock: close active non-privileged Trainee sessions too
      const remainingActive = await supabaseSelectAll<{
        id: string;
        user_id: string;
        display_name: string;
        participant_status: VirtualParticipantStatus;
        left_at: string | null;
      }>("virtual_room_participants", {
        select: "id,user_id,display_name,participant_status,left_at",
        filters: [
          ["room_id", `eq.${room.id}`],
          ["participant_status", 'in.("joined","waiting","admitted")'],
        ],
      });
      for (const p of remainingActive) {
        await supabaseUpdate(
          "virtual_room_participants",
          [["id", `eq.${p.id}`]],
          {
            participant_status: "left",
            is_hand_raised: 0,
            hand_raised_at: null,
            left_at: p.left_at || now,
            updated_at: now,
          }
        );
        if (p.participant_status === "joined") {
          await recordRoomEvent(room.id, p.user_id, "participant_left", {
            displayName: p.display_name,
            endedByRoomClose: true,
          });
        }
      }
      await livekitBroadcastPacket(room.provider_room_name, {
        type: "control",
        action: "room_ended",
        actorId: actor.id,
        actorName: actor.fullName,
        note: "Trainer/Host meninggalkan kelas. Sesi otomatis dikunci sehingga peserta tidak dapat melanjutkan sendirian.",
        timestamp: Date.now(),
      });
      await livekitDeleteRoom(room.provider_room_name);
    }
  }

  return { ok: true, roomLocked };
}

export async function endVirtualRoomForEveryone(
  roomCode: string,
  actor: UserAccount
): Promise<
  { ok: true; room: VirtualRoomDTO } | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  const actorPart = await getParticipantRow(room.id, actor.id);
  if (!isRoomHost(room, actor, actorPart)) {
    return {
      ok: false,
      status: 403,
      error: "Hanya Trainer, Host ruangan, atau Admin/Kepala Admin yang dapat mengakhiri sesi untuk semua peserta.",
    };
  }

  const now = new Date().toISOString();
  await supabaseUpdate(
    "virtual_rooms",
    [["id", `eq.${room.id}`]],
    {
      room_status: "ended",
      is_locked: 1,
      ended_at: room.ended_at || now,
    }
  );

  const activeParts = await supabaseSelectAll<{
    id: string;
    user_id: string;
    display_name: string;
    participant_status: VirtualParticipantStatus;
    left_at: string | null;
  }>("virtual_room_participants", {
    select: "id,user_id,display_name,participant_status,left_at",
    filters: [
      ["room_id", `eq.${room.id}`],
      ["participant_status", 'in.("joined","waiting","admitted")'],
    ],
  });

  for (const p of activeParts) {
    await supabaseUpdate(
      "virtual_room_participants",
      [["id", `eq.${p.id}`]],
      {
        participant_status: "left",
        is_hand_raised: 0,
        hand_raised_at: null,
        left_at: p.left_at || now,
        updated_at: now,
      }
    );
    if (p.participant_status === "joined") {
      await recordRoomEvent(room.id, p.user_id, "participant_left", {
        displayName: p.display_name,
        endedByRoomClose: true,
      });
    }
  }

  await recordRoomEvent(room.id, actor.id, "room_ended", { endedBy: actor.fullName });
  const sysMsg = await insertRoomMessage({
    roomId: room.id,
    senderId: null,
    senderName: "Sistem Kelas Online",
    senderRole: "system",
    messageContent: `Sesi Kelas Online diakhiri & otomatis dikunci oleh ${actor.fullName}.`,
    messageType: "notification",
  });

  await livekitBroadcastPacket(room.provider_room_name, {
    type: "chat",
    message: sysMsg,
  });
  await livekitBroadcastPacket(room.provider_room_name, {
    type: "control",
    action: "room_ended",
    actorId: actor.id,
    actorName: actor.fullName,
    note: "Sesi Kelas Online telah diakhiri oleh Trainer/Host dan otomatis dikunci.",
    timestamp: Date.now(),
  });
  await livekitDeleteRoom(room.provider_room_name);

  try {
    await appendSingleAuditEntryInDb({
      id: Date.now(),
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.role,
      actionType: "UPDATE",
      targetTable: "virtual_rooms",
      entityId: room.room_code,
      oldValues: JSON.stringify({ roomStatus: room.room_status, isLocked: Boolean(room.is_locked) }),
      newValues: JSON.stringify({ roomStatus: "ended", isLocked: true }),
      createdAt: now,
    });
  } catch {
    // non-fatal
  }

  const updated = (await getRoomRowByCode(room.room_code))!;
  return { ok: true, room: await mapRoomRowToDTO(updated, actor) };
}

export async function updateVirtualRoomSettings(
  roomCode: string,
  actor: UserAccount,
  patch: {
    roomName?: string;
    roomDescription?: string;
    roomVisibility?: VirtualRoomVisibility;
    maxParticipants?: number;
    passcode?: string;
    clearPasscode?: boolean;
    scheduledFor?: string | null;
    isLocked?: boolean;
    waitingRoomEnabled?: boolean;
    allowParticipantScreenShare?: boolean;
    allowParticipantChat?: boolean;
    allowedUserIds?: string[];
  }
): Promise<
  { ok: true; room: VirtualRoomDTO } | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  const myPart = await getParticipantRow(room.id, actor.id);
  if (!isRoomModeratorOrHost(room, actor, myPart)) {
    return {
      ok: false,
      status: 403,
      error: "Hanya Host atau Moderator yang dapat mengubah pengaturan ruangan.",
    };
  }
  if (room.room_status === "ended") {
    return {
      ok: false,
      status: 400,
      error: "Pengaturan tidak dapat diubah karena meeting telah berakhir.",
    };
  }

  const nextName =
    patch.roomName !== undefined
      ? sanitizePlainText(patch.roomName, 150) || room.room_name
      : room.room_name;
  if (nextName.length < 3) {
    return { ok: false, status: 400, error: "Nama ruang meeting minimal 3 karakter." };
  }
  const nextDesc =
    patch.roomDescription !== undefined
      ? sanitizePlainText(patch.roomDescription, 500)
      : room.room_description;
  const nextVisibility: VirtualRoomVisibility =
    patch.roomVisibility === "private" || patch.roomVisibility === "public"
      ? patch.roomVisibility
      : room.room_visibility;
  const nextMaxParticipants =
    patch.maxParticipants !== undefined && Number.isFinite(Number(patch.maxParticipants))
      ? Math.min(Math.max(Math.floor(Number(patch.maxParticipants)), 2), 200)
      : room.max_participants;

  let nextPasscodeHash = room.passcode_hash;
  if (patch.clearPasscode) {
    nextPasscodeHash = null;
  } else if (patch.passcode !== undefined && patch.passcode.trim().length > 0) {
    const rawPass = patch.passcode.trim();
    if (rawPass.length < 4 || rawPass.length > 32) {
      return {
        ok: false,
        status: 400,
        error: "Password ruangan harus terdiri dari 4 hingga 32 karakter.",
      };
    }
    nextPasscodeHash = hashPasswordScrypt(rawPass);
  }

  const nextScheduledFor =
    patch.scheduledFor !== undefined
      ? patch.scheduledFor && !Number.isNaN(Date.parse(patch.scheduledFor))
        ? new Date(patch.scheduledFor).toISOString()
        : null
      : room.scheduled_for;

  const nextLocked =
    patch.isLocked !== undefined ? (patch.isLocked ? 1 : 0) : room.is_locked;
  const nextWaiting =
    patch.waitingRoomEnabled !== undefined
      ? patch.waitingRoomEnabled
        ? 1
        : 0
      : room.waiting_room_enabled;
  const nextScreenShare =
    patch.allowParticipantScreenShare !== undefined
      ? patch.allowParticipantScreenShare
        ? 1
        : 0
      : room.allow_participant_screen_share;
  const nextChat =
    patch.allowParticipantChat !== undefined
      ? patch.allowParticipantChat
        ? 1
        : 0
      : room.allow_participant_chat;

  let nextAllowedJson = room.allowed_user_ids_json;
  if (Array.isArray(patch.allowedUserIds)) {
    const merged = new Set<string>([room.host_user_id, room.created_by]);
    for (const id of patch.allowedUserIds) {
      const clean = String(id || "").trim();
      if (clean) merged.add(clean);
    }
    nextAllowedJson = JSON.stringify([...merged]);
  }

  await supabaseUpdate(
    "virtual_rooms",
    [["id", `eq.${room.id}`]],
    {
      room_name: nextName,
      room_description: nextDesc,
      room_visibility: nextVisibility,
      max_participants: nextMaxParticipants,
      passcode_hash: nextPasscodeHash,
      scheduled_for: nextScheduledFor,
      is_locked: nextLocked,
      waiting_room_enabled: nextWaiting,
      allow_participant_screen_share: nextScreenShare,
      allow_participant_chat: nextChat,
      allowed_user_ids_json: nextAllowedJson,
    }
  );

  const notes: string[] = [];
  if (patch.isLocked !== undefined && Number(patch.isLocked) !== room.is_locked) {
    notes.push(
      patch.isLocked
        ? `Ruangan dikunci oleh ${actor.fullName}.`
        : `Kunci ruangan dibuka oleh ${actor.fullName}.`
    );
    await recordRoomEvent(room.id, actor.id, patch.isLocked ? "room_locked" : "room_unlocked");
  }
  if (
    patch.allowParticipantScreenShare !== undefined &&
    Number(patch.allowParticipantScreenShare) !== room.allow_participant_screen_share
  ) {
    notes.push(
      patch.allowParticipantScreenShare
        ? `${actor.fullName} mengaktifkan izin screen sharing untuk peserta.`
        : `${actor.fullName} membatasi screen sharing hanya untuk Host & Moderator.`
    );
    await recordRoomEvent(room.id, actor.id, "screen_share_policy_updated", {
      allowParticipantScreenShare: patch.allowParticipantScreenShare,
    });

    const joinedParts = await supabaseSelectAll<ParticipantRow>(
      "virtual_room_participants",
      {
        filters: [
          ["room_id", `eq.${room.id}`],
          ["participant_status", "eq.joined"],
          ["participant_role", "eq.participant"],
        ],
      }
    );
    const userMap = await fetchUserSummaryMap(joinedParts.map((jp) => jp.user_id));

    await supabaseUpdate(
      "virtual_room_participants",
      [
        ["room_id", `eq.${room.id}`],
        ["participant_status", "eq.joined"],
        ["participant_role", "eq.participant"],
      ],
      { can_share_screen: patch.allowParticipantScreenShare ? 1 : 0 }
    );

    for (const jp of joinedParts) {
      const lmsRole = userMap.get(jp.user_id)?.role || "trainee";
      await livekitUpdateParticipantPermissions({
        providerRoomName: room.provider_room_name,
        identity: jp.user_id,
        participantRole: jp.participant_role,
        lmsRole,
        canShareScreen: Boolean(patch.allowParticipantScreenShare),
      });
    }
  }

  for (const n of notes) {
    const sysMsg = await insertRoomMessage({
      roomId: room.id,
      senderId: null,
      senderName: "Sistem Meeting",
      senderRole: "system",
      messageContent: n,
      messageType: "notification",
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "chat",
      message: sysMsg,
    });
  }

  await livekitBroadcastPacket(room.provider_room_name, {
    type: "control",
    action: "room_updated",
    actorId: actor.id,
    actorName: actor.fullName,
    note: notes[0],
    timestamp: Date.now(),
  });

  const updated = (await getRoomRowByCode(room.room_code))!;
  return { ok: true, room: await mapRoomRowToDTO(updated, actor) };
}

export type ParticipantModerationAction =
  | "admit"
  | "reject"
  | "mute"
  | "remove"
  | "toggle_screen_share"
  | "promote_moderator"
  | "demote_moderator"
  | "transfer_host"
  | "raise_hand"
  | "lower_hand";

export async function performParticipantAction(params: {
  roomCode: string;
  actor: UserAccount;
  targetUserId: string;
  action: ParticipantModerationAction;
  value?: boolean;
}): Promise<
  | { ok: true; room: VirtualRoomDTO; participant?: VirtualParticipantDTO }
  | { ok: false; status: number; error: string }
> {
  const { roomCode, actor, targetUserId, action } = params;
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  if (room.room_status === "ended") {
    return { ok: false, status: 400, error: "Meeting sudah berakhir." };
  }

  const [actorPart, targetPart] = await Promise.all([
    getParticipantRow(room.id, actor.id),
    getParticipantRow(room.id, targetUserId),
  ]);
  const actorCanModerate = isRoomModeratorOrHost(room, actor, actorPart);
  const actorIsHost = isRoomHost(room, actor);
  const now = new Date().toISOString();

  if (isGuestActor(actor)) {
    if (
      room.room_visibility !== "public" ||
      !actorPart ||
      actorPart.participant_status !== "joined"
    ) {
      return {
        ok: false,
        status: 403,
        error: "Tamu hanya dapat berinteraksi setelah bergabung ke Public Room.",
      };
    }
    if (
      (action !== "raise_hand" && action !== "lower_hand") ||
      actor.id !== targetUserId
    ) {
      return {
        ok: false,
        status: 403,
        error: "Tamu tidak memiliki izin melakukan tindakan moderasi peserta.",
      };
    }
  }

  if (action === "raise_hand" || action === "lower_hand") {
    const isSelf = actor.id === targetUserId;
    if (!isSelf && !actorCanModerate) {
      return {
        ok: false,
        status: 403,
        error: "Anda tidak memiliki izin mengelola status angkat tangan peserta lain.",
      };
    }
    if (!targetPart) {
      return { ok: false, status: 404, error: "Peserta tidak ditemukan di ruangan." };
    }
    const raised = action === "raise_hand";
    await updateParticipantSafe(room.id, targetPart, {
      is_hand_raised: raised ? 1 : 0,
      hand_raised_at: raised ? now : null,
      updated_at: now,
    });

    await recordRoomEvent(room.id, actor.id, raised ? "hand_raised" : "hand_lowered", {
      targetUserId,
      targetName: targetPart.display_name,
    });

    if (raised) {
      const sysMsg = await insertRoomMessage({
        roomId: room.id,
        senderId: null,
        senderName: "Sistem Meeting",
        senderRole: "system",
        messageContent: `${targetPart.display_name} mengangkat tangan.`,
        messageType: "system",
      });
      await livekitBroadcastPacket(room.provider_room_name, {
        type: "chat",
        message: sysMsg,
      });
    }

    await livekitBroadcastPacket(room.provider_room_name, {
      type: "raise_hand",
      userId: targetUserId,
      senderName: targetPart.display_name,
      raised,
      timestamp: Date.now(),
    });

    if (!isSelf && !raised) {
      await livekitBroadcastPacket(
        room.provider_room_name,
        {
          type: "control",
          action: "hand_lowered_by_host",
          targetUserId,
          actorId: actor.id,
          actorName: actor.fullName,
          note: `Tangan Anda diturunkan oleh ${actor.fullName}.`,
          timestamp: Date.now(),
        },
        [targetUserId]
      );
    }

    const [updatedRoom, updatedTarget] = await Promise.all([
      getRoomRowByCode(room.room_code),
      getParticipantRow(room.id, targetUserId),
    ]);
    return {
      ok: true,
      room: await mapRoomRowToDTO(updatedRoom!, actor),
      participant: mapParticipantRow(updatedTarget!),
    };
  }

  if (!actorCanModerate) {
    return {
      ok: false,
      status: 403,
      error: "Tindakan ini hanya diizinkan untuk Host atau Moderator ruangan.",
    };
  }

  if (!targetPart) {
    return { ok: false, status: 404, error: "Peserta tidak ditemukan di ruangan ini." };
  }

  if (
    targetPart.user_id === room.host_user_id &&
    !actorIsHost &&
    ["mute", "remove", "demote_moderator"].includes(action)
  ) {
    return {
      ok: false,
      status: 403,
      error: "Moderator tidak dapat melakukan tindakan ini terhadap Host utama.",
    };
  }

  if (action === "admit") {
    await updateParticipantSafe(room.id, targetPart, {
      participant_status: "admitted",
      updated_at: now,
    });
    await recordRoomEvent(room.id, actor.id, "participant_admitted", {
      targetUserId,
      targetName: targetPart.display_name,
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "participants_changed",
      targetUserId,
      actorId: actor.id,
      actorName: actor.fullName,
      timestamp: Date.now(),
    });
  } else if (action === "reject") {
    await updateParticipantSafe(room.id, targetPart, {
      participant_status: "rejected",
      updated_at: now,
    });
    await recordRoomEvent(room.id, actor.id, "participant_rejected", {
      targetUserId,
      targetName: targetPart.display_name,
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "participants_changed",
      targetUserId,
      actorId: actor.id,
      actorName: actor.fullName,
      timestamp: Date.now(),
    });
  } else if (action === "mute") {
    await updateParticipantSafe(room.id, targetPart, {
      is_muted_by_host: 1,
      updated_at: now,
    });
    await livekitMuteParticipantAudio(room.provider_room_name, targetUserId);
    await recordRoomEvent(room.id, actor.id, "participant_muted", {
      targetUserId,
      targetName: targetPart.display_name,
    });
    await livekitBroadcastPacket(
      room.provider_room_name,
      {
        type: "control",
        action: "participant_muted",
        targetUserId,
        actorId: actor.id,
        actorName: actor.fullName,
        note: `Mikrofon Anda dibisukan oleh ${actor.fullName}.`,
        timestamp: Date.now(),
      },
      [targetUserId]
    );
  } else if (action === "remove") {
    if (targetUserId === actor.id) {
      return {
        ok: false,
        status: 400,
        error: "Gunakan tombol Leave Meeting untuk meninggalkan ruangan sendiri.",
      };
    }
    await updateParticipantSafe(room.id, targetPart, {
      participant_status: "removed",
      is_hand_raised: 0,
      hand_raised_at: null,
      left_at: now,
      updated_at: now,
    });
    await recordRoomEvent(room.id, actor.id, "participant_removed", {
      targetUserId,
      targetName: targetPart.display_name,
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "participants_changed",
      actorId: actor.id,
      actorName: targetPart.display_name,
      timestamp: Date.now(),
    });
    await livekitBroadcastPacket(
      room.provider_room_name,
      {
        type: "control",
        action: "participant_removed",
        targetUserId,
        actorId: actor.id,
        actorName: actor.fullName,
        note: `Anda dikeluarkan dari ruangan oleh ${actor.fullName}.`,
        timestamp: Date.now(),
      },
      [targetUserId]
    );
    await livekitRemoveParticipant(room.provider_room_name, targetUserId);
  } else if (action === "toggle_screen_share") {
    const nextAllow =
      params.value !== undefined ? params.value : !Boolean(targetPart.can_share_screen);
    await updateParticipantSafe(room.id, targetPart, {
      can_share_screen: nextAllow ? 1 : 0,
      updated_at: now,
    });
    await livekitUpdateParticipantPermissions({
      providerRoomName: room.provider_room_name,
      identity: targetUserId,
      participantRole: targetPart.participant_role,
      lmsRole: targetPart.lms_role || "trainee",
      canShareScreen: nextAllow,
    });
    await recordRoomEvent(room.id, actor.id, "screen_share_policy_updated", {
      targetUserId,
      canShareScreen: nextAllow,
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "screen_share_policy",
      targetUserId,
      actorId: actor.id,
      actorName: actor.fullName,
      note: nextAllow
        ? `Izin screen sharing Anda diaktifkan oleh ${actor.fullName}.`
        : `Izin screen sharing Anda dinonaktifkan oleh ${actor.fullName}.`,
      timestamp: Date.now(),
    });
  } else if (action === "promote_moderator" || action === "demote_moderator") {
    if (!actorIsHost) {
      return {
        ok: false,
        status: 403,
        error: "Hanya Host utama yang dapat mengatur peran Moderator.",
      };
    }
    if (isGuestActor({ id: targetUserId })) {
      return {
        ok: false,
        status: 400,
        error: "Hanya akun pengguna LMS aktif yang dapat dijadikan Moderator.",
      };
    }
    if (targetUserId === room.host_user_id) {
      return {
        ok: false,
        status: 400,
        error: "Tidak dapat mengubah peran Host utama. Gunakan Transfer Host.",
      };
    }
    const nextRole: VirtualParticipantRole =
      action === "promote_moderator" ? "moderator" : "participant";
    const canShare =
      nextRole === "moderator" ? 1 : room.allow_participant_screen_share ? 1 : 0;
    await supabaseUpdate(
      "virtual_room_participants",
      [["id", `eq.${targetPart.id}`]],
      {
        participant_role: nextRole,
        can_share_screen: canShare,
        updated_at: now,
      }
    );
    await livekitUpdateParticipantPermissions({
      providerRoomName: room.provider_room_name,
      identity: targetUserId,
      participantRole: nextRole,
      lmsRole: targetPart.lms_role || "trainee",
      canShareScreen:
        nextRole === "moderator" || Boolean(room.allow_participant_screen_share),
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "role_changed",
      targetUserId,
      actorId: actor.id,
      actorName: actor.fullName,
      note:
        nextRole === "moderator"
          ? `${targetPart.display_name} ditunjuk sebagai Moderator.`
          : `Peran Moderator ${targetPart.display_name} dikembalikan menjadi Peserta.`,
      timestamp: Date.now(),
    });
  } else if (action === "transfer_host") {
    if (!actorIsHost) {
      return {
        ok: false,
        status: 403,
        error: "Hanya Host utama yang dapat memindahkan peran Host.",
      };
    }
    if (isGuestActor({ id: targetUserId })) {
      return {
        ok: false,
        status: 400,
        error: "Peran Host hanya dapat dipindahkan kepada pengguna yang terdaftar.",
      };
    }
    if (targetUserId === room.host_user_id) {
      return {
        ok: false,
        status: 400,
        error: "Peserta tersebut sudah menjadi Host utama.",
      };
    }

    await supabaseUpdate(
      "virtual_rooms",
      [["id", `eq.${room.id}`]],
      { host_user_id: targetUserId }
    );
    await supabaseUpdate(
      "virtual_room_participants",
      [
        ["room_id", `eq.${room.id}`],
        ["user_id", `eq.${room.host_user_id}`],
      ],
      { participant_role: "moderator", updated_at: now }
    );
    await supabaseUpdate(
      "virtual_room_participants",
      [["id", `eq.${targetPart.id}`]],
      { participant_role: "host", can_share_screen: 1, updated_at: now }
    );

    await livekitUpdateParticipantPermissions({
      providerRoomName: room.provider_room_name,
      identity: targetUserId,
      participantRole: "host",
      lmsRole: targetPart.lms_role || "trainee",
      canShareScreen: true,
    });

    await recordRoomEvent(room.id, actor.id, "host_transferred", {
      fromUserId: room.host_user_id,
      toUserId: targetUserId,
      toName: targetPart.display_name,
    });

    const sysMsg = await insertRoomMessage({
      roomId: room.id,
      senderId: null,
      senderName: "Sistem Meeting",
      senderRole: "system",
      messageContent: `Peran Host dipindahkan kepada ${targetPart.display_name} oleh ${actor.fullName}.`,
      messageType: "notification",
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "chat",
      message: sysMsg,
    });
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "host_transferred",
      targetUserId,
      actorId: actor.id,
      actorName: actor.fullName,
      note: `${targetPart.display_name} kini menjadi Host ruangan.`,
      timestamp: Date.now(),
    });
  }

  const [updatedRoom, updatedTarget] = await Promise.all([
    getRoomRowByCode(room.room_code),
    getParticipantRow(room.id, targetUserId),
  ]);
  return {
    ok: true,
    room: await mapRoomRowToDTO(updatedRoom!, actor),
    participant: updatedTarget ? mapParticipantRow(updatedTarget) : undefined,
  };
}

export async function muteAllRoomParticipants(
  roomCode: string,
  actor: UserAccount
): Promise<
  { ok: true; mutedTracks: number } | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  const actorPart = await getParticipantRow(room.id, actor.id);
  if (!isRoomModeratorOrHost(room, actor, actorPart)) {
    return {
      ok: false,
      status: 403,
      error: "Hanya Host atau Moderator yang dapat membisukan semua peserta.",
    };
  }

  const now = new Date().toISOString();
  await supabaseUpdate(
    "virtual_room_participants",
    [
      ["room_id", `eq.${room.id}`],
      ["user_id", `neq.${actor.id}`],
      ["user_id", `neq.${room.host_user_id}`],
      ["participant_status", "eq.joined"],
    ],
    { is_muted_by_host: 1, updated_at: now }
  );
  const fbRows = await readGuestFallbackRows(room.id);
  if (fbRows.some((r) => r.participant_status === "joined" && r.user_id !== actor.id)) {
    await saveGuestFallbackRows(
      room.id,
      fbRows.map((r) =>
        r.participant_status === "joined" && r.user_id !== actor.id
          ? { ...r, is_muted_by_host: 1, updated_at: now }
          : r
      )
    );
  }

  const exclude = new Set<string>([actor.id, room.host_user_id]);
  const mutedTracks = await livekitMuteAllParticipantsAudio(
    room.provider_room_name,
    exclude
  );

  await recordRoomEvent(room.id, actor.id, "mute_all", { mutedTracks });
  const sysMsg = await insertRoomMessage({
    roomId: room.id,
    senderId: null,
    senderName: "Sistem Meeting",
    senderRole: "system",
    messageContent: `${actor.fullName} membisukan mikrofon seluruh peserta.`,
    messageType: "notification",
  });
  await livekitBroadcastPacket(room.provider_room_name, {
    type: "chat",
    message: sysMsg,
  });
  await livekitBroadcastPacket(room.provider_room_name, {
    type: "control",
    action: "mute_all",
    actorId: actor.id,
    actorName: actor.fullName,
    note: `Seluruh peserta dibisukan oleh ${actor.fullName}.`,
    timestamp: Date.now(),
  });

  return { ok: true, mutedTracks };
}

export async function getRoomMessagesPaginated(params: {
  roomCode: string;
  actor: UserAccount;
  limit?: number;
  before?: string | null;
}): Promise<
  | { ok: true; messages: VirtualMessageDTO[]; hasMore: boolean; nextCursor: string | null }
  | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(params.roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  const myPart = await getParticipantRow(room.id, params.actor.id);
  if (!canUserAccessPrivateRoom(room, params.actor, myPart)) {
    return { ok: false, status: 403, error: "Akses pesan ruangan ditolak." };
  }
  if (
    isGuestActor(params.actor) &&
    (!myPart || (myPart.participant_status !== "joined" && myPart.participant_status !== "admitted"))
  ) {
    return { ok: false, status: 403, error: "Bergabung terlebih dahulu untuk melihat chat meeting." };
  }

  const limit = Math.min(Math.max(Math.floor(Number(params.limit || 50)), 1), 100);
  const collected: MessageRow[] = [];
  let cursorBefore = params.before?.trim() || "";
  let exhausted = false;
  const batchSize = Math.min(Math.max(limit * 2, 40), 200);

  while (collected.length < limit + 1 && !exhausted) {
    const batchFilters: Array<[string, string]> = [["room_id", `eq.${room.id}`]];
    if (cursorBefore) {
      batchFilters.push(["created_at", `lt.${cursorBefore}`]);
    }

    const batch = await supabaseSelectLimited<MessageRow>("virtual_room_messages", {
      filters: batchFilters,
      order: "created_at.desc",
      limit: batchSize,
    });

    if (batch.length === 0) {
      exhausted = true;
      break;
    }

    for (const row of batch) {
      if (!isJoinLeaveSystemMessage(row)) {
        collected.push(row);
        if (collected.length >= limit + 1) break;
      }
    }

    if (batch.length < batchSize) {
      exhausted = true;
    } else {
      cursorBefore = batch[batch.length - 1].created_at;
    }
  }

  const hasMore = collected.length > limit;
  const pageRows = hasMore ? collected.slice(0, limit) : collected;
  pageRows.reverse();
  const messages = pageRows.map(mapMessageRow);
  const nextCursor = hasMore && messages.length > 0 ? messages[0].createdAt : null;

  return { ok: true, messages, hasMore, nextCursor };
}

export async function sendRoomChatMessage(params: {
  roomCode: string;
  actor: UserAccount;
  content: string;
}): Promise<
  { ok: true; message: VirtualMessageDTO } | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(params.roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  if (room.room_status === "ended") {
    return { ok: false, status: 400, error: "Meeting telah berakhir, chat ditutup." };
  }

  const myPart = await getParticipantRow(room.id, params.actor.id);
  const canModerate = isRoomModeratorOrHost(room, params.actor, myPart);
  if (!canUserAccessPrivateRoom(room, params.actor, myPart)) {
    return { ok: false, status: 403, error: "Anda tidak memiliki akses ke ruangan ini." };
  }
  if (
    isGuestActor(params.actor) &&
    (!myPart || (myPart.participant_status !== "joined" && myPart.participant_status !== "admitted"))
  ) {
    return { ok: false, status: 403, error: "Anda harus bergabung ke ruang publik sebelum mengirim pesan." };
  }
  if (myPart?.participant_status === "removed" && !canModerate) {
    return { ok: false, status: 403, error: "Anda telah dikeluarkan dari ruangan ini." };
  }
  if (!room.allow_participant_chat && !canModerate) {
    return {
      ok: false,
      status: 403,
      error: "Chat peserta sedang dibatasi oleh Host.",
    };
  }

  const clean = sanitizePlainText(params.content || "", 1500);
  if (!clean) {
    return { ok: false, status: 400, error: "Pesan tidak boleh kosong." };
  }

  const senderName = myPart?.display_name || params.actor.fullName;
  const senderRole = myPart?.participant_role || (canModerate ? "moderator" : "participant");

  const message = await insertRoomMessage({
    roomId: room.id,
    senderId: isGuestActor(params.actor) ? null : params.actor.id,
    senderName,
    senderRole,
    messageContent: clean,
    messageType: "regular",
  });

  // Push chat message immediately over SSE for Local WebRTC rooms
  if (isLocalRoomProvider(room.provider_room_name)) {
    void livekitBroadcastPacket(room.provider_room_name, {
      type: "chat",
      message,
    }).catch(() => undefined);
  }

  return { ok: true, message };
}

export async function logMeetingClientEvent(params: {
  roomCode: string;
  actor: UserAccount;
  eventType:
    | "screen_share_started"
    | "screen_share_stopped"
    | "reaction_sent"
    | "recording_started"
    | "recording_stopped";
  reactionKey?: MeetingReactionKey;
}): Promise<
  { ok: true; message?: VirtualMessageDTO } | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(params.roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  const myPart = await getParticipantRow(room.id, params.actor.id);
  if (!canUserAccessPrivateRoom(room, params.actor, myPart)) {
    return { ok: false, status: 403, error: "Akses ruangan ditolak." };
  }
  if (
    isGuestActor(params.actor) &&
    (!myPart || myPart.participant_status !== "joined")
  ) {
    return { ok: false, status: 403, error: "Anda harus berada di dalam ruangan untuk mengirim event." };
  }
  const displayName = myPart?.display_name || params.actor.fullName;

  if (params.eventType === "recording_started" || params.eventType === "recording_stopped") {
    if (!isRoomModeratorOrHost(room, params.actor, myPart)) {
      return {
        ok: false,
        status: 403,
        error: "Hanya Host atau Moderator yang diizinkan merekam sesi Kelas Online.",
      };
    }
    await recordRoomEvent(room.id, params.actor.id, params.eventType, { displayName });
    return { ok: true };
  }

  if (params.eventType === "reaction_sent") {
    const valid = MEETING_REACTIONS.find((r) => r.key === params.reactionKey);
    if (!valid) {
      return { ok: false, status: 400, error: "Jenis reaksi tidak valid." };
    }
    await recordRoomEvent(room.id, params.actor.id, "reaction_sent", {
      reactionKey: valid.key,
      emoji: valid.emoji,
      displayName,
    });
    return { ok: true };
  }

  if (params.eventType === "screen_share_started") {
    await recordRoomEvent(room.id, params.actor.id, "screen_share_started", { displayName });
    const message = await insertRoomMessage({
      roomId: room.id,
      senderId: null,
      senderName: "Sistem Meeting",
      senderRole: "system",
      messageContent: `${displayName} mulai membagikan layar.`,
      messageType: "system",
    });
    return { ok: true, message };
  }

  await recordRoomEvent(room.id, params.actor.id, "screen_share_stopped", { displayName });
  const message = await insertRoomMessage({
    roomId: room.id,
    senderId: null,
    senderName: "Sistem Meeting",
    senderRole: "system",
    messageContent: `${displayName} menghentikan berbagi layar.`,
    messageType: "system",
  });
  return { ok: true, message };
}

export async function deleteVirtualRoom(
  roomCode: string,
  actor: UserAccount
): Promise<
  | { ok: true; deletedCode: string; deletedName: string }
  | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang meeting tidak ditemukan." };
  }
  if (!canUserDeleteRoom(room, actor)) {
    return {
      ok: false,
      status: 403,
      error: "Hanya Host ruangan, pembuat ruang, Admin, atau Kepala Admin yang dapat menghapus room.",
    };
  }

  if (room.room_status !== "ended") {
    await livekitBroadcastPacket(room.provider_room_name, {
      type: "control",
      action: "room_ended",
      actorId: actor.id,
      actorName: actor.fullName,
      note: `Ruang meeting "${room.room_name}" telah dihapus oleh ${actor.fullName}.`,
      timestamp: Date.now(),
    });
    await livekitDeleteRoom(room.provider_room_name);
  }

  const now = new Date().toISOString();
  await supabaseDelete("virtual_rooms", [["id", `eq.${room.id}`]]);
  await supabaseDelete("system_meta", [["meta_key", `eq.${getGuestMetaKey(room.id)}`]]).catch(
    () => undefined
  );

  try {
    await appendSingleAuditEntryInDb({
      id: Date.now(),
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.role,
      actionType: "DELETE",
      targetTable: "virtual_rooms",
      entityId: room.room_code,
      oldValues: JSON.stringify({
        roomName: room.room_name,
        roomCode: room.room_code,
        roomStatus: room.room_status,
      }),
      newValues: "{}",
      createdAt: now,
    });
  } catch {
    // non-fatal audit log warning
  }

  return {
    ok: true,
    deletedCode: room.room_code,
    deletedName: room.room_name,
  };
}

export async function deleteVirtualRoomsBulk(
  roomCodes: string[],
  actor: UserAccount
): Promise<{
  ok: true;
  deletedCodes: string[];
  failed: Array<{ code: string; error: string }>;
}> {
  const uniqueCodes = Array.from(
    new Set(
      roomCodes
        .map((c) => String(c || "").trim().toUpperCase())
        .filter(Boolean)
    )
  ).slice(0, 50);

  const deletedCodes: string[] = [];
  const failed: Array<{ code: string; error: string }> = [];

  for (const code of uniqueCodes) {
    const res = await deleteVirtualRoom(code, actor);
    if (res.ok) {
      deletedCodes.push(res.deletedCode);
    } else {
      failed.push({ code, error: res.error });
    }
  }

  return { ok: true, deletedCodes, failed };
}

function parseEventPayloadSafe(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function describeRoomTimelineEvent(
  row: RoomEventRow,
  payload: Record<string, unknown>,
  userMap: Map<string, UserSummary>,
  participantByUserId: Map<string, ParticipantRow>
): MeetingSessionTimelineEventDTO {
  const actorId = row.actor_id ? String(row.actor_id) : null;
  const actorPart = actorId ? participantByUserId.get(actorId) : undefined;
  const actorUser = actorId ? userMap.get(actorId) : undefined;
  const actorName =
    String(payload.displayName || "").trim() ||
    actorPart?.display_name ||
    actorUser?.full_name ||
    (actorId ? actorId : "Sistem Kelas Online");

  const targetUserId = payload.targetUserId ? String(payload.targetUserId) : null;
  const targetPart = targetUserId ? participantByUserId.get(targetUserId) : undefined;
  const targetUser = targetUserId ? userMap.get(targetUserId) : undefined;
  const targetNameRaw = String(payload.targetName || "").trim();
  const targetName =
    targetNameRaw || targetPart?.display_name || targetUser?.full_name || targetUserId;

  let label = row.event_type;
  let detail = "";

  switch (row.event_type) {
    case "room_created":
      label = "Kelas Online Dibuat";
      detail = `Ruangan dibuat oleh ${actorName}.`;
      break;
    case "participant_waiting":
      label = "Masuk Waiting Room";
      detail = `${actorName} menunggu persetujuan masuk.`;
      break;
    case "participant_admitted":
      label = "Diizinkan Masuk";
      detail = `${targetName || "Peserta"} diizinkan masuk oleh ${actorName}.`;
      break;
    case "participant_rejected":
      label = "Ditolak Masuk";
      detail = `Permintaan masuk ${targetName || "Peserta"} ditolak oleh ${actorName}.`;
      break;
    case "participant_joined":
      label = "Masuk Kelas Online";
      detail = `${actorName} masuk ke sesi kelas.`;
      break;
    case "participant_left":
      label = "Keluar Kelas Online";
      detail = payload.endedByRoomClose
        ? `${actorName} keluar saat sesi kelas diakhiri.`
        : `${actorName} keluar dari sesi kelas.`;
      break;
    case "participant_removed":
      label = "Dikeluarkan dari Kelas";
      detail = `${targetName || "Peserta"} dikeluarkan oleh ${actorName}.`;
      break;
    case "participant_muted":
      label = "Mikrofon Dibisukan";
      detail = `Mikrofon ${targetName || "Peserta"} dibisukan oleh ${actorName}.`;
      break;
    case "mute_all":
      label = "Bisukan Semua Mikrofon";
      detail = `Semua peserta dibisukan oleh ${actorName}.`;
      break;
    case "host_transferred":
      label = "Alih Peran Host";
      detail = `Peran Host dialihkan kepada ${targetName || "Peserta"} oleh ${actorName}.`;
      break;
    case "room_locked":
      label = "Ruangan Dikunci";
      detail = `Ruangan dikunci oleh ${actorName}.`;
      break;
    case "room_unlocked":
      label = "Kunci Ruangan Dibuka";
      detail = `Kunci ruangan dibuka oleh ${actorName}.`;
      break;
    case "screen_share_policy_updated":
      label = "Izin Berbagi Layar Diubah";
      detail = `${actorName} memperbarui kebijakan berbagi layar.`;
      break;
    case "screen_share_started":
      label = "Mulai Berbagi Layar";
      detail = `${actorName} mulai berbagi layar.`;
      break;
    case "screen_share_stopped":
      label = "Berhenti Berbagi Layar";
      detail = `${actorName} menghentikan berbagi layar.`;
      break;
    case "room_ended":
      label = "Kelas Online Diakhiri";
      detail = `Kelas diakhiri untuk semua peserta oleh ${String(payload.endedBy || actorName)}.`;
      break;
    case "reaction_sent":
      label = "Reaksi";
      detail = `${actorName} mengirim reaksi ${String(payload.reaction || "")}.`.trim();
      break;
    default:
      label = row.event_type.replace(/_/g, " ");
      detail = actorName ? `Aktivitas oleh ${actorName}.` : "";
      break;
  }

  return {
    id: row.id,
    eventType: row.event_type,
    label,
    detail,
    actorId,
    actorName,
    targetUserId,
    targetName: targetName || null,
    createdAt: row.created_at,
  };
}

async function fetchUserOrgMetaMap(
  userIds: string[]
): Promise<Map<string, { department?: string; jobLevelName?: string }>> {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => Boolean(id) && !id.startsWith("guest_"))));
  const result = new Map<string, { department?: string; jobLevelName?: string }>();
  if (uniqueIds.length === 0) return result;

  const [userRows, posRows, levelRows] = await Promise.all([
    supabaseSelectLimited<{
      id: string;
      job_position_id?: number | null;
      job_level_id?: number | null;
      division?: string | null;
    }>("users", {
      select: "id,job_position_id,job_level_id,division",
      filters: [["id", `in.(${formatPostgrestInList(uniqueIds)})`]],
      limit: uniqueIds.length + 10,
    }).catch(() => []),
    supabaseSelectAll<{ id: number; department?: string }>("job_positions", {
      select: "id,department",
    }).catch(() => []),
    supabaseSelectAll<{ id: number; level_name?: string }>("job_levels", {
      select: "id,level_name",
    }).catch(() => []),
  ]);

  const posDeptMap = new Map(posRows.map((p) => [Number(p.id), String(p.department || "").trim()]));
  const lvlNameMap = new Map(levelRows.map((l) => [Number(l.id), String(l.level_name || "").trim()]));

  for (const row of userRows) {
    const posId = Number(row.job_position_id || 0);
    const lvlId = Number(row.job_level_id || 0);
    const dept = (row.division ? String(row.division).trim() : "") || posDeptMap.get(posId) || "";
    const lvl = lvlNameMap.get(lvlId) || "";
    result.set(row.id, {
      department: dept || undefined,
      jobLevelName: lvl || undefined,
    });
  }
  return result;
}

export async function getRoomSessionDetailAndAttendance(
  roomCode: string,
  actor: UserAccount
): Promise<
  | { ok: true; detail: MeetingSessionDetailDTO }
  | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang Kelas Online tidak ditemukan." };
  }

  const myPart = await getParticipantRow(room.id, actor.id);
  if (!canUserAccessPrivateRoom(room, actor, myPart)) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin mengakses detail sesi Kelas Online ini.",
    };
  }

  const [partRows, eventRows, fbRows, msgRows, hostMap] = await Promise.all([
    supabaseSelectAll<ParticipantRow>("virtual_room_participants", {
      filters: [["room_id", `eq.${room.id}`]],
      order: "joined_at.asc",
    }),
    supabaseSelectAll<RoomEventRow>("virtual_room_events", {
      filters: [["room_id", `eq.${room.id}`]],
      order: "created_at.asc",
    }),
    readGuestFallbackRows(room.id),
    supabaseSelectAll<{ message_type: VirtualMessageType; message_content: string }>(
      "virtual_room_messages",
      {
        select: "message_type,message_content",
        filters: [["room_id", `eq.${room.id}`]],
      }
    ),
    fetchUserSummaryMap([room.created_by, room.host_user_id]),
  ]);

  const parsedEvents = eventRows
    .filter((ev) => ev.event_type !== "rtc_signal")
    .map((ev) => ({
      row: ev,
      payload: parseEventPayloadSafe(ev.event_payload),
    }));

  const referencedUserIds = new Set<string>([room.created_by, room.host_user_id]);
  for (const p of partRows) {
    referencedUserIds.add(p.user_id);
  }
  for (const { row, payload } of parsedEvents) {
    if (row.actor_id) referencedUserIds.add(row.actor_id);
    if (typeof payload.targetUserId === "string" && payload.targetUserId.trim()) {
      referencedUserIds.add(payload.targetUserId.trim());
    }
  }

  const [userMap, orgMetaMap] = await Promise.all([
    fetchUserSummaryMap(Array.from(referencedUserIds)),
    fetchUserOrgMetaMap(Array.from(referencedUserIds)),
  ]);
  const enrichedRoom: RoomRow = {
    ...room,
    created_by_name:
      hostMap.get(room.created_by)?.full_name ||
      userMap.get(room.created_by)?.full_name ||
      room.created_by,
    host_name:
      hostMap.get(room.host_user_id)?.full_name ||
      userMap.get(room.host_user_id)?.full_name ||
      room.host_user_id,
  };

  const mergedPartRows = [...partRows];
  const seenUserIds = new Set(partRows.map((p) => p.user_id));
  for (const fb of fbRows) {
    if (!seenUserIds.has(fb.user_id)) {
      mergedPartRows.push(fb);
      seenUserIds.add(fb.user_id);
    }
  }

  const participantByUserId = new Map<string, ParticipantRow>();
  for (const p of mergedPartRows) {
    const u = userMap.get(p.user_id);
    participantByUserId.set(p.user_id, {
      ...p,
      full_name: p.full_name || u?.full_name || p.display_name,
      email: p.email || u?.email || "",
      lms_role: p.lms_role || u?.role || "trainee",
    });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Tentukan waktu mulai dan selesai kelas secara akurat
  const firstJoinEventTs = parsedEvents.find(
    ({ row }) => row.event_type === "participant_joined"
  )?.row.created_at;
  const earliestPartJoinedTs = mergedPartRows
    .map((p) => p.joined_at)
    .filter((ts): ts is string => Boolean(ts))
    .sort()[0];

  const classStartAt =
    room.started_at ||
    (room.room_status !== "scheduled"
      ? firstJoinEventTs || earliestPartJoinedTs || room.created_at
      : firstJoinEventTs || null);

  let classEndAt: string | null = null;
  if (room.room_status === "ended") {
    const roomEndedEventTs = [...parsedEvents]
      .reverse()
      .find(({ row }) => row.event_type === "room_ended")?.row.created_at;
    const latestLeftTs = mergedPartRows
      .map((p) => p.left_at)
      .filter((ts): ts is string => Boolean(ts))
      .sort()
      .slice(-1)[0];
    classEndAt =
      room.ended_at || roomEndedEventTs || latestLeftTs || classStartAt || room.created_at;
  }

  const classStartMs = classStartAt ? Date.parse(classStartAt) : NaN;
  const classEndMs = classEndAt ? Date.parse(classEndAt) : nowMs;
  const classDurationSeconds =
    classStartAt && Number.isFinite(classStartMs)
      ? Math.max(0, Math.round(((Number.isFinite(classEndMs) ? classEndMs : nowMs) - classStartMs) / 1000))
      : 0;

  let startedRelativeToScheduleSeconds: number | null = null;
  if (classStartAt && room.scheduled_for && Number.isFinite(classStartMs)) {
    const schedMs = Date.parse(room.scheduled_for);
    if (Number.isFinite(schedMs)) {
      startedRelativeToScheduleSeconds = Math.round((classStartMs - schedMs) / 1000);
    }
  }

  // Bangun interval sesi masuk/keluar per user dari virtual_room_events
  interface RawInterval {
    joinedAt: string;
    leftAt: string | null;
    endedByRoomClose?: boolean;
    wasRemoved?: boolean;
  }
  const intervalsByUser = new Map<string, RawInterval[]>();
  const lastDisplayNameByUser = new Map<string, string>();
  let totalJoinEvents = 0;
  let totalLeaveEvents = 0;

  for (const { row, payload } of parsedEvents) {
    if (row.event_type === "participant_joined" && row.actor_id) {
      totalJoinEvents += 1;
      const uid = row.actor_id;
      const evName = String(payload.displayName || "").trim();
      if (evName) lastDisplayNameByUser.set(uid, evName);

      const list = intervalsByUser.get(uid) || [];
      const currentOpen = list[list.length - 1];
      if (!currentOpen || currentOpen.leftAt !== null) {
        list.push({ joinedAt: row.created_at, leftAt: null });
        intervalsByUser.set(uid, list);
      }
    } else if (row.event_type === "participant_left" && row.actor_id) {
      totalLeaveEvents += 1;
      const uid = row.actor_id;
      const list = intervalsByUser.get(uid) || [];
      const currentOpen = list[list.length - 1];
      if (currentOpen && currentOpen.leftAt === null) {
        currentOpen.leftAt = row.created_at;
        if (payload.endedByRoomClose) {
          currentOpen.endedByRoomClose = true;
        }
      }
    } else if (row.event_type === "participant_removed") {
      const targetUid = String(payload.targetUserId || "").trim();
      if (targetUid) {
        totalLeaveEvents += 1;
        const list = intervalsByUser.get(targetUid) || [];
        const currentOpen = list[list.length - 1];
        if (currentOpen && currentOpen.leftAt === null) {
          currentOpen.leftAt = row.created_at;
          currentOpen.wasRemoved = true;
        }
      }
    }
  }

  // Gabungkan semua user yang punya data peserta atau event bergabung
  const candidateUserIds = new Set<string>([
    ...Array.from(participantByUserId.keys()),
    ...Array.from(intervalsByUser.keys()),
  ]);

  const fullAttendance: MeetingParticipantAttendanceDTO[] = [];

  for (const uid of candidateUserIds) {
    const part = participantByUserId.get(uid);
    const userSummary = userMap.get(uid);
    const rawIntervals = [...(intervalsByUser.get(uid) || [])];

    // Fallback untuk ruang lama sebelum logging event detail atau jika hanya ada kolom joined_at
    if (rawIntervals.length === 0 && part?.joined_at) {
      const fallbackLeftAt =
        part.participant_status === "joined" && room.room_status !== "ended"
          ? null
          : part.left_at || classEndAt || part.updated_at || nowIso;
      rawIntervals.push({
        joinedAt: part.joined_at,
        leftAt: fallbackLeftAt,
        endedByRoomClose: room.room_status === "ended" && !part.left_at,
        wasRemoved: part.participant_status === "removed",
      });
      totalJoinEvents += 1;
      if (fallbackLeftAt) totalLeaveEvents += 1;
    }

    if (rawIntervals.length === 0) {
      continue;
    }

    // Pastikan interval terakhir tertutup apabila kelas berakhir atau status DB sudah left/removed
    const lastInterval = rawIntervals[rawIntervals.length - 1];
    if (lastInterval && lastInterval.leftAt === null) {
      if (room.room_status === "ended") {
        lastInterval.leftAt = part?.left_at || classEndAt || nowIso;
        lastInterval.endedByRoomClose = true;
      } else if (
        part &&
        (part.participant_status === "left" || part.participant_status === "removed")
      ) {
        lastInterval.leftAt = part.left_at || part.updated_at || nowIso;
        lastInterval.wasRemoved = part.participant_status === "removed";
      }
    }

    const sessions: MeetingAttendanceIntervalDTO[] = rawIntervals.map((iv) => {
      const sMs = Date.parse(iv.joinedAt);
      const eMs = iv.leftAt ? Date.parse(iv.leftAt) : nowMs;
      const dur =
        Number.isFinite(sMs) && Number.isFinite(eMs)
          ? Math.max(0, Math.round((eMs - sMs) / 1000))
          : 0;
      return {
        joinedAt: iv.joinedAt,
        leftAt: iv.leftAt,
        durationSeconds: dur,
        endedByRoomClose: iv.endedByRoomClose,
        wasRemoved: iv.wasRemoved,
        isOngoing: iv.leftAt === null,
      };
    });

    const firstJoinedAt = sessions[0]?.joinedAt || part?.joined_at || null;
    const isCurrentlyInside = sessions.some((s) => s.isOngoing);
    const lastLeftAt = isCurrentlyInside
      ? null
      : sessions[sessions.length - 1]?.leftAt || part?.left_at || null;

    let lateSecondsFromStart: number | null = null;
    if (firstJoinedAt && classStartAt && Number.isFinite(classStartMs)) {
      const firstMs = Date.parse(firstJoinedAt);
      if (Number.isFinite(firstMs)) {
        const diffSec = Math.round((firstMs - classStartMs) / 1000);
        // Toleransi +/- 5 detik agar pengelola yang memulai kelas tidak terbaca terlambat
        lateSecondsFromStart = diffSec <= 5 ? 0 : diffSec;
      }
    }

    const totalDurationSeconds = sessions.reduce((acc, s) => acc + s.durationSeconds, 0);
    const attendancePercent =
      classDurationSeconds > 0
        ? Math.min(100, Math.round((totalDurationSeconds / classDurationSeconds) * 100))
        : isCurrentlyInside
          ? 100
          : 0;

    const fullName =
      userSummary?.full_name ||
      part?.full_name ||
      part?.display_name ||
      lastDisplayNameByUser.get(uid) ||
      uid;
    const displayName =
      part?.display_name || lastDisplayNameByUser.get(uid) || fullName;

    const orgMeta = orgMetaMap.get(uid);
    fullAttendance.push({
      userId: uid,
      fullName,
      displayName,
      email: userSummary?.email || part?.email || "",
      department: orgMeta?.department,
      jobLevelName: orgMeta?.jobLevelName,
      lmsRole: (userSummary?.role || part?.lms_role || "trainee") as UserRole,
      participantRole:
        part?.participant_role ||
        (room.host_user_id === uid ? "host" : "participant"),
      currentStatus:
        part?.participant_status || (isCurrentlyInside ? "joined" : "left"),
      firstJoinedAt,
      lastLeftAt,
      lateSecondsFromStart,
      totalDurationSeconds,
      attendancePercent,
      joinCount: sessions.length,
      isCurrentlyInside,
      sessions,
    });
  }

  fullAttendance.sort((a, b) => {
    if (a.participantRole === "host" && b.participantRole !== "host") return -1;
    if (b.participantRole === "host" && a.participantRole !== "host") return 1;
    return (a.firstJoinedAt || "").localeCompare(b.firstJoinedAt || "");
  });

  const nonJoinLeaveChatCount = msgRows.filter((m) => !isJoinLeaveSystemMessage(m)).length;
  const roomDto = await mapRoomRowToDTO(enrichedRoom, actor, {
    myParticipant: myPart,
    messageCount: nonJoinLeaveChatCount,
  });

  const canViewFullRoster =
    isRoomModeratorOrHost(room, actor, myPart) || actor.role === "trainer";

  const visibleAttendance = canViewFullRoster
    ? fullAttendance
    : fullAttendance.filter((row) => row.userId === actor.id);

  const rawTimeline = parsedEvents
    .filter(({ row }) => row.event_type !== "reaction_sent")
    .map(({ row, payload }) =>
      describeRoomTimelineEvent(row, payload, userMap, participantByUserId)
    );

  const PUBLIC_ROOM_TIMELINE_TYPES = new Set([
    "room_created",
    "room_ended",
    "room_locked",
    "room_unlocked",
    "host_transferred",
  ]);
  const visibleTimeline = canViewFullRoster
    ? rawTimeline
    : rawTimeline.filter(
        (ev) =>
          PUBLIC_ROOM_TIMELINE_TYPES.has(ev.eventType) ||
          ev.actorId === actor.id ||
          ev.targetUserId === actor.id
      );

  const totalDurationSecondsAll = fullAttendance.reduce(
    (sum, p) => sum + p.totalDurationSeconds,
    0
  );
  const longestDurationSeconds = fullAttendance.reduce(
    (max, p) => (p.totalDurationSeconds > max ? p.totalDurationSeconds : max),
    0
  );

  return {
    ok: true,
    detail: {
      room: roomDto,
      timing: {
        scheduledFor: room.scheduled_for || null,
        classStartAt,
        classEndAt,
        classDurationSeconds,
        isOngoing: room.room_status === "active",
        startedRelativeToScheduleSeconds,
      },
      summary: {
        totalParticipantsEntered: fullAttendance.length,
        currentlyInsideCount: fullAttendance.filter((p) => p.isCurrentlyInside).length,
        totalJoinEvents,
        totalLeaveEvents,
        totalDurationSecondsAll,
        averageDurationSeconds:
          fullAttendance.length > 0
            ? Math.round(totalDurationSecondsAll / fullAttendance.length)
            : 0,
        longestDurationSeconds,
        totalChatMessages: nonJoinLeaveChatCount,
      },
      canViewFullRoster,
      attendance: visibleAttendance,
      timeline: visibleTimeline,
      generatedAt: nowIso,
    },
  };
}

export async function resolveLocalRoomSignalContext(
  roomCode: string,
  actor: UserAccount
): Promise<
  | { ok: true; roomId: string; roomCode: string; roomStatus: VirtualRoomStatus; isModerator: boolean; participantStatus: VirtualParticipantStatus | null }
  | { ok: false; status: number; error: string }
> {
  const room = await getRoomRowByCode(roomCode);
  if (!room) {
    return { ok: false, status: 404, error: "Ruang Kelas Online Local tidak ditemukan." };
  }
  const myPart = await getParticipantRow(room.id, actor.id);
  if (!canUserAccessPrivateRoom(room, actor, myPart)) {
    return {
      ok: false,
      status: 403,
      error: "Ruang Kelas Online ini bersifat Privat dan akun Anda tidak termasuk peserta yang diundang.",
    };
  }
  const isModerator = isRoomModeratorOrHost(room, actor, myPart);
  if (room.room_status === "ended") {
    return {
      ok: false,
      status: 423,
      error: "Sesi Kelas Online Local telah diakhiri dan terkunci.",
    };
  }
  if (room.is_locked && !isModerator) {
    return {
      ok: false,
      status: 423,
      error: "Sesi Kelas Online Local sedang dikunci oleh Trainer/Host.",
    };
  }
  if (myPart?.participant_status === "removed" && !isModerator) {
    return {
      ok: false,
      status: 403,
      error: "Anda telah dikeluarkan dari sesi Kelas Online ini.",
    };
  }
  if (myPart?.participant_status === "rejected" && !isModerator) {
    return {
      ok: false,
      status: 403,
      error: "Permintaan bergabung Anda ditolak oleh Host.",
    };
  }
  return {
    ok: true,
    roomId: room.id,
    roomCode: room.room_code,
    roomStatus: room.room_status,
    isModerator,
    participantStatus: myPart?.participant_status || null,
  };
}

export async function touchParticipantHeartbeat(roomId: string, userId: string): Promise<void> {
  await supabaseUpdate(
    "virtual_room_participants",
    [
      ["room_id", `eq.${roomId}`],
      ["user_id", `eq.${userId}`],
    ],
    { updated_at: new Date().toISOString() }
  ).catch(() => undefined);
}
