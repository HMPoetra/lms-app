"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ContentLoading, OpenBookAnimation } from "@/components/loading";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Crown,
  Download,
  Globe,
  Hand,
  KeyRound,
  LayoutGrid,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  UserCheck,
  UserMinus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  CHAT_QUICK_EMOJIS,
  extractRoomCodeFromInput,
  formatDurationCompact,
  getAvatarGradient,
  getInitials,
  MEETING_REACTIONS,
  VirtualRoomDTO,
  VirtualRoomStatus,
  VirtualRoomVisibility,
} from "@/lib/meeting-types";
import { withCsrfHeaders } from "@/lib/client-csrf";
import {
  LocalMediaDeviceOption,
  useLocalWebRtcRoom,
} from "@/lib/use-local-webrtc-room";
import { VirtualBackgroundSelection, VirtualCameraBackgroundEngine } from "@/lib/virtual-camera-background";
import {
  LocalParticipantTile,
  LocalScreenShareStage,
  VirtualBackgroundPicker,
} from "@/components/meetings/local/LocalMediaElements";
import { LocalAttendanceDrawer } from "@/components/meetings/local/LocalAttendanceDrawer";
import {
  formatRecordedFileSize,
  triggerRecordingDownload,
  useMeetingRecorder,
} from "@/lib/use-meeting-recorder";
import { ModalPortal } from "@/components/ui/ModalPortal";

interface InvitableUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  jobPositionId?: number | null;
  jobLevelId?: number | null;
  department?: string | null;
  jobLevelName?: string | null;
}

type LocalWorkspaceMode = "hub" | "prejoin" | "live";
type LiveSidebarTab = "participants" | "chat" | "attendance";

export interface KelasOnlineLocalWorkspaceProps {
  initialCode?: string;
  initialMode?: LocalWorkspaceMode;
  standaloneLive?: boolean;
}

interface LocalPrejoinStoragePayload {
  displayName: string;
  cameraEnabled: boolean;
  microphoneEnabled: boolean;
  cameraDeviceId: string;
  microphoneDeviceId: string;
  speakerDeviceId: string;
  bg: VirtualBackgroundSelection;
  passcode?: string;
}

