"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { ModalPortal } from "@/components/ui/ModalPortal";

interface InvitableUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

type LocalWorkspaceMode = "hub" | "prejoin" | "live";
type LiveSidebarTab = "participants" | "chat" | "attendance";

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

function buildLocalInviteUrl(roomCode: string): string {
  if (typeof window === "undefined") {
    return `/meetings/local?code=${encodeURIComponent(roomCode)}`;
  }
  return `${window.location.origin}/meetings/local?code=${encodeURIComponent(roomCode)}`;
}

function KelasOnlineLocalWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser } = useLMS();
  const { notify, confirm } = useFeedback();

  // Workspace mode on this single page
  const [mode, setMode] = useState<LocalWorkspaceMode>("hub");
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

  // Attendance inspection modal inside hub
  const [attendanceModalRoom, setAttendanceModalRoom] = useState<VirtualRoomDTO | null>(null);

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
  const [previewMicOn, setPreviewMicOn] = useState(false);
  const [micLevelPct, setMicLevelPct] = useState(0);
  const [previewBg, setPreviewBg] = useState<VirtualBackgroundSelection>({ preset: "none" });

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
      previewBgEngineRef.current?.stop();
      previewBgEngineRef.current = null;
      previewRawCamRef.current?.getTracks().forEach((t) => t.stop());
      previewRawCamRef.current = null;

      try {
        const raw = await navigator.mediaDevices.getUserMedia({
          video: camId
            ? { deviceId: { exact: camId }, width: { ideal: 960 }, height: { ideal: 540 } }
            : { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: "user" },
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
      }
    },
    [notify, previewBg, refreshMediaDevices]
  );

  const togglePrejoinCamera = async () => {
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
  };

  const togglePrejoinMic = async () => {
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
  };

  // Load Hub room list & invitable users
  const fetchHubData = useCallback(async () => {
    setLoadingHub(true);
    setHubError(null);
    try {
      const res = await fetch("/api/meetings", { cache: "no-store" });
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
    void fetchHubData();
  }, [fetchHubData]);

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
      setPrejoinRoom(data.room as VirtualRoomDTO);
    } catch {
      setPrejoinError("Kesalahan jaringan saat memeriksa ruang Kelas Online.");
    } finally {
      setPrejoinLoading(false);
    }
  }, []);

  // Support deep link `/meetings/local?code=LCL-...`
  const codeQueryParam = searchParams?.get("code");
  const lastHandledCodeParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (!codeQueryParam) return;
    const norm = extractRoomCodeFromInput(codeQueryParam);
    if (norm && lastHandledCodeParamRef.current !== norm) {
      lastHandledCodeParamRef.current = norm;
      void openPrejoinByCode(norm);
    }
  }, [codeQueryParam, openPrejoinByCode]);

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

  const filteredInvitable = useMemo(() => {
    const q = formInviteSearch.trim().toLowerCase();
    const list = q
      ? invitableUsers.filter(
          (u) =>
            u.fullName.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q) ||
            u.role.toLowerCase().includes(q)
        )
      : invitableUsers;
    return list.slice(0, 60);
  }, [formInviteSearch, invitableUsers]);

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
        headers: { "Content-Type": "application/json" },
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

      router.replace(`/meetings/local?code=${encodeURIComponent(created.roomCode)}`);
      void openPrejoinByCode(created.roomCode);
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

    setJoiningNow(true);
    setPrejoinJoinError(null);
    stopPrejoinMedia();
    setMode("live");

    const res = await rtc.joinRoom({
      roomCode: prejoinRoom.roomCode,
      displayName: prejoinDisplayName.trim() || currentUser?.fullName,
      passcode: prejoinPasscode.trim() || undefined,
      initialCameraEnabled: wantCam,
      initialMicEnabled: wantMic,
      cameraDeviceId: camId,
      micDeviceId: micId,
      speakerDeviceId: spkId,
      initialBackground: bgToApply,
    });

    setJoiningNow(false);
    if (!res?.ok) {
      setMode("prejoin");
      setPrejoinJoinError(res?.error || "Gagal masuk ke Kelas Online Local.");
    }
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

  const handleLeaveLive = async () => {
    const ok = await confirm({
      title: "Keluar dari Kelas Online Local?",
      message: "Waktu keluar dan durasi kehadiran Anda akan tercatat otomatis di data absensi.",
      confirmLabel: "Ya, Keluar",
      cancelLabel: "Tetap di Sini",
      variant: "warning",
    });
    if (!ok) return;
    await rtc.leaveRoom();
    setMode("hub");
    void fetchHubData();
  };

  const handleEndLiveForEveryone = async () => {
    const ok = await confirm({
      title: "Akhiri Kelas Untuk Semua Peserta?",
      message:
        "Seluruh peserta akan dikeluarkan dan sesi absensi serta durasi kelas akan ditutup final.",
      confirmLabel: "Ya, Akhiri Semua",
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
        <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-full border-4 border-blue-500 border-t-transparent animate-spin" />
          <div className="space-y-1">
            <h2 className="text-lg font-bold">Menghubungkan Kelas Online Local...</h2>
            <p className="text-xs text-slate-400">
              Menyiapkan koneksi WebRTC P2P dan mencatat absensi masuk Anda.
            </p>
          </div>
        </div>
      );
    }

    if (rtc.phase === "waiting") {
      return (
        <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-blue-500/15 border border-blue-500/35 text-blue-400 flex items-center justify-center">
            <Clock className="w-8 h-8 animate-pulse" />
          </div>
          <div className="space-y-1 max-w-md">
            <h2 className="text-xl font-bold">Menunggu Persetujuan Host (Waiting Room)</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              {rtc.phaseMessage || "Anda akan otomatis masuk ke kelas setelah Host mengizinkan."}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await rtc.leaveRoom();
              setMode("hub");
            }}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold"
          >
            Batalkan & Kembali
          </button>
        </div>
      );
    }

    if (rtc.phase === "kicked" || rtc.phase === "ended" || rtc.phase === "rejected" || rtc.phase === "error") {
      const activeCode = rtc.room?.roomCode || prejoinRoom?.roomCode || "";
      return (
        <div className="fixed inset-0 z-50 bg-slate-950/95 text-white overflow-y-auto p-4 sm:p-8 flex items-center justify-center">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-2xl my-auto">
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
                <p className="text-xs text-slate-400 leading-relaxed">{rtc.phaseMessage}</p>
              </div>
            </div>

            {activeCode && (rtc.phase === "ended" || rtc.phase === "kicked") && (
              <LocalAttendanceDrawer roomCode={activeCode} compact dark />
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode("hub");
                  void fetchHubData();
                }}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white"
              >
                Kembali ke Kelas Online Local
              </button>
            </div>
          </div>
        </div>
      );
    }

    const activeRoom = rtc.room;
    if (!activeRoom) return null;

    const isHost =
      activeRoom.hostUserId === currentUser?.id ||
      currentUser?.role === "kepala_admin" ||
      currentUser?.role === "admin";
    const meLive = rtc.liveParticipants.find((p) => p.isLocal);
    const canShare = Boolean(activeRoom.canModerate || meLive?.canShareScreen);
    const canChat = Boolean(activeRoom.allowParticipantChat || activeRoom.canModerate);

    const participantCount = rtc.liveParticipants.length;
    const gridColsClass =
      participantCount <= 1
        ? "grid-cols-1 max-w-4xl mx-auto"
        : participantCount === 2
          ? "grid-cols-1 md:grid-cols-2"
          : participantCount <= 4
            ? "grid-cols-1 sm:grid-cols-2"
            : participantCount <= 6
              ? "grid-cols-2 lg:grid-cols-3"
              : "grid-cols-2 md:grid-cols-3 xl:grid-cols-4";

    return (
      <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col overflow-hidden">
        {/* Live Header */}
        <header className="shrink-0 h-14 px-3 sm:px-5 bg-slate-950/95 border-b border-slate-800/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-blue-600/20 border border-blue-500/40 p-1 flex items-center justify-center shrink-0">
              <img src="/logo.png" alt="MEGAVISION" className="w-full h-full object-contain" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-xs sm:text-sm font-bold truncate">{activeRoom.roomName}</h1>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold shrink-0 inline-flex items-center gap-1">
                  <Radio className="w-2.5 h-2.5 animate-pulse" /> Local WebRTC
                </span>
                {activeRoom.isLocked && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0">
                    <Lock className="w-2.5 h-2.5" /> Terkunci
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span className="font-mono text-slate-300">{activeRoom.roomCode}</span>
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
              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden sm:inline">Salin Link</span>
            </button>
          </div>
        </header>

        {/* Main Video Stage + Side Panel */}
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <main className="flex-1 min-w-0 p-2.5 sm:p-4 flex flex-col overflow-hidden relative">
            {/* Floating Emoji Reactions Banner */}
            {rtc.reactions.length > 0 && (
              <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 z-30 flex flex-wrap justify-center gap-2 max-w-[90%]">
                {rtc.reactions.slice(-6).map((r) => (
                  <div
                    key={r.id}
                    className="px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700 shadow-2xl flex items-center gap-1.5 text-xs animate-bounce"
                  >
                    <span className="text-base">{r.emoji}</span>
                    <span className="font-semibold text-white">{r.senderName}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Layout 1: Active Screen Share Presentation */}
            {activeScreenSharer && activeScreenSharer.screenStream ? (
              <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3">
                <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                  <LocalScreenShareStage
                    presenterName={activeScreenSharer.displayName}
                    isLocalPresenter={activeScreenSharer.isLocal}
                    stream={activeScreenSharer.screenStream}
                    speakerDeviceId={rtc.selectedSpeakerId}
                  />
                </div>
                <div className="h-32 lg:h-full lg:w-64 xl:w-72 shrink-0 flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto pr-1">
                  {rtc.liveParticipants.map((p) => (
                    <div key={p.identity} className="w-44 lg:w-full h-full lg:h-36 shrink-0">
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
              /* Layout 2: Spotlight / Pinned Stage */
              (() => {
                const mainTarget =
                  pinnedParticipant ||
                  rtc.liveParticipants.find((p) => p.isSpeaking && !p.isLocal) ||
                  rtc.liveParticipants[0];
                const others = rtc.liveParticipants.filter(
                  (p) => p.identity !== mainTarget.identity
                );
                return (
                  <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3">
                    <div className="flex-1 min-w-0 min-h-0">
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
                    {others.length > 0 && (
                      <div className="h-32 lg:h-full lg:w-64 shrink-0 flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto">
                        {others.map((p) => (
                          <div key={p.identity} className="w-44 lg:w-full h-full lg:h-36 shrink-0">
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
              /* Layout 3: Multi-participant Grid */
              <div className={`flex-1 min-h-0 w-full grid gap-3 auto-rows-fr ${gridColsClass}`}>
                {rtc.liveParticipants.map((p) => (
                  <LocalParticipantTile
                    key={p.identity}
                    participant={p}
                    isPinned={pinnedIdentity === p.identity}
                    speakerDeviceId={rtc.selectedSpeakerId}
                    reactions={rtc.reactions}
                    onTogglePin={(id) =>
                      setPinnedIdentity((prev) => (prev === id ? null : id))
                    }
                  />
                ))}
              </div>
            )}
          </main>

          {/* Right Collapsible Sidebar: Peserta / Chat / Absensi & Log */}
          {sidebarOpen && (
            <aside className="fixed inset-x-0 bottom-[72px] top-14 z-40 lg:static lg:inset-auto lg:w-80 xl:w-96 shrink-0 bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 flex flex-col">
              <div className="shrink-0 px-3 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/60">
                <div className="grid grid-cols-3 gap-1 flex-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleOpenLiveTab("participants")}
                    className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition ${
                      sidebarTab === "participants"
                        ? "bg-blue-600 text-white"
                        : "text-slate-400 hover:text-white"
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
                        ? "bg-blue-600 text-white"
                        : "text-slate-400 hover:text-white"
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
                        ? "bg-blue-600 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Absen</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
                  title="Tutup Panel"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tab 1: Participants & Host/Moderator Moderation */}
              {sidebarTab === "participants" && (
                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={participantSearch}
                      onChange={(e) => setParticipantSearch(e.target.value)}
                      placeholder="Cari peserta..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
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
                          className="rounded-lg bg-slate-950/75 border border-slate-800 p-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">{wp.displayName}</p>
                            <p className="text-[10px] text-slate-400 truncate">@{wp.username}</p>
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
                    <div className="rounded-xl border border-blue-500/35 bg-blue-500/10 p-3 space-y-1.5">
                      <div className="text-xs font-bold text-blue-300 flex items-center gap-1.5">
                        <Hand className="w-3.5 h-3.5 text-amber-400" />
                        <span>Antrean Angkat Tangan ({raisedHandQueue.length})</span>
                      </div>
                      {raisedHandQueue.map((hp, i) => (
                        <div
                          key={hp.identity}
                          className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs"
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
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-slate-200 shrink-0"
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
                          className="rounded-xl bg-slate-950/75 border border-slate-800 p-2.5 space-y-2"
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
                                    <Shield className="w-3 h-3 text-sky-400 shrink-0" />
                                  )}
                                </div>
                                <p className="text-[10px] text-slate-400">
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
                                <Camera className="w-3.5 h-3.5 text-blue-400" />
                              ) : (
                                <CameraOff className="w-3.5 h-3.5 text-slate-500" />
                              )}
                            </div>
                          </div>

                          {canManageTarget && (
                            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80">
                              {p.isMicEnabled && (
                                <button
                                  type="button"
                                  onClick={() => void rtc.moderateParticipant(p.identity, "mute")}
                                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-amber-600 text-[10px] font-semibold inline-flex items-center gap-1 transition"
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
                                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold"
                                >
                                  Turunkan Tangan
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
                                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold inline-flex items-center gap-1"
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
                                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-sky-700 text-[10px] font-semibold inline-flex items-center gap-1"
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
                                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold"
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
                                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-amber-600 text-[10px] font-semibold inline-flex items-center gap-1"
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
                                  ? "bg-blue-600 text-white rounded-tr-sm"
                                  : "bg-slate-800 text-slate-100 border border-slate-700 rounded-tl-sm"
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
                      className="absolute bottom-16 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-blue-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 shadow-lg"
                    >
                      <ArrowDown className="w-3 h-3" /> Pesan baru
                    </button>
                  )}

                  {emojiStripOpen && canChat && (
                    <div className="shrink-0 px-3 py-2 border-t border-slate-800 bg-slate-950 flex flex-wrap gap-1">
                      {CHAT_QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => setChatInput((p) => `${p}${em}`)}
                          className="w-7 h-7 rounded-lg hover:bg-slate-800 text-sm flex items-center justify-center"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={handleSendChat}
                    className="shrink-0 p-2.5 border-t border-slate-800 bg-slate-950/90 flex items-center gap-2"
                  >
                    {!canChat ? (
                      <div className="w-full text-center text-[11px] text-slate-400 py-1.5">
                        Chat peserta sedang dinonaktifkan oleh Host.
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setEmojiStripOpen((v) => !v)}
                          className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
                        >
                          <Smile className="w-4 h-4" />
                        </button>
                        <input
                          type="text"
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          maxLength={1500}
                          placeholder="Tulis pesan..."
                          className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="submit"
                          disabled={rtc.sendingMessage || !chatInput.trim()}
                          className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white"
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
                <div className="flex-1 min-h-0 overflow-y-auto p-3">
                  <LocalAttendanceDrawer roomCode={activeRoom.roomCode} dark />
                </div>
              )}
            </aside>
          )}
        </div>

        {/* Bottom Google Meet / Zoom-Style Control Bar */}
        <footer className="shrink-0 px-3 sm:px-5 py-2.5 bg-slate-950/95 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 relative z-40">
          {/* Left: Layout & Devices */}
          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLayoutMode((m) => (m === "grid" ? "spotlight" : "grid"))}
              className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-blue-400" />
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
                className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
                title="Pengaturan Kamera, Mic & Speaker"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {devicesOpen && (
                <div className="absolute bottom-12 left-0 w-72 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-3 space-y-2.5 text-xs">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                      Kamera
                    </label>
                    <select
                      value={rtc.selectedCameraId}
                      onChange={(e) => void rtc.selectCameraDevice(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white"
                    >
                      {cameras.map((c) => (
                        <option key={c.deviceId} value={c.deviceId}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                      Mikrofon
                    </label>
                    <select
                      value={rtc.selectedMicId}
                      onChange={(e) => void rtc.selectMicDevice(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white"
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
                      <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                        Speaker
                      </label>
                      <select
                        value={rtc.selectedSpeakerId}
                        onChange={(e) => rtc.setSelectedSpeakerId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white"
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
            {/* Mic On / Off */}
            <button
              type="button"
              onClick={() => void rtc.toggleMic()}
              title={rtc.micEnabled ? "Matikan Mikrofon" : "Nyalakan Mikrofon"}
              className={`h-11 px-4 rounded-2xl font-semibold text-xs inline-flex items-center gap-2 transition ${
                rtc.micEnabled
                  ? "bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                  : "bg-rose-600 hover:bg-rose-500 text-white"
              }`}
            >
              {rtc.micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              <span className="hidden sm:inline">{rtc.micEnabled ? "Mic On" : "Mic Off"}</span>
            </button>

            {/* Camera On / Off */}
            <button
              type="button"
              onClick={() => void rtc.toggleCamera()}
              title={rtc.cameraEnabled ? "Matikan Kamera" : "Nyalakan Kamera"}
              className={`h-11 px-4 rounded-2xl font-semibold text-xs inline-flex items-center gap-2 transition ${
                rtc.cameraEnabled
                  ? "bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                  : "bg-rose-600 hover:bg-rose-500 text-white"
              }`}
            >
              {rtc.cameraEnabled ? (
                <Camera className="w-4 h-4" />
              ) : (
                <CameraOff className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">
                {rtc.cameraEnabled ? "Cam On" : "Cam Off"}
              </span>
            </button>

            {/* Virtual Camera Background */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setBgPopoverOpen((v) => !v);
                  setReactionsOpen(false);
                  setHostMenuOpen(false);
                  setDevicesOpen(false);
                }}
                title="Atur Background Kamera Virtual"
                className={`h-11 px-3.5 rounded-2xl font-semibold text-xs inline-flex items-center gap-1.5 border transition ${
                  rtc.bgSelection.preset !== "none" || bgPopoverOpen
                    ? "bg-blue-600 border-blue-400 text-white"
                    : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100"
                }`}
              >
                <Sparkles className="w-4 h-4" />
                <span className="hidden md:inline">Background</span>
              </button>

              {bgPopoverOpen && (
                <div className="absolute bottom-13 left-1/2 -translate-x-1/2 w-80 max-w-[92vw] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-3.5">
                  <VirtualBackgroundPicker
                    selection={rtc.bgSelection}
                    dark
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
                  : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100"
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

            {/* Raise Hand */}
            <button
              type="button"
              onClick={() => void rtc.toggleRaiseHand()}
              title="Angkat Tangan"
              className={`h-11 px-3.5 rounded-2xl font-semibold text-xs inline-flex items-center gap-1.5 border transition ${
                rtc.handRaised
                  ? "bg-amber-500 border-amber-300 text-slate-950"
                  : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100"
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
                className="h-11 px-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs inline-flex items-center gap-1.5"
              >
                <Smile className="w-4 h-4" />
                <span className="hidden lg:inline">Reaksi</span>
              </button>

              {reactionsOpen && (
                <div className="absolute bottom-13 left-1/2 -translate-x-1/2 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-2 flex items-center gap-1">
                  {MEETING_REACTIONS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        void rtc.sendReaction(item.key);
                        setReactionsOpen(false);
                      }}
                      title={item.label}
                      className="w-10 h-10 rounded-xl hover:bg-slate-800 text-xl flex items-center justify-center transition hover:scale-110"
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
                  className="h-11 px-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-blue-500/40 text-blue-300 font-semibold text-xs inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span className="hidden xl:inline">Kontrol Host</span>
                </button>

                {hostMenuOpen && (
                  <div className="absolute bottom-13 right-0 w-64 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-2 space-y-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        void rtc.muteAll();
                        setHostMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left"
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
                      className="w-full px-3 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left"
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
                      className="w-full px-3 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left"
                    >
                      <ShieldCheck className="w-4 h-4 text-sky-400" />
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
                      className="w-full px-3 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left"
                    >
                      <MonitorUp className="w-4 h-4 text-blue-400" />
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
                      className="w-full px-3 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left"
                    >
                      <MessageSquare className="w-4 h-4 text-violet-400" />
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
                  ? "bg-blue-600 border-blue-500 text-white"
                  : "bg-slate-900 border-slate-700 text-slate-300"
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
                  ? "bg-blue-600 border-blue-500 text-white"
                  : "bg-slate-900 border-slate-700 text-slate-300"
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
                  ? "bg-blue-600 border-blue-500 text-white"
                  : "bg-slate-900 border-slate-700 text-slate-300"
              }`}
              title="Absensi & Log Keluar-Masuk"
            >
              <ClipboardCheck className="w-4 h-4" />
            </button>
          </div>
        </footer>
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
              router.replace("/meetings/local");
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Daftar Kelas Online Local</span>
          </button>

          {prejoinRoom && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAttendanceModalRoom(prejoinRoom)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-blue-600" />
                <span>Data Absensi & Log</span>
              </button>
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
            <div className="w-9 h-9 rounded-full border-4 border-blue-600 border-t-transparent animate-spin mx-auto" />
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
                router.replace("/meetings/local");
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

              <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
                <video
                  ref={previewVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover -scale-x-100 transition-opacity ${
                    previewCamOn ? "opacity-100" : "opacity-0 pointer-events-none"
                  }`}
                />
                {!previewCamOn && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-400">
                    <div
                      className={`w-16 h-16 rounded-full bg-gradient-to-br ${getAvatarGradient(
                        currentUser?.id || "local"
                      )} text-white text-xl font-bold flex items-center justify-center`}
                    >
                      {getInitials(prejoinDisplayName || currentUser?.fullName || "U")}
                    </div>
                    <p className="text-xs text-slate-300 font-medium">Kamera dimatikan</p>
                  </div>
                )}

                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void togglePrejoinMic()}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md border transition ${
                      previewMicOn
                        ? "bg-slate-900/85 border-slate-600 text-white"
                        : "bg-rose-600 border-rose-400 text-white"
                    }`}
                  >
                    {previewMicOn ? (
                      <Mic className="w-3.5 h-3.5" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5" />
                    )}
                    <span>{previewMicOn ? "Mic Aktif" : "Mic Mati"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void togglePrejoinCamera()}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md border transition ${
                      previewCamOn
                        ? "bg-slate-900/85 border-slate-600 text-white"
                        : "bg-rose-600 border-rose-400 text-white"
                    }`}
                  >
                    {previewCamOn ? (
                      <Camera className="w-3.5 h-3.5" />
                    ) : (
                      <CameraOff className="w-3.5 h-3.5" />
                    )}
                    <span>{previewCamOn ? "Cam Aktif" : "Cam Mati"}</span>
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
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center space-y-3">
                  <CheckCircle2 className="w-7 h-7 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-600">
                    Sesi kelas ini sudah ditutup. Anda dapat meninjau data absensi dan durasi
                    kehadiran.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAttendanceModalRoom(prejoinRoom)}
                    className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    Lihat Data Absensi & Log Sesi
                  </button>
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
                    disabled={joiningNow || !webRtcSupported || (prejoinRoom.isLocked && !prejoinRoom.canModerate)}
                    onClick={() => void handleStartJoinLive()}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition"
                  >
                    <Video className="w-4 h-4" />
                    <span>
                      {joiningNow
                        ? "Menghubungkan..."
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

        {/* Attendance modal inside prejoin if requested */}
        {attendanceModalRoom && (
          <ModalPortal onClose={() => setAttendanceModalRoom(null)}>
            <div
              className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Data Absensi Otomatis • {attendanceModalRoom.roomName}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">{attendanceModalRoom.roomCode}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttendanceModalRoom(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <LocalAttendanceDrawer roomCode={attendanceModalRoom.roomCode} />
            </div>
          </ModalPortal>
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
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
              <Radio className="w-3 h-3 animate-pulse" />
              <span>WebRTC Lokal In-App • Absensi Otomatis</span>
            </div>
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
            {canCreate && (
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setCreateModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-xs transition"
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
              <RefreshCw className={`w-4 h-4 ${loadingHub ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Join via Code + KPI Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-slate-100 items-center">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!quickJoinCode.trim()) return;
              void openPrejoinByCode(quickJoinCode);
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-52 rounded-2xl bg-white border border-slate-200 animate-pulse p-5" />
          ))}
        </div>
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
                {r.roomStatus !== "ended" ? (
                  <button
                    type="button"
                    onClick={() => void openPrejoinByCode(r.roomCode)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>{r.roomStatus === "active" ? "Gabung" : "Masuk"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAttendanceModalRoom(r)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5 text-blue-600" />
                    <span>Lihat Absensi & Log</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setAttendanceModalRoom(r)}
                  title="Data Absensi & Log Keluar-Masuk"
                  className="w-9 h-9 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center shrink-0"
                >
                  <ClipboardCheck className="w-4 h-4 text-blue-600" />
                </button>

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
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      Pilih Peserta Tertentu yang Diundang ({formAllowedUserIds.length} dipilih)
                    </span>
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
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={formInviteSearch}
                      onChange={(e) => setFormInviteSearch(e.target.value)}
                      placeholder="Cari nama, email, atau peran peserta..."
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
                              {u.email} • {u.role}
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

      {/* Modal: Data Absensi Otomatis & Log Keluar-Masuk */}
      {attendanceModalRoom && (
        <ModalPortal onClose={() => setAttendanceModalRoom(null)}>
          <div
            className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4 max-h-[88dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Data Absensi Otomatis • {attendanceModalRoom.roomName}
                </h3>
                <p className="text-xs text-slate-500 font-mono">{attendanceModalRoom.roomCode}</p>
              </div>
              <button
                type="button"
                onClick={() => setAttendanceModalRoom(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <LocalAttendanceDrawer roomCode={attendanceModalRoom.roomCode} />
          </div>
        </ModalPortal>
      )}
    </div>
  );
}

export default function KelasOnlineLocalPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 flex flex-col items-center justify-center gap-3">
          <div className="w-10 h-10 rounded-full border-4 border-blue-600 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-500">Memuat Kelas Online Local...</p>
        </div>
      }
    >
      <KelasOnlineLocalWorkspaceInner />
    </Suspense>
  );
}
