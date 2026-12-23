"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OpenBookAnimation } from "@/components/loading";
import {
  ConnectionQuality,
  ConnectionState,
  DisconnectReason,
  LocalVideoTrack,
  Participant,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  ScreenShareCaptureOptions,
  Track,
  TrackPublishOptions,
  VideoPresets,
  VideoQuality,
} from "livekit-client";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Power,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  LiveKitDataPacket,
  MEETING_REACTIONS,
  MeetingReactionKey,
  ScreenShareQualityMode,
  VirtualMessageDTO,
  VirtualParticipantDTO,
  VirtualRoomDTO,
} from "@/lib/meeting-types";
import { withCsrfHeaders } from "@/lib/client-csrf";
import {
  buildMeetingInviteUrl,
  clearPreJoinPasscode,
  loadPreJoinPreferences,
} from "@/lib/meeting-client-prefs";
import { acquireBackgroundTabLock, startBackgroundTicker } from "@/lib/background-keepalive";
import { MeetingHeader } from "./MeetingHeader";
import { VideoStage } from "./VideoStage";
import { MeetingControlBar } from "./MeetingControlBar";
import { MeetingSidebar } from "./MeetingSidebar";
import type {
  DeviceOption,
  FloatingReactionItem,
  LiveParticipantView,
} from "./types";
import { ModalPortal } from "@/components/ui/ModalPortal";
import {
  formatRecordedFileSize,
  triggerRecordingDownload,
  useMeetingRecorder,
} from "@/lib/use-meeting-recorder";
import { Download } from "lucide-react";

interface LiveMeetingRoomProps {
  roomCode: string;
}

const DATA_TOPIC = "mv_meeting_signal";

function getScreenShareProfile(mode: ScreenShareQualityMode): {
  capture: ScreenShareCaptureOptions;
  publish: TrackPublishOptions;
  contentHint: "motion" | "detail";
  degradationPreference: RTCDegradationPreference;
  maxBitrate: number;
  maxFramerate: number;
  label: string;
} {
  if (mode === "balanced") {
    return {
      capture: {
        audio: true,
        selfBrowserSurface: "include",
        surfaceSwitching: "include",
        contentHint: "motion",
        resolution: { width: 1920, height: 1080, frameRate: 30 },
      },
      publish: {
        simulcast: false,
        videoCodec: "vp8",
        degradationPreference: "maintain-framerate",
        screenShareEncoding: {
          maxBitrate: 3_500_000,
          maxFramerate: 30,
          priority: "high",
        },
      },
      contentHint: "motion",
      degradationPreference: "maintain-framerate",
      maxBitrate: 3_500_000,
      maxFramerate: 30,
      label: "HD Smooth (1080p 30fps)",
    };
  }
  if (mode === "detail") {
    return {
      capture: {
        audio: true,
        selfBrowserSurface: "include",
        surfaceSwitching: "include",
        contentHint: "detail",
        resolution: { width: 1920, height: 1080, frameRate: 15 },
      },
      publish: {
        simulcast: false,
        videoCodec: "vp8",
        degradationPreference: "maintain-resolution",
        screenShareEncoding: {
          maxBitrate: 2_200_000,
          maxFramerate: 15,
          priority: "high",
        },
      },
      contentHint: "detail",
      degradationPreference: "maintain-resolution",
      maxBitrate: 2_200_000,
      maxFramerate: 15,
      label: "Tajam Teks (1080p Detail)",
    };
  }
  // Default: "smooth" — 720p 30fps single-layer hardware friendly, zero CPU stutter
  return {
    capture: {
      audio: true,
      selfBrowserSurface: "include",
      surfaceSwitching: "include",
      contentHint: "motion",
      resolution: { width: 1280, height: 720, frameRate: 30 },
    },
    publish: {
      simulcast: false,
      videoCodec: "vp8",
      degradationPreference: "maintain-framerate",
      screenShareEncoding: {
        maxBitrate: 2_500_000,
        maxFramerate: 30,
        priority: "high",
      },
    },
    contentHint: "motion",
    degradationPreference: "maintain-framerate",
    maxBitrate: 2_500_000,
    maxFramerate: 30,
    label: "Smooth Anti-Lag (720p 30fps)",
  };
}

async function applyScreenTrackTuning(
  track: LocalVideoTrack | undefined,
  mode: ScreenShareQualityMode
): Promise<void> {
  if (!track) return;
  const profile = getScreenShareProfile(mode);
  const mediaTrack = track.mediaStreamTrack;
  if (mediaTrack) {
    try {
      if ("contentHint" in mediaTrack) {
        mediaTrack.contentHint = profile.contentHint;
      }
      const targetRes = profile.capture.resolution;
      if (targetRes && typeof mediaTrack.applyConstraints === "function") {
        await mediaTrack
          .applyConstraints({
            width: { ideal: targetRes.width, max: targetRes.width },
            height: { ideal: targetRes.height, max: targetRes.height },
            frameRate: { ideal: profile.maxFramerate, max: profile.maxFramerate },
          })
          .catch(() => undefined);
      }
    } catch {
      // ignore unsupported track constraints
    }
  }

  // Tune underlying RTCRtpSender encoding parameters for stable framerate & bitrate
  const sender = (track as unknown as { sender?: RTCRtpSender }).sender;
  if (sender && typeof sender.getParameters === "function") {
    try {
      const params = sender.getParameters();
      params.degradationPreference = profile.degradationPreference;
      if (Array.isArray(params.encodings) && params.encodings.length > 0) {
        params.encodings = params.encodings.map((enc) => ({
          ...enc,
          maxBitrate: profile.maxBitrate,
          maxFramerate: profile.maxFramerate,
          priority: "high",
        }));
      }
      await sender.setParameters(params).catch(() => undefined);
    } catch {
      // ignore browser parameter limitations
    }
  }
}