function saveLocalPrejoinPrefs(roomCode: string, payload: LocalPrejoinStoragePayload): void {
  try {
    sessionStorage.setItem(`lms_local_prejoin_${roomCode.toUpperCase()}`, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function loadLocalPrejoinPrefs(roomCode: string): LocalPrejoinStoragePayload | null {
  try {
    const raw = sessionStorage.getItem(`lms_local_prejoin_${roomCode.toUpperCase()}`);
    if (!raw) return null;
    return JSON.parse(raw) as LocalPrejoinStoragePayload;
  } catch {
    return null;
  }
}

function buildLocalLiveTabUrl(roomCode: string): string {
  return `/kelas-online-local/${encodeURIComponent(roomCode)}/live?tab=meeting`;
}

function buildLocalPrejoinTabUrl(roomCode: string): string {
  return `/kelas-online-local/${encodeURIComponent(roomCode)}?tab=meeting`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatClock(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

function formatElapsedTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${String(hrs).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}

function compute16x9GridLayout(availW: number, availH: number, count: number, gap = 12) {
  if (count <= 0 || availW <= 0 || availH <= 0) {
    return { cols: 1, tileW: 640, tileH: 360 };
  }
  let bestCols = 1;
  let bestW = 0;
  let bestH = 0;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cellW = Math.max(120, (availW - gap * (cols - 1)) / cols);
    const cellH = Math.max(68, (availH - gap * (rows - 1)) / rows);
    const fw = Math.min(cellW, (cellH * 16) / 9);
    const fh = (fw * 9) / 16;
    if (fw * fh > bestW * bestH) {
      bestCols = cols;
      bestW = fw;
      bestH = fh;
    }
  }
  return {
    cols: bestCols,
    tileW: Math.floor(bestW),
    tileH: Math.floor(bestH),
  };
}

function buildLocalInviteUrl(roomCode: string): string {
  if (typeof window === "undefined") {
    return `/kelas-online-local/${encodeURIComponent(roomCode)}`;
  }
  return `${window.location.origin}/kelas-online-local/${encodeURIComponent(roomCode)}`;
}

function KelasOnlineLocalWorkspaceInner({
  initialCode,
  initialMode,
  standaloneLive = false,
}: KelasOnlineLocalWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser } = useLMS();
  const { notify, confirm } = useFeedback();

  const isDedicatedMeetingTab = Boolean(standaloneLive || searchParams?.get("tab") === "meeting");

  // Workspace mode
  const [mode, setMode] = useState<LocalWorkspaceMode>(
    standaloneLive ? "live" : initialMode || (initialCode ? "prejoin" : "hub")
  );
  const [rooms, setRooms] = useState<VirtualRoomDTO[]>([]);
  const [invitableUsers, setInvitableUsers] = useState<InvitableUser[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [loadingHub, setLoadingHub] = useState(true);
  const [hubError, setHubError] = useState<string | null>(null);

  // Hub filters & quick join
  const [quickJoinCode, setQuickJoinCode] = useState("");
  const [hubSearch, setHubSearch] = useState("");
  const [hubStatusFilter, setHubStatusFilter] = useState<"all" | VirtualRoomStatus>("all");
  const [deletingCode, setDeletingCode] = useState<string | null>(null);

  // Create Local Room inline modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formVisibility, setFormVisibility] = useState<VirtualRoomVisibility>("public");
  const [formAllowedUserIds, setFormAllowedUserIds] = useState<string[]>([]);
  const [formInviteSearch, setFormInviteSearch] = useState("");
  const [formPasscode, setFormPasscode] = useState("");
  const [formMaxParticipants, setFormMaxParticipants] = useState(50);
  const [formWaitingRoom, setFormWaitingRoom] = useState(false);
  const [formAllowScreenShare, setFormAllowScreenShare] = useState(true);
  const [formAllowChat, setFormAllowChat] = useState(true);
  const [formStartNow, setFormStartNow] = useState(true);
  const [formScheduledFor, setFormScheduledFor] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  // Pre-Join state
  const [prejoinRoom, setPrejoinRoom] = useState<VirtualRoomDTO | null>(null);
  const [prejoinLoading, setPrejoinLoading] = useState(false);
  const [prejoinError, setPrejoinError] = useState<string | null>(null);
  const [prejoinDisplayName, setPrejoinDisplayName] = useState("");
  const [prejoinPasscode, setPrejoinPasscode] = useState("");
  const [prejoinJoinError, setPrejoinJoinError] = useState<string | null>(null);
  const [joiningNow, setJoiningNow] = useState(false);

  // Pre-Join camera, mic, speaker & background preview
  const [cameras, setCameras] = useState<LocalMediaDeviceOption[]>([]);
  const [mics, setMics] = useState<LocalMediaDeviceOption[]>([]);
  const [speakers, setSpeakers] = useState<LocalMediaDeviceOption[]>([]);
  const [selectedCamId, setSelectedCamId] = useState("");
  const [selectedMicId, setSelectedMicId] = useState("");
  const [selectedSpkId, setSelectedSpkId] = useState("");
  const [previewCamOn, setPreviewCamOn] = useState(false);
  const [previewCamLoading, setPreviewCamLoading] = useState(false);
  const [previewMicOn, setPreviewMicOn] = useState(false);
  const [previewMicLoading, setPreviewMicLoading] = useState(false);
  const [previewBgLoading, setPreviewBgLoading] = useState(false);
  const [micLevelPct, setMicLevelPct] = useState(0);
  const [previewBg, setPreviewBg] = useState<VirtualBackgroundSelection>({ preset: "none" });
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const [stageBounds, setStageBounds] = useState<{ w: number; h: number }>({ w: 960, h: 540 });

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewRawCamRef = useRef<MediaStream | null>(null);
  const previewBgEngineRef = useRef<VirtualCameraBackgroundEngine | null>(null);
  const previewAudioRef = useRef<MediaStream | null>(null);
  const previewAudioCtxRef = useRef<AudioContext | null>(null);
  const previewRafRef = useRef<number | null>(null);

  // Live Conference UI state
  const [layoutMode, setLayoutMode] = useState<"grid" | "spotlight">("grid");
  const [pinnedIdentity, setPinnedIdentity] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<LiveSidebarTab>("participants");
  const [participantSearch, setParticipantSearch] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [emojiStripOpen, setEmojiStripOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const chatContainerRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);

  // Control bar popovers
  const [bgPopoverOpen, setBgPopoverOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [hostMenuOpen, setHostMenuOpen] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);

  const webRtcSupported =
    typeof window !== "undefined" &&
    Boolean(window.RTCPeerConnection) &&
    Boolean(navigator.mediaDevices);

  const rtc = useLocalWebRtcRoom({
    currentUserId: currentUser?.id || "",
    currentUserName: currentUser?.fullName || "Peserta",
    onNotice: (type, title, msg) => notify({ type, title, message: msg, category: "Kelas Online Local" }),
  });

  const activeRecRoomCode = rtc.room?.roomCode || prejoinRoom?.roomCode || "";
  const recorderVisualSnapRef = useRef<{
    roomName: string;
    roomCode: string;
    elapsedLabel: string;
    presenter: { displayName: string; stream: MediaStream } | null;
    participants: Array<{
      identity: string;
      displayName: string;
      isLocal: boolean;
      isCameraEnabled: boolean;
      isMicEnabled: boolean;
      isHandRaised: boolean;
      isSpeaking: boolean;
      participantRole: string;
      cameraStream: MediaStream | null;
    }>;
  }>({
    roomName: "Kelas Online Local",
    roomCode: activeRecRoomCode,
    elapsedLabel: "00:00",
    presenter: null,
    participants: [],
  });

  const activePresenterForSnap =
    rtc.liveParticipants.find((p) => p.isScreenSharing && p.screenStream) || null;
  recorderVisualSnapRef.current = {
    roomName: rtc.room?.roomName || prejoinRoom?.roomName || "Kelas Online Local",
    roomCode: activeRecRoomCode,
    elapsedLabel: formatElapsedTimer(liveElapsedSec),
    presenter:
      activePresenterForSnap && activePresenterForSnap.screenStream
        ? {
            displayName: activePresenterForSnap.displayName,
            stream: activePresenterForSnap.screenStream,
          }
        : null,
    participants: rtc.liveParticipants.map((p) => ({
      identity: p.identity,
      displayName: p.displayName,
      isLocal: p.isLocal,
      isCameraEnabled: p.isCameraEnabled,
      isMicEnabled: p.isMicEnabled,
      isHandRaised: p.isHandRaised,
      isSpeaking: p.isSpeaking,
      participantRole: p.participantRole,
      cameraStream: p.cameraStream,
    })),
  };

  const recorder = useMeetingRecorder({
    roomCode: activeRecRoomCode,
    canRecord: Boolean(rtc.room?.canModerate),
    captureMode: "local_canvas",
    getLocalMicStream: rtc.getLocalMicStream,
    getRemoteAudioStreams: rtc.getRemoteAudioStreams,
    getExtraAudioStreams: rtc.getExtraAudioStreams,
    getLocalRoomVisualSnapshot: () => recorderVisualSnapRef.current,
    onRecordingStarted: () => {
      if (activeRecRoomCode) {
        void fetch(`/api/meetings/${encodeURIComponent(activeRecRoomCode)}/events`, {
          method: "POST",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ eventType: "recording_started" }),
        }).catch(() => undefined);
      }
    },
    onRecordingStopped: (files) => {
      if (activeRecRoomCode) {
        void fetch(`/api/meetings/${encodeURIComponent(activeRecRoomCode)}/events`, {
          method: "POST",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ eventType: "recording_stopped" }),
        }).catch(() => undefined);
      }
      notify({
        type: "success",
        title: "Rekaman Siap Disimpan",
        message: `${files.length} file rekaman (Video+Audio & Audio Only) diunduh ke perangkat Anda.`,
        category: "Kelas Online Local",
      });
    },
    onError: (msg) =>
      notify({
        type: "error",
        title: "Rekam Layar Gagal",
        message: msg,
        category: "Kelas Online Local",
      }),
  });

  // Sync display name default once user hydrates
  useEffect(() => {
    if (currentUser?.fullName && !prejoinDisplayName) {
      setPrejoinDisplayName(currentUser.fullName);
    }
  }, [currentUser?.fullName, prejoinDisplayName]);

  // Enumerate local media devices
  const refreshMediaDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const camList = list
        .filter((d) => d.kind === "videoinput")
        .map((d, idx) => ({ deviceId: d.deviceId, label: d.label || `Kamera ${idx + 1}` }));
      const micList = list
        .filter((d) => d.kind === "audioinput")
        .map((d, idx) => ({ deviceId: d.deviceId, label: d.label || `Mikrofon ${idx + 1}` }));
      const spkList = list
        .filter((d) => d.kind === "audiooutput")
        .map((d, idx) => ({ deviceId: d.deviceId, label: d.label || `Speaker ${idx + 1}` }));

      setCameras(camList);
      setMics(micList);
      setSpeakers(spkList);
      setSelectedCamId((prev) => prev || camList[0]?.deviceId || "");
      setSelectedMicId((prev) => prev || micList[0]?.deviceId || "");
      setSelectedSpkId((prev) => prev || spkList[0]?.deviceId || "");
    } catch {
      // ignore pre-permission errors
    }
  }, []);

  useEffect(() => {
    void refreshMediaDevices();
    const onChange = () => void refreshMediaDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", onChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", onChange);
    };
  }, [refreshMediaDevices]);

  // Pre-Join preview media cleanup
  const stopPrejoinMedia = useCallback(() => {
    if (previewRafRef.current !== null) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    previewBgEngineRef.current?.stop();
    previewBgEngineRef.current = null;
    previewRawCamRef.current?.getTracks().forEach((t) => t.stop());
    previewRawCamRef.current = null;
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    previewAudioRef.current?.getTracks().forEach((t) => t.stop());
    previewAudioRef.current = null;
    if (previewAudioCtxRef.current && previewAudioCtxRef.current.state !== "closed") {
      previewAudioCtxRef.current.close().catch(() => undefined);
      previewAudioCtxRef.current = null;
    }
    setPreviewCamOn(false);
    setPreviewMicOn(false);
    setMicLevelPct(0);
  }, []);

  useEffect(() => {
    return () => stopPrejoinMedia();
  }, [stopPrejoinMedia]);

  const startPrejoinCamera = useCallback(
    async (camId?: string, bgOverride?: VirtualBackgroundSelection) => {
      setPreviewCamLoading(true);
      previewBgEngineRef.current?.stop();
      previewBgEngineRef.current = null;
      previewRawCamRef.current?.getTracks().forEach((t) => t.stop());
      previewRawCamRef.current = null;

      try {
        const raw = await navigator.mediaDevices.getUserMedia({
          video: camId
            ? {
                deviceId: { exact: camId },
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
        previewRawCamRef.current = raw;
        const activeBg = bgOverride || previewBg;
        let out = raw;
        if (activeBg.preset !== "none") {
          const engine = new VirtualCameraBackgroundEngine();
          previewBgEngineRef.current = engine;
          out = await engine.start(raw, activeBg);
        }
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = out;
          previewVideoRef.current.play().catch(() => undefined);
        }
        setPreviewCamOn(true);
        void refreshMediaDevices();
      } catch {
        setPreviewCamOn(false);
        notify({
          type: "warning",
          title: "Kamera Tidak Aktif",
          message: "Pastikan izin kamera diaktifkan di browser Anda.",
          category: "Kelas Online Local",
        });
      } finally {
        setPreviewCamLoading(false);
      }
    },
    [notify, previewBg, refreshMediaDevices]
  );

  const togglePrejoinCamera = async () => {
    if (previewCamLoading) return;
    if (previewCamOn) {
      previewBgEngineRef.current?.stop();
      previewBgEngineRef.current = null;
      previewRawCamRef.current?.getTracks().forEach((t) => t.stop());
      previewRawCamRef.current = null;
      if (previewVideoRef.current) previewVideoRef.current.srcObject = null;
      setPreviewCamOn(false);
    } else {
      await startPrejoinCamera(selectedCamId || undefined);
    }
  };

  const handleChangePrejoinBackground = async (next: VirtualBackgroundSelection) => {
    setPreviewBg(next);
    if (!previewCamOn || !previewRawCamRef.current) return;

    setPreviewBgLoading(true);
    try {
      if (next.preset === "none") {
        previewBgEngineRef.current?.stop();
        previewBgEngineRef.current = null;
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = previewRawCamRef.current;
        }
        return;
      }

      if (!previewBgEngineRef.current) {
        const engine = new VirtualCameraBackgroundEngine();
        previewBgEngineRef.current = engine;
        const out = await engine.start(previewRawCamRef.current, next);
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = out;
          previewVideoRef.current.play().catch(() => undefined);
        }
      } else {
        previewBgEngineRef.current.updateSelection(next);
      }
    } finally {
      setPreviewBgLoading(false);
    }
  };

  const togglePrejoinMic = async () => {
    if (previewMicLoading) return;
    setPreviewMicLoading(true);
    try {
      if (previewMicOn) {
        if (previewRafRef.current !== null) {
          cancelAnimationFrame(previewRafRef.current);
          previewRafRef.current = null;
        }
        previewAudioRef.current?.getTracks().forEach((t) => t.stop());
        previewAudioRef.current = null;
        if (previewAudioCtxRef.current && previewAudioCtxRef.current.state !== "closed") {
          previewAudioCtxRef.current.close().catch(() => undefined);
          previewAudioCtxRef.current = null;
        }
        setPreviewMicOn(false);
        setMicLevelPct(0);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: selectedMicId
            ? { deviceId: { exact: selectedMicId }, echoCancellation: true, noiseSuppression: true }
            : { echoCancellation: true, noiseSuppression: true },
        });
        previewAudioRef.current = stream;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        previewAudioCtxRef.current = ctx;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const loop = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          setMicLevelPct(Math.min(100, Math.round((sum / data.length / 110) * 100)));
          previewRafRef.current = requestAnimationFrame(loop);
        };
        loop();
        setPreviewMicOn(true);
        void refreshMediaDevices();
      } catch {
        setPreviewMicOn(false);
        notify({
          type: "warning",
          title: "Mikrofon Tidak Aktif",
          message: "Pastikan izin mikrofon diberikan untuk uji suara.",
          category: "Kelas Online Local",
        });
      }
    } finally {
      setPreviewMicLoading(false);
    }
  };

  // Load Hub room list & invitable users
  const fetchHubData = useCallback(async () => {
    setLoadingHub(true);
    setHubError(null);
    try {
      const res = await fetch("/api/meetings?engine=local", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setHubError(data.error || "Gagal memuat daftar Kelas Online Local.");
        return;
      }
      const allRooms = (data.rooms || []) as VirtualRoomDTO[];
      setRooms(allRooms);
      setCanCreate(Boolean(data.canCreate));
      if (Array.isArray(data.invitableUsers)) {
        setInvitableUsers(data.invitableUsers);
      }
    } catch {
      setHubError("Terjadi kesalahan jaringan saat memuat Kelas Online Local.");
    } finally {
      setLoadingHub(false);
    }
  }, []);

  useEffect(() => {
    if (standaloneLive || initialCode) return;
    void fetchHubData();
  }, [fetchHubData, initialCode, standaloneLive]);

  // Open Pre-Join stage for a room code
  const openPrejoinByCode = useCallback(async (rawCode: string) => {
    const clean = extractRoomCodeFromInput(rawCode);
    if (!clean) return;
    setMode("prejoin");
    setPrejoinLoading(true);
    setPrejoinError(null);
    setPrejoinJoinError(null);
    setPrejoinPasscode("");
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(clean)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPrejoinRoom(null);
        setPrejoinError(data.error || "Ruang Kelas Online Local tidak ditemukan.");
        return;
      }
      const fetchedRoom = data.room as VirtualRoomDTO;
      if (fetchedRoom.roomEngine !== "local" && !fetchedRoom.roomCode.startsWith("LCL-")) {
        setPrejoinRoom(null);
        setPrejoinError(
          `Kode ${fetchedRoom.roomCode} merupakan ruangan Kelas Online utama, bukan Kelas Online Local.`
        );
        return;
      }
      setPrejoinRoom(fetchedRoom);
    } catch {
      setPrejoinError("Kesalahan jaringan saat memeriksa ruang Kelas Online.");
    } finally {
      setPrejoinLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== "prejoin" || !prejoinRoom || prejoinRoom.roomStatus === "ended" || prejoinRoom.canModerate) {
      return;
    }
    if (prejoinRoom.hasActiveHost && !prejoinRoom.isLocked) return;
    const id = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(prejoinRoom.roomCode)}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (res.ok && data.ok && data.room) {
          setPrejoinRoom(data.room as VirtualRoomDTO);
        }
      } catch {
        // ignore transient poll error
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [mode, prejoinRoom]);

  // Support direct route `/kelas-online-local/[code]` and deep link `/kelas-online-local?code=LCL-...`
  const codeQueryParam = searchParams?.get("code");
  const lastHandledCodeParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (standaloneLive) return;
    const rawTarget = initialCode || codeQueryParam;
    if (!rawTarget) {
      lastHandledCodeParamRef.current = null;
      return;
    }
    const norm = extractRoomCodeFromInput(rawTarget);
    if (norm && lastHandledCodeParamRef.current !== norm) {
      lastHandledCodeParamRef.current = norm;
      void openPrejoinByCode(norm);
    }
  }, [codeQueryParam, initialCode, openPrejoinByCode, standaloneLive]);

  // Auto-join immediately when loaded inside dedicated live tab `/kelas-online-local/[code]/live`
  const rtcJoinRoomRef = useRef(rtc.joinRoom);
  rtcJoinRoomRef.current = rtc.joinRoom;
  const standaloneJoinedCodeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!standaloneLive || !initialCode) return;
    const norm = extractRoomCodeFromInput(initialCode);
    if (!norm || standaloneJoinedCodeRef.current === norm) return;
    standaloneJoinedCodeRef.current = norm;
    const prefs = loadLocalPrejoinPrefs(norm);
    if (prefs) {
      setPrejoinDisplayName(prefs.displayName);
      setPreviewCamOn(prefs.cameraEnabled);
      setPreviewMicOn(prefs.microphoneEnabled);
      if (prefs.cameraDeviceId) setSelectedCamId(prefs.cameraDeviceId);
      if (prefs.microphoneDeviceId) setSelectedMicId(prefs.microphoneDeviceId);
      if (prefs.speakerDeviceId) setSelectedSpkId(prefs.speakerDeviceId);
      setPreviewBg(prefs.bg);
    }
    setMode("live");
    void (async () => {
      const res = await rtcJoinRoomRef.current({
        roomCode: norm,
        displayName: prefs?.displayName || currentUser?.fullName,
        passcode: prefs?.passcode,
        initialCameraEnabled: Boolean(prefs?.cameraEnabled),
        initialMicEnabled: Boolean(prefs?.microphoneEnabled),
        cameraDeviceId: prefs?.cameraDeviceId || "",
        micDeviceId: prefs?.microphoneDeviceId || "",
        speakerDeviceId: prefs?.speakerDeviceId || "",
        initialBackground: prefs?.bg || { preset: "none" },
      });
      if (!res?.ok && res?.code === "PASSCODE_REQUIRED") {
        router.replace(buildLocalPrejoinTabUrl(norm));
      }
    })();
  }, [currentUser?.fullName, initialCode, router, standaloneLive]);

  // Filter local-engine rooms cleanly (or show legacy LCL rooms)
  const localRooms = useMemo(() => {
    const q = hubSearch.trim().toLowerCase();
    return rooms
      .filter((r) => r.roomEngine === "local" || r.roomCode.startsWith("LCL-"))
      .filter((r) => {
        if (hubStatusFilter !== "all" && r.roomStatus !== hubStatusFilter) return false;
        if (!q) return true;
        return (
          r.roomName.toLowerCase().includes(q) ||
          r.roomCode.toLowerCase().includes(q) ||
          r.hostName.toLowerCase().includes(q) ||
          r.roomDescription.toLowerCase().includes(q)
        );
      });
  }, [hubSearch, hubStatusFilter, rooms]);

  const localStats = useMemo(() => {
    const onlyLocal = rooms.filter((r) => r.roomEngine === "local" || r.roomCode.startsWith("LCL-"));
    return {
      total: onlyLocal.length,
      active: onlyLocal.filter((r) => r.roomStatus === "active").length,
      scheduled: onlyLocal.filter((r) => r.roomStatus === "scheduled").length,
      ended: onlyLocal.filter((r) => r.roomStatus === "ended").length,
    };
  }, [rooms]);

  const [formInviteDept, setFormInviteDept] = useState<string>("ALL");
  const [formInviteLevel, setFormInviteLevel] = useState<string>("ALL");

  const invitableDepartments = useMemo(() => {
    const set = new Set<string>();
    for (const u of invitableUsers) {
      if (u.department) set.add(u.department);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [invitableUsers]);

  const invitableJobLevels = useMemo(() => {
    const set = new Set<string>();
    for (const u of invitableUsers) {
      if (u.jobLevelName) set.add(u.jobLevelName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [invitableUsers]);

  const filteredInvitable = useMemo(() => {
    const q = formInviteSearch.trim().toLowerCase();
    const list = invitableUsers.filter((u) => {
      if (formInviteDept !== "ALL" && (u.department || "") !== formInviteDept) {
        return false;
      }
      if (formInviteLevel !== "ALL" && (u.jobLevelName || "") !== formInviteLevel) {
        return false;
      }
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        (u.department || "").toLowerCase().includes(q) ||
        (u.jobLevelName || "").toLowerCase().includes(q)
      );
    });
    return list.slice(0, 80);
  }, [formInviteDept, formInviteLevel, formInviteSearch, invitableUsers]);

  const handleCreateLocalRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingRoom) return;
    setCreateError(null);

    if (formTitle.trim().length < 3) {
      setCreateError("Judul Kelas Online Local minimal 3 karakter.");
      return;
    }
    if (formVisibility === "private" && formAllowedUserIds.length === 0) {
      setCreateError("Untuk kelas Privat, pilih minimal 1 peserta yang diundang.");
      return;
    }
    if (formPasscode.trim() && (formPasscode.trim().length < 4 || formPasscode.trim().length > 32)) {
      setCreateError("Password opsional harus 4–32 karakter.");
      return;
    }

    setCreatingRoom(true);
    try {
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          roomName: formTitle.trim(),
          roomDescription: formDesc.trim(),
          roomVisibility: formVisibility,
          roomEngine: "local",
          passcode: formPasscode.trim() || undefined,
          allowedUserIds: formVisibility === "private" ? formAllowedUserIds : undefined,
          maxParticipants: formMaxParticipants,
          waitingRoomEnabled: formWaitingRoom,
          allowParticipantScreenShare: formAllowScreenShare,
          allowParticipantChat: formAllowChat,
          startImmediately: formStartNow,
          scheduledFor: !formStartNow && formScheduledFor ? new Date(formScheduledFor).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setCreateError(data.error || "Gagal membuat Kelas Online Local.");
        return;
      }

      const created = data.room as VirtualRoomDTO;
      setCreateModalOpen(false);
      setFormTitle("");
      setFormDesc("");
      setFormAllowedUserIds([]);
      setFormPasscode("");
      await fetchHubData();

      notify({
        type: "success",
        title: "Kelas Local Dibuat",
        message: `Kode ruangan ${created.roomCode} siap digunakan.`,
        category: "Kelas Online Local",
      });

      router.push(`/kelas-online-local/${encodeURIComponent(created.roomCode)}`);
    } catch {
      setCreateError("Kesalahan jaringan saat membuat Kelas Online Local.");
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleDeleteLocalRoom = async (room: VirtualRoomDTO) => {
    const ok = await confirm({
      title: `Hapus Kelas ${room.roomCode}?`,
      message: `Kelas "${room.roomName}" beserta data sesi & riwayat chat akan dihapus permanen.`,
      confirmLabel: "Ya, Hapus Permanen",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;

    setDeletingCode(room.roomCode);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(room.roomCode)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: withCsrfHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        notify({
          type: "success",
          title: "Ruangan Dihapus",
          message: `Kelas ${room.roomCode} telah dihapus.`,
          category: "Kelas Online Local",
        });
        await fetchHubData();
      } else {
        notify({
          type: "error",
          title: "Gagal Hapus",
          message: data.error || "Tidak dapat menghapus ruangan.",
          category: "Kelas Online Local",
        });
      }
    } finally {
      setDeletingCode(null);
    }
  };

  const handleStartJoinLive = async () => {
    if (!prejoinRoom || joiningNow) return;
    if (prejoinRoom.hasPassword && !prejoinRoom.canModerate && !prejoinPasscode.trim()) {
      setPrejoinJoinError("Masukkan password kelas terlebih dahulu.");
      return;
    }

    const wantCam = previewCamOn;
    const wantMic = previewMicOn;
    const camId = selectedCamId;
    const micId = selectedMicId;
    const spkId = selectedSpkId;
    const bgToApply = previewBg;

    saveLocalPrejoinPrefs(prejoinRoom.roomCode, {
      displayName: prejoinDisplayName.trim() || currentUser?.fullName || "Peserta",
      cameraEnabled: wantCam,
      microphoneEnabled: wantMic,
      cameraDeviceId: camId,
      microphoneDeviceId: micId,
      speakerDeviceId: spkId,
      bg: bgToApply,
      passcode: prejoinPasscode.trim() || undefined,
    });

    const liveUrl = buildLocalLiveTabUrl(prejoinRoom.roomCode);

    // If Pre-Join was opened inside the main LMS tab, open Live Conference in a new browser tab
    if (!isDedicatedMeetingTab) {
      const opened = window.open(liveUrl, "_blank", "noopener,noreferrer");
      if (opened) {
        return;
      }
    }

    stopPrejoinMedia();
    router.push(liveUrl);
  };

  // Live call duration timer
  useEffect(() => {
    if (mode !== "live" || rtc.phase !== "connected") return;
    const baseMs = rtc.room?.startedAt ? Date.parse(rtc.room.startedAt) : Date.now();
    const tick = () => setLiveElapsedSec(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [mode, rtc.phase, rtc.room?.startedAt]);

  // Measure live stage area dynamically so 16:9 (1920x1080 proportion) frames never overflow or crop
  useEffect(() => {
    if (mode !== "live") return;
    const el = stageContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageBounds({
          w: Math.max(240, Math.floor(rect.width - 8)),
          h: Math.max(160, Math.floor(rect.height - 8)),
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, sidebarOpen, rtc.phase, rtc.room?.roomCode]);

  // Track unread chat count & auto-scroll in live chat sidebar
  useEffect(() => {
    const newCount = rtc.messages.length;
    if (newCount > prevMsgCountRef.current) {
      if (!sidebarOpen || sidebarTab !== "chat") {
        setUnreadChatCount((c) => c + (newCount - prevMsgCountRef.current));
      }
      const el = chatContainerRef.current;
      if (el) {
        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
        if (nearBottom) {
          requestAnimationFrame(() => {
            el.scrollTop = el.scrollHeight;
          });
        } else {
          setShowScrollBottom(true);
        }
      }
    }
    prevMsgCountRef.current = newCount;
  }, [rtc.messages.length, sidebarOpen, sidebarTab]);

  const handleOpenLiveTab = (tab: LiveSidebarTab) => {
    if (sidebarOpen && sidebarTab === tab) {
      setSidebarOpen(false);
      return;
    }
    setSidebarTab(tab);
    setSidebarOpen(true);
    if (tab === "chat") setUnreadChatCount(0);
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const text = chatInput;
    setChatInput("");
    setEmojiStripOpen(false);
    const ok = await rtc.sendMessage(text);
    if (!ok) setChatInput(text);
  };

  const isSessionHostActor = Boolean(
    rtc.room &&
      (rtc.room.hostUserId === currentUser?.id ||
        currentUser?.role === "trainer" ||
        currentUser?.role === "admin" ||
        currentUser?.role === "kepala_admin")
  );

  const navigateAfterLeave = () => {
    if (standaloneLive) {
      const code = rtc.room?.roomCode || initialCode || "";
      router.replace(
        code
          ? `/kelas-online-local/${encodeURIComponent(code)}?tab=meeting`
          : "/kelas-online-local"
      );
      return;
    }
    setMode("hub");
    void fetchHubData();
  };

  const handleLeaveLive = async () => {
    if (isSessionHostActor) {
      setLeaveDialogOpen(true);
      return;
    }
    const ok = await confirm({
      title: "Keluar dari Kelas Online Local?",
      message: "Waktu keluar dan durasi kehadiran Anda akan tercatat otomatis di data absensi.",
      confirmLabel: "Ya, Keluar",
      cancelLabel: "Tetap di Sini",
      variant: "warning",
    });
    if (!ok) return;
    await rtc.leaveRoom();
    navigateAfterLeave();
  };

  const handleLeaveAndLockForHost = async () => {
    setLeaveDialogOpen(false);
    await rtc.leaveRoom({ lockOnLeave: true });
    navigateAfterLeave();
  };

  const handleEndLiveForEveryone = async () => {
    if (leaveDialogOpen) {
      setLeaveDialogOpen(false);
      await rtc.endRoomForEveryone();
      void fetchHubData();
      return;
    }
    const ok = await confirm({
      title: "Akhiri & Kunci Kelas Untuk Semua Peserta?",
      message:
        "Seluruh peserta akan dikeluarkan, sesi otomatis terkunci sehingga Trainee tidak dapat masuk ulang sendirian, dan absensi ditutup final.",
      confirmLabel: "Ya, Akhiri & Kunci Semua",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;
    await rtc.endRoomForEveryone();
    void fetchHubData();
  };

  // Filtered participants & stage layout calculations for live view
  const filteredLiveParticipants = useMemo(() => {
    const q = participantSearch.trim().toLowerCase();
    const list = q
      ? rtc.liveParticipants.filter(
          (p) =>
            p.displayName.toLowerCase().includes(q) ||
            p.username.toLowerCase().includes(q)
        )
      : rtc.liveParticipants;

    return [...list].sort((a, b) => {
      const roleOrder = { host: 0, moderator: 1, participant: 2 };
      const ra = roleOrder[a.participantRole];
      const rb = roleOrder[b.participantRole];
      if (ra !== rb) return ra - rb;
      if (a.isHandRaised !== b.isHandRaised) return a.isHandRaised ? -1 : 1;
      if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [participantSearch, rtc.liveParticipants]);

  const raisedHandQueue = useMemo(() => {
    return rtc.liveParticipants
      .filter((p) => p.isHandRaised)
      .sort((a, b) => (a.handRaisedAt || "").localeCompare(b.handRaisedAt || ""));
  }, [rtc.liveParticipants]);

  const activeScreenSharer = useMemo(
    () => rtc.liveParticipants.find((p) => p.isScreenSharing && p.screenStream) || null,
    [rtc.liveParticipants]
  );

  const pinnedParticipant = useMemo(
    () =>
      pinnedIdentity
        ? rtc.liveParticipants.find((p) => p.identity === pinnedIdentity) || null
        : null,
    [pinnedIdentity, rtc.liveParticipants]
  );

  // ==================== LIVE IMMERSIVE VIEW ====================
  if (mode === "live") {
    if (rtc.phase === "joining") {
      return (
        <ContentLoading
          fullScreen
          tone="dark"
          size="lg"
          title="Menghubungkan Kelas Online Local..."
          subtitle="Menyiapkan koneksi WebRTC P2P dan mencatat absensi masuk Anda."
          statusText="Menginisialisasi ruang konferensi lokal..."
        />
      );
    }

    if (rtc.phase === "waiting") {
      return (
        <div className="fixed inset-0 z-50 bg-[#071314] text-white flex flex-col items-center justify-center p-6 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-teal-500/15 border border-teal-400/35 text-teal-300 flex items-center justify-center">
            <Clock className="w-8 h-8 animate-pulse" />
          </div>
          <div className="space-y-1 max-w-md">
            <h2 className="text-xl font-bold">Menunggu Persetujuan Host (Waiting Room)</h2>
            <p className="text-sm text-teal-200/75 leading-relaxed">
              {rtc.phaseMessage || "Anda akan otomatis masuk ke kelas setelah Host mengizinkan."}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await rtc.leaveRoom();
              if (standaloneLive) {
                const code = rtc.room?.roomCode || initialCode || "";
                router.replace(
                  code
                    ? `/kelas-online-local/${encodeURIComponent(code)}?tab=meeting`
                    : "/kelas-online-local"
                );
                return;
              }
              setMode("hub");
            }}
            className="px-4 py-2.5 rounded-xl bg-[#102b2d] hover:bg-[#173d40] border border-[#225256] text-xs font-semibold"
          >
            Batalkan & Kembali
          </button>
        </div>
      );
    }

    if (rtc.phase === "kicked" || rtc.phase === "ended" || rtc.phase === "rejected" || rtc.phase === "error") {
      const activeCode = rtc.room?.roomCode || prejoinRoom?.roomCode || "";
      return (
        <div className="fixed inset-0 z-50 bg-[#071314]/95 text-white overflow-y-auto p-4 sm:p-8 flex items-center justify-center">
          <div className="w-full max-w-2xl bg-[#0a1d1e] border border-[#193d40] rounded-2xl p-6 space-y-5 shadow-2xl my-auto">
            <div className="flex items-start gap-3">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                  rtc.phase === "ended"
                    ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/35"
                    : "bg-rose-500/15 text-rose-400 border border-rose-500/35"
                }`}
              >
                {rtc.phase === "ended" ? (
                  <CheckCircle2 className="w-6 h-6" />
                ) : (
                  <ShieldAlert className="w-6 h-6" />
                )}
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold">
                  {rtc.phase === "ended"
                    ? "Sesi Kelas Online Local Telah Selesai"
                    : rtc.phase === "kicked"
                      ? "Anda Dikeluarkan dari Kelas"
                      : rtc.phase === "rejected"
                        ? "Permintaan Masuk Ditolak"
                        : "Tidak Dapat Terhubung"}
                </h2>
                <p className="text-xs text-teal-200/75 leading-relaxed">{rtc.phaseMessage}</p>
              </div>
            </div>

            {activeCode && (rtc.phase === "ended" || rtc.phase === "kicked") && (
              <LocalAttendanceDrawer roomCode={activeCode} compact dark />
            )}

            {rtc.room?.canModerate && recorder.savedRecordings.length > 0 && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/50 p-3.5 space-y-2 text-xs">
                <p className="font-bold text-emerald-300">
                  Hasil Rekaman Sesi Ini (Video+Audio & Audio Only):
                </p>
                <div className="flex flex-wrap gap-2">
                  {recorder.savedRecordings.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => triggerRecordingDownload(rec)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{rec.label}</span>
                      <span className="text-[10px] opacity-85">({formatRecordedFileSize(rec.sizeBytes)})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#183b3e]">
              {activeCode && (
                <Link
                  href={`/kelas-online-local/${encodeURIComponent(activeCode)}/attendance`}
                  className="px-4 py-2.5 rounded-xl bg-[#102c2e] hover:bg-[#173f42] border border-[#225357] text-xs font-semibold text-white"
                >
                  Buka Halaman Data Absensi
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  if (standaloneLive) {
                    router.push("/kelas-online-local");
                    return;
                  }
                  setMode("hub");
                  void fetchHubData();
                }}
                className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white"
              >
                Kembali ke Kelas Online Local
              </button>
            </div>
          </div>
        </div>
      );
    }

    const activeRoom = rtc.room;
    if (!activeRoom) {
      return (
        <ContentLoading
          fullScreen
          tone="dark"
          size="lg"
          title="Menyiapkan Ruang Kelas Online Local..."
          subtitle="Memuat konfigurasi WebRTC dan data kehadiran peserta."
          statusText="Memuat ruang..."
          footer={
            <button
              type="button"
              onClick={() => {
                if (standaloneLive && initialCode) {
                  router.replace(buildLocalPrejoinTabUrl(initialCode));
                  return;
                }
                setMode("hub");
              }}
              className="px-4 py-2 rounded-xl bg-[#102b2d] hover:bg-[#173d40] border border-[#225256] text-xs font-semibold text-teal-100"
            >
              Kembali ke Pre-Join
            </button>
          }
        />
      );
    }

    const isHost =
      activeRoom.hostUserId === currentUser?.id ||
      currentUser?.role === "trainer" ||
      currentUser?.role === "kepala_admin" ||
      currentUser?.role === "admin";
    const meLive = rtc.liveParticipants.find((p) => p.isLocal);
    const canShare = Boolean(activeRoom.canModerate || meLive?.canShareScreen);
    const canChat = Boolean(activeRoom.allowParticipantChat || activeRoom.canModerate);

    const participantCount = rtc.liveParticipants.length;
    const gridLayout = compute16x9GridLayout(stageBounds.w, stageBounds.h, participantCount, 12);

    return (
      <div className="fixed inset-0 z-50 bg-[#071314] [background-image:radial-gradient(circle_at_top,rgba(20,184,166,0.12),transparent_55%)] text-white flex flex-col overflow-hidden">
        {/* Live Header */}
        <header className="shrink-0 min-h-14 px-3 sm:px-5 py-2 bg-[#0a1a1b]/95 border-b border-[#173a3d] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/95 border border-teal-400/50 p-1 flex items-center justify-center shrink-0 shadow-sm">
              <img src="/logo.png" alt="MEGAVISION" className="w-full h-full object-contain" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xs sm:text-sm font-bold truncate max-w-[44vw] sm:max-w-none">{activeRoom.roomName}</h1>
                <span className="px-2 py-0.5 rounded-full bg-teal-500/15 border border-teal-400/40 text-teal-300 text-[10px] font-semibold shrink-0 inline-flex items-center gap-1">
                  <Radio className="w-2.5 h-2.5 animate-pulse" /> Studio Lokal WebRTC
                </span>
                {activeRoom.isLocked && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0">
                    <Lock className="w-2.5 h-2.5" /> Terkunci
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-teal-200/70">
                <span className="font-mono text-teal-100">{activeRoom.roomCode}</span>
                <span>•</span>
                <span className="tabular-nums inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {formatElapsedTimer(liveElapsedSec)}
                </span>
                <span>•</span>
                <span className="tabular-nums">{participantCount} di kelas</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeRoom.canModerate && rtc.waitingParticipants.length > 0 && (
              <button
                type="button"
                onClick={() => handleOpenLiveTab("participants")}
                className="px-2.5 py-1.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 animate-pulse"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Menunggu ({rtc.waitingParticipants.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(buildLocalInviteUrl(activeRoom.roomCode));
                  notify({
                    type: "success",
                    title: "Tautan Disalin",
                    message: `Link Kelas Local ${activeRoom.roomCode} disalin.`,
                    category: "Kelas Online Local",
                  });
                } catch {
                  // ignore
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-[#0e2628] hover:bg-[#14373a] border border-[#1d4b4f] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5 text-teal-400" />
              <span className="hidden sm:inline">Salin Link</span>
            </button>
          </div>
        </header>

        {/* Active Raised Hands quick moderation strip */}
        {raisedHandQueue.length > 0 && (
          <div className="shrink-0 bg-amber-500/15 border-b border-amber-400/30 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                <Hand className="w-3.5 h-3.5" /> Angkat Tangan ({raisedHandQueue.length}):
              </span>
              {raisedHandQueue.map((hp) => (
                <span
                  key={hp.identity}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0b1f21] border border-amber-400/40 text-amber-100 text-[11px] font-medium"
                >
                  <span>{hp.displayName}</span>
                  {(activeRoom.canModerate || hp.isLocal) && (
                    <button
                      type="button"
                      onClick={() => void rtc.moderateParticipant(hp.identity, "lower_hand")}
                      className="text-amber-300 hover:text-white font-bold underline ml-0.5"
                      title="Turunkan Tangan"
                    >
                      Turunkan
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}

        {activeRoom.canModerate && recorder.savedRecordings.length > 0 && (
          <div className="shrink-0 bg-emerald-950/85 border-b border-emerald-600/40 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-emerald-200">
              Hasil Rekaman Sesi ({recorder.savedRecordings.length} file siap disimpan ke perangkat):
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
                className="px-2 py-1 rounded-lg bg-[#102c2e] hover:bg-[#173f42] text-teal-200 text-[11px]"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {/* Main Video Stage + Side Panel */}
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <main
            ref={stageContainerRef}
            className="flex-1 min-w-0 min-h-0 p-2.5 sm:p-4 flex flex-col items-center justify-center overflow-hidden relative"
          >
            {/* Floating Emoji Reactions Banner */}
            {rtc.reactions.length > 0 && (
              <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 z-30 flex flex-wrap justify-center gap-2 max-w-[90%]">
                {rtc.reactions.slice(-6).map((r) => (
                  <div
                    key={r.id}
                    className="px-3 py-1.5 rounded-full bg-[#0a1d1f]/95 border border-[#1d4b4f] shadow-2xl flex items-center gap-1.5 text-xs animate-bounce"
                  >
                    <span className="text-base">{r.emoji}</span>
                    <span className="font-semibold text-white">{r.senderName}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Layout 1: Active Screen Share Presentation */}
            {activeScreenSharer && activeScreenSharer.screenStream ? (
              <div className="w-full h-full min-h-0 flex flex-col lg:flex-row gap-3">
                <div className="flex-1 min-w-0 min-h-0 flex items-center justify-center">
                  <div className="w-full h-full max-h-full aspect-video mx-auto flex items-center justify-center">
                    <LocalScreenShareStage
                      presenterName={activeScreenSharer.displayName}
                      isLocalPresenter={activeScreenSharer.isLocal}
                      stream={activeScreenSharer.screenStream}
                      speakerDeviceId={rtc.selectedSpeakerId}
                    />
                  </div>
                </div>
                <div className="h-28 lg:h-full lg:w-64 xl:w-72 shrink-0 flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto pr-1">
                  {rtc.liveParticipants.map((p) => (
                    <div key={p.identity} className="w-48 lg:w-full aspect-video shrink-0">
                      <LocalParticipantTile
                        participant={p}
                        isPinned={pinnedIdentity === p.identity}
                        compact
                        speakerDeviceId={rtc.selectedSpeakerId}
                        reactions={rtc.reactions}
                        onTogglePin={(id) =>
                          setPinnedIdentity((prev) => (prev === id ? null : id))
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (pinnedParticipant || (layoutMode === "spotlight" && rtc.liveParticipants.length > 1)) ? (
              /* Layout 2: Spotlight / Pinned Stage (16:9 1920x1080 ratio maintained) */
              (() => {
                const mainTarget =
                  pinnedParticipant ||
                  rtc.liveParticipants.find((p) => p.isSpeaking && !p.isLocal) ||
                  rtc.liveParticipants[0];
                const others = rtc.liveParticipants.filter(
                  (p) => p.identity !== mainTarget.identity
                );
                return (
                  <div className="w-full h-full min-h-0 flex flex-col lg:flex-row gap-3">
                    <div className="flex-1 min-w-0 min-h-0 flex items-center justify-center">
                      <div className="w-full max-h-full aspect-video">
                        <LocalParticipantTile
                          participant={mainTarget}
                          isPinned={pinnedIdentity === mainTarget.identity}
                          speakerDeviceId={rtc.selectedSpeakerId}
                          reactions={rtc.reactions}
                          onTogglePin={(id) =>
                            setPinnedIdentity((prev) => (prev === id ? null : id))
                          }
                        />
                      </div>
                    </div>
                    {others.length > 0 && (
                      <div className="h-28 lg:h-full lg:w-64 shrink-0 flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto">
                        {others.map((p) => (
                          <div key={p.identity} className="w-48 lg:w-full aspect-video shrink-0">
                            <LocalParticipantTile
                              participant={p}
                              isPinned={pinnedIdentity === p.identity}
                              compact
                              speakerDeviceId={rtc.selectedSpeakerId}
                              reactions={rtc.reactions}
                              onTogglePin={(id) =>
                                setPinnedIdentity((prev) => (prev === id ? null : id))
                              }
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              /* Layout 3: Dynamic 16:9 (1920x1080 proportion) Multi-participant Stage */
              <div className="w-full h-full min-h-0 flex flex-wrap items-center justify-center content-center gap-3">
                {rtc.liveParticipants.map((p) => (
                  <div
                    key={p.identity}
                    style={{
                      width: `${gridLayout.tileW}px`,
                      height: `${gridLayout.tileH}px`,
                      maxWidth: "100%",
                      maxHeight: "100%",
                    }}
                    className="shrink-0"
                  >
                    <LocalParticipantTile
                      participant={p}
                      isPinned={pinnedIdentity === p.identity}
                      compact={gridLayout.tileW < 260}
                      speakerDeviceId={rtc.selectedSpeakerId}
                      reactions={rtc.reactions}
                      onTogglePin={(id) =>
                        setPinnedIdentity((prev) => (prev === id ? null : id))
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </main>

          {/* Right Collapsible Sidebar: Peserta / Chat / Absensi & Log */}
          {sidebarOpen && (
            <aside className="fixed inset-x-0 bottom-[72px] top-14 z-40 lg:static lg:inset-auto lg:w-80 xl:w-96 shrink-0 bg-[#0b1e1f] border-t lg:border-t-0 lg:border-l border-[#173a3d] flex flex-col">
              <div className="shrink-0 px-3 py-2.5 border-b border-[#173a3d] flex items-center justify-between gap-2 bg-[#071415]/80">
                <div className="grid grid-cols-3 gap-1 flex-1 bg-[#071314] p-1 rounded-xl border border-[#173a3d]">
                  <button
                    type="button"
                    onClick={() => handleOpenLiveTab("participants")}
                    className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition ${
                      sidebarTab === "participants"
                        ? "bg-teal-600 text-white"
                        : "text-teal-200/70 hover:text-white"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Peserta ({participantCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenLiveTab("chat")}
                    className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition relative ${
                      sidebarTab === "chat"
                        ? "bg-teal-600 text-white"
                        : "text-teal-200/70 hover:text-white"
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Chat</span>
                    {unreadChatCount > 0 && (
                      <span className="px-1.5 rounded-full bg-rose-500 text-white text-[9px] font-bold">
                        {unreadChatCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenLiveTab("attendance")}
                    className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition ${
                      sidebarTab === "attendance"
                        ? "bg-teal-600 text-white"
                        : "text-teal-200/70 hover:text-white"
                    }`}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Absen</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="p-2 rounded-xl text-teal-200/70 hover:text-white hover:bg-[#133336]"
                  title="Tutup Panel"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tab 1: Participants & Host/Moderator Moderation */}
              {sidebarTab === "participants" && (
                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-teal-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={participantSearch}
                      onChange={(e) => setParticipantSearch(e.target.value)}
                      placeholder="Cari peserta..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#071314] border border-[#193c3e] text-xs text-white placeholder:text-teal-200/45 focus:outline-none focus:border-teal-400"
                    />
                  </div>

                  {/* Waiting Room Queue (Host / Mod) */}
                  {activeRoom.canModerate && rtc.waitingParticipants.length > 0 && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                      <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Waiting Room ({rtc.waitingParticipants.length})</span>
                      </div>
                      {rtc.waitingParticipants.map((wp) => (
                        <div
                          key={wp.userId}
                          className="rounded-lg bg-[#071314]/80 border border-[#193c3e] p-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">{wp.displayName}</p>
                            <p className="text-[10px] text-teal-200/60 truncate">@{wp.username}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void rtc.moderateParticipant(wp.userId, "admit")}
                              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" /> Terima
                            </button>
                            <button
                              type="button"
                              onClick={() => void rtc.moderateParticipant(wp.userId, "reject")}
                              className="p-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Raised Hand Queue */}
                  {raisedHandQueue.length > 0 && (
                    <div className="rounded-xl border border-teal-400/35 bg-teal-500/10 p-3 space-y-1.5">
                      <div className="text-xs font-bold text-teal-300 flex items-center gap-1.5">
                        <Hand className="w-3.5 h-3.5 text-amber-400" />
                        <span>Antrean Angkat Tangan ({raisedHandQueue.length})</span>
                      </div>
                      {raisedHandQueue.map((hp, i) => (
                        <div
                          key={hp.identity}
                          className="flex items-center justify-between gap-2 bg-[#071314]/80 border border-[#193c3e] rounded-lg px-2.5 py-1.5 text-xs"
                        >
                          <span className="truncate font-medium">
                            #{i + 1} {hp.displayName}
                          </span>
                          {(activeRoom.canModerate || hp.isLocal) && (
                            <button
                              type="button"
                              onClick={() =>
                                void rtc.moderateParticipant(hp.identity, "lower_hand")
                              }
                              className="px-2 py-0.5 rounded bg-[#102d30] hover:bg-[#163f43] text-[10px] font-semibold text-teal-100 shrink-0"
                            >
                              Turunkan
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Roster with Host/Moderator actions */}
                  <div className="space-y-2">
                    {filteredLiveParticipants.map((p) => {
                      const canManageTarget =
                        activeRoom.canModerate &&
                        !p.isLocal &&
                        (p.participantRole !== "host" || isHost);
                      return (
                        <div
                          key={p.identity}
                          className="rounded-xl bg-[#071314]/80 border border-[#193c3e] p-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-full bg-gradient-to-br ${getAvatarGradient(
                                  p.identity
                                )} text-white text-xs font-bold flex items-center justify-center shrink-0`}
                              >
                                {getInitials(p.displayName)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1 text-xs font-semibold truncate">
                                  <span className="truncate">
                                    {p.displayName}
                                    {p.isLocal ? " (Anda)" : ""}
                                  </span>
                                  {p.participantRole === "host" && (
                                    <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                                  )}
                                  {p.participantRole === "moderator" && (
                                    <Shield className="w-3 h-3 text-teal-400 shrink-0" />
                                  )}
                                </div>
                                <p className="text-[10px] text-teal-200/60">
                                  {p.participantRole === "host"
                                    ? "Host"
                                    : p.participantRole === "moderator"
                                      ? "Moderator"
                                      : "Peserta"}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {p.isHandRaised && <Hand className="w-3.5 h-3.5 text-amber-400" />}
                              {p.isMicEnabled ? (
                                <Mic className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <MicOff className="w-3.5 h-3.5 text-rose-400" />
                              )}
                              {p.isCameraEnabled ? (
                                <Camera className="w-3.5 h-3.5 text-teal-400" />
                              ) : (
                                <CameraOff className="w-3.5 h-3.5 text-teal-200/40" />
                              )}
                            </div>
                          </div>

                          {canManageTarget && (
                            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#173a3d]">
                              {p.isMicEnabled && (
                                <button
                                  type="button"
                                  onClick={() => void rtc.moderateParticipant(p.identity, "mute")}
                                  className="px-2 py-1 rounded-lg bg-[#102c2e] hover:bg-amber-600 text-[10px] font-semibold inline-flex items-center gap-1 transition"
                                >
                                  <VolumeX className="w-3 h-3" /> Bisukan
                                </button>
                              )}
                              {p.isHandRaised && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void rtc.moderateParticipant(p.identity, "lower_hand")
                                  }
                                  className="px-2 py-1 rounded-lg bg-[#102c2e] hover:bg-amber-600 text-[10px] font-semibold inline-flex items-center gap-1 transition"
                                >
                                  <Hand className="w-3 h-3" /> Turunkan Tangan
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void rtc.moderateParticipant(
                                    p.identity,
                                    "toggle_screen_share",
                                    !p.canShareScreen
                                  )
                                }
                                className="px-2 py-1 rounded-lg bg-[#102c2e] hover:bg-[#174144] text-[10px] font-semibold inline-flex items-center gap-1"
                              >
                                <MonitorUp className="w-3 h-3" />
                                {p.canShareScreen ? "Cabut Share" : "Izinkan Share"}
                              </button>
                              {isHost && p.participantRole === "participant" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void rtc.moderateParticipant(p.identity, "promote_moderator")
                                  }
                                  className="px-2 py-1 rounded-lg bg-[#102c2e] hover:bg-teal-600 text-[10px] font-semibold inline-flex items-center gap-1"
                                >
                                  <Shield className="w-3 h-3" /> Jadikan Mod
                                </button>
                              )}
                              {isHost && p.participantRole === "moderator" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void rtc.moderateParticipant(p.identity, "demote_moderator")
                                  }
                                  className="px-2 py-1 rounded-lg bg-[#102c2e] hover:bg-[#174144] text-[10px] font-semibold"
                                >
                                  Cabut Mod
                                </button>
                              )}
                              {isHost && p.participantRole !== "host" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void rtc.moderateParticipant(p.identity, "transfer_host")
                                  }
                                  className="px-2 py-1 rounded-lg bg-[#102c2e] hover:bg-amber-600 text-[10px] font-semibold inline-flex items-center gap-1"
                                >
                                  <Crown className="w-3 h-3" /> Alih Host
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void rtc.moderateParticipant(p.identity, "remove")}
                                className="px-2 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-[10px] font-semibold inline-flex items-center gap-1 transition"
                              >
                                <UserMinus className="w-3 h-3" /> Keluarkan
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 2: Live Chat Box */}
              {sidebarTab === "chat" && (
                <div className="flex-1 min-h-0 flex flex-col relative">
                  <div
                    ref={chatContainerRef}
                    onScroll={() => {
                      const el = chatContainerRef.current;
                      if (!el) return;
                      if (el.scrollHeight - el.scrollTop - el.clientHeight < 90) {
                        setShowScrollBottom(false);
                      }
                    }}
                    className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5"
                  >
                    {rtc.hasMoreMessages && (
                      <div className="text-center">
                        <button
                          type="button"
                          disabled={rtc.loadingMoreMessages}
                          onClick={() => void rtc.loadMoreMessages()}
                          className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-300"
                        >
                          {rtc.loadingMoreMessages ? "Memuat..." : "Muat pesan sebelumnya"}
                        </button>
                      </div>
                    )}

                    {rtc.messages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10 text-slate-500 space-y-2">
                        <MessageSquare className="w-8 h-8 opacity-40" />
                        <p className="text-xs font-medium text-slate-400">Belum ada pesan chat.</p>
                      </div>
                    ) : (
                      rtc.messages.map((msg) => {
                        if (msg.messageType === "system" || msg.messageType === "notification") {
                          return (
                            <div key={msg.id} className="flex justify-center">
                              <span className="px-3 py-1 rounded-full bg-slate-800/80 border border-slate-700/70 text-[11px] text-slate-300 text-center">
                                {msg.messageContent}
                              </span>
                            </div>
                          );
                        }
                        const isOwn = msg.senderId === currentUser?.id;
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${isOwn ? "items-end" : "items-start"}`}
                          >
                            <div
                              className={`flex items-center gap-1.5 text-[10px] text-slate-400 mb-0.5 ${
                                isOwn ? "flex-row-reverse" : ""
                              }`}
                            >
                              <span className="font-semibold text-slate-300">
                                {isOwn ? "Anda" : msg.senderName}
                              </span>
                              <span>{formatClock(msg.createdAt)}</span>
                            </div>
                            <div
                              className={`px-3 py-2 rounded-2xl text-xs break-words whitespace-pre-wrap max-w-[85%] ${
                                isOwn
                                  ? "bg-teal-600 text-white rounded-tr-sm"
                                  : "bg-[#102c2e] text-teal-50 border border-[#1a4346] rounded-tl-sm"
                              }`}
                            >
                              {msg.messageContent}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {showScrollBottom && (
                    <button
                      type="button"
                      onClick={() => {
                        const el = chatContainerRef.current;
                        if (el) el.scrollTop = el.scrollHeight;
                        setShowScrollBottom(false);
                      }}
                      className="absolute bottom-16 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-teal-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 shadow-lg"
                    >
                      <ArrowDown className="w-3 h-3" /> Pesan baru
                    </button>
                  )}

                  {emojiStripOpen && canChat && (
                    <div className="shrink-0 px-3 py-2 border-t border-[#173a3d] bg-[#071314] flex flex-wrap gap-1">
                      {CHAT_QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => setChatInput((p) => `${p}${em}`)}
                          className="w-7 h-7 rounded-lg hover:bg-[#123336] text-sm flex items-center justify-center"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={handleSendChat}
                    className="shrink-0 p-2.5 border-t border-[#173a3d] bg-[#071415]/95 flex items-center gap-2"
                  >
                    {!canChat ? (
                      <div className="w-full text-center text-[11px] text-teal-200/70 py-1.5">
                        Chat peserta sedang dinonaktifkan oleh Host.
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setEmojiStripOpen((v) => !v)}
                          className="p-2 rounded-xl text-teal-200/70 hover:text-white hover:bg-[#123336]"
                        >
                          <Smile className="w-4 h-4" />
                        </button>
                        <input
                          type="text"
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          maxLength={1500}
                          placeholder="Tulis pesan..."
                          className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0b1f21] border border-[#193c3e] text-xs text-white placeholder:text-teal-200/45 focus:outline-none focus:border-teal-400"
                        />
                        <button
                          type="submit"
                          disabled={!chatInput.trim()}
                          className="p-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </form>
                </div>
              )}

              {/* Tab 3: Auto Attendance & Join/Leave Log */}
              {sidebarTab === "attendance" && (
                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
                  <a
                    href={`/kelas-online-local/${encodeURIComponent(activeRoom.roomCode)}/attendance`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2 px-3 rounded-xl bg-teal-600/20 hover:bg-teal-600/35 border border-teal-500/40 text-teal-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Buka Halaman Tabel Data Absensi</span>
                  </a>
                  <LocalAttendanceDrawer roomCode={activeRoom.roomCode} dark />
                </div>
              )}
            </aside>
          )}
        </div>

        {/* Bottom Studio Emerald Control Bar */}
        {(bgPopoverOpen || reactionsOpen || devicesOpen || hostMenuOpen) && (
          <div
            className="fixed inset-0 z-40"
            onClick={() => {
              setBgPopoverOpen(false);
              setReactionsOpen(false);
              setDevicesOpen(false);
              setHostMenuOpen(false);
            }}
          />
        )}
        <footer className="shrink-0 px-3 sm:px-5 py-2.5 bg-[#0a1a1b]/95 border-t border-[#173a3d] flex flex-wrap items-center justify-between gap-2 relative z-50">
          {/* Left: Layout & Devices */}
          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLayoutMode((m) => (m === "grid" ? "spotlight" : "grid"))}
              className="px-3 py-2 rounded-xl bg-[#0e2628] hover:bg-[#14373a] border border-[#1d4b4f] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-teal-400" />
              <span>{layoutMode === "grid" ? "Grid" : "Spotlight"}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setDevicesOpen((v) => !v);
                  setBgPopoverOpen(false);
                  setReactionsOpen(false);
                  setHostMenuOpen(false);
                }}
                className="p-2 rounded-xl bg-[#0e2628] hover:bg-[#14373a] border border-[#1d4b4f] text-teal-100"
                title="Pengaturan Kamera, Mic & Speaker"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {devicesOpen && (
                <div className="absolute bottom-14 left-0 z-[60] w-[min(19rem,calc(100vw-1.5rem))] max-h-[min(68dvh,380px)] overflow-y-auto rounded-2xl bg-[#0c2325] border border-[#1e4d52] shadow-2xl p-3 space-y-2.5 text-xs">
                  <div>
                    <label className="text-[11px] font-semibold text-teal-200/75 block mb-1">
                      Kamera
                    </label>
                    <select
                      value={rtc.selectedCameraId}
                      onChange={(e) => void rtc.selectCameraDevice(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#071314] border border-[#1d4b4f] text-white"
                    >
                      {cameras.map((c) => (
                        <option key={c.deviceId} value={c.deviceId}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-teal-200/75 block mb-1">
                      Mikrofon
                    </label>
                    <select
                      value={rtc.selectedMicId}
                      onChange={(e) => void rtc.selectMicDevice(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#071314] border border-[#1d4b4f] text-white"
                    >
                      {mics.map((m) => (
                        <option key={m.deviceId} value={m.deviceId}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {speakers.length > 0 && (
                    <div>
                      <label className="text-[11px] font-semibold text-teal-200/75 block mb-1">
                        Speaker
                      </label>
                      <select
                        value={rtc.selectedSpeakerId}
                        onChange={(e) => rtc.setSelectedSpeakerId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#071314] border border-[#1d4b4f] text-white"
                      >
                        {speakers.map((s) => (
                          <option key={s.deviceId} value={s.deviceId}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Center Primary Controls */}
          <div className="flex items-center justify-center gap-2 flex-1 flex-wrap">
            {/* Mic On / Off synced with hardware load */}
            <button
              type="button"
              disabled={rtc.micLoading}
              onClick={() => void rtc.toggleMic()}
              title={rtc.micEnabled ? "Matikan Mikrofon" : "Nyalakan Mikrofon"}
              className={`h-11 px-4 rounded-2xl font-semibold text-xs inline-flex items-center gap-2 transition disabled:opacity-75 ${
                rtc.micLoading
                  ? "bg-amber-600/80 text-white border border-amber-400"
                  : rtc.micEnabled
                    ? "bg-[#113134] hover:bg-[#174145] text-white border border-teal-500/45"
                    : "bg-rose-600 hover:bg-rose-500 text-white"
              }`}
            >
              {rtc.micLoading ? (
                <OpenBookAnimation size="xs" tone="dark" />
              ) : rtc.micEnabled ? (
                <Mic className="w-4 h-4" />
              ) : (
                <MicOff className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">
                {rtc.micLoading ? "Memuat Mic..." : rtc.micEnabled ? "Mic On" : "Mic Off"}
              </span>
            </button>

            {/* Camera On / Off synced with hardware & BG load */}
            <button
              type="button"
              disabled={rtc.cameraLoading || rtc.bgLoading}
              onClick={() => void rtc.toggleCamera()}
              title={rtc.cameraEnabled ? "Matikan Kamera" : "Nyalakan Kamera"}
              className={`h-11 px-4 rounded-2xl font-semibold text-xs inline-flex items-center gap-2 transition disabled:opacity-75 ${
                rtc.cameraLoading || rtc.bgLoading
                  ? "bg-amber-600/80 text-white border border-amber-400"
                  : rtc.cameraEnabled
                    ? "bg-[#113134] hover:bg-[#174145] text-white border border-teal-500/45"
                    : "bg-rose-600 hover:bg-rose-500 text-white"
              }`}
            >
              {rtc.cameraLoading || rtc.bgLoading ? (
                <OpenBookAnimation size="xs" tone="dark" />
              ) : rtc.cameraEnabled ? (
                <Camera className="w-4 h-4" />
              ) : (
                <CameraOff className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">
                {rtc.cameraLoading
                  ? "Memuat Cam..."
                  : rtc.bgLoading
                    ? "Memuat BG..."
                    : rtc.cameraEnabled
                      ? "Cam On"
                      : "Cam Off"}
              </span>
            </button>

            {/* Virtual Camera Background */}
            <div className="relative">
              <button
                type="button"
                disabled={rtc.bgLoading || rtc.cameraLoading}
                onClick={() => {
                  setBgPopoverOpen((v) => !v);
                  setReactionsOpen(false);
                  setHostMenuOpen(false);
                  setDevicesOpen(false);
                }}
                title="Atur Background Kamera Virtual"
                className={`h-11 px-3.5 rounded-2xl font-semibold text-xs inline-flex items-center gap-1.5 border transition disabled:opacity-70 ${
                  rtc.bgSelection.preset !== "none" || bgPopoverOpen
                    ? "bg-teal-600 border-teal-400 text-white"
                    : "bg-[#102c2e] hover:bg-[#153a3d] border-[#1e4d52] text-teal-50"
                }`}
              >
                {rtc.bgLoading ? (
                  <OpenBookAnimation size="xs" tone="dark" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span className="hidden md:inline">
                  {rtc.bgLoading ? "Memuat BG..." : "Background"}
                </span>
              </button>

              {bgPopoverOpen && (
                <div className="fixed bottom-24 sm:bottom-20 left-1/2 -translate-x-1/2 z-[60] w-[min(22rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-160px)] overflow-y-auto rounded-2xl bg-[#0c2325] border border-[#1e4d52] shadow-2xl p-3.5">
                  <VirtualBackgroundPicker
                    selection={rtc.bgSelection}
                    dark
                    loading={rtc.bgLoading}
                    onChange={(next) => {
                      void rtc.applyCameraBackground(next);
                      setBgPopoverOpen(false);
                    }}
                  />
                </div>
              )}
            </div>

            {/* Share Screen */}
            <button
              type="button"
              disabled={!canShare && !rtc.screenSharing}
              onClick={() => void rtc.toggleScreenShare()}
              title="Bagikan Layar"
              className={`h-11 px-3.5 rounded-2xl font-semibold text-xs inline-flex items-center gap-1.5 border transition disabled:opacity-40 ${
                rtc.screenSharing
                  ? "bg-emerald-600 border-emerald-400 text-white"
                  : "bg-[#102c2e] hover:bg-[#153a3d] border-[#1e4d52] text-teal-50"
              }`}
            >
              {rtc.screenSharing ? (
                <MonitorOff className="w-4 h-4" />
              ) : (
                <MonitorUp className="w-4 h-4" />
              )}
              <span className="hidden md:inline">
                {rtc.screenSharing ? "Stop Share" : "Share Screen"}
              </span>
            </button>

            {/* Rekam Otomatis Halaman Kelas Online Local Saja (Video+Audio 1920x1080 & Audio Only) */}
            {activeRoom.canModerate && (
              <button
                type="button"
                onClick={() => {
                  if (recorder.isRecording) {
                    void recorder.stopRecording();
                  } else {
                    void recorder.startRecording();
                  }
                }}
                title={
                  recorder.isRecording
                    ? "Hentikan & Simpan Video+Audio + Audio Only ke Perangkat"
                    : "Rekam Otomatis Kelas Online Local Saja (Audio & Visual Kelas 1920x1080)"
                }
                className={`h-11 px-3.5 rounded-2xl font-semibold text-xs inline-flex items-center gap-1.5 border transition ${
                  recorder.isRecording
                    ? "bg-rose-600 hover:bg-rose-500 border-rose-400 text-white animate-pulse"
                    : "bg-[#102c2e] hover:bg-[#153a3d] border-[#1e4d52] text-teal-50"
                }`}
              >
                {recorder.isRecording ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span className="tabular-nums">{formatElapsedTimer(recorder.elapsedSeconds)}</span>
                  </>
                ) : (
                  <>
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                    <span className="hidden lg:inline">Rekam Kelas</span>
                  </>
                )}
              </button>
            )}

            {/* Raise Hand */}
            <button
              type="button"
              onClick={() => void rtc.toggleRaiseHand()}
              title="Angkat Tangan"
              className={`h-11 px-3.5 rounded-2xl font-semibold text-xs inline-flex items-center gap-1.5 border transition ${
                rtc.handRaised
                  ? "bg-amber-500 border-amber-300 text-slate-950"
                  : "bg-[#102c2e] hover:bg-[#153a3d] border-[#1e4d52] text-teal-50"
              }`}
            >
              <Hand className="w-4 h-4" />
              <span className="hidden lg:inline">
                {rtc.handRaised ? "Turunkan" : "Angkat Tangan"}
              </span>
            </button>

            {/* Reactions */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setReactionsOpen((v) => !v);
                  setBgPopoverOpen(false);
                  setHostMenuOpen(false);
                  setDevicesOpen(false);
                }}
                title="Kirim Reaksi"
                className="h-11 px-3.5 rounded-2xl bg-[#102c2e] hover:bg-[#153a3d] border border-[#1e4d52] text-teal-50 font-semibold text-xs inline-flex items-center gap-1.5"
              >
                <Smile className="w-4 h-4" />
                <span className="hidden lg:inline">Reaksi</span>
              </button>

              {reactionsOpen && (
                <div className="fixed bottom-24 sm:bottom-20 left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100vw-1.5rem)] overflow-x-auto rounded-2xl bg-[#0c2325] border border-[#1e4d52] shadow-2xl p-2 flex items-center gap-1">
                  {MEETING_REACTIONS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        void rtc.sendReaction(item.key);
                        setReactionsOpen(false);
                      }}
                      title={item.label}
                      className="w-10 h-10 shrink-0 rounded-xl hover:bg-[#153a3d] text-xl flex items-center justify-center transition hover:scale-110"
                    >
                      {item.emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Host / Moderator Controls */}
            {activeRoom.canModerate && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setHostMenuOpen((v) => !v);
                    setBgPopoverOpen(false);
                    setReactionsOpen(false);
                    setDevicesOpen(false);
                  }}
                  title="Kontrol Host & Moderator"
                  className="h-11 px-3.5 rounded-2xl bg-[#102c2e] hover:bg-[#153a3d] border border-teal-500/45 text-teal-300 font-semibold text-xs inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span className="hidden xl:inline">Kontrol Host</span>
                </button>

                {hostMenuOpen && (
                  <div className="fixed bottom-24 sm:bottom-20 right-3 sm:right-6 z-[60] w-[min(17rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-160px)] overflow-y-auto rounded-2xl bg-[#0c2325] border border-[#1e4d52] shadow-2xl p-2 space-y-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        void rtc.muteAll();
                        setHostMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[#153a3d] flex items-center gap-2 text-left"
                    >
                      <VolumeX className="w-4 h-4 text-amber-400" />
                      <span>Bisukan Semua Peserta</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void rtc.updateRoomSetting({ isLocked: !activeRoom.isLocked });
                        setHostMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[#153a3d] flex items-center gap-2 text-left"
                    >
                      {activeRoom.isLocked ? (
                        <Unlock className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Lock className="w-4 h-4 text-rose-400" />
                      )}
                      <span>{activeRoom.isLocked ? "Buka Kunci Kelas" : "Kunci Kelas"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void rtc.updateRoomSetting({
                          waitingRoomEnabled: !activeRoom.waitingRoomEnabled,
                        });
                        setHostMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[#153a3d] flex items-center gap-2 text-left"
                    >
                      <ShieldCheck className="w-4 h-4 text-teal-400" />
                      <span>
                        Waiting Room: {activeRoom.waitingRoomEnabled ? "Aktif" : "Nonaktif"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void rtc.updateRoomSetting({
                          allowParticipantScreenShare: !activeRoom.allowParticipantScreenShare,
                        });
                        setHostMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[#153a3d] flex items-center gap-2 text-left"
                    >
                      <MonitorUp className="w-4 h-4 text-teal-400" />
                      <span>
                        Share Peserta:{" "}
                        {activeRoom.allowParticipantScreenShare ? "Diizinkan" : "Dibatasi"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void rtc.updateRoomSetting({
                          allowParticipantChat: !activeRoom.allowParticipantChat,
                        });
                        setHostMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-[#153a3d] flex items-center gap-2 text-left"
                    >
                      <MessageSquare className="w-4 h-4 text-emerald-400" />
                      <span>
                        Chat Peserta: {activeRoom.allowParticipantChat ? "Aktif" : "Nonaktif"}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Leave & Host End All */}
            <button
              type="button"
              onClick={() => void handleLeaveLive()}
              className="h-11 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs inline-flex items-center gap-1.5"
            >
              <PhoneOff className="w-4 h-4" />
              <span className="hidden sm:inline">Keluar</span>
            </button>

            {isHost && (
              <button
                type="button"
                onClick={() => void handleEndLiveForEveryone()}
                title="Akhiri Kelas Untuk Semua"
                className="h-11 px-3.5 rounded-2xl bg-rose-950 hover:bg-rose-900 border border-rose-500/45 text-rose-200 font-semibold text-xs inline-flex items-center gap-1.5"
              >
                <Power className="w-4 h-4" />
                <span className="hidden xl:inline">Akhiri Semua</span>
              </button>
            )}
          </div>

          {/* Right Quick Panel Toggles */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleOpenLiveTab("participants")}
              className={`p-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 ${
                sidebarOpen && sidebarTab === "participants"
                  ? "bg-teal-600 border-teal-400 text-white"
                  : "bg-[#0e2628] border-[#1d4b4f] text-teal-100"
              }`}
              title="Peserta"
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleOpenLiveTab("chat")}
              className={`p-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 relative ${
                sidebarOpen && sidebarTab === "chat"
                  ? "bg-teal-600 border-teal-400 text-white"
                  : "bg-[#0e2628] border-[#1d4b4f] text-teal-100"
              }`}
              title="Chat Box"
            >
              <MessageSquare className="w-4 h-4" />
              {unreadChatCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-rose-500 absolute top-1.5 right-1.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => handleOpenLiveTab("attendance")}
              className={`p-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 ${
                sidebarOpen && sidebarTab === "attendance"
                  ? "bg-teal-600 border-teal-400 text-white"
                  : "bg-[#0e2628] border-[#1d4b4f] text-teal-100"
              }`}
              title="Absensi & Log Keluar-Masuk"
            >
              <ClipboardCheck className="w-4 h-4" />
            </button>
          </div>
        </footer>

        {leaveDialogOpen && (
          <ModalPortal
            onClose={() => setLeaveDialogOpen(false)}
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-[#0a1d1e] border border-[#193d40] rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl text-white">
              <div className="space-y-1">
                <h2 className="text-base font-bold">Keluar dari Kelas Online Local?</h2>
                <p className="text-xs text-teal-200/75 leading-relaxed">
                  Sebagai Trainer/Host, mengakhiri atau keluar tanpa Host lain aktif akan otomatis
                  mengunci sesi sehingga Trainee tidak dapat mengikuti ulang atau masuk sendirian.
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleEndLiveForEveryone()}
                  className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition"
                >
                  <Power className="w-4 h-4" />
                  Akhiri &amp; Kunci Kelas untuk Semua
                </button>

                <button
                  type="button"
                  onClick={() => void handleLeaveAndLockForHost()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#102c2e] hover:bg-[#173f42] border border-[#225357] text-white text-xs font-bold transition"
                >
                  Tinggalkan &amp; Kunci Sesi
                </button>

                <button
                  type="button"
                  onClick={() => setLeaveDialogOpen(false)}
                  className="w-full py-2 px-4 rounded-xl text-xs font-semibold text-teal-200/70 hover:text-white transition"
                >
                  Batal
                </button>
              </div>
            </div>
          </ModalPortal>
        )}
      </div>
    );
  }

  // ==================== PRE-JOIN VIEW (UJI CAM, MIC & VIRTUAL BACKGROUND) ====================
  if (mode === "prejoin") {
    return (
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              stopPrejoinMedia();
              setMode("hub");
              router.replace("/kelas-online-local");
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Daftar Kelas Online Local</span>
          </button>

          {prejoinRoom && (
            <div className="flex items-center gap-2">
              <Link
                href={`/kelas-online-local/${encodeURIComponent(prejoinRoom.roomCode)}/attendance`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-blue-600" />
                <span>Data Absensi Otomatis</span>
              </Link>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(buildLocalInviteUrl(prejoinRoom.roomCode));
                    notify({
                      type: "success",
                      title: "Tautan Disalin",
                      message: `Link Kelas Local ${prejoinRoom.roomCode} disalin.`,
                      category: "Kelas Online Local",
                    });
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                <Copy className="w-3.5 h-3.5 text-blue-600" />
                <span>Salin Link ({prejoinRoom.roomCode})</span>
              </button>
            </div>
          )}
        </div>

        {prejoinLoading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
            <OpenBookAnimation size="md" label="Memuat lobi kelas..." />
            <p className="text-xs text-slate-500">Memeriksa akses & konfigurasi ruang lokal...</p>
          </div>
        ) : prejoinError || !prejoinRoom ? (
          <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-4">
            <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">Ruangan Tidak Dapat Dibuka</h2>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                {prejoinError || "Ruang Kelas Online Local tidak ditemukan."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setMode("hub");
                router.replace("/kelas-online-local");
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
            >
              Kembali
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Camera Preview + Background Cam Controls */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Persiapan Kamera, Mikrofon & Background
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Uji perangkat dan pilih background kamera virtual sebelum masuk sesi.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold shrink-0">
                  Local WebRTC
                </span>
              </div>

              <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-[#071314] border border-[#193c3e] flex items-center justify-center">
                <video
                  ref={previewVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-contain bg-[#061011] -scale-x-100 transition-opacity ${
                    previewCamOn ? "opacity-100" : "opacity-0 pointer-events-none"
                  }`}
                />
                {!previewCamOn && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-teal-200/70">
                    <div
                      className={`w-16 h-16 rounded-full bg-gradient-to-br ${getAvatarGradient(
                        currentUser?.id || "local"
                      )} text-white text-xl font-bold flex items-center justify-center`}
                    >
                      {getInitials(prejoinDisplayName || currentUser?.fullName || "U")}
                    </div>
                    <p className="text-xs text-teal-100/75 font-medium">Kamera dimatikan</p>
                  </div>
                )}

                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={previewMicLoading}
                    onClick={() => void togglePrejoinMic()}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md border transition disabled:opacity-75 ${
                      previewMicLoading
                        ? "bg-amber-600/90 border-amber-400 text-white"
                        : previewMicOn
                          ? "bg-[#0e282a]/90 border-teal-500/50 text-white"
                          : "bg-rose-600 border-rose-400 text-white"
                    }`}
                  >
                    {previewMicLoading ? (
                      <OpenBookAnimation size="xs" tone="dark" />
                    ) : previewMicOn ? (
                      <Mic className="w-3.5 h-3.5" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {previewMicLoading ? "Memuat..." : previewMicOn ? "Mic Aktif" : "Mic Mati"}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={previewCamLoading || previewBgLoading}
                    onClick={() => void togglePrejoinCamera()}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md border transition disabled:opacity-75 ${
                      previewCamLoading || previewBgLoading
                        ? "bg-amber-600/90 border-amber-400 text-white"
                        : previewCamOn
                          ? "bg-[#0e282a]/90 border-teal-500/50 text-white"
                          : "bg-rose-600 border-rose-400 text-white"
                    }`}
                  >
                    {previewCamLoading || previewBgLoading ? (
                      <OpenBookAnimation size="xs" tone="dark" />
                    ) : previewCamOn ? (
                      <Camera className="w-3.5 h-3.5" />
                    ) : (
                      <CameraOff className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {previewCamLoading
                        ? "Memuat Cam..."
                        : previewBgLoading
                          ? "Memuat BG..."
                          : previewCamOn
                            ? "Cam Aktif"
                            : "Cam Mati"}
                    </span>
                  </button>
                </div>
              </div>

              {/* Mic Level Meter */}
              <div className="flex items-center gap-2.5 text-xs text-slate-600">
                <Volume2 className="w-4 h-4 text-blue-600 shrink-0" />
                <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-75"
                    style={{ width: `${previewMicOn ? Math.max(4, micLevelPct) : 0}%` }}
                  />
                </div>
                <span className="text-[11px] font-medium tabular-nums w-20 text-right">
                  {previewMicOn ? `${micLevelPct}% suara` : "Mic mati"}
                </span>
              </div>

              {/* Device selectors */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Kamera
                  </label>
                  <select
                    value={selectedCamId}
                    onChange={(e) => {
                      setSelectedCamId(e.target.value);
                      if (previewCamOn) void startPrejoinCamera(e.target.value);
                    }}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    {cameras.map((c) => (
                      <option key={c.deviceId} value={c.deviceId}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Mikrofon
                  </label>
                  <select
                    value={selectedMicId}
                    onChange={(e) => setSelectedMicId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    {mics.map((m) => (
                      <option key={m.deviceId} value={m.deviceId}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                    Speaker
                  </label>
                  <select
                    value={selectedSpkId}
                    onChange={(e) => setSelectedSpkId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    {speakers.map((s) => (
                      <option key={s.deviceId} value={s.deviceId}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Virtual Background Selector */}
              <div className="pt-3 border-t border-slate-100">
                <VirtualBackgroundPicker
                  selection={previewBg}
                  loading={previewBgLoading}
                  onChange={(next) => void handleChangePrejoinBackground(next)}
                />
              </div>
            </div>

            {/* Right: Room Info & Join Form */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono text-[11px] font-bold">
                    {prejoinRoom.roomCode}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold inline-flex items-center gap-1">
                    {prejoinRoom.roomVisibility === "private" ? (
                      <>
                        <Lock className="w-3 h-3" /> Privat (Undangan)
                      </>
                    ) : (
                      <>
                        <Globe className="w-3 h-3" /> Publik
                      </>
                    )}
                  </span>
                </div>
                <h1 className="text-lg font-bold text-slate-900">{prejoinRoom.roomName}</h1>
                {prejoinRoom.roomDescription && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {prejoinRoom.roomDescription}
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1.5 text-slate-600">
                <div className="flex justify-between gap-2">
                  <span>Host Kelas</span>
                  <strong className="text-slate-900">{prejoinRoom.hostName}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Peserta Aktif</span>
                  <strong className="text-slate-900 tabular-nums">
                    {prejoinRoom.activeParticipantCount}/{prejoinRoom.maxParticipants}
                  </strong>
                </div>
                {prejoinRoom.scheduledFor && (
                  <div className="flex justify-between gap-2">
                    <span>Jadwal</span>
                    <strong className="text-slate-900">{formatShortDate(prejoinRoom.scheduledFor)}</strong>
                  </div>
                )}
              </div>

              {prejoinRoom.roomStatus === "ended" ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-center space-y-3">
                  <Lock className="w-7 h-7 text-rose-500 mx-auto" />
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-slate-900">
                      Sesi Kelas Online Local Telah Berakhir &amp; Terkunci
                    </p>
                    <p className="text-xs text-slate-600">
                      Sesi ini sudah diakhiri oleh Trainer/Host dan otomatis dikunci sehingga peserta
                      tidak dapat mengikuti ulang. Anda dapat meninjau data absensi dan durasi
                      kehadiran.
                    </p>
                  </div>
                  <Link
                    href={`/kelas-online-local/${encodeURIComponent(prejoinRoom.roomCode)}/attendance`}
                    className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Lihat Data Absensi &amp; Log Sesi</span>
                  </Link>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Tampilan di Kelas
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={prejoinDisplayName}
                      onChange={(e) => setPrejoinDisplayName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {prejoinRoom.hasPassword && !prejoinRoom.canModerate && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Password Ruangan <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="password"
                        value={prejoinPasscode}
                        onChange={(e) => setPrejoinPasscode(e.target.value)}
                        placeholder="Masukkan password kelas"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  )}

                  {!prejoinRoom.canModerate && (prejoinRoom.isLocked || !prejoinRoom.hasActiveHost) && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 flex items-center gap-2">
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>
                        {prejoinRoom.isLocked
                          ? "Sesi ruangan terkunci oleh Trainer/Host. Trainee tidak dapat masuk atau bergabung ulang."
                          : "Sesi terkunci sementara karena belum ada Trainer/Host aktif di kelas. Trainee tidak dapat masuk sendirian."}
                      </span>
                    </div>
                  )}

                  {prejoinJoinError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-medium">
                      {prejoinJoinError}
                    </div>
                  )}

                  {!webRtcSupported && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                      Browser Anda belum mendukung WebRTC secara penuh.
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      joiningNow ||
                      !webRtcSupported ||
                      (!prejoinRoom.canModerate && (prejoinRoom.isLocked || !prejoinRoom.hasActiveHost))
                    }
                    onClick={() => void handleStartJoinLive()}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition"
                  >
                    {!prejoinRoom.canModerate && (prejoinRoom.isLocked || !prejoinRoom.hasActiveHost) ? (
                      <Lock className="w-4 h-4" />
                    ) : (
                      <Video className="w-4 h-4" />
                    )}
                    <span>
                      {joiningNow
                        ? "Menghubungkan..."
                        : !prejoinRoom.canModerate && (prejoinRoom.isLocked || !prejoinRoom.hasActiveHost)
                          ? "Sesi Terkunci (Menunggu Trainer / Host)"
                          : prejoinRoom.waitingRoomEnabled && !prejoinRoom.canModerate
                            ? "Minta Masuk (Waiting Room)"
                            : "Gabung Kelas Online Local"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== HUB VIEW (DEFAULT 1-PAGE ENTRY, CREATE, JOIN & ABSENSI) ====================
  return (
    <div className="space-y-6">
      {/* Hero + Quick Join Code + Create */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Kelas Online Local
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
              Ruang tatap muka video lokal seperti Google Meet & Zoom langsung dari browser Anda:
              gabung via kode, undangan peserta tertentu, kamera dengan virtual background, share
              screen, chat, reaksi, angkat tangan, kontrol Host/Moderator, serta pencatatan
              absensi & durasi masuk-keluar otomatis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/kelas-online-local/attendance"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold shadow-sm transition"
            >
              <ClipboardCheck className="w-4 h-4 text-blue-600" />
              <span>Data Absensi Otomatis</span>
            </Link>
            {canCreate && (
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setCreateModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Kelas Local</span>
              </button>
            )}
            <button
              type="button"
              disabled={loadingHub}
              onClick={() => void fetchHubData()}
              className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
              title="Muat Ulang"
            >
              {loadingHub ? (
                <OpenBookAnimation size="xs" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Join via Code + KPI Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-slate-100 items-center">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = extractRoomCodeFromInput(quickJoinCode);
              if (!clean) {
                notify({
                  type: "warning",
                  title: "Kode Tidak Valid",
                  message: "Masukkan kode Kelas Online Local (contoh: LCL-XXXX-XXXX).",
                  category: "Kelas Online Local",
                });
                return;
              }
              const targetUrl = buildLocalPrejoinTabUrl(clean);
              const opened = window.open(targetUrl, "_blank", "noopener,noreferrer");
              if (!opened) {
                router.push(targetUrl);
              }
            }}
            className="lg:col-span-7 flex flex-col sm:flex-row gap-2.5"
          >
            <div className="relative flex-1">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={quickJoinCode}
                onChange={(e) => setQuickJoinCode(e.target.value)}
                placeholder="Masukkan Kode Kelas Local (contoh: LCL-XXXX-XXXX) atau link..."
                className="w-full pl-10 pr-3 py-3 rounded-xl border border-slate-300 bg-white focus:border-blue-600 focus:outline-none text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={!quickJoinCode.trim()}
              className="px-5 py-3 rounded-xl bg-slate-900 hover:bg-blue-600 disabled:opacity-45 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition shrink-0"
            >
              <span>Gabung via Kode</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="lg:col-span-5 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-xs text-slate-600 font-medium">Live Aktif</div>
              <div className="text-xl font-bold text-emerald-600 tabular-nums">
                {localStats.active}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-xs text-slate-600 font-medium">Terjadwal</div>
              <div className="text-xl font-bold text-blue-600 tabular-nums">
                {localStats.scheduled}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-xs text-slate-600 font-medium">Selesai</div>
              <div className="text-xl font-bold text-slate-700 tabular-nums">
                {localStats.ended}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: `Semua (${localStats.total})` },
              { key: "active", label: `Live (${localStats.active})` },
              { key: "scheduled", label: `Terjadwal (${localStats.scheduled})` },
              { key: "ended", label: `Selesai (${localStats.ended})` },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setHubStatusFilter(f.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                hubStatusFilter === f.key
                  ? "bg-blue-600 border-blue-600 text-white"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={hubSearch}
            onChange={(e) => setHubSearch(e.target.value)}
            placeholder="Cari judul, kode LCL, atau host..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {hubError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
          {hubError}
        </div>
      )}

      {/* Room Cards */}
      {loadingHub ? (
        <ContentLoading
          size="md"
          title="Memuat Daftar Kelas Online Local..."
          subtitle="Mengambil status sesi dan daftar ruangan terotorisasi..."
          statusText="Menyiapkan daftar kelas..."
        />
      ) : localRooms.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
          <Video className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-base font-bold text-slate-800">Belum Ada Sesi Kelas Online Local</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {canCreate
              ? "Klik 'Buat Kelas Local' untuk membuka ruangan baru atau masukkan kode ruangan di atas."
              : "Masukkan kode ruangan (LCL-...) dari Trainer atau Admin untuk bergabung ke kelas."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {localRooms.map((r) => (
            <article
              key={r.id}
              className="bg-white rounded-2xl border border-slate-200/90 shadow-sm hover:shadow-md transition p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {r.roomStatus === "active" ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                      <Radio className="w-3 h-3 animate-pulse" /> Sedang Berlangsung
                    </span>
                  ) : r.roomStatus === "scheduled" ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-semibold">
                      <CalendarClock className="w-3 h-3" /> {formatShortDate(r.scheduledFor)}
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
                      Selesai
                    </span>
                  )}

                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    {r.roomVisibility === "private" ? (
                      <>
                        <Lock className="w-3 h-3 text-amber-600" /> Privat
                      </>
                    ) : (
                      <>
                        <Globe className="w-3 h-3 text-blue-600" /> Publik
                      </>
                    )}
                  </span>
                </div>

                <h3 className="text-base font-bold text-slate-900 line-clamp-2">{r.roomName}</h3>
                {r.roomDescription && (
                  <p className="text-xs text-slate-500 line-clamp-2">{r.roomDescription}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                  <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                    {r.roomCode}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    {r.activeParticipantCount}/{r.maxParticipants} peserta
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="truncate">
                    Host: <strong className="text-slate-700">{r.hostName}</strong>
                  </span>
                  {r.startedAt && r.endedAt && (
                    <span className="text-blue-600 font-semibold tabular-nums">
                      Durasi:{" "}
                      {formatDurationCompact(
                        Math.max(0, Math.round((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 1000))
                      )}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                {r.roomStatus !== "ended" && (!r.isLocked || r.canModerate) ? (
                  <a
                    href={buildLocalPrejoinTabUrl(r.roomCode)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>
                      {!r.canModerate && !r.hasActiveHost
                        ? "Lobby (Menunggu Trainer)"
                        : r.roomStatus === "active"
                          ? "Gabung"
                          : "Masuk"}
                    </span>
                  </a>
                ) : (
                  <Link
                    href={`/kelas-online-local/${encodeURIComponent(r.roomCode)}/attendance`}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition"
                  >
                    <Lock className="w-3.5 h-3.5 text-rose-500" />
                    <span>Terkunci · Lihat Absensi</span>
                  </Link>
                )}

                <Link
                  href={`/kelas-online-local/${encodeURIComponent(r.roomCode)}/attendance`}
                  title="Data Absensi Otomatis & Log Keluar-Masuk"
                  className="w-9 h-9 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center shrink-0"
                >
                  <ClipboardCheck className="w-4 h-4 text-blue-600" />
                </Link>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(buildLocalInviteUrl(r.roomCode));
                      notify({
                        type: "success",
                        title: "Tautan Disalin",
                        message: `Link Kelas Local ${r.roomCode} disalin.`,
                        category: "Kelas Online Local",
                      });
                    } catch {
                      // ignore
                    }
                  }}
                  title="Salin Link Undangan"
                  className="w-9 h-9 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center shrink-0"
                >
                  <Copy className="w-4 h-4" />
                </button>

                {r.canDelete && (
                  <button
                    type="button"
                    disabled={deletingCode === r.roomCode}
                    onClick={() => void handleDeleteLocalRoom(r)}
                    title="Hapus Kelas Local"
                    className="w-9 h-9 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white flex items-center justify-center shrink-0 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Modal: Buat Kelas Online Local + Undang Peserta Tertentu */}
      {createModalOpen && (
        <ModalPortal onClose={() => setCreateModalOpen(false)}>
          <form
            onSubmit={handleCreateLocalRoom}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Buat Kelas Online Local Baru</h2>
                <p className="text-xs text-slate-500">
                  Kode LCL otomatis, mendukung undangan peserta khusus & absensi otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-medium">
                {createError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Judul Kelas Online Local <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Contoh: Briefing Operasional & Training Fiber Optic"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Deskripsi</label>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Catatan topik atau agenda pertemuan..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Visibilitas Akses</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormVisibility("public")}
                      className={`py-2 px-3 rounded-xl border font-semibold inline-flex items-center justify-center gap-1.5 ${
                        formVisibility === "public"
                          ? "bg-blue-50 border-blue-500 text-blue-700"
                          : "border-slate-200 text-slate-600"
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" /> Publik
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormVisibility("private")}
                      className={`py-2 px-3 rounded-xl border font-semibold inline-flex items-center justify-center gap-1.5 ${
                        formVisibility === "private"
                          ? "bg-amber-50 border-amber-500 text-amber-800"
                          : "border-slate-200 text-slate-600"
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" /> Peserta Tertentu
                    </button>
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Password Ruangan (Opsional)
                  </label>
                  <input
                    type="password"
                    value={formPasscode}
                    onChange={(e) => setFormPasscode(e.target.value)}
                    placeholder="Kosongkan jika tanpa password"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Multi-select Invited Users */}
              {formVisibility === "private" && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800">
                        Pilih Peserta ({formAllowedUserIds.length} dipilih)
                      </span>
                      <div className="flex items-center gap-2">
                        {filteredInvitable.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setFormAllowedUserIds((prev) =>
                                Array.from(new Set([...prev, ...filteredInvitable.map((u) => u.id)]))
                              )
                            }
                            className="text-[11px] font-semibold text-blue-700 hover:underline"
                          >
                            Pilih Semua Tampil ({filteredInvitable.length})
                          </button>
                        )}
                        {formAllowedUserIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setFormAllowedUserIds([])}
                            className="text-[11px] font-semibold text-rose-600 hover:underline"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={formInviteDept}
                        onChange={(e) => setFormInviteDept(e.target.value)}
                        aria-label="Filter Department Peserta"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                      >
                        <option value="ALL">Semua Department</option>
                        {invitableDepartments.map((dept) => (
                          <option key={dept} value={dept}>
                            Dept: {dept}
                          </option>
                        ))}
                      </select>
                      <select
                        value={formInviteLevel}
                        onChange={(e) => setFormInviteLevel(e.target.value)}
                        aria-label="Filter Job Level Peserta"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                      >
                        <option value="ALL">Semua Job Level</option>
                        {invitableJobLevels.map((lvl) => (
                          <option key={lvl} value={lvl}>
                            Level: {lvl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={formInviteSearch}
                        onChange={(e) => setFormInviteSearch(e.target.value)}
                        placeholder="Cari nama, email, department, job level..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {filteredInvitable.map((u) => {
                        const checked = formAllowedUserIds.includes(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setFormAllowedUserIds((prev) =>
                                prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                              )
                            }
                            className={`p-2 rounded-lg border text-left flex items-center gap-2 transition ${
                              checked
                                ? "border-blue-500 bg-blue-50 text-blue-900"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                checked ? "bg-blue-600 border-blue-600 text-white" : "border-slate-300"
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold truncate">{u.fullName}</p>
                              <p className="text-[10px] text-slate-500 truncate">
                                {u.email} • {u.department || u.role}
                                {u.jobLevelName ? ` • ${u.jobLevelName}` : ""}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Waktu Mulai</label>
                  <select
                    value={formStartNow ? "now" : "scheduled"}
                    onChange={(e) => setFormStartNow(e.target.value === "now")}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="now">Mulai Langsung</option>
                    <option value="scheduled">Jadwalkan Waktu</option>
                  </select>
                </div>

                {!formStartNow && (
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Tanggal & Jam</label>
                    <input
                      type="datetime-local"
                      value={formScheduledFor}
                      onChange={(e) => setFormScheduledFor(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                )}

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Maks Peserta</label>
                  <input
                    type="number"
                    min={2}
                    max={200}
                    value={formMaxParticipants}
                    onChange={(e) => setFormMaxParticipants(Number(e.target.value) || 50)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formWaitingRoom}
                    onChange={(e) => setFormWaitingRoom(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Aktifkan Waiting Room</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formAllowScreenShare}
                    onChange={(e) => setFormAllowScreenShare(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Izinkan Peserta Share Screen</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formAllowChat}
                    onChange={(e) => setFormAllowChat(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Izinkan Chat Box</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creatingRoom}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {creatingRoom ? "Membuat..." : "Buat & Buka Ruangan"}
              </button>
            </div>
          </form>
        </ModalPortal>
      )}
    </div>
  );
}

export function KelasOnlineLocalWorkspace(props: KelasOnlineLocalWorkspaceProps) {
  return (
    <Suspense
      fallback={
        <div className="py-12">
          <ContentLoading
            size="md"
            title="Memuat Kelas Online Local..."
            subtitle="Menyiapkan ruang konferensi WebRTC lokal & perangkat..."
            statusText="Memuat ruang..."
          />
        </div>
      }
    >
      <KelasOnlineLocalWorkspaceInner {...props} />
    </Suspense>
  );
}
