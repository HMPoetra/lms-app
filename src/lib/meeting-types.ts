import { UserRole } from "./lms-types";

export type VirtualRoomStatus = "scheduled" | "active" | "ended";
export type VirtualRoomVisibility = "public" | "private";
export type VirtualRoomEngine = "livekit" | "local";
export type VirtualParticipantRole = "host" | "moderator" | "participant";
export type VirtualParticipantStatus =
  | "waiting"
  | "admitted"
  | "joined"
  | "left"
  | "removed"
  | "rejected";
export type VirtualMessageType = "regular" | "system" | "notification";
export type ScreenShareQualityMode = "smooth" | "balanced" | "detail";

export type MeetingReactionKey =
  | "like"
  | "love"
  | "laugh"
  | "applause"
  | "wow"
  | "celebration"
  | "dislike";

export interface MeetingReactionOption {
  key: MeetingReactionKey;
  emoji: string;
  label: string;
}

export const MEETING_REACTIONS: MeetingReactionOption[] = [
  { key: "like", emoji: "👍", label: "Like" },
  { key: "love", emoji: "❤️", label: "Love" },
  { key: "laugh", emoji: "😂", label: "Laugh" },
  { key: "applause", emoji: "👏", label: "Applause" },
  { key: "wow", emoji: "😮", label: "Wow" },
  { key: "celebration", emoji: "🎉", label: "Celebration" },
  { key: "dislike", emoji: "👎", label: "Dislike" },
];

export const CHAT_QUICK_EMOJIS = [
  "👍",
  "👏",
  "❤️",
  "😂",
  "🔥",
  "🎉",
  "😮",
  "🙏",
  "✅",
  "💡",
  "📌",
  "🙋",
];

export interface VirtualRoomDTO {
  id: string;
  roomName: string;
  roomDescription: string;
  roomCode: string;
  providerRoomName: string;
  roomEngine?: VirtualRoomEngine;
  createdBy: string;
  createdByName: string;
  hostUserId: string;
  hostName: string;
  roomStatus: VirtualRoomStatus;
  roomVisibility: VirtualRoomVisibility;
  hasPassword: boolean;
  allowedUserIds: string[];
  maxParticipants: number;
  waitingRoomEnabled: boolean;
  isLocked: boolean;
  allowParticipantScreenShare: boolean;
  allowParticipantChat: boolean;
  scheduledFor: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  activeParticipantCount: number;
  waitingParticipantCount: number;
  hasActiveHost?: boolean;
  messageCount: number;
  myRole: VirtualParticipantRole | null;
  myStatus: VirtualParticipantStatus | null;
  canModerate: boolean;
  canDelete: boolean;
}

export interface VirtualParticipantDTO {
  id: string;
  roomId: string;
  userId: string;
  username: string;
  fullName: string;
  displayName: string;
  lmsRole: UserRole;
  participantRole: VirtualParticipantRole;
  participantStatus: VirtualParticipantStatus;
  isHandRaised: boolean;
  handRaisedAt: string | null;
  canShareScreen: boolean;
  isMutedByHost: boolean;
  joinedAt: string | null;
  leftAt: string | null;
  updatedAt: string;
}

export interface VirtualMessageDTO {
  id: string;
  roomId: string;
  senderId: string | null;
  senderName: string;
  senderRole: string;
  messageContent: string;
  messageType: VirtualMessageType;
  createdAt: string;
}

export interface VirtualRoomEventDTO {
  id: string;
  roomId: string;
  actorId: string | null;
  eventType: string;
  eventPayload: Record<string, unknown>;
  createdAt: string;
}

export interface PreJoinPreferences {
  displayName: string;
  cameraEnabled: boolean;
  microphoneEnabled: boolean;
  cameraDeviceId: string;
  microphoneDeviceId: string;
  speakerDeviceId: string;
  passcode?: string;
}

export interface LiveKitPacketReaction {
  type: "reaction";
  id: string;
  reactionKey: MeetingReactionKey;
  emoji: string;
  label: string;
  senderId: string;
  senderName: string;
  timestamp: number;
}

export interface LiveKitPacketRaiseHand {
  type: "raise_hand";
  userId: string;
  senderName: string;
  raised: boolean;
  timestamp: number;
}

export interface LiveKitPacketChat {
  type: "chat";
  message: VirtualMessageDTO;
}

export interface LiveKitPacketControl {
  type: "control";
  action:
    | "room_updated"
    | "room_ended"
    | "participant_muted"
    | "mute_all"
    | "participant_removed"
    | "role_changed"
    | "host_transferred"
    | "participants_changed"
    | "screen_share_policy"
    | "hand_lowered_by_host";
  targetUserId?: string;
  actorId: string;
  actorName: string;
  note?: string;
  timestamp: number;
}

