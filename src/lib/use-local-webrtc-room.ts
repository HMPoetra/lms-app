"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MEETING_REACTIONS,
  MeetingReactionKey,
  VirtualMessageDTO,
  VirtualParticipantDTO,
  VirtualParticipantRole,
  VirtualRoomDTO,
} from "./meeting-types";
import type { LocalSignalEnvelope, LocalSignalKind } from "./local-meeting-signal";
import { acquireBackgroundTabLock, startBackgroundTicker } from "./background-keepalive";
import { withCsrfHeaders } from "./client-csrf";
import {
  CameraBackgroundPresetId,
  VirtualBackgroundSelection,
  VirtualCameraBackgroundEngine,
} from "./virtual-camera-background";

export interface LocalMediaDeviceOption {
  deviceId: string;
  label: string;
}

export interface LocalFloatingReaction {
  id: string;
  senderId: string;
  senderName: string;
  emoji: string;
  label: string;
  createdAt: number;
}

export interface LocalLiveParticipant {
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
  isMutedByHost: boolean;
  bgPreset: CameraBackgroundPresetId;
  connectionStatus: "local" | "connected" | "connecting";
  cameraStream: MediaStream | null;
  audioStream: MediaStream | null;
  screenStream: MediaStream | null;
}

interface RemoteMediaStateMeta {
  micEnabled: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  bgPreset: CameraBackgroundPresetId;
  camTrackId: string | null;
  screenTrackId: string | null;
  screenAudioTrackId: string | null;
  camMid?: string | null;
  screenMid?: string | null;
  screenAudioMid?: string | null;
  displayName?: string;
}

interface RemoteTrackEntry {
  track: MediaStreamTrack;
  mid: string | null;
}

interface PeerRecord {
  userId: string;
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingRemoteIce: RTCIceCandidateInit[];
  queuedOutgoingIce: RTCIceCandidateInit[];
  iceFlushTimer: number | null;
  dataChannel: RTCDataChannel | null;
  micSender: RTCRtpSender | null;
  camSender: RTCRtpSender | null;
  screenVideoSender: RTCRtpSender | null;
  screenAudioSender: RTCRtpSender | null;
  remoteTracks: Map<string, RemoteTrackEntry>;
  connectionState: "connecting" | "connected";
}

export interface JoinLocalRoomOptions {
  roomCode: string;
  displayName?: string;
  passcode?: string;
  initialCameraEnabled: boolean;
  initialMicEnabled: boolean;
  cameraDeviceId: string;
  micDeviceId: string;
  speakerDeviceId: string;
  initialBackground: VirtualBackgroundSelection;
}

export type LocalRoomPhase =
  | "idle"
  | "joining"
  | "waiting"
  | "connected"
  | "kicked"
  | "ended"
  | "rejected"
  | "error";

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
  iceCandidatePoolSize: 4,
};