export const LiveMeetingRoom: React.FC<LiveMeetingRoomProps> = ({ roomCode }) => {
  const router = useRouter();
  const { currentUser, isAuthenticated, isStoreHydrated } = useLMS();
  useEffect(() => {
    if (isStoreHydrated && !isAuthenticated && roomCode) {
      router.replace(`/login?next=${encodeURIComponent(`/meetings/${roomCode}`)}`);
    }
  }, [isAuthenticated, isStoreHydrated, roomCode, router]);
  const { notify, confirm } = useFeedback();
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const isAuthenticatedRef = useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;
  const currentUserNameRef = useRef(currentUser?.fullName || "");
  currentUserNameRef.current = currentUser?.fullName || "";

  // Room & Server Metadata
  const [roomMeta, setRoomMeta] = useState<VirtualRoomDTO | null>(null);
  const [selfUserId, setSelfUserId] = useState<string>(currentUser?.id || "");
  const [selfDisplayName, setSelfDisplayName] = useState<string>(
    currentUser?.fullName || ""
  );
  const selfUserIdRef = useRef<string>(currentUser?.id || "");
  useEffect(() => {
    selfUserIdRef.current = selfUserId;
  }, [selfUserId]);
  const [dbParticipants, setDbParticipants] = useState<VirtualParticipantDTO[]>([]);
  const [waitingParticipants, setWaitingParticipants] = useState<VirtualParticipantDTO[]>([]);
  const [messages, setMessages] = useState<VirtualMessageDTO[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextMsgCursor, setNextMsgCursor] = useState<string | null>(null);
  const [loadingMoreMessages, setLoadingMoreMessages] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);

  // Connection & Lifecycle State
  const [bootState, setBootState] = useState<
    "connecting" | "waiting" | "connected" | "ended" | "removed" | "error"
  >("connecting");
  const [bootError, setBootError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Connecting
  );
  const [isBrowserOffline, setIsBrowserOffline] = useState(false);

  // LiveKit Reactive Tick (triggers efficient snapshot rebuild on track/participant events)
  const [lkTick, setLkTick] = useState(0);
  const [activeSpeakerIds, setActiveSpeakerIds] = useState<Set<string>>(new Set());
  const [reactions, setReactions] = useState<FloatingReactionItem[]>([]);

  // UI Controls State
  const [layoutMode, setLayoutMode] = useState<"grid" | "spotlight">("grid");
  const [screenShareMode, setScreenShareMode] =
    useState<ScreenShareQualityMode>("smooth");
  const [pinnedIdentity, setPinnedIdentity] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"participants" | "chat">("chat");
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);

  // Media Devices
  const [cameras, setCameras] = useState<DeviceOption[]>([]);
  const [mics, setMics] = useState<DeviceOption[]>([]);
  const [speakers, setSpeakers] = useState<DeviceOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [selectedMicId, setSelectedMicId] = useState("");
  const [selectedSpeakerId, setSelectedSpeakerId] = useState("");
  const [speakerSupported, setSpeakerSupported] = useState(false);

  const lkRoomRef = useRef<Room | null>(null);
  const sidebarOpenRef = useRef(sidebarOpen);

  const recorder = useMeetingRecorder({
    roomCode,
    canRecord: Boolean(roomMeta?.canModerate),
    getLocalMicStream: () => {
      const pub = lkRoomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone);
      const mt = pub?.track?.mediaStreamTrack;
      return mt && mt.readyState === "live" ? new MediaStream([mt]) : null;
    },
    getRemoteAudioStreams: () => {
      const streams: MediaStream[] = [];
      const lk = lkRoomRef.current;
      if (!lk) return streams;
      lk.remoteParticipants.forEach((rp) => {
        rp.trackPublications.forEach((pub) => {
          if (pub.kind === Track.Kind.Audio && pub.track?.mediaStreamTrack?.readyState === "live") {
            streams.push(new MediaStream([pub.track.mediaStreamTrack]));
          }
        });
      });
      return streams;
    },
    onRecordingStarted: () => {
      void fetch(`/api/meetings/${encodeURIComponent(roomCode)}/events`, {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ eventType: "recording_started" }),
      }).catch(() => undefined);
    },
    onRecordingStopped: (files) => {
      void fetch(`/api/meetings/${encodeURIComponent(roomCode)}/events`, {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ eventType: "recording_stopped" }),
      }).catch(() => undefined);
      notify({
        type: "success",
        title: "Rekaman Disimpan",
        message: `${files.length} file rekaman (Video+Audio & Audio Only) siap disimpan ke perangkat Anda.`,
        category: "Kelas Online",
      });
    },
    onError: (msg) =>
      notify({ type: "error", title: "Rekam Layar Gagal", message: msg, category: "Kelas Online" }),
  });
  const sidebarTabRef = useRef(sidebarTab);
  const screenShareModeRef = useRef<ScreenShareQualityMode>(screenShareMode);
  const intentionalLeaveRef = useRef(false);
  const lastReactionMsRef = useRef(0);

  useEffect(() => {
    screenShareModeRef.current = screenShareMode;
  }, [screenShareMode]);

  useEffect(() => {
    sidebarOpenRef.current = sidebarOpen;
    sidebarTabRef.current = sidebarTab;
    if (sidebarOpen && sidebarTab === "chat") {
      setUnreadChatCount(0);
    }
  }, [sidebarOpen, sidebarTab]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSpeakerSupported(
      typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype
    );
    setIsBrowserOffline(!navigator.onLine);
    const onOnline = () => {
      setIsBrowserOffline(false);
      notify({
        type: "info",
        title: "Koneksi Kembali Online",
        message: "Menyinkronkan ulang sesi meeting...",
        category: "Meeting",
      });
    };
    const onOffline = () => {
      setIsBrowserOffline(true);
      notify({
        type: "warning",
        title: "Koneksi Internet Terputus",
        message: "Mencoba menyambungkan kembali secara otomatis saat jaringan pulih.",
        category: "Meeting",
      });
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [notify]);

  const refreshMediaDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setCameras(
        list
          .filter((d) => d.kind === "videoinput")
          .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Kamera ${i + 1}` }))
      );
      setMics(
        list
          .filter((d) => d.kind === "audioinput")
          .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Mikrofon ${i + 1}` }))
      );
      setSpeakers(
        list
          .filter((d) => d.kind === "audiooutput")
          .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Speaker ${i + 1}` }))
      );
    } catch {
      // ignore
    }
  }, []);

  const syncParticipantsAndRoom = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/meetings/${encodeURIComponent(roomCode)}/participants`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) return;
      if (data.room) {
        setRoomMeta(data.room);
        if (
          data.room.roomStatus === "ended" ||
          (data.room.isLocked && !data.room.canModerate && bootState === "waiting")
        ) {
          intentionalLeaveRef.current = true;
          await disconnectCleanupRef.current();
          setBootState("ended");
          setBootError("Sesi Kelas Online telah diakhiri oleh Trainer/Host dan otomatis dikunci.");
        }
      }
      if (Array.isArray(data.participants)) {
        setDbParticipants(data.participants);
      }
      if (Array.isArray(data.waitingParticipants)) {
        setWaitingParticipants(data.waitingParticipants);
      }
    } catch {
      // ignore transient poll errors
    }
  }, [roomCode]);

  const loadInitialMessages = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/meetings/${encodeURIComponent(roomCode)}/messages?limit=50`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) return;
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setHasMoreMessages(Boolean(data.hasMore));
      setNextMsgCursor(data.nextCursor || null);
    } catch {
      // ignore
    }
  }, [roomCode]);

  const handleLoadMoreMessages = useCallback(async () => {
    if (!nextMsgCursor || loadingMoreMessages) return;
    setLoadingMoreMessages(true);
    try {
      const res = await fetch(
        `/api/meetings/${encodeURIComponent(roomCode)}/messages?limit=50&before=${encodeURIComponent(
          nextMsgCursor
        )}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.messages)) {
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const older = (data.messages as VirtualMessageDTO[]).filter((m) => !seen.has(m.id));
          return [...older, ...prev];
        });
        setHasMoreMessages(Boolean(data.hasMore));
        setNextMsgCursor(data.nextCursor || null);
      }
    } finally {
      setLoadingMoreMessages(false);
    }
  }, [roomCode, nextMsgCursor, loadingMoreMessages]);

  const appendMessageUnique = useCallback((msg: VirtualMessageDTO) => {
    setMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg];
    });
    if (
      msg.messageType === "regular" &&
      msg.senderId !== (selfUserIdRef.current || currentUser?.id) &&
      (!sidebarOpenRef.current || sidebarTabRef.current !== "chat")
    ) {
      setUnreadChatCount((c) => c + 1);
    }
  }, [currentUser?.id]);

  const addFloatingReaction = useCallback((item: FloatingReactionItem) => {
    setReactions((prev) => [...prev.slice(-24), item]);
    setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== item.id));
    }, 3600);
  }, []);

  const broadcastDataPacket = useCallback(async (packet: LiveKitDataPacket) => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom || lkRoom.state !== ConnectionState.Connected) return;
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(packet));
      await lkRoom.localParticipant.publishData(bytes, {
        reliable: true,
        topic: DATA_TOPIC,
      });
    } catch {
      // non-fatal broadcast error
    }
  }, []);

  const disconnectAndCleanupMedia = useCallback(async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    lkRoomRef.current = null;
    try {
      lkRoom.localParticipant.trackPublications.forEach((pub) => {
        pub.track?.stop();
      });
      await lkRoom.disconnect(true);
    } catch {
      // ignore disconnect errors
    }
  }, []);

  const connectToLiveKit = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (typeof RTCPeerConnection === "undefined") {
      setBootState("error");
      setBootError("Browser ini tidak mendukung WebRTC untuk konferensi video.");
      return;
    }

    setBootState("connecting");
    setBootError(null);
    intentionalLeaveRef.current = false;

    const prefs = loadPreJoinPreferences(roomCode);
    const displayName =
      prefs?.displayName || (isAuthenticatedRef.current ? currentUserNameRef.current : "");
    if (prefs?.cameraDeviceId) setSelectedCameraId(prefs.cameraDeviceId);
    if (prefs?.microphoneDeviceId) setSelectedMicId(prefs.microphoneDeviceId);
    if (prefs?.speakerDeviceId) setSelectedSpeakerId(prefs.speakerDeviceId);

    try {
      const tokenRes = await fetch(
        `/api/meetings/${encodeURIComponent(roomCode)}/token`,
        {
          method: "POST",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            displayName: displayName || undefined,
            passcode: prefs?.passcode,
          }),
        }
      );
      const tokenData = await tokenRes.json();

      if (!tokenRes.ok || !tokenData.ok) {
        if (tokenRes.status === 401 || tokenData?.requiresLogin) { router.replace(`/login?next=${encodeURIComponent(`/meetings/${roomCode}`)}`); return; }
        if (tokenData.code === "DISPLAY_NAME_REQUIRED" || tokenData.code === "PASSCODE_REQUIRED") {
          router.replace(`/meetings/${encodeURIComponent(roomCode)}`);
          return;
        }
        if (
          tokenData.code === "ROOM_ENDED" ||
          tokenData.code === "ROOM_LOCKED" ||
          tokenData.code === "ROOM_NO_HOST_LOCKED"
        ) {
          setBootState("ended");
        } else if (tokenData.code === "PARTICIPANT_REMOVED") {
          setBootState("removed");
        } else {
          setBootState("error");
        }
        setBootError(tokenData.error || "Gagal mendapatkan token koneksi Kelas Online.");
        return;
      }

      if (tokenData.status === "waiting") {
        setRoomMeta(tokenData.room);
        setBootState("waiting");
        return;
      }

      clearPreJoinPasscode(roomCode);
      setRoomMeta(tokenData.room);
      if (tokenData.participant?.userId) {
        selfUserIdRef.current = tokenData.participant.userId;
        setSelfUserId(tokenData.participant.userId);
      }
      if (tokenData.participant?.displayName) {
        setSelfDisplayName(tokenData.participant.displayName);
      }

      await disconnectAndCleanupMedia();

      const lkRoom = new Room({
        adaptiveStream: true,
        dynacast: true,
        stopLocalTrackOnUnpublish: true,
        videoCaptureDefaults: {
          resolution: VideoPresets.h720.resolution,
          ...(prefs?.cameraDeviceId ? { deviceId: prefs.cameraDeviceId } : {}),
        },
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(prefs?.microphoneDeviceId ? { deviceId: prefs.microphoneDeviceId } : {}),
        },
        publishDefaults: {
          simulcast: true,
          videoCodec: "vp8",
          videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
          // Keep screen share single-layer high-priority to prevent CPU overload & dropped frames
          screenShareSimulcastLayers: [],
          screenShareEncoding: {
            maxBitrate: 3_000_000,
            maxFramerate: 30,
            priority: "high",
          },
          degradationPreference: "maintain-framerate",
        },
      });

      const bump = () => setLkTick((t) => t + 1);

      lkRoom
        .on(RoomEvent.ConnectionStateChanged, (state) => {
          setConnectionState(state);
          bump();
        })
        .on(RoomEvent.Reconnecting, () => {
          notifyRef.current({
            type: "warning",
            title: "Menghubungkan Ulang",
            message: "Koneksi tidak stabil, mencoba reconnect otomatis...",
            category: "Meeting",
          });
        })
        .on(RoomEvent.Reconnected, () => {
          notifyRef.current({
            type: "success",
            title: "Terhubung Kembali",
            message: "Koneksi meeting berhasil dipulihkan.",
            category: "Meeting",
          });
          syncParticipantsAndRoom();
          loadInitialMessages();
          bump();
        })
        .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
          if (intentionalLeaveRef.current) return;
          if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
            setBootState("removed");
            setBootError("Anda telah dikeluarkan dari ruangan oleh Host/Moderator.");
          } else if (reason === DisconnectReason.ROOM_DELETED) {
            setBootState("ended");
            setBootError("Meeting telah diakhiri oleh Host untuk semua peserta.");
          } else if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
            setBootState("error");
            setBootError(
              "Sesi akun Anda terbuka di perangkat atau tab lain dalam ruangan yang sama."
            );
          } else {
            setBootState("error");
            setBootError(
              "Koneksi ke server meeting terputus. Klik Coba Hubungkan Ulang untuk masuk kembali."
            );
          }
          bump();
        })
        .on(RoomEvent.ParticipantConnected, () => {
          syncParticipantsAndRoom();
          bump();
        })
        .on(RoomEvent.ParticipantDisconnected, () => {
          syncParticipantsAndRoom();
          bump();
        })
        .on(RoomEvent.ActiveSpeakersChanged, (speakersList: Participant[]) => {
          const nextIds = speakersList.map((s) => s.identity);
          setActiveSpeakerIds((prev) => {
            if (prev.size === nextIds.length && nextIds.every((id) => prev.has(id))) {
              return prev;
            }
            return new Set(nextIds);
          });
        })
        .on(RoomEvent.ConnectionQualityChanged, bump)
        .on(RoomEvent.TrackSubscribed, (_track, publication: RemoteTrackPublication) => {
          // Force highest smooth quality & 30fps for incoming screen share tracks
          if (publication.source === Track.Source.ScreenShare) {
            try {
              publication.setVideoQuality(VideoQuality.HIGH);
              publication.setVideoFPS(30);
            } catch {
              // ignore if track does not support explicit quality override
            }
          }
          bump();
        })
        .on(RoomEvent.TrackUnsubscribed, bump)
        .on(RoomEvent.TrackMuted, bump)
        .on(RoomEvent.TrackUnmuted, bump)
        .on(RoomEvent.ParticipantMetadataChanged, bump)
        .on(RoomEvent.ParticipantPermissionsChanged, () => {
          syncParticipantsAndRoom();
          bump();
        })
        .on(RoomEvent.LocalTrackPublished, (pub) => {
          if (pub.source === Track.Source.ScreenShare) {
            applyScreenTrackTuning(
              pub.track as LocalVideoTrack | undefined,
              screenShareModeRef.current
            ).catch(() => undefined);
            const mediaTrack = pub.track?.mediaStreamTrack;
            if (mediaTrack) {
              // Handle user stopping share directly from browser's native "Stop sharing" control
              const onEnded = () => {
                fetch(`/api/meetings/${encodeURIComponent(roomCode)}/events`, {
                  method: "POST",
                  headers: withCsrfHeaders({ "Content-Type": "application/json" }),
                  body: JSON.stringify({ eventType: "screen_share_stopped" }),
                })
                  .then((r) => r.json())
                  .then((d) => {
                    if (d.message) {
                      appendMessageUnique(d.message);
                      broadcastDataPacket({ type: "chat", message: d.message });
                    }
                  })
                  .catch(() => undefined);
                bump();
              };
              mediaTrack.addEventListener("ended", onEnded, { once: true });
            }
          }
          bump();
        })
        .on(RoomEvent.LocalTrackUnpublished, bump)
        .on(RoomEvent.MediaDevicesError, (err: Error) => {
          notifyRef.current({
            type: "error",
            title: "Kendala Perangkat Media",
            message:
              err.message ||
              "Gagal mengakses kamera atau mikrofon. Periksa izin perangkat di browser.",
            category: "Meeting",
          });
        })
        .on(RoomEvent.DataReceived, (payload: Uint8Array, _p, _k, topic) => {
          if (topic && topic !== DATA_TOPIC) return;
          try {
            const decoded = JSON.parse(
              new TextDecoder().decode(payload)
            ) as LiveKitDataPacket;

            if (decoded.type === "reaction") {
              addFloatingReaction({
                id: decoded.id,
                senderId: decoded.senderId,
                senderName: decoded.senderName,
                emoji: decoded.emoji,
                label: decoded.label,
                createdAt: decoded.timestamp,
              });
            } else if (decoded.type === "chat") {
              appendMessageUnique(decoded.message);
            } else if (decoded.type === "raise_hand") {
              syncParticipantsAndRoom();
            } else if (decoded.type === "control") {
              if (decoded.action === "room_ended") {
                intentionalLeaveRef.current = true;
                disconnectAndCleanupMedia();
                setBootState("ended");
                setBootError(decoded.note || "Meeting diakhiri oleh Host.");
              } else if (
                decoded.action === "participant_removed" &&
                decoded.targetUserId === selfUserIdRef.current
              ) {
                intentionalLeaveRef.current = true;
                disconnectAndCleanupMedia();
                setBootState("removed");
                setBootError(decoded.note || "Anda dikeluarkan dari ruangan oleh Host.");
              } else if (
                decoded.action === "participant_muted" &&
                decoded.targetUserId === selfUserIdRef.current
              ) {
                lkRoom.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
                notify({
                  type: "warning",
                  title: "Mikrofon Dibisukan",
                  message: decoded.note || "Host membisukan mikrofon Anda.",
                  category: "Meeting",
                });
              } else if (
                decoded.action === "mute_all" &&
                decoded.actorId !== selfUserIdRef.current
              ) {
                lkRoom.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
                notify({
                  type: "info",
                  title: "Semua Peserta Dibisukan",
                  message: decoded.note || "Host membisukan semua mikrofon.",
                  category: "Meeting",
                });
              } else if (
                decoded.action === "screen_share_policy" &&
                (!decoded.targetUserId || decoded.targetUserId === selfUserIdRef.current)
              ) {
                syncParticipantsAndRoom();
                if (decoded.note) {
                  notify({
                    type: "info",
                    title: "Kebijakan Screen Share",
                    message: decoded.note,
                    category: "Meeting",
                  });
                }
              } else {
                if (decoded.note && decoded.action !== "participants_changed") {
                  notify({
                    type: "info",
                    title: "Pembaruan Meeting",
                    message: decoded.note,
                    category: "Meeting",
                  });
                }
                syncParticipantsAndRoom();
              }
            }
          } catch {
            // ignore malformed packet
          }
        });

      await lkRoom.connect(tokenData.wsUrl, tokenData.token);
      lkRoomRef.current = lkRoom;
      setConnectionState(lkRoom.state);
      setBootState("connected");

      // Respect Pre-Join Lobby user consent for initial camera & microphone
      if (prefs?.microphoneEnabled) {
        try {
          await lkRoom.localParticipant.setMicrophoneEnabled(true);
        } catch {
          notifyRef.current({
            type: "warning",
            title: "Mikrofon Tidak Aktif",
            message: "Izin mikrofon ditolak atau perangkat tidak tersedia.",
            category: "Meeting",
          });
        }
      }
      if (prefs?.cameraEnabled) {
        try {
          await lkRoom.localParticipant.setCameraEnabled(true);
        } catch {
          notifyRef.current({
            type: "warning",
            title: "Kamera Tidak Aktif",
            message: "Izin kamera ditolak atau perangkat tidak tersedia.",
            category: "Meeting",
          });
        }
      }

      await refreshMediaDevices();
      await Promise.all([syncParticipantsAndRoom(), loadInitialMessages()]);
      bump();
    } catch (err) {
      console.error("[LIVEKIT_CONNECT_ERROR]", err);
      setBootState("error");
      setBootError(
        err instanceof Error
          ? `Gagal terhubung ke server LiveKit: ${err.message}`
          : "Gagal terhubung ke server video conference. Pastikan server LiveKit aktif."
      );
    }
  }, [
    roomCode,
    disconnectAndCleanupMedia,
    refreshMediaDevices,
    syncParticipantsAndRoom,
    loadInitialMessages,
    appendMessageUnique,
    addFloatingReaction,
    broadcastDataPacket,
  ]);

  const connectToLiveKitRef = useRef(connectToLiveKit);
  connectToLiveKitRef.current = connectToLiveKit;
  const disconnectCleanupRef = useRef(disconnectAndCleanupMedia);
  disconnectCleanupRef.current = disconnectAndCleanupMedia;

  // Initial connect & strict unmount cleanup (pinned to roomCode only so parent/focus renders never drop the call)
  useEffect(() => {
    void connectToLiveKitRef.current();

    const handleBeforeUnload = () => {
      intentionalLeaveRef.current = true;
      try {
        navigator.sendBeacon?.(
          `/api/meetings/${encodeURIComponent(roomCode)}/leave`,
          new Blob(["{}"], { type: "application/json" })
        );
      } catch {
        // ignore
      }
      const lkRoom = lkRoomRef.current;
      if (lkRoom) {
        lkRoom.localParticipant.trackPublications.forEach((pub) => pub.track?.stop());
        lkRoom.disconnect(true).catch(() => undefined);
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      intentionalLeaveRef.current = true;
      void disconnectCleanupRef.current();
    };
  }, [roomCode]);

  // Hold Web Lock while waiting or live so background/Alt+Tab does not freeze the meeting tab
  useEffect(() => {
    if (bootState !== "connected" && bootState !== "waiting") return;
    return acquireBackgroundTabLock(`livekit-meeting:${roomCode}`);
  }, [bootState, roomCode]);

  // Periodic background metadata sync powered by Blob Web Worker ticker
  useEffect(() => {
    if (bootState !== "connected" && bootState !== "waiting") return;
    return startBackgroundTicker(async () => {
      await syncParticipantsAndRoom();
      if (bootState === "waiting") {
        const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (data.room?.myStatus === "admitted" || data.room?.myStatus === "joined") {
          void connectToLiveKitRef.current();
        } else if (data.room?.myStatus === "rejected") {
          setBootState("removed");
          setBootError("Permintaan bergabung Anda ditolak oleh Host.");
        }
      }
    }, 5000);
  }, [bootState, roomCode, syncParticipantsAndRoom]);

  // Build unified LiveParticipantView list combining LiveKit real-time tracks + DB metadata
  const liveParticipants = useMemo<LiveParticipantView[]>(() => {
    void lkTick;
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return [];

    const dbMap = new Map<string, VirtualParticipantDTO>();
    for (const dp of dbParticipants) {
      dbMap.set(dp.userId, dp);
    }

    const toView = (p: Participant, isLocal: boolean): LiveParticipantView => {
      const dbInfo = dbMap.get(p.identity);
      let metaRole: VirtualParticipantDTO["participantRole"] = "participant";
      let metaCanShare = Boolean(roomMeta?.allowParticipantScreenShare);
      try {
        if (p.metadata) {
          const parsed = JSON.parse(p.metadata) as {
            participantRole?: VirtualParticipantDTO["participantRole"];
            canShareScreen?: boolean;
          };
          if (parsed.participantRole) metaRole = parsed.participantRole;
          if (typeof parsed.canShareScreen === "boolean") {
            metaCanShare = parsed.canShareScreen;
          }
        }
      } catch {
        // ignore invalid metadata JSON
      }

      const camPub = p.getTrackPublication(Track.Source.Camera);
      const micPub = p.getTrackPublication(Track.Source.Microphone);
      const screenPub = p.getTrackPublication(Track.Source.ScreenShare);
      const screenAudioPub = p.getTrackPublication(Track.Source.ScreenShareAudio);

      const role = dbInfo?.participantRole || metaRole;
      const isPrivileged = role === "host" || role === "moderator";

      return {
        identity: p.identity,
        displayName: p.name || dbInfo?.displayName || p.identity,
        username: dbInfo?.username || p.identity,
        isLocal,
        participantRole: role,
        isSpeaking: activeSpeakerIds.has(p.identity) || p.isSpeaking,
        isMicEnabled: Boolean(micPub && !micPub.isMuted && p.isMicrophoneEnabled),
        isCameraEnabled: Boolean(camPub && !camPub.isMuted && p.isCameraEnabled),
        isScreenSharing: Boolean(screenPub && !screenPub.isMuted && screenPub.track),
        isHandRaised: Boolean(dbInfo?.isHandRaised),
        handRaisedAt: dbInfo?.handRaisedAt || null,
        canShareScreen: isPrivileged || (dbInfo ? dbInfo.canShareScreen : metaCanShare),
        connectionQuality: p.connectionQuality ?? ConnectionQuality.Unknown,
        cameraTrack: camPub?.track,
        microphoneTrack: micPub?.track,
        screenShareTrack: screenPub?.track,
        screenShareAudioTrack: screenAudioPub?.track,
      };
    };

    const list: LiveParticipantView[] = [toView(lkRoom.localParticipant, true)];
    lkRoom.remoteParticipants.forEach((rp) => {
      list.push(toView(rp, false));
    });
    return list;
  }, [lkTick, dbParticipants, activeSpeakerIds, roomMeta?.allowParticipantScreenShare]);

  const localView = liveParticipants.find((p) => p.isLocal) || null;
  const isHost = Boolean(
    roomMeta &&
      isAuthenticated &&
      (roomMeta.hostUserId === currentUser?.id ||
        currentUser?.role === "trainer" ||
        currentUser?.role === "admin" ||
        currentUser?.role === "kepala_admin")
  );

  // Media Control Handlers
  const handleToggleMic = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    const target = !lkRoom.localParticipant.isMicrophoneEnabled;
    try {
      await lkRoom.localParticipant.setMicrophoneEnabled(target);
      setLkTick((t) => t + 1);
      if (target) refreshMediaDevices();
    } catch {
      notify({
        type: "error",
        title: "Gagal Mengubah Mikrofon",
        message: "Pastikan izin mikrofon diberikan dan perangkat tersedia.",
        category: "Meeting",
      });
    }
  };

  const handleToggleCamera = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    const target = !lkRoom.localParticipant.isCameraEnabled;
    try {
      await lkRoom.localParticipant.setCameraEnabled(target);
      setLkTick((t) => t + 1);
      if (target) refreshMediaDevices();
    } catch {
      notify({
        type: "error",
        title: "Gagal Mengubah Kamera",
        message: "Pastikan izin kamera diberikan dan tidak dipakai aplikasi lain.",
        category: "Meeting",
      });
    }
  };

  const handleSwitchCamera = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom || cameras.length < 2) return;
    const idx = cameras.findIndex((c) => c.deviceId === selectedCameraId);
    const next = cameras[(idx + 1) % cameras.length];
    if (!next) return;
    try {
      await lkRoom.switchActiveDevice("videoinput", next.deviceId);
      setSelectedCameraId(next.deviceId);
      setLkTick((t) => t + 1);
    } catch {
      notify({
        type: "error",
        title: "Gagal Ganti Kamera",
        message: "Tidak dapat beralih ke kamera berikutnya.",
        category: "Meeting",
      });
    }
  };

  const handleToggleScreenShare = async () => {
    const lkRoom = lkRoomRef.current;
    if (!lkRoom) return;
    const currentlySharing = lkRoom.localParticipant.isScreenShareEnabled;
    if (!currentlySharing && !localView?.canShareScreen) {
      notify({
        type: "warning",
        title: "Screen Share Dibatasi",
        message: "Host menonaktifkan izin berbagi layar untuk peserta saat ini.",
        category: "Meeting",
      });
      return;
    }

    try {
      if (currentlySharing) {
        await lkRoom.localParticipant.setScreenShareEnabled(false);
        const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}/events`, {
          method: "POST",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ eventType: "screen_share_stopped" }),
        });
        const data = await res.json();
        if (data.message) {
          appendMessageUnique(data.message);
          await broadcastDataPacket({ type: "chat", message: data.message });
        }
      } else {
        const profile = getScreenShareProfile(screenShareMode);
        await lkRoom.localParticipant.setScreenShareEnabled(
          true,
          profile.capture,
          profile.publish
        );
        const screenPub = lkRoom.localParticipant.getTrackPublication(
          Track.Source.ScreenShare
        );
        await applyScreenTrackTuning(
          screenPub?.track as LocalVideoTrack | undefined,
          screenShareMode
        );
        const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}/events`, {
          method: "POST",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ eventType: "screen_share_started" }),
        });
        const data = await res.json();
        if (data.message) {
          appendMessageUnique(data.message);
          await broadcastDataPacket({ type: "chat", message: data.message });
        }
      }
      setLkTick((t) => t + 1);
    } catch (err) {
      const cancelled = err instanceof DOMException && err.name === "NotAllowedError";
      if (!cancelled) {
        notify({
          type: "error",
          title: "Screen Sharing Gagal",
          message:
            "Browser gagal memulai berbagi layar. Pastikan fitur screen capture didukung perangkat Anda.",
          category: "Meeting",
        });
      }
    }
  };

  const handleSendReaction = async (key: MeetingReactionKey) => {
    const now = Date.now();
    if (now - lastReactionMsRef.current < 800) return; // client-side throttle
    lastReactionMsRef.current = now;

    const option = MEETING_REACTIONS.find((r) => r.key === key);
    const senderId = selfUserIdRef.current || localView?.identity || currentUser?.id;
    const senderName =
      localView?.displayName || selfDisplayName || currentUser?.fullName || "Peserta";
    if (!option || !senderId) return;

    const packet: LiveKitDataPacket = {
      type: "reaction",
      id: `rx_${now}_${Math.random().toString(36).slice(2, 7)}`,
      reactionKey: option.key,
      emoji: option.emoji,
      label: option.label,
      senderId,
      senderName,
      timestamp: now,
    };

    addFloatingReaction({
      id: packet.id,
      senderId: packet.senderId,
      senderName: packet.senderName,
      emoji: packet.emoji,
      label: packet.label,
      createdAt: now,
    });
    await broadcastDataPacket(packet);

    fetch(`/api/meetings/${encodeURIComponent(roomCode)}/events`, {
      method: "POST",
      headers: withCsrfHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ eventType: "reaction_sent", reactionKey: key }),
    }).catch(() => undefined);
  };

  const handleToggleRaiseHand = async () => {
    const actorId = selfUserIdRef.current || localView?.identity || currentUser?.id;
    const actorName =
      localView?.displayName || selfDisplayName || currentUser?.fullName || "Peserta";
    if (!actorId) return;
    const nextAction = localView?.isHandRaised ? "lower_hand" : "raise_hand";
    const res = await fetch(
      `/api/meetings/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(
        actorId
      )}`,
      {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ action: nextAction }),
      }
    );
    const data = await res.json();
    if (res.ok && data.ok) {
      await syncParticipantsAndRoom();
      await broadcastDataPacket({
        type: "raise_hand",
        userId: actorId,
        senderName: actorName,
        raised: nextAction === "raise_hand",
        timestamp: Date.now(),
      });
    }
  };

  const handleSendMessage = async (content: string): Promise<boolean> => {
    setSendingMessage(true);
    try {
      const res = await fetch(
        `/api/meetings/${encodeURIComponent(roomCode)}/messages`,
        {
          method: "POST",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ content }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Pesan Gagal Terkirim",
          message: data.error || "Tidak dapat mengirim pesan.",
          category: "Meeting",
        });
        return false;
      }
      if (data.message) {
        appendMessageUnique(data.message);
        await broadcastDataPacket({ type: "chat", message: data.message });
      }
      return true;
    } catch {
      notify({
        type: "error",
        title: "Koneksi Gagal",
        message: "Pesan tidak dapat dikirim saat jaringan terputus.",
        category: "Meeting",
      });
      return false;
    } finally {
      setSendingMessage(false);
    }
  };

  const handleParticipantAction = async (
    targetUserId: string,
    action:
      | "admit"
      | "reject"
      | "mute"
      | "remove"
      | "toggle_screen_share"
      | "promote_moderator"
      | "demote_moderator"
      | "transfer_host"
      | "lower_hand",
    value?: boolean
  ) => {
    if (action === "remove") {
      const accepted = await confirm({
        title: "Keluarkan Peserta?",
        message: "Peserta akan langsung diputus dari ruang Kelas Online ini.",
        confirmLabel: "Ya, Keluarkan",
        variant: "danger",
      });
      if (!accepted) return;
    }
    if (action === "transfer_host") {
      const accepted = await confirm({
        title: "Transfer Peran Host?",
        message: "Peserta terpilih akan menjadi Host utama ruangan ini.",
        confirmLabel: "Transfer Host",
        variant: "warning",
      });
      if (!accepted) return;
    }

    try {
      const res = await fetch(
        `/api/meetings/${encodeURIComponent(roomCode)}/participants/${encodeURIComponent(
          targetUserId
        )}`,
        {
          method: "POST",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ action, value }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Aksi Ditolak",
          message: data.error || "Gagal menjalankan aksi peserta.",
          category: "Meeting",
        });
        return;
      }
      if (data.room) setRoomMeta(data.room);
      await syncParticipantsAndRoom();
      notify({
        type: "success",
        title: "Tindakan Berhasil",
        message: "Perubahan status peserta diterapkan secara real-time.",
        category: "Meeting",
      });
    } catch {
      notify({
        type: "error",
        title: "Gagal Menghubungi Server",
        message: "Coba lagi beberapa saat.",
        category: "Meeting",
      });
    }
  };

  const handlePatchRoom = async (patch: Record<string, unknown>, successMsg: string) => {
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}`, {
        method: "PATCH",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Gagal Mengubah Pengaturan",
          message: data.error || "Anda tidak memiliki izin.",
          category: "Meeting",
        });
        return;
      }
      setRoomMeta(data.room);
      notify({
        type: "success",
        title: "Pengaturan Diperbarui",
        message: successMsg,
        category: "Meeting",
      });
    } catch {
      notify({
        type: "error",
        title: "Koneksi Gagal",
        message: "Tidak dapat menyimpan pengaturan ruangan.",
        category: "Meeting",
      });
    }
  };

  const handleMuteAll = async () => {
    try {
      const res = await fetch(
        `/api/meetings/${encodeURIComponent(roomCode)}/mute-all`,
        { method: "POST", headers: withCsrfHeaders() }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Mute All Gagal",
          message: data.error || "Tidak memiliki izin.",
          category: "Meeting",
        });
        return;
      }
      notify({
        type: "success",
        title: "Semua Peserta Dibisukan",
        message: "Permintaan mute dikirim ke seluruh peserta aktif.",
        category: "Meeting",
      });
    } catch {
      notify({
        type: "error",
        title: "Gagal Mute All",
        message: "Periksa koneksi Anda.",
        category: "Meeting",
      });
    }
  };

  const handleLeaveJustMe = async () => {
    intentionalLeaveRef.current = true;
    setLeaveDialogOpen(false);
    await disconnectAndCleanupMedia();
    try {
      await fetch(`/api/meetings/${encodeURIComponent(roomCode)}/leave`, {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ lockOnLeave: isHost }),
      });
    } catch {
      // ignore
    }
    router.push(
      isAuthenticated
        ? "/meetings"
        : `/meetings/${encodeURIComponent(roomCode)}`
    );
  };

  const handleEndForEveryone = async () => {
    intentionalLeaveRef.current = true;
    setLeaveDialogOpen(false);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}/end`, {
        method: "POST", headers: withCsrfHeaders() },);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        intentionalLeaveRef.current = false;
        notify({
          type: "error",
          title: "Gagal Mengakhiri Meeting",
          message: data.error || "Hanya Host yang dapat mengakhiri meeting.",
          category: "Meeting",
        });
        return;
      }
    } catch {
      // continue cleanup
    }
    await disconnectAndCleanupMedia();
    router.push("/meetings");
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(buildMeetingInviteUrl(roomCode));
      notify({
        type: "success",
        title: "Link Meeting Disalin",
        message: `Bagikan link ruangan ${roomCode} kepada peserta.`,
        category: "Meeting",
      });
    } catch {
      notify({
        type: "warning",
        title: "Gagal Menyalin",
        message: `Kode ruangan: ${roomCode}`,
        category: "Meeting",
      });
    }
  };

  // Fullscreen Status Views (Connecting / Waiting / Ended / Removed / Error)
  if (bootState !== "connected" || !roomMeta) {
    return (
      <div className="h-[100dvh] w-full bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-2xl">
          {bootState === "connecting" && (
            <>
              <OpenBookAnimation size="lg" tone="dark" label="Menghubungkan ke ruang Kelas Online..." />
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-white">
                  Menghubungkan ke Ruang Kelas Online...
                </h1>
                <p className="text-xs text-slate-400">
                  Memverifikasi token keamanan &amp; membuka jalur WebRTC LiveKit untuk{" "}
                  <span className="font-mono text-blue-400">{roomCode}</span>.
                </p>
              </div>
            </>
          )}

          {bootState === "waiting" && (
            <>
              <Clock className="w-10 h-10 text-amber-400 animate-pulse mx-auto" />
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-white">Waiting Room Aktif</h1>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Menunggu Host menerima permintaan Anda. Layar akan langsung masuk begitu
                  diizinkan.
                </p>
              </div>
              <Link
                href={`/meetings/${encodeURIComponent(roomCode)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Kembali ke Lobby
              </Link>
            </>
          )}

          {(bootState === "ended" || bootState === "removed" || bootState === "error") && (
            <>
              {bootState === "removed" ? (
                <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
              ) : bootState === "ended" ? (
                <Power className="w-10 h-10 text-slate-400 mx-auto" />
              ) : (
                <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto" />
              )}

              <div className="space-y-1.5">
                <h1 className="text-lg font-bold text-white">
                  {bootState === "ended"
                    ? "Kelas Online Telah Berakhir"
                    : bootState === "removed"
                      ? "Akses Ruangan Berakhir"
                      : "Tidak Dapat Terhubung ke Kelas Online"}
                </h1>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {bootError || "Koneksi ruang virtual telah dihentikan."}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {bootState === "error" && (
                  <button
                    type="button"
                    onClick={connectToLiveKit}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Coba Hubungkan Ulang
                  </button>
                )}
                <Link
                  href={`/meetings/${encodeURIComponent(roomCode)}`}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
                >
                  Ke Pre-Join Lobby
                </Link>
                <Link
                  href={isAuthenticated ? "/meetings" : "/"}
                  className="px-4 py-2.5 rounded-xl border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs font-semibold transition"
                >
                  {isAuthenticated ? "Daftar Kelas Online" : "Beranda LMS"}
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-slate-950 text-white flex flex-col overflow-hidden">
      {/* A. Top Meeting Header */}
      <MeetingHeader
        room={roomMeta}
        connectionState={connectionState}
        isBrowserOffline={isBrowserOffline}
        liveParticipantCount={liveParticipants.length}
        waitingCount={waitingParticipants.length}
        onCopyInvite={handleCopyInvite}
        onOpenWaitingRoom={() => {
          setSidebarTab("participants");
          setSidebarOpen(true);
        }}
      />

      {/* Offline / Reconnecting Banner */}
      {(isBrowserOffline ||
        connectionState === ConnectionState.Reconnecting ||
        connectionState === ConnectionState.SignalReconnecting) && (
        <div className="shrink-0 bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-center text-xs text-amber-200 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5 text-amber-400" />
          <span>
            {isBrowserOffline
              ? "Koneksi internet terputus. Meeting akan otomatis menyambung ulang begitu jaringan tersedia."
              : "Sedang menyambungkan kembali jalur audio & video secara otomatis..."}
          </span>
        </div>
      )}

      {/* Host/Mod Recorded Outputs Bar */}
      {roomMeta.canModerate && recorder.savedRecordings.length > 0 && (
        <div className="shrink-0 bg-emerald-950/80 border-b border-emerald-600/40 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-emerald-200">
            Hasil Rekaman ({recorder.savedRecordings.length} file siap di perangkat):
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {recorder.savedRecordings.slice(0, 4).map((rec) => (
              <button
                key={rec.id}
                type="button"
                onClick={() => triggerRecordingDownload(rec)}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{rec.kind === "audio_only" ? "Audio Only" : "Video + Audio"}</span>
                <span className="text-[10px] opacity-80">({formatRecordedFileSize(rec.sizeBytes)})</span>
              </button>
            ))}
            <button
              type="button"
              onClick={recorder.clearSavedRecordings}
              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* B & C. Main Stage + Right Sidebar */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <VideoStage
          participants={liveParticipants}
          layoutMode={layoutMode}
          pinnedIdentity={pinnedIdentity}
          speakerDeviceId={selectedSpeakerId}
          reactions={reactions}
          onTogglePin={(id) =>
            setPinnedIdentity((prev) => (prev === id ? null : id))
          }
        />

        <MeetingSidebar
          open={sidebarOpen}
          activeTab={sidebarTab}
          room={roomMeta}
          currentUserId={selfUserId || localView?.identity || currentUser?.id || ""}
          isHost={isHost}
          liveParticipants={liveParticipants}
          waitingParticipants={waitingParticipants}
          pinnedIdentity={pinnedIdentity}
          messages={messages}
          hasMoreMessages={hasMoreMessages}
          loadingMoreMessages={loadingMoreMessages}
          sendingMessage={sendingMessage}
          onChangeTab={(tab) => {
            setSidebarTab(tab);
            if (tab === "chat") setUnreadChatCount(0);
          }}
          onClose={() => setSidebarOpen(false)}
          onTogglePin={(id) =>
            setPinnedIdentity((prev) => (prev === id ? null : id))
          }
          onParticipantAction={handleParticipantAction}
          onSendMessage={handleSendMessage}
          onLoadMoreMessages={handleLoadMoreMessages}
        />
      </div>

      {/* D. Bottom Control Bar */}
      <MeetingControlBar
        room={roomMeta}
        isHost={isHost}
        micEnabled={Boolean(localView?.isMicEnabled)}
        cameraEnabled={Boolean(localView?.isCameraEnabled)}
        screenSharing={Boolean(localView?.isScreenSharing)}
        canShareScreen={Boolean(localView?.canShareScreen)}
        handRaised={Boolean(localView?.isHandRaised)}
        sidebarOpen={sidebarOpen}
        sidebarTab={sidebarTab}
        unreadChatCount={unreadChatCount}
        participantCount={liveParticipants.length}
        waitingCount={waitingParticipants.length}
        layoutMode={layoutMode}
        screenShareMode={screenShareMode}
        cameras={cameras}
        mics={mics}
        speakers={speakers}
        selectedCameraId={selectedCameraId}
        selectedMicId={selectedMicId}
        selectedSpeakerId={selectedSpeakerId}
        speakerSupported={speakerSupported}
        onToggleMic={handleToggleMic}
        onToggleCamera={handleToggleCamera}
        onSwitchCamera={handleSwitchCamera}
        onToggleScreenShare={handleToggleScreenShare}
        onChangeScreenShareMode={async (nextMode) => {
          setScreenShareMode(nextMode);
          const screenPub = lkRoomRef.current?.localParticipant.getTrackPublication(
            Track.Source.ScreenShare
          );
          if (screenPub?.track) {
            await applyScreenTrackTuning(
              screenPub.track as LocalVideoTrack,
              nextMode
            );
            notify({
              type: "info",
              title: "Kualitas Share Screen Diperbarui",
              message: `Mode aktif: ${getScreenShareProfile(nextMode).label}`,
              category: "Meeting",
            });
          }
        }}
        onSendReaction={handleSendReaction}
        onToggleRaiseHand={handleToggleRaiseHand}
        onOpenSidebarTab={(tab) => {
          if (sidebarOpen && sidebarTab === tab) {
            setSidebarOpen(false);
          } else {
            setSidebarTab(tab);
            setSidebarOpen(true);
            if (tab === "chat") setUnreadChatCount(0);
          }
        }}
        onChangeLayout={setLayoutMode}
        onSelectCamera={async (id) => {
          setSelectedCameraId(id);
          try {
            await lkRoomRef.current?.switchActiveDevice("videoinput", id);
          } catch {
            // ignore
          }
        }}
        onSelectMic={async (id) => {
          setSelectedMicId(id);
          try {
            await lkRoomRef.current?.switchActiveDevice("audioinput", id);
          } catch {
            // ignore
          }
        }}
        onSelectSpeaker={async (id) => {
          setSelectedSpeakerId(id);
          try {
            await lkRoomRef.current?.switchActiveDevice("audiooutput", id);
          } catch {
            // ignore
          }
        }}
        onCopyInvite={handleCopyInvite}
        onMuteAll={handleMuteAll}
        onToggleLockRoom={() =>
          handlePatchRoom(
            { isLocked: !roomMeta.isLocked },
            !roomMeta.isLocked ? "Ruangan dikunci." : "Kunci ruangan dibuka."
          )
        }
        onToggleWaitingRoom={() =>
          handlePatchRoom(
            { waitingRoomEnabled: !roomMeta.waitingRoomEnabled },
            !roomMeta.waitingRoomEnabled
              ? "Waiting Room diaktifkan."
              : "Waiting Room dinonaktifkan."
          )
        }
        onToggleAllowParticipantScreenShare={() =>
          handlePatchRoom(
            { allowParticipantScreenShare: !roomMeta.allowParticipantScreenShare },
            !roomMeta.allowParticipantScreenShare
              ? "Screen sharing peserta diaktifkan."
              : "Screen sharing peserta dinonaktifkan."
          )
        }
        onLeaveClick={() => setLeaveDialogOpen(true)}
        onEndForEveryoneClick={() => setLeaveDialogOpen(true)}
        isRecording={recorder.isRecording}
        recordingSeconds={recorder.elapsedSeconds}
        onToggleRecording={() => {
          if (recorder.isRecording) {
            void recorder.stopRecording();
          } else {
            void recorder.startRecording();
          }
        }}
      />

      {/* Leave / End Meeting Confirmation Modal */}
      {leaveDialogOpen && (
        <ModalPortal
          onClose={() => setLeaveDialogOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-white">Keluar dari Meeting?</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isHost
                  ? "Sebagai Trainer/Host, mengakhiri atau meninggalkan kelas tanpa Host lain aktif akan otomatis mengunci sesi sehingga Trainee tidak dapat masuk atau melanjutkan sendirian."
                  : "Kamera dan mikrofon Anda akan dimatikan secara otomatis saat meninggalkan ruangan."}
              </p>
            </div>

            <div className="space-y-2 pt-1">
              {isHost && (
                <button
                  type="button"
                  onClick={handleEndForEveryone}
                  className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition"
                >
                  <Power className="w-4 h-4" />
                  Akhiri &amp; Kunci Sesi untuk Semua
                </button>
              )}

              <button
                type="button"
                onClick={handleLeaveJustMe}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition ${
                  isHost
                    ? "bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                    : "bg-rose-600 hover:bg-rose-700 text-white"
                }`}
              >
                {isHost ? "Tinggalkan & Kunci Sesi" : "Tinggalkan Ruangan"}
              </button>

              <button
                type="button"
                onClick={() => setLeaveDialogOpen(false)}
                className="w-full py-2 px-4 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition"
              >
                Batal
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