export type LiveKitDataPacket =
  | LiveKitPacketReaction
  | LiveKitPacketRaiseHand
  | LiveKitPacketChat
  | LiveKitPacketControl;

export function getInitials(name: string): string {
  const parts = (name || "U")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getAvatarGradient(seed: string): string {
  const palette = [
    "from-blue-600 to-indigo-600",
    "from-emerald-600 to-teal-600",
    "from-violet-600 to-purple-600",
    "from-amber-600 to-orange-600",
    "from-rose-600 to-pink-600",
    "from-cyan-600 to-sky-600",
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

export function extractRoomCodeFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const parsed = new URL(trimmed);
      const queryCode = parsed.searchParams.get("code");
      if (queryCode) return queryCode.trim().toUpperCase();
      const match = parsed.pathname.match(
        /\/(?:meetings|kelas-online-local)\/([A-Za-z0-9-]+)(?:\/live|\/detail)?/i
      );
      if (
        match?.[1] &&
        !["create", "join", "manage", "detail"].includes(match[1].toLowerCase())
      ) {
        return match[1].toUpperCase();
      }
    }
  } catch {
    // fallback to plain room code parsing
  }
  const queryFallback = trimmed.match(/[?&]code=([A-Za-z0-9-]+)/i);
  if (queryFallback?.[1]) {
    return queryFallback[1].trim().toUpperCase();
  }
  const pathMatch = trimmed.match(
    /\/(?:meetings|kelas-online-local)\/([A-Za-z0-9-]+)(?:\/live|\/detail)?/i
  );
  if (
    pathMatch?.[1] &&
    !["create", "join", "manage", "detail"].includes(pathMatch[1].toLowerCase())
  ) {
    return pathMatch[1].toUpperCase();
  }
  return trimmed.replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
}

export interface MeetingAttendanceIntervalDTO {
  joinedAt: string;
  leftAt: string | null;
  durationSeconds: number;
  endedByRoomClose?: boolean;
  wasRemoved?: boolean;
  isOngoing: boolean;
}

export interface MeetingParticipantAttendanceDTO {
  userId: string;
  fullName: string;
  displayName: string;
  email: string;
  department?: string;
  jobLevelName?: string;
  lmsRole: UserRole;
  participantRole: VirtualParticipantRole;
  currentStatus: VirtualParticipantStatus;
  firstJoinedAt: string | null;
  lastLeftAt: string | null;
  lateSecondsFromStart: number | null;
  totalDurationSeconds: number;
  attendancePercent: number;
  joinCount: number;
  isCurrentlyInside: boolean;
  sessions: MeetingAttendanceIntervalDTO[];
}

export interface MeetingSessionTimelineEventDTO {
  id: string;
  eventType: string;
  label: string;
  detail: string;
  actorId: string | null;
  actorName: string;
  targetUserId: string | null;
  targetName: string | null;
  createdAt: string;
}

export interface MeetingSessionDetailDTO {
  room: VirtualRoomDTO;
  timing: {
    scheduledFor: string | null;
    classStartAt: string | null;
    classEndAt: string | null;
    classDurationSeconds: number;
    isOngoing: boolean;
    startedRelativeToScheduleSeconds: number | null;
  };
  summary: {
    totalParticipantsEntered: number;
    currentlyInsideCount: number;
    totalJoinEvents: number;
    totalLeaveEvents: number;
    totalDurationSecondsAll: number;
    averageDurationSeconds: number;
    longestDurationSeconds: number;
    totalChatMessages: number;
  };
  canViewFullRoster: boolean;
  attendance: MeetingParticipantAttendanceDTO[];
  timeline: MeetingSessionTimelineEventDTO[];
  generatedAt: string;
}

export function formatDurationHuman(totalSeconds: number, lang: "id" | "en" = "id"): string {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (lang === "en") {
    if (hours > 0) {
      return `${hours}h ${minutes}m ${seconds}s`;
    }
    if (minutes > 0) {
      return `${minutes}m ${seconds}s`;
    }
    return `${seconds}s`;
  }

  if (hours > 0) {
    return `${hours} jam ${minutes} mnt ${seconds} dtk`;
  }
  if (minutes > 0) {
    return `${minutes} mnt ${seconds} dtk`;
  }
  return `${seconds} dtk`;
}

export function formatDurationCompact(totalSeconds: number, lang: "id" | "en" = "id"): string {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (lang === "en") {
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    if (minutes > 0) return `${minutes}m ${seconds}s`;
    return `${seconds}s`;
  }

  if (hours > 0) return minutes > 0 ? `${hours} j ${minutes} m` : `${hours} jam`;
  if (minutes > 0) return `${minutes} mnt ${seconds} dtk`;
  return `${seconds} dtk`;
}