export function useLocalWebRtcRoom(params: {
  currentUserId: string;
  currentUserName: string;
  onNotice?: (type: "info" | "success" | "warning" | "error", title: string, msg: string) => void;
}) {
  const { currentUserId, currentUserName, onNotice } = params;

  const [phase, setPhase] = useState<LocalRoomPhase>("idle");
  const [phaseMessage, setPhaseMessage] = useState<string>("");
  const [room, setRoom] = useState<VirtualRoomDTO | null>(null);
  const [dbParticipants, setDbParticipants] = useState<VirtualParticipantDTO[]>([]);
  const [waitingParticipants, setWaitingParticipants] = useState<VirtualParticipantDTO[]>([]);

  const [messages, setMessages] = useState<VirtualMessageDTO[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMoreMessages, setLoadingMoreMessages] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);

  const [reactions, setReactions] = useState<LocalFloatingReaction[]>([]);
  const [speakingUsers, setSpeakingUsers] = useState<Record<string, boolean>>({});
  const [mediaRevision, setMediaRevision] = useState(0);

  // Local media controls
  const [micEnabled, setMicEnabled] = useState(false);
  const [micLoading, setMicLoading] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [bgLoading, setBgLoading] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [bgSelection, setBgSelection] = useState<VirtualBackgroundSelection>({ preset: "none" });
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [selectedMicId, setSelectedMicId] = useState("");
  const [selectedSpeakerId, setSelectedSpeakerId] = useState("");
  const [localDisplayName, setLocalDisplayName] = useState(currentUserName);

  // Refs for WebRTC lifecycle
  const roomCodeRef = useRef<string>("");
  const phaseRef = useRef<LocalRoomPhase>("idle");
  const peersRef = useRef<Map<string, PeerRecord>>(new Map());
  const remoteMetaRef = useRef<Map<string, RemoteMediaStateMeta>>(new Map());
  const handPendingUntilRef = useRef<number>(0);
  const clientMsgIdToRealIdRef = useRef<Map<string, string>>(new Map());
  const micLoadingRef = useRef(false);
  const cameraLoadingRef = useRef(false);

  const rawCameraStreamRef = useRef<MediaStream | null>(null);
  const activeCameraStreamRef = useRef<MediaStream | null>(null);
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const bgEngineRef = useRef<VirtualCameraBackgroundEngine | null>(null);

  const sseRef = useRef<EventSource | null>(null);
  const sseReconnectTimerRef = useRef<number | null>(null);
  const lastSignalIsoRef = useRef<string>(new Date(Date.now() - 5000).toISOString());
  const seenSignalIdsRef = useRef<Set<string>>(new Set());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserMapRef = useRef<Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode }>>(
    new Map()
  );

  // Sync mutable refs to latest state for async callbacks
  const micEnabledRef = useRef(micEnabled);
  const cameraEnabledRef = useRef(cameraEnabled);
  const screenSharingRef = useRef(screenSharing);
  const handRaisedRef = useRef(handRaised);
  const bgSelectionRef = useRef(bgSelection);
  const selectedCamRef = useRef(selectedCameraId);
  const selectedMicRef = useRef(selectedMicId);
  const localDisplayNameRef = useRef(localDisplayName);

  micEnabledRef.current = micEnabled;
  cameraEnabledRef.current = cameraEnabled;
  screenSharingRef.current = screenSharing;
  handRaisedRef.current = handRaised;
  bgSelectionRef.current = bgSelection;
  selectedCamRef.current = selectedCameraId;
  selectedMicRef.current = selectedMicId;
  localDisplayNameRef.current = localDisplayName;
  phaseRef.current = phase;

  const onNoticeRef = useRef(onNotice);
  onNoticeRef.current = onNotice;

  const appendOrReplaceChatMessage = useCallback(
    (msg: VirtualMessageDTO, clientMsgId?: string) => {
      if (!msg?.id) return;
      if (clientMsgId) {
        const mappedReal = clientMsgIdToRealIdRef.current.get(clientMsgId);
        if (mappedReal && msg.id === clientMsgId) {
          return;
        }
        if (!msg.id.startsWith("temp_")) {
          clientMsgIdToRealIdRef.current.set(clientMsgId, msg.id);
        }
      }
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        if (clientMsgId) {
          const tempIdx = prev.findIndex((m) => m.id === clientMsgId);
          if (tempIdx >= 0) {
            const copy = [...prev];
            copy[tempIdx] = msg;
            return copy;
          }
        }
        // Also reconcile any P2P DataChannel optimistic message matching sender + content
        if (!msg.id.startsWith("temp_")) {
          const nearTempIdx = prev.findIndex(
            (m) =>
              m.id.startsWith("temp_") &&
              (m.senderId || "") === (msg.senderId || "") &&
              m.messageContent === msg.messageContent &&
              Math.abs(Date.parse(msg.createdAt) - Date.parse(m.createdAt)) < 20_000
          );
          if (nearTempIdx >= 0) {
            const copy = [...prev];
            copy[nearTempIdx] = msg;
            return copy;
          }
        }
        return [...prev, msg];
      });
    },
    []
  );

  const broadcastDataChannelPacket = useCallback((packet: Record<string, unknown>) => {
    const raw = JSON.stringify(packet);
    peersRef.current.forEach((rec) => {
      try {
        if (rec.dataChannel && rec.dataChannel.readyState === "open") {
          rec.dataChannel.send(raw);
        }
      } catch {
        // ignore closed channel
      }
    });
  }, []);

  const bumpMediaRevision = useCallback(() => {
    setMediaRevision((n) => n + 1);
  }, []);

  const notifySafe = useCallback(
    (type: "info" | "success" | "warning" | "error", title: string, msg: string) => {
      onNoticeRef.current?.(type, title, msg);
    },
    []
  );

  const postSignal = useCallback(
    async (kind: LocalSignalKind | "heartbeat", toUserId?: string | null, payload?: Record<string, unknown>) => {
      const code = roomCodeRef.current;
      if (!code) return;
      try {
        await fetch(`/api/meetings/local/${encodeURIComponent(code)}/signal`, {
          method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            kind,
            toUserId: toUserId || undefined,
            payload: payload || {},
          }),
        });
      } catch {
        // non-fatal network hiccup
      }
    },
    []
  );

  const buildCurrentMediaMeta = useCallback(
    (peerRec?: PeerRecord) => {
      const camTrack = activeCameraStreamRef.current?.getVideoTracks()[0] || null;
      const scrVideo = localScreenStreamRef.current?.getVideoTracks()[0] || null;
      const scrAudio = localScreenStreamRef.current?.getAudioTracks()[0] || null;
      const findMid = (sender: RTCRtpSender | null): string | null => {
        if (!peerRec || !sender) return null;
        return peerRec.pc.getTransceivers().find((t) => t.sender === sender)?.mid || null;
      };
      return {
        micEnabled: micEnabledRef.current,
        cameraEnabled: cameraEnabledRef.current,
        screenSharing: screenSharingRef.current,
        handRaised: handRaisedRef.current,
        bgPreset: bgSelectionRef.current.preset,
        camTrackId: camTrack?.id || null,
        screenTrackId: scrVideo?.id || null,
        screenAudioTrackId: scrAudio?.id || null,
        camMid: findMid(peerRec?.camSender || null),
        screenMid: findMid(peerRec?.screenVideoSender || null),
        screenAudioMid: findMid(peerRec?.screenAudioSender || null),
        displayName: localDisplayNameRef.current || currentUserName,
      };
    },
    [currentUserName]
  );

  const broadcastMediaState = useCallback(
    async (toUserId?: string | null) => {
      if (toUserId) {
        const rec = peersRef.current.get(toUserId);
        await postSignal("media_state", toUserId, buildCurrentMediaMeta(rec));
        return;
      }
      if (peersRef.current.size === 0) {
        await postSignal("media_state", null, buildCurrentMediaMeta());
        return;
      }
      await Promise.all(
        Array.from(peersRef.current.entries()).map(([uid, rec]) =>
          postSignal("media_state", uid, buildCurrentMediaMeta(rec))
        )
      );
    },
    [postSignal, buildCurrentMediaMeta]
  );

  const registerAudioAnalyser = useCallback((userId: string, stream: MediaStream | null) => {
    if (typeof window === "undefined") return;
    const existing = analyserMapRef.current.get(userId);
    if (existing) {
      try {
        existing.source.disconnect();
      } catch {
        // ignore
      }
      analyserMapRef.current.delete(userId);
    }
    if (!stream || stream.getAudioTracks().length === 0) return;

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserMapRef.current.set(userId, { analyser, source });
    } catch {
      // non-fatal audio analyser error
    }
  }, []);

  const stopAllLocalMedia = useCallback(() => {
    bgEngineRef.current?.stop();
    bgEngineRef.current = null;

    rawCameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    rawCameraStreamRef.current = null;

    activeCameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    activeCameraStreamRef.current = null;

    localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
    localAudioStreamRef.current = null;

    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenStreamRef.current = null;

    setMicEnabled(false);
    setCameraEnabled(false);
    setScreenSharing(false);
    bumpMediaRevision();
  }, [bumpMediaRevision]);

  const closePeer = useCallback(
    (peerUserId: string) => {
      const rec = peersRef.current.get(peerUserId);
      if (!rec) return;
      if (rec.iceFlushTimer !== null) {
        window.clearTimeout(rec.iceFlushTimer);
      }
      try {
        rec.pc.ontrack = null;
        rec.pc.onicecandidate = null;
        rec.pc.onnegotiationneeded = null;
        rec.pc.onconnectionstatechange = null;
        rec.pc.close();
      } catch {
        // ignore
      }
      peersRef.current.delete(peerUserId);
      registerAudioAnalyser(peerUserId, null);
      bumpMediaRevision();
    },
    [bumpMediaRevision, registerAudioAnalyser]
  );

  const teardownRoomConnections = useCallback(() => {
    if (sseReconnectTimerRef.current !== null) {
      window.clearTimeout(sseReconnectTimerRef.current);
      sseReconnectTimerRef.current = null;
    }
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
    Array.from(peersRef.current.keys()).forEach((uid) => closePeer(uid));
    analyserMapRef.current.forEach((entry) => {
      try {
        entry.source.disconnect();
      } catch {
        // ignore
      }
    });
    analyserMapRef.current.clear();
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    stopAllLocalMedia();
    remoteMetaRef.current.clear();
    seenSignalIdsRef.current.clear();
  }, [closePeer, stopAllLocalMedia]);

  const syncParticipantsAndRoom = useCallback(async (codeOverride?: string) => {
    const code = codeOverride || roomCodeRef.current;
    if (!code) return null;
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(code)}/participants`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (
          (res.status === 423 || res.status === 410) &&
          phaseRef.current === "connected"
        ) {
          teardownRoomConnections();
          setPhase("ended");
          setPhaseMessage(
            data?.error || "Sesi Kelas Online Local telah diakhiri oleh Trainer/Host dan otomatis dikunci."
          );
        }
        return null;
      }

      const updatedRoom = data.room as VirtualRoomDTO;
      const participants = (data.participants || []) as VirtualParticipantDTO[];
      const waiting = (data.waitingParticipants || []) as VirtualParticipantDTO[];

      setRoom(updatedRoom);
      setDbParticipants(participants);
      setWaitingParticipants(waiting);

      const me = participants.find((p) => p.userId === currentUserId);
      if (me) {
        if (Date.now() > handPendingUntilRef.current) {
          setHandRaised(me.isHandRaised);
          handRaisedRef.current = me.isHandRaised;
        }
        if (me.isMutedByHost && micEnabledRef.current) {
          localAudioStreamRef.current?.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
          setMicEnabled(false);
          micEnabledRef.current = false;
        }
      }

      if (
        (updatedRoom.roomStatus === "ended" && phaseRef.current === "connected") ||
        (updatedRoom.isLocked && !updatedRoom.canModerate && phaseRef.current === "waiting")
      ) {
        teardownRoomConnections();
        setPhase("ended");
        setPhaseMessage("Sesi Kelas Online Local telah diakhiri oleh Trainer/Host dan otomatis dikunci.");
      }

      return { room: updatedRoom, participants, waiting };
    } catch {
      return null;
    }
  }, [currentUserId, teardownRoomConnections]);

  const ensurePeerConnection = useCallback(
    (remoteUserId: string): PeerRecord => {
      const existing = peersRef.current.get(remoteUserId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const record: PeerRecord = {
        userId: remoteUserId,
        pc,
        makingOffer: false,
        ignoreOffer: false,
        pendingRemoteIce: [],
        queuedOutgoingIce: [],
        iceFlushTimer: null,
        dataChannel: null,
        micSender: null,
        camSender: null,
        screenVideoSender: null,
        screenAudioSender: null,
        remoteTracks: new Map(),
        connectionState: "connecting",
      };
      peersRef.current.set(remoteUserId, record);

      const bindDataChannel = (dc: RTCDataChannel) => {
        record.dataChannel = dc;
        dc.onmessage = (ev) => {
          try {
            const pkt = JSON.parse(String(ev.data || "")) as {
              type?: string;
              message?: VirtualMessageDTO;
              clientMsgId?: string;
              raised?: boolean;
              userId?: string;
              action?: string;
              targetUserId?: string;
            };
            if (pkt.type === "chat" && pkt.message) {
              appendOrReplaceChatMessage(pkt.message, pkt.clientMsgId);
            } else if (pkt.type === "raise_hand" && pkt.userId) {
              const cur = remoteMetaRef.current.get(pkt.userId) || {
                micEnabled: false,
                cameraEnabled: false,
                screenSharing: false,
                handRaised: false,
                bgPreset: "none",
                camTrackId: null,
                screenTrackId: null,
                screenAudioTrackId: null,
              };
              remoteMetaRef.current.set(pkt.userId, { ...cur, handRaised: Boolean(pkt.raised) });
              bumpMediaRevision();
            } else if (
              pkt.type === "control" &&
              pkt.action === "hand_lowered_by_host" &&
              pkt.targetUserId
            ) {
              if (pkt.targetUserId === currentUserId) {
                handPendingUntilRef.current = Date.now() + 4000;
                setHandRaised(false);
                handRaisedRef.current = false;
              } else {
                const cur = remoteMetaRef.current.get(pkt.targetUserId);
                if (cur) {
                  remoteMetaRef.current.set(pkt.targetUserId, { ...cur, handRaised: false });
                }
              }
              bumpMediaRevision();
            }
          } catch {
            // ignore invalid data channel frame
          }
        };
      };

      if (currentUserId < remoteUserId) {
        try {
          const dc = pc.createDataChannel("lms-local-data", { ordered: true });
          bindDataChannel(dc);
        } catch {
          // ignore
        }
      }
      pc.ondatachannel = (ev) => {
        if (ev.channel) bindDataChannel(ev.channel);
      };

      // Attach currently active local tracks
      const micTrack = localAudioStreamRef.current?.getAudioTracks()[0];
      if (micTrack) {
        record.micSender = pc.addTrack(micTrack, localAudioStreamRef.current!);
      }
      const camTrack = activeCameraStreamRef.current?.getVideoTracks()[0];
      if (camTrack && cameraEnabledRef.current) {
        record.camSender = pc.addTrack(camTrack, activeCameraStreamRef.current!);
      }
      const scrVid = localScreenStreamRef.current?.getVideoTracks()[0];
      if (scrVid && screenSharingRef.current) {
        record.screenVideoSender = pc.addTrack(scrVid, localScreenStreamRef.current!);
      }
      const scrAud = localScreenStreamRef.current?.getAudioTracks()[0];
      if (scrAud && screenSharingRef.current) {
        record.screenAudioSender = pc.addTrack(scrAud, localScreenStreamRef.current!);
      }

      pc.onicecandidate = (ev) => {
        if (!ev.candidate) return;
        record.queuedOutgoingIce.push(ev.candidate.toJSON());
        if (record.iceFlushTimer === null) {
          record.iceFlushTimer = window.setTimeout(() => {
            const batch = record.queuedOutgoingIce.splice(0, record.queuedOutgoingIce.length);
            record.iceFlushTimer = null;
            if (batch.length > 0) {
              void postSignal("ice", remoteUserId, { candidates: batch });
            }
          }, 70);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          record.connectionState = "connected";
        } else if (pc.connectionState === "failed") {
          try {
            pc.restartIce?.();
          } catch {
            // ignore
          }
          record.connectionState = "connecting";
        } else if (pc.connectionState === "closed") {
          closePeer(remoteUserId);
          return;
        } else {
          record.connectionState = "connecting";
        }
        bumpMediaRevision();
      };

      pc.onnegotiationneeded = async () => {
        try {
          record.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription) {
            await postSignal("offer", remoteUserId, {
              sdp: pc.localDescription.toJSON(),
              mediaMeta: buildCurrentMediaMeta(record),
            });
          }
        } catch {
          // ignore negotiation overlap handled by polite/impolite rule
        } finally {
          record.makingOffer = false;
        }
      };

      pc.ontrack = (ev) => {
        const track = ev.track;
        const mid = ev.transceiver?.mid || null;
        record.remoteTracks.set(track.id, { track, mid });

        const refreshAudioAnalyser = () => {
          const meta = remoteMetaRef.current.get(remoteUserId);
          const audioTracks = Array.from(record.remoteTracks.values())
            .filter(
              (entry) =>
                entry.track.kind === "audio" &&
                entry.track.readyState === "live" &&
                (!meta?.screenAudioMid || entry.mid !== meta.screenAudioMid) &&
                (!meta?.screenAudioTrackId || entry.track.id !== meta.screenAudioTrackId)
            )
            .map((entry) => entry.track);
          registerAudioAnalyser(
            remoteUserId,
            audioTracks.length > 0 ? new MediaStream(audioTracks) : null
          );
          bumpMediaRevision();
        };

        track.onended = () => {
          record.remoteTracks.delete(track.id);
          refreshAudioAnalyser();
        };
        track.onmute = () => bumpMediaRevision();
        track.onunmute = () => bumpMediaRevision();

        refreshAudioAnalyser();
      };

      return record;
    },
    [buildCurrentMediaMeta, bumpMediaRevision, closePeer, postSignal, registerAudioAnalyser]
  );

  const handleIncomingSignal = useCallback(
    async (sig: LocalSignalEnvelope) => {
      if (!sig || !sig.id || seenSignalIdsRef.current.has(sig.id)) return;
      seenSignalIdsRef.current.add(sig.id);
      if (sig.createdAt > lastSignalIsoRef.current) {
        lastSignalIsoRef.current = sig.createdAt;
      }

      if (sig.kind === "chat") {
        const msg = (sig.payload?.message || sig.payload) as VirtualMessageDTO;
        const clientMsgId =
          typeof sig.payload?.clientMsgId === "string" ? sig.payload.clientMsgId : undefined;
        appendOrReplaceChatMessage(msg, clientMsgId);
        return;
      }

      if (sig.kind === "reaction") {
        const p = sig.payload;
        const senderName = String(p.senderName || "Peserta");
        const emoji = String(p.emoji || "👍");
        const label = String(p.label || "");
        const id = String(p.id || sig.id);
        setReactions((prev) => [
          ...prev.slice(-18),
          { id, senderId: sig.fromUserId, senderName, emoji, label, createdAt: Date.now() },
        ]);
        window.setTimeout(() => {
          setReactions((prev) => prev.filter((r) => r.id !== id));
        }, 3600);
        return;
      }

      if (sig.kind === "raise_hand") {
        const raised = Boolean(sig.payload?.raised);
        const who = String(sig.payload?.userId || sig.fromUserId || "");
        if (who && who !== currentUserId) {
          const cur = remoteMetaRef.current.get(who) || {
            micEnabled: false,
            cameraEnabled: false,
            screenSharing: false,
            handRaised: false,
            bgPreset: "none",
            camTrackId: null,
            screenTrackId: null,
            screenAudioTrackId: null,
          };
          remoteMetaRef.current.set(who, { ...cur, handRaised: raised });
          bumpMediaRevision();
        }
        void syncParticipantsAndRoom();
        return;
      }

      if (sig.kind === "control") {
        const action = String(sig.payload?.action || "");
        const targetUserId = sig.payload?.targetUserId ? String(sig.payload.targetUserId) : "";
        const note = sig.payload?.note ? String(sig.payload.note) : "";

        if (action === "participant_removed" && targetUserId === currentUserId) {
          teardownRoomConnections();
          setPhase("kicked");
          setPhaseMessage(note || "Anda telah dikeluarkan dari Kelas Online oleh Host/Moderator.");
          return;
        }
        if (action === "room_ended") {
          teardownRoomConnections();
          setPhase("ended");
          setPhaseMessage(note || "Kelas Online Local telah diakhiri oleh Host.");
          return;
        }
        if (
          (action === "participant_muted" && targetUserId === currentUserId) ||
          (action === "mute_all" && room?.hostUserId !== currentUserId && sig.fromUserId !== currentUserId)
        ) {
          localAudioStreamRef.current?.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
          setMicEnabled(false);
          micEnabledRef.current = false;
          void broadcastMediaState();
          notifySafe("warning", "Mikrofon Dibisukan", note || "Host/Moderator membisukan mikrofon Anda.");
        }
        if (action === "hand_lowered_by_host" && targetUserId) {
          if (targetUserId === currentUserId) {
            handPendingUntilRef.current = Date.now() + 4000;
            setHandRaised(false);
            handRaisedRef.current = false;
            void broadcastMediaState();
          } else {
            const cur = remoteMetaRef.current.get(targetUserId);
            if (cur) {
              remoteMetaRef.current.set(targetUserId, { ...cur, handRaised: false });
            }
            bumpMediaRevision();
          }
        }
        void syncParticipantsAndRoom();
        return;
      }

      // Skip self-sent WebRTC negotiation signals
      if (!sig.fromUserId || sig.fromUserId === currentUserId || sig.fromUserId === "system") {
        return;
      }

      if (sig.kind === "bye") {
        remoteMetaRef.current.delete(sig.fromUserId);
        closePeer(sig.fromUserId);
        void syncParticipantsAndRoom();
        return;
      }

      if (sig.kind === "media_state") {
        const p = sig.payload as Partial<RemoteMediaStateMeta>;
        const prev = remoteMetaRef.current.get(sig.fromUserId);
        remoteMetaRef.current.set(sig.fromUserId, {
          micEnabled: Boolean(p.micEnabled),
          cameraEnabled: Boolean(p.cameraEnabled),
          screenSharing: Boolean(p.screenSharing),
          handRaised: Boolean(p.handRaised),
          bgPreset: (p.bgPreset as CameraBackgroundPresetId) || prev?.bgPreset || "none",
          camTrackId: p.camTrackId !== undefined ? p.camTrackId : prev?.camTrackId || null,
          screenTrackId:
            p.screenTrackId !== undefined ? p.screenTrackId : prev?.screenTrackId || null,
          screenAudioTrackId:
            p.screenAudioTrackId !== undefined
              ? p.screenAudioTrackId
              : prev?.screenAudioTrackId || null,
          camMid: p.camMid !== undefined ? p.camMid : prev?.camMid || null,
          screenMid: p.screenMid !== undefined ? p.screenMid : prev?.screenMid || null,
          screenAudioMid:
            p.screenAudioMid !== undefined ? p.screenAudioMid : prev?.screenAudioMid || null,
          displayName: p.displayName || prev?.displayName,
        });
        bumpMediaRevision();
        return;
      }

      if (sig.kind === "hello") {
        const meta = (sig.payload?.mediaMeta || sig.payload) as Partial<RemoteMediaStateMeta>;
        remoteMetaRef.current.set(sig.fromUserId, {
          micEnabled: Boolean(meta.micEnabled),
          cameraEnabled: Boolean(meta.cameraEnabled),
          screenSharing: Boolean(meta.screenSharing),
          handRaised: Boolean(meta.handRaised),
          bgPreset: (meta.bgPreset as CameraBackgroundPresetId) || "none",
          camTrackId: meta.camTrackId || null,
          screenTrackId: meta.screenTrackId || null,
          screenAudioTrackId: meta.screenAudioTrackId || null,
          displayName: meta.displayName,
        });
        ensurePeerConnection(sig.fromUserId);
        await broadcastMediaState(sig.fromUserId);
        void syncParticipantsAndRoom();
        return;
      }

      if (sig.kind === "offer" || sig.kind === "answer") {
        const rec = ensurePeerConnection(sig.fromUserId);
        const mediaMeta = sig.payload?.mediaMeta as Partial<RemoteMediaStateMeta> | undefined;
        if (mediaMeta) {
          remoteMetaRef.current.set(sig.fromUserId, {
            micEnabled: Boolean(mediaMeta.micEnabled),
            cameraEnabled: Boolean(mediaMeta.cameraEnabled),
            screenSharing: Boolean(mediaMeta.screenSharing),
            handRaised: Boolean(mediaMeta.handRaised),
            bgPreset: (mediaMeta.bgPreset as CameraBackgroundPresetId) || "none",
            camTrackId: mediaMeta.camTrackId || null,
            screenTrackId: mediaMeta.screenTrackId || null,
            screenAudioTrackId: mediaMeta.screenAudioTrackId || null,
            camMid: mediaMeta.camMid || null,
            screenMid: mediaMeta.screenMid || null,
            screenAudioMid: mediaMeta.screenAudioMid || null,
            displayName: mediaMeta.displayName,
          });
        }

        const desc = sig.payload?.sdp as RTCSessionDescriptionInit | undefined;
        if (!desc) return;
        const pc = rec.pc;
        const polite = currentUserId.localeCompare(sig.fromUserId) < 0;

        try {
          const offerCollision =
            desc.type === "offer" && (rec.makingOffer || pc.signalingState !== "stable");
          rec.ignoreOffer = !polite && offerCollision;
          if (rec.ignoreOffer) return;

          await pc.setRemoteDescription(new RTCSessionDescription(desc));
          if (rec.pendingRemoteIce.length > 0) {
            const queued = rec.pendingRemoteIce.splice(0, rec.pendingRemoteIce.length);
            for (const c of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
            }
          }
          if (desc.type === "offer") {
            await pc.setLocalDescription();
            if (pc.localDescription) {
              await postSignal("answer", sig.fromUserId, {
                sdp: pc.localDescription.toJSON(),
                mediaMeta: buildCurrentMediaMeta(rec),
              });
            }
          }
          bumpMediaRevision();
        } catch {
          // ignore transient SDP race
        }
        return;
      }

      if (sig.kind === "ice") {
        const rec = peersRef.current.get(sig.fromUserId);
        if (!rec || rec.ignoreOffer) return;
        const candidates = Array.isArray(sig.payload?.candidates)
          ? (sig.payload.candidates as RTCIceCandidateInit[])
          : sig.payload?.candidate
            ? [sig.payload.candidate as RTCIceCandidateInit]
            : [];
        for (const c of candidates) {
          if (!rec.pc.remoteDescription) {
            rec.pendingRemoteIce.push(c);
          } else {
            await rec.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
          }
        }
      }
    },
    [
      broadcastMediaState,
      buildCurrentMediaMeta,
      bumpMediaRevision,
      closePeer,
      currentUserId,
      ensurePeerConnection,
      notifySafe,
      postSignal,
      room?.hostUserId,
      syncParticipantsAndRoom,
      teardownRoomConnections,
    ]
  );

  const openLocalMedia = useCallback(
    async (opts: {
      enableCamera: boolean;
      enableMic: boolean;
      cameraId: string;
      micId: string;
      bg: VirtualBackgroundSelection;
    }) => {
      if (opts.enableMic) {
        try {
          const aStream = await navigator.mediaDevices.getUserMedia({
            audio: opts.micId
              ? { deviceId: { exact: opts.micId }, echoCancellation: true, noiseSuppression: true }
              : { echoCancellation: true, noiseSuppression: true },
          });
          localAudioStreamRef.current = aStream;
          registerAudioAnalyser(currentUserId, aStream);
          setMicEnabled(true);
          micEnabledRef.current = true;
        } catch {
          setMicEnabled(false);
          micEnabledRef.current = false;
          notifySafe("warning", "Mikrofon Tidak Tersedia", "Izin mikrofon ditolak atau perangkat tidak ditemukan.");
        }
      }

      if (opts.enableCamera) {
        try {
          const rawStream = await navigator.mediaDevices.getUserMedia({
            video: opts.cameraId
              ? {
                  deviceId: { exact: opts.cameraId },
                  width: { ideal: 1920 },
                  height: { ideal: 1080 },
                  aspectRatio: { ideal: 16 / 9 },
                }
              : {
                  width: { ideal: 1920 },
                  height: { ideal: 1080 },
                  aspectRatio: { ideal: 16 / 9 },
                  facingMode: "user",
                },
          });
          rawCameraStreamRef.current = rawStream;

          if (opts.bg.preset !== "none") {
            const engine = new VirtualCameraBackgroundEngine();
            bgEngineRef.current = engine;
            const processed = await engine.start(rawStream, opts.bg);
            activeCameraStreamRef.current = processed;
          } else {
            activeCameraStreamRef.current = rawStream;
          }
          setCameraEnabled(true);
          cameraEnabledRef.current = true;
        } catch {
          setCameraEnabled(false);
          cameraEnabledRef.current = false;
          notifySafe("warning", "Kamera Tidak Tersedia", "Izin kamera ditolak atau sedang dipakai aplikasi lain.");
        }
      }
      bumpMediaRevision();
    },
    [bumpMediaRevision, currentUserId, notifySafe, registerAudioAnalyser]
  );

  const loadMessagesInitial = useCallback(async (code: string) => {
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(code)}/messages?limit=60`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setMessages(data.messages || []);
        setHasMoreMessages(Boolean(data.hasMore));
        setNextCursor(data.nextCursor || null);
      }
    } catch {
      // non-fatal
    }
  }, []);

  const connectSignalStream = useCallback(
    (code: string) => {
      if (sseReconnectTimerRef.current !== null) {
        window.clearTimeout(sseReconnectTimerRef.current);
        sseReconnectTimerRef.current = null;
      }
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      const url = `/api/meetings/local/${encodeURIComponent(code)}/signal?since=${encodeURIComponent(
        lastSignalIsoRef.current
      )}`;
      const es = new EventSource(url);
      sseRef.current = es;

      es.addEventListener("signal", (ev) => {
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as LocalSignalEnvelope;
          void handleIncomingSignal(parsed);
        } catch {
          // ignore malformed SSE event
        }
      });

      es.addEventListener("ready", () => {
        void postSignal("hello", null, { mediaMeta: buildCurrentMediaMeta() });
      });

      es.onerror = () => {
        if (sseRef.current !== es) return;
        // Reconnect explicitly if browser closed the EventSource stream
        if (es.readyState === EventSource.CLOSED && phaseRef.current === "connected") {
          es.close();
          sseRef.current = null;
          if (sseReconnectTimerRef.current === null) {
            sseReconnectTimerRef.current = window.setTimeout(() => {
              sseReconnectTimerRef.current = null;
              if (phaseRef.current === "connected" && roomCodeRef.current === code) {
                connectSignalStream(code);
              }
            }, 2500);
          }
        }
      };
    },
    [buildCurrentMediaMeta, handleIncomingSignal, postSignal]
  );

  const joinRoom = useCallback(
    async (opts: JoinLocalRoomOptions) => {
      const cleanCode = opts.roomCode.trim().toUpperCase();
      if (!cleanCode) return;

      teardownRoomConnections();
      roomCodeRef.current = cleanCode;
      setPhase("joining");
      setPhaseMessage("");
      setSelectedCameraId(opts.cameraDeviceId);
      setSelectedMicId(opts.micDeviceId);
      setSelectedSpeakerId(opts.speakerDeviceId);
      setBgSelection(opts.initialBackground);
      bgSelectionRef.current = opts.initialBackground;
      setLocalDisplayName(opts.displayName?.trim() || currentUserName);

      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(cleanCode)}/token`, {
          method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            displayName: opts.displayName?.trim() || undefined,
            passcode: opts.passcode || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const isLockedOrEnded =
            res.status === 410 ||
            res.status === 423 ||
            data.code === "ROOM_ENDED" ||
            data.code === "ROOM_LOCKED" ||
            data.code === "ROOM_NO_HOST_LOCKED";
          setPhase(isLockedOrEnded ? "ended" : "error");
          setPhaseMessage(data.error || "Gagal bergabung ke ruang Kelas Online Local.");
          return { ok: false as const, code: data.code as string | undefined, error: String(data.error || "") };
        }

        setRoom(data.room as VirtualRoomDTO);

        if (data.status === "waiting") {
          setPhase("waiting");
          setPhaseMessage(data.message || "Menunggu persetujuan Host/Moderator di Waiting Room...");
          return { ok: true as const, status: "waiting" as const };
        }

        // Open requested camera/mic + background stream before starting peer connections
        await openLocalMedia({
          enableCamera: opts.initialCameraEnabled,
          enableMic: opts.initialMicEnabled,
          cameraId: opts.cameraDeviceId,
          micId: opts.micDeviceId,
          bg: opts.initialBackground,
        });

        setPhase("connected");
        lastSignalIsoRef.current = new Date(Date.now() - 3_000).toISOString();

        const [synced] = await Promise.all([
          syncParticipantsAndRoom(cleanCode),
          loadMessagesInitial(cleanCode),
        ]);

        connectSignalStream(cleanCode);

        // Initiate polite/impolite connections cleanly toward already-joined peers
        if (synced?.participants) {
          for (const p of synced.participants) {
            if (p.userId !== currentUserId && p.participantStatus === "joined") {
              ensurePeerConnection(p.userId);
            }
          }
        }
        await postSignal("hello", null, { mediaMeta: buildCurrentMediaMeta() });
        return { ok: true as const, status: "joined" as const };
      } catch {
        setPhase("error");
        setPhaseMessage("Kesalahan jaringan saat menghubungkan Kelas Online Local.");
        return { ok: false as const, error: "Kesalahan jaringan." };
      }
    },
    [
      buildCurrentMediaMeta,
      connectSignalStream,
      currentUserId,
      currentUserName,
      ensurePeerConnection,
      loadMessagesInitial,
      openLocalMedia,
      postSignal,
      syncParticipantsAndRoom,
      teardownRoomConnections,
    ]
  );

  // Sync peers whenever DB active participant list updates while connected
  useEffect(() => {
    if (phase !== "connected") return;
    const activeIds = new Set(
      dbParticipants
        .filter((p) => p.participantStatus === "joined" && p.userId !== currentUserId)
        .map((p) => p.userId)
    );
    activeIds.forEach((uid) => {
      if (!peersRef.current.has(uid)) {
        ensurePeerConnection(uid);
      }
    });
    Array.from(peersRef.current.keys()).forEach((uid) => {
      if (!activeIds.has(uid)) {
        closePeer(uid);
      }
    });
  }, [closePeer, currentUserId, dbParticipants, ensurePeerConnection, phase]);

  // Waiting room poll until admitted/rejected (worker-backed so switching windows does not freeze check)
  useEffect(() => {
    if (phase !== "waiting" || !roomCodeRef.current) return;
    const stopTicker = startBackgroundTicker(async () => {
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(roomCodeRef.current)}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok || !data.ok) return;
        const r = data.room as VirtualRoomDTO;
        setRoom(r);
        if (r.roomStatus === "ended") {
          setPhase("ended");
          setPhaseMessage("Kelas Online telah diakhiri oleh Host.");
        } else if (r.myStatus === "rejected") {
          setPhase("rejected");
          setPhaseMessage("Permintaan bergabung Anda ditolak oleh Host.");
        } else if (r.myStatus === "admitted" || r.myStatus === "joined") {
          void joinRoom({
            roomCode: roomCodeRef.current,
            displayName: localDisplayNameRef.current,
            initialCameraEnabled: cameraEnabledRef.current,
            initialMicEnabled: micEnabledRef.current,
            cameraDeviceId: selectedCamRef.current,
            micDeviceId: selectedMicRef.current,
            speakerDeviceId: selectedSpeakerId,
            initialBackground: bgSelectionRef.current,
          });
        }
      } catch {
        // ignore transient poll error
      }
    }, 3000);
    return stopTicker;
  }, [joinRoom, phase, selectedSpeakerId]);

  // Hold Chromium/Edge Web Lock during waiting/connected sessions to keep background execution alive
  useEffect(() => {
    if ((phase !== "connected" && phase !== "waiting") || !roomCodeRef.current) return;
    return acquireBackgroundTabLock(`local-meeting:${roomCodeRef.current}`);
  }, [phase]);

  // Active call heartbeat + DB participant sync + fallback delta signal poll + speaking detector
  useEffect(() => {
    if (phase !== "connected") return;

    const stopHeartbeat = startBackgroundTicker(() => {
      void postSignal("heartbeat");
      void syncParticipantsAndRoom();
    }, 12_000);

    const stopPollFallback = startBackgroundTicker(async () => {
      const code = roomCodeRef.current;
      if (!code || phaseRef.current !== "connected") return;
      try {
        const res = await fetch(
          `/api/meetings/local/${encodeURIComponent(code)}/signal?mode=poll&since=${encodeURIComponent(
            lastSignalIsoRef.current
          )}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          signals?: LocalSignalEnvelope[];
        } | null;
        if (data?.ok && Array.isArray(data.signals)) {
          for (const sig of data.signals) {
            void handleIncomingSignal(sig);
          }
        }
      } catch {
        // ignore fallback poll failure
      }
    }, 8_000);

    const speakTimer = window.setInterval(() => {
      const next: Record<string, boolean> = {};
      const buf = new Uint8Array(64);
      analyserMapRef.current.forEach(({ analyser }, uid) => {
        analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i];
        const avg = sum / buf.length;
        const isMuted =
          uid === currentUserId
            ? !micEnabledRef.current
            : remoteMetaRef.current.get(uid)?.micEnabled === false;
        next[uid] = !isMuted && avg > 12;
      });
      setSpeakingUsers(next);
    }, 220);

    return () => {
      stopHeartbeat();
      stopPollFallback();
      window.clearInterval(speakTimer);
    };
  }, [currentUserId, handleIncomingSignal, phase, postSignal, syncParticipantsAndRoom]);

  // Beacon cleanup on real page unload / close tab (never on Alt+Tab or bfcache persist)
  useEffect(() => {
    if (phase !== "connected") return;
    const sendLeaveBeacon = () => {
      const code = roomCodeRef.current;
      if (!code) return;
      try {
        navigator.sendBeacon(`/api/meetings/${encodeURIComponent(code)}/leave`);
      } catch {
        // ignore
      }
    };
    const handleBeforeUnload = () => sendLeaveBeacon();
    const handlePageHide = (ev: PageTransitionEvent) => {
      if (ev.persisted) return;
      sendLeaveBeacon();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [phase]);

  // Replace or add a track cleanly across every connected peer
  const pushTrackToPeers = useCallback(
    async (
      slot: "mic" | "cam" | "screenVideo" | "screenAudio",
      track: MediaStreamTrack | null,
      stream: MediaStream | null
    ) => {
      const updates = Array.from(peersRef.current.values()).map(async (rec) => {
        const sender =
          slot === "mic"
            ? rec.micSender
            : slot === "cam"
              ? rec.camSender
              : slot === "screenVideo"
                ? rec.screenVideoSender
                : rec.screenAudioSender;
        try {
          if (sender) {
            await sender.replaceTrack(track);
          } else if (track && stream) {
            const added = rec.pc.addTrack(track, stream);
            if (slot === "mic") rec.micSender = added;
            else if (slot === "cam") rec.camSender = added;
            else if (slot === "screenVideo") rec.screenVideoSender = added;
            else rec.screenAudioSender = added;
          }
        } catch {
          // ignore closed peer error
        }
      });
      await Promise.all(updates);
    },
    []
  );

  const toggleMic = useCallback(async () => {
    if (micLoadingRef.current) return;
    micLoadingRef.current = true;
    setMicLoading(true);
    try {
      if (micEnabledRef.current) {
        localAudioStreamRef.current?.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        setMicEnabled(false);
        micEnabledRef.current = false;
        await broadcastMediaState();
        return;
      }

      const myPart = dbParticipants.find((p) => p.userId === currentUserId);
      if (myPart?.isMutedByHost && !room?.canModerate) {
        notifySafe("warning", "Dikunci oleh Host", "Host/Moderator membisukan mikrofon Anda.");
        return;
      }

      let existingTrack = localAudioStreamRef.current?.getAudioTracks()[0] || null;
      if (!existingTrack || existingTrack.readyState !== "live") {
        try {
          const aStream = await navigator.mediaDevices.getUserMedia({
            audio: selectedMicRef.current
              ? { deviceId: { exact: selectedMicRef.current }, echoCancellation: true, noiseSuppression: true }
              : { echoCancellation: true, noiseSuppression: true },
          });
          localAudioStreamRef.current = aStream;
          existingTrack = aStream.getAudioTracks()[0] || null;
          registerAudioAnalyser(currentUserId, aStream);
          await pushTrackToPeers("mic", existingTrack, aStream);
        } catch {
          notifySafe("error", "Mikrofon Gagal", "Tidak dapat mengakses mikrofon Anda.");
          return;
        }
      } else {
        existingTrack.enabled = true;
      }

      setMicEnabled(true);
      micEnabledRef.current = true;
      await broadcastMediaState();
    } finally {
      micLoadingRef.current = false;
      setMicLoading(false);
    }
  }, [
    broadcastMediaState,
    currentUserId,
    dbParticipants,
    notifySafe,
    pushTrackToPeers,
    registerAudioAnalyser,
    room?.canModerate,
  ]);

  const applyCameraBackground = useCallback(
    async (nextBg: VirtualBackgroundSelection) => {
      setBgSelection(nextBg);
      bgSelectionRef.current = nextBg;

      if (!cameraEnabledRef.current || !rawCameraStreamRef.current) {
        await broadcastMediaState();
        return;
      }

      setBgLoading(true);
      try {
        if (nextBg.preset === "none") {
          bgEngineRef.current?.stop();
          bgEngineRef.current = null;
          activeCameraStreamRef.current = rawCameraStreamRef.current;
          const rawTrack = rawCameraStreamRef.current.getVideoTracks()[0] || null;
          await pushTrackToPeers("cam", rawTrack, rawCameraStreamRef.current);
        } else {
          let engine = bgEngineRef.current;
          if (!engine) {
            engine = new VirtualCameraBackgroundEngine();
            bgEngineRef.current = engine;
            const processed = await engine.start(rawCameraStreamRef.current, nextBg);
            activeCameraStreamRef.current = processed;
            const pTrack = processed.getVideoTracks()[0] || null;
            await pushTrackToPeers("cam", pTrack, processed);
          } else if (activeCameraStreamRef.current === rawCameraStreamRef.current) {
            const processed = await engine.start(rawCameraStreamRef.current, nextBg);
            activeCameraStreamRef.current = processed;
            const pTrack = processed.getVideoTracks()[0] || null;
            await pushTrackToPeers("cam", pTrack, processed);
          } else {
            engine.updateSelection(nextBg);
          }
        }
        bumpMediaRevision();
        await broadcastMediaState();
      } finally {
        setBgLoading(false);
      }
    },
    [broadcastMediaState, bumpMediaRevision, pushTrackToPeers]
  );

  const toggleCamera = useCallback(async () => {
    if (cameraLoadingRef.current) return;
    cameraLoadingRef.current = true;
    setCameraLoading(true);
    try {
      if (cameraEnabledRef.current) {
        bgEngineRef.current?.stop();
        bgEngineRef.current = null;
        rawCameraStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
        rawCameraStreamRef.current = null;
        activeCameraStreamRef.current = null;
        await pushTrackToPeers("cam", null, null);
        setCameraEnabled(false);
        cameraEnabledRef.current = false;
        bumpMediaRevision();
        await broadcastMediaState();
        return;
      }

      try {
        const rawStream = await navigator.mediaDevices.getUserMedia({
          video: selectedCamRef.current
            ? {
                deviceId: { exact: selectedCamRef.current },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
                aspectRatio: { ideal: 16 / 9 },
              }
            : {
                width: { ideal: 1920 },
                height: { ideal: 1080 },
                aspectRatio: { ideal: 16 / 9 },
                facingMode: "user",
              },
        });
        rawCameraStreamRef.current = rawStream;

        let outStream = rawStream;
        if (bgSelectionRef.current.preset !== "none") {
          const engine = new VirtualCameraBackgroundEngine();
          bgEngineRef.current = engine;
          outStream = await engine.start(rawStream, bgSelectionRef.current);
        }
        activeCameraStreamRef.current = outStream;
        const vidTrack = outStream.getVideoTracks()[0] || null;
        await pushTrackToPeers("cam", vidTrack, outStream);

        setCameraEnabled(true);
        cameraEnabledRef.current = true;
        bumpMediaRevision();
        await broadcastMediaState();
      } catch {
        notifySafe("error", "Kamera Gagal", "Tidak dapat menyalakan kamera Anda.");
      }
    } finally {
      cameraLoadingRef.current = false;
      setCameraLoading(false);
    }
  }, [broadcastMediaState, bumpMediaRevision, notifySafe, pushTrackToPeers]);

  const selectCameraDevice = useCallback(
    async (deviceId: string) => {
      setSelectedCameraId(deviceId);
      selectedCamRef.current = deviceId;
      if (!cameraEnabledRef.current || cameraLoadingRef.current) return;
      cameraLoadingRef.current = true;
      setCameraLoading(true);
      bgEngineRef.current?.stop();
      bgEngineRef.current = null;
      rawCameraStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      try {
        const rawStream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: deviceId },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            aspectRatio: { ideal: 16 / 9 },
          },
        });
        rawCameraStreamRef.current = rawStream;
        let outStream = rawStream;
        if (bgSelectionRef.current.preset !== "none") {
          const engine = new VirtualCameraBackgroundEngine();
          bgEngineRef.current = engine;
          outStream = await engine.start(rawStream, bgSelectionRef.current);
        }
        activeCameraStreamRef.current = outStream;
        await pushTrackToPeers("cam", outStream.getVideoTracks()[0] || null, outStream);
        bumpMediaRevision();
        await broadcastMediaState();
      } catch {
        notifySafe("warning", "Gagal Ganti Kamera", "Kamera terpilih tidak dapat diaktifkan.");
      } finally {
        cameraLoadingRef.current = false;
        setCameraLoading(false);
      }
    },
    [broadcastMediaState, bumpMediaRevision, notifySafe, pushTrackToPeers]
  );

  const selectMicDevice = useCallback(
    async (deviceId: string) => {
      setSelectedMicId(deviceId);
      selectedMicRef.current = deviceId;
      if (!localAudioStreamRef.current || micLoadingRef.current) return;
      micLoadingRef.current = true;
      setMicLoading(true);
      localAudioStreamRef.current.getAudioTracks().forEach((t) => t.stop());
      try {
        const aStream = await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true },
        });
        const track = aStream.getAudioTracks()[0] || null;
        if (track) track.enabled = micEnabledRef.current;
        localAudioStreamRef.current = aStream;
        registerAudioAnalyser(currentUserId, aStream);
        await pushTrackToPeers("mic", track, aStream);
        await broadcastMediaState();
      } catch {
        notifySafe("warning", "Gagal Ganti Mikrofon", "Mikrofon terpilih tidak dapat diaktifkan.");
      } finally {
        micLoadingRef.current = false;
        setMicLoading(false);
      }
    },
    [broadcastMediaState, currentUserId, notifySafe, pushTrackToPeers, registerAudioAnalyser]
  );

  const stopScreenShare = useCallback(async () => {
    if (localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      localScreenStreamRef.current = null;
    }
    await pushTrackToPeers("screenVideo", null, null);
    await pushTrackToPeers("screenAudio", null, null);
    setScreenSharing(false);
    screenSharingRef.current = false;
    bumpMediaRevision();
    await broadcastMediaState();

    const code = roomCodeRef.current;
    if (code) {
      void fetch(`/api/meetings/${encodeURIComponent(code)}/events`, {
        method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ eventType: "screen_share_stopped" }),
      }).catch(() => undefined);
    }
  }, [broadcastMediaState, bumpMediaRevision, pushTrackToPeers]);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharingRef.current) {
      await stopScreenShare();
      return;
    }
    const meDb = dbParticipants.find((p) => p.userId === currentUserId);
    const allowed =
      room?.canModerate || (meDb?.canShareScreen ?? room?.allowParticipantScreenShare ?? true);
    if (!allowed) {
      notifySafe("warning", "Share Screen Dibatasi", "Host membatasi izin berbagi layar saat ini.");
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: true,
      });
      localScreenStreamRef.current = displayStream;
      const vidTrack = displayStream.getVideoTracks()[0] || null;
      const audTrack = displayStream.getAudioTracks()[0] || null;
      if (vidTrack) {
        vidTrack.onended = () => {
          void stopScreenShare();
        };
      }
      await pushTrackToPeers("screenVideo", vidTrack, displayStream);
      if (audTrack) {
        await pushTrackToPeers("screenAudio", audTrack, displayStream);
      }
      setScreenSharing(true);
      screenSharingRef.current = true;
      bumpMediaRevision();
      await broadcastMediaState();

      const code = roomCodeRef.current;
      if (code) {
        void fetch(`/api/meetings/${encodeURIComponent(code)}/events`, {
          method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ eventType: "screen_share_started" }),
        }).catch(() => undefined);
      }
    } catch {
      // user cancelled picker cleanly
    }
  }, [
    broadcastMediaState,
    bumpMediaRevision,
    currentUserId,
    dbParticipants,
    notifySafe,
    pushTrackToPeers,
    room?.allowParticipantScreenShare,
    room?.canModerate,
    stopScreenShare,
  ]);

  const toggleRaiseHand = useCallback(async () => {
    const code = roomCodeRef.current;
    if (!code || !currentUserId) return;
    const next = !handRaisedRef.current;
    handPendingUntilRef.current = Date.now() + 6000;
    setHandRaised(next);
    handRaisedRef.current = next;

    broadcastDataChannelPacket({
      type: "raise_hand",
      userId: currentUserId,
      raised: next,
    });

    try {
      const [res] = await Promise.all([
        fetch(
          `/api/meetings/${encodeURIComponent(code)}/participants/${encodeURIComponent(currentUserId)}`,
          {
            method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ action: next ? "raise_hand" : "lower_hand" }),
          }
        ),
        postSignal("raise_hand", null, { userId: currentUserId, raised: next }),
      ]);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        handPendingUntilRef.current = 0;
        setHandRaised(!next);
        handRaisedRef.current = !next;
        notifySafe("error", "Angkat Tangan Gagal", err.error || "Gagal memperbarui status tangan.");
        return;
      }
      await syncParticipantsAndRoom(code);
    } catch {
      handPendingUntilRef.current = 0;
    }
  }, [broadcastDataChannelPacket, currentUserId, notifySafe, postSignal, syncParticipantsAndRoom]);

  const sendReaction = useCallback(async (reactionKey: MeetingReactionKey) => {
    const code = roomCodeRef.current;
    if (!code) return;
    const option = MEETING_REACTIONS.find((r) => r.key === reactionKey);
    if (!option) return;

    const id = `react_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const senderName = localDisplayNameRef.current || currentUserName;
    setReactions((prev) => [
      ...prev.slice(-18),
      { id, senderId: currentUserId, senderName, emoji: option.emoji, label: option.label, createdAt: Date.now() },
    ]);
    window.setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 3600);

    try {
      await postSignal("reaction", null, {
        id,
        reactionKey,
        emoji: option.emoji,
        label: option.label,
        senderName,
      });
      void fetch(`/api/meetings/${encodeURIComponent(code)}/events`, {
        method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ eventType: "reaction_sent", reactionKey }),
      }).catch(() => undefined);
    } catch {
      // non-fatal
    }
  }, [currentUserId, currentUserName, postSignal]);

  const sendMessage = useCallback(
    async (content: string): Promise<boolean> => {
      const code = roomCodeRef.current;
      const trimmed = content.trim();
      if (!code || !trimmed) return false;

      const clientMsgId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const myDb = dbParticipants.find((p) => p.userId === currentUserId);
      const optimisticMsg: VirtualMessageDTO = {
        id: clientMsgId,
        roomId: room?.id || code,
        senderId: currentUserId || null,
        senderName: myDb?.displayName || localDisplayNameRef.current || currentUserName,
        senderRole: myDb?.participantRole || (room?.hostUserId === currentUserId ? "host" : "participant"),
        messageContent: trimmed,
        messageType: "regular",
        createdAt: new Date().toISOString(),
      };

      // Optimistic 0ms append + instant WebRTC P2P DataChannel broadcast to peers
      appendOrReplaceChatMessage(optimisticMsg, clientMsgId);
      broadcastDataChannelPacket({
        type: "chat",
        message: optimisticMsg,
        clientMsgId,
      });

      // Persist asynchronously in DB & push server-confirmed message via SSE for peers without DataChannel
      void (async () => {
        try {
          const res = await fetch(`/api/meetings/${encodeURIComponent(code)}/messages`, {
            method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ content: trimmed }),
          });
          const data = await res.json();
          if (!res.ok || !data.ok) {
            setMessages((prev) => prev.filter((m) => m.id !== clientMsgId));
            notifySafe("error", "Pesan Gagal", data.error || "Gagal mengirim pesan.");
            return;
          }
          const msg = data.message as VirtualMessageDTO;
          appendOrReplaceChatMessage(msg, clientMsgId);
        } catch {
          setMessages((prev) => prev.filter((m) => m.id !== clientMsgId));
          notifySafe("error", "Koneksi Terputus", "Pesan gagal disimpan ke server.");
        }
      })();

      return true;
    },
    [
      appendOrReplaceChatMessage,
      broadcastDataChannelPacket,
      currentUserId,
      currentUserName,
      dbParticipants,
      notifySafe,
      room?.hostUserId,
      room?.id,
    ]
  );

  const loadMoreMessages = useCallback(async () => {
    const code = roomCodeRef.current;
    if (!code || !nextCursor || loadingMoreMessages) return;
    setLoadingMoreMessages(true);
    try {
      const res = await fetch(
        `/api/meetings/${encodeURIComponent(code)}/messages?limit=50&before=${encodeURIComponent(
          nextCursor
        )}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        const older = (data.messages || []) as VirtualMessageDTO[];
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          return [...older.filter((m) => !existingIds.has(m.id)), ...prev];
        });
        setHasMoreMessages(Boolean(data.hasMore));
        setNextCursor(data.nextCursor || null);
      }
    } finally {
      setLoadingMoreMessages(false);
    }
  }, [loadingMoreMessages, nextCursor]);

  const moderateParticipant = useCallback(
    async (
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
      const code = roomCodeRef.current;
      if (!code) return;
      if (action === "lower_hand") {
        if (targetUserId === currentUserId) {
          handPendingUntilRef.current = Date.now() + 4000;
          setHandRaised(false);
          handRaisedRef.current = false;
        } else {
          const cur = remoteMetaRef.current.get(targetUserId);
          if (cur) {
            remoteMetaRef.current.set(targetUserId, { ...cur, handRaised: false });
          }
          bumpMediaRevision();
        }
        broadcastDataChannelPacket({
          type: "control",
          action: "hand_lowered_by_host",
          targetUserId,
        });
      }
      try {
        const res = await fetch(
          `/api/meetings/${encodeURIComponent(code)}/participants/${encodeURIComponent(targetUserId)}`,
          {
            method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ action, value }),
          }
        );
        const data = await res.json();
        if (!res.ok || !data.ok) {
          notifySafe("error", "Aksi Moderasi Gagal", data.error || "Gagal memperbarui peserta.");
          return;
        }
        if (action === "remove") {
          closePeer(targetUserId);
        }
        await syncParticipantsAndRoom();
      } catch {
        notifySafe("error", "Kesalahan Jaringan", "Gagal menjalankan tindakan moderasi.");
      }
    },
    [broadcastDataChannelPacket, bumpMediaRevision, closePeer, currentUserId, notifySafe, syncParticipantsAndRoom]
  );

  const muteAll = useCallback(async () => {
    const code = roomCodeRef.current;
    if (!code) return;
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(code)}/mute-all`, {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        notifySafe("success", "Semua Dibisukan", "Mikrofon peserta lain telah dibisukan.");
        await syncParticipantsAndRoom();
      } else {
        notifySafe("error", "Gagal", data.error || "Tidak dapat membisukan semua peserta.");
      }
    } catch {
      // ignore
    }
  }, [notifySafe, syncParticipantsAndRoom]);

  const updateRoomSetting = useCallback(
    async (patch: {
      isLocked?: boolean;
      waitingRoomEnabled?: boolean;
      allowParticipantScreenShare?: boolean;
      allowParticipantChat?: boolean;
    }) => {
      const code = roomCodeRef.current;
      if (!code) return;
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(code)}`, {
          method: "PATCH", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          setRoom(data.room as VirtualRoomDTO);
        } else {
          notifySafe("error", "Gagal", data.error || "Tidak dapat memperbarui pengaturan.");
        }
      } catch {
        // ignore
      }
    },
    [notifySafe]
  );

  const leaveRoom = useCallback(async (opts?: { lockOnLeave?: boolean }) => {
    const code = roomCodeRef.current;
    await postSignal("bye", null, {});
    teardownRoomConnections();
    if (code) {
      await fetch(`/api/meetings/${encodeURIComponent(code)}/leave`, {
        method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ lockOnLeave: Boolean(opts?.lockOnLeave) }),
      }).catch(() => undefined);
    }
    setPhase("idle");
    roomCodeRef.current = "";
  }, [postSignal, teardownRoomConnections]);

  const endRoomForEveryone = useCallback(async () => {
    const code = roomCodeRef.current;
    if (!code) return false;
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(code)}/end`, {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders(),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notifySafe("error", "Gagal Mengakhiri", data.error || "Hanya Host yang dapat mengakhiri kelas.");
        return false;
      }
      teardownRoomConnections();
      setRoom(data.room as VirtualRoomDTO);
      setPhase("ended");
      setPhaseMessage("Kelas Online Local telah diakhiri untuk semua peserta.");
      return true;
    } catch {
      return false;
    }
  }, [notifySafe, teardownRoomConnections]);

  // Build unified LiveParticipant list combining DB participants + active WebRTC MediaStreams
  const liveParticipants = useMemo<LocalLiveParticipant[]>(() => {
    void mediaRevision;
    const joinedRows = dbParticipants.filter((p) => p.participantStatus === "joined");
    const list: LocalLiveParticipant[] = [];

    const hasMe = joinedRows.some((p) => p.userId === currentUserId);
    const localDb = joinedRows.find((p) => p.userId === currentUserId);

    const buildLocalEntry = (): LocalLiveParticipant => ({
      identity: currentUserId,
      displayName: localDb?.displayName || localDisplayName || currentUserName,
      username: localDb?.username || currentUserId,
      isLocal: true,
      participantRole: localDb?.participantRole || (room?.hostUserId === currentUserId ? "host" : "participant"),
      isSpeaking: Boolean(speakingUsers[currentUserId]),
      isMicEnabled: micEnabled,
      isCameraEnabled: cameraEnabled,
      isScreenSharing: screenSharing,
      isHandRaised: handRaised,
      handRaisedAt: localDb?.handRaisedAt || null,
      canShareScreen: localDb?.canShareScreen ?? room?.canModerate ?? true,
      isMutedByHost: Boolean(localDb?.isMutedByHost),
      bgPreset: bgSelection.preset,
      connectionStatus: "local",
      cameraStream: cameraEnabled ? activeCameraStreamRef.current : null,
      audioStream: null,
      screenStream: screenSharing ? localScreenStreamRef.current : null,
    });

    if (hasMe || phase === "connected") {
      list.push(buildLocalEntry());
    }

    for (const p of joinedRows) {
      if (p.userId === currentUserId) continue;
      const peer = peersRef.current.get(p.userId);
      const meta = remoteMetaRef.current.get(p.userId);

      let cameraStream: MediaStream | null = null;
      let audioStream: MediaStream | null = null;
      let screenStream: MediaStream | null = null;

      if (peer) {
        const videoEntries = Array.from(peer.remoteTracks.values()).filter(
          (entry) => entry.track.kind === "video" && entry.track.readyState === "live"
        );
        const audioEntries = Array.from(peer.remoteTracks.values()).filter(
          (entry) => entry.track.kind === "audio" && entry.track.readyState === "live"
        );

        let camTrack: MediaStreamTrack | undefined;
        let scrVidTrack: MediaStreamTrack | undefined;

        if (meta?.screenMid) {
          scrVidTrack = videoEntries.find((e) => e.mid === meta.screenMid)?.track;
        }
        if (!scrVidTrack && meta?.screenTrackId) {
          scrVidTrack = videoEntries.find((e) => e.track.id === meta.screenTrackId)?.track;
        }
        if (meta?.camMid) {
          camTrack = videoEntries.find((e) => e.mid === meta.camMid)?.track;
        }
        if (!camTrack && meta?.camTrackId) {
          camTrack = videoEntries.find((e) => e.track.id === meta.camTrackId)?.track;
        }
        if (!camTrack) {
          camTrack = videoEntries.find((e) => e.track.id !== scrVidTrack?.id)?.track;
        }
        if (!scrVidTrack && meta?.screenSharing) {
          scrVidTrack = videoEntries.find((e) => e.track.id !== camTrack?.id)?.track;
        }

        const scrAudTrack = meta?.screenAudioMid
          ? audioEntries.find((e) => e.mid === meta.screenAudioMid)?.track
          : meta?.screenAudioTrackId
            ? audioEntries.find((e) => e.track.id === meta.screenAudioTrackId)?.track
            : undefined;
        const micAudTrack = audioEntries.find((e) => e.track.id !== scrAudTrack?.id)?.track;

        if (camTrack && (meta?.cameraEnabled ?? true)) {
          cameraStream = new MediaStream([camTrack]);
        }
        if (micAudTrack) {
          audioStream = new MediaStream([micAudTrack]);
        }
        if (scrVidTrack) {
          screenStream = new MediaStream(scrAudTrack ? [scrVidTrack, scrAudTrack] : [scrVidTrack]);
        }
      }

      list.push({
        identity: p.userId,
        displayName: meta?.displayName || p.displayName,
        username: p.username,
        isLocal: false,
        participantRole: p.participantRole,
        isSpeaking: Boolean(speakingUsers[p.userId]),
        isMicEnabled: meta ? meta.micEnabled : !p.isMutedByHost,
        isCameraEnabled: Boolean(cameraStream && (meta?.cameraEnabled ?? true)),
        isScreenSharing: Boolean(screenStream && (meta?.screenSharing ?? true)),
        isHandRaised: meta?.handRaised ?? p.isHandRaised,
        handRaisedAt: p.handRaisedAt,
        canShareScreen: p.canShareScreen,
        isMutedByHost: p.isMutedByHost,
        bgPreset: meta?.bgPreset || "none",
        connectionStatus: peer?.connectionState || "connecting",
        cameraStream,
        audioStream,
        screenStream,
      });
    }

    return list;
  }, [
    bgSelection.preset,
    cameraEnabled,
    currentUserId,
    currentUserName,
    dbParticipants,
    handRaised,
    localDisplayName,
    mediaRevision,
    micEnabled,
    phase,
    room?.canModerate,
    room?.hostUserId,
    screenSharing,
    speakingUsers,
  ]);

  const getLocalMicStream = useCallback(() => localAudioStreamRef.current, []);

  const getRemoteAudioStreams = useCallback(() => {
    const streams: MediaStream[] = [];
    peersRef.current.forEach((rec) => {
      const audTracks = Array.from(rec.remoteTracks.values())
        .filter((e) => e.track.kind === "audio" && e.track.readyState === "live")
        .map((e) => e.track);
      if (audTracks.length > 0) {
        streams.push(new MediaStream(audTracks));
      }
    });
    return streams;
  }, []);

  const getExtraAudioStreams = useCallback(() => {
    const streams: MediaStream[] = [];
    const localScrAud = localScreenStreamRef.current?.getAudioTracks().filter((t) => t.readyState === "live") || [];
    if (localScrAud.length > 0) {
      streams.push(new MediaStream(localScrAud));
    }
    return streams;
  }, []);

  useEffect(() => {
    return () => {
      teardownRoomConnections();
    };
  }, [teardownRoomConnections]);

  return {
    phase,
    phaseMessage,
    room,
    dbParticipants,
    waitingParticipants,
    liveParticipants,
    messages,
    hasMoreMessages,
    loadingMoreMessages,
    sendingMessage,
    reactions,
    micEnabled,
    micLoading,
    cameraEnabled,
    cameraLoading,
    bgLoading,
    screenSharing,
    handRaised,
    bgSelection,
    selectedCameraId,
    selectedMicId,
    selectedSpeakerId,
    setSelectedSpeakerId,
    getLocalMicStream,
    getRemoteAudioStreams,
    getExtraAudioStreams,
    joinRoom,
    leaveRoom,
    endRoomForEveryone,
    toggleMic,
    toggleCamera,
    applyCameraBackground,
    selectCameraDevice,
    selectMicDevice,
    toggleScreenShare,
    toggleRaiseHand,
    sendReaction,
    sendMessage,
    loadMoreMessages,
    moderateParticipant,
    muteAll,
    updateRoomSetting,
    syncParticipantsAndRoom,
  };
}
