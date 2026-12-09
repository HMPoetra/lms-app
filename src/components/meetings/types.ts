import type { ConnectionQuality, Track } from "livekit-client";
import type { VirtualParticipantRole } from "@/lib/meeting-types";

export interface LiveParticipantView {
  identity: string;
  displayName: string;
  username: string;
  isLocal: boolean;
  participantRole: VirtualParticipantRole;
  isSpeaking: boolean;
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  isScreenSharing: boolean;
  isHandRaised: boolean;
  handRaisedAt: string | null;
  canShareScreen: boolean;
  connectionQuality: ConnectionQuality;
  cameraTrack?: Track;
  microphoneTrack?: Track;
  screenShareTrack?: Track;
  screenShareAudioTrack?: Track;
}

export interface FloatingReactionItem {
  id: string;
  senderId: string;
  senderName: string;
  emoji: string;
  label: string;
  createdAt: number;
}

export interface DeviceOption {
  deviceId: string;
  label: string;
}
