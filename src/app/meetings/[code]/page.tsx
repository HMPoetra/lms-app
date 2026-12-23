"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ContentLoading, OpenBookAnimation } from "@/components/loading";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  KeyRound,
  Lock,
  Mic,
  MicOff,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  Video,
  Volume2,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  getAvatarGradient,
  getInitials,
  VirtualRoomDTO,
} from "@/lib/meeting-types";
import { withCsrfHeaders } from "@/lib/client-csrf";
import {
  buildMeetingInviteUrl,
  savePreJoinPreferences,
} from "@/lib/meeting-client-prefs";

interface MediaDeviceOption {
  deviceId: string;
  label: string;
}

function PreJoinLobbyPageInner() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isDedicatedMeetingTab = searchParams?.get("tab") === "meeting";
  const { currentUser, isAuthenticated, isStoreHydrated } = useLMS();
  const { notify } = useFeedback();

  const roomCode = decodeURIComponent(String(params?.code || "")).toUpperCase();

  const [room, setRoom] = useState<VirtualRoomDTO | null>(null);
  const [livekitConfigured, setLivekitConfigured] = useState(true);
  const [missingVars, setMissingVars] = useState<string[]>([]);
  const [loadingRoom, setLoadingRoom] = useState(true);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [requiresLogin, setRequiresLogin] = useState(false);

  // User inputs
  const [displayName, setDisplayName] = useState(
    isAuthenticated ? currentUser?.fullName || "" : ""
  );
  const [passcode, setPasscode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [waitingState, setWaitingState] = useState<"none" | "waiting" | "rejected">("none");

  // Privacy-first media state (OFF by default until explicit user consent!)
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [permissionNotice, setPermissionNotice] = useState<string | null>(null);
  const [browserSupported, setBrowserSupported] = useState(true);
  const [speakerSupported, setSpeakerSupported] = useState(false);

  const [cameras, setCameras] = useState<MediaDeviceOption[]>([]);
  const [mics, setMics] = useState<MediaDeviceOption[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [selectedMicId, setSelectedMicId] = useState("");
  const [selectedSpeakerId, setSelectedSpeakerId] = useState("");
  const [micLevel, setMicLevel] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (isAuthenticated && currentUser?.fullName && !displayName) {
      setDisplayName(currentUser.fullName);
    }
  }, [isAuthenticated, currentUser?.fullName, displayName]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const supported = Boolean(
      typeof RTCPeerConnection !== "undefined" &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function"
    );
    setBrowserSupported(supported);
    setSpeakerSupported(
      typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype
    );
  }, []);

  const fetchRoomInfo = useCallback(async () => {
    if (!roomCode) return;
    setLoadingRoom(true);
    setRoomError(null);
    setRequiresLogin(false);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (res.status === 401 || data?.requiresLogin) {
        setRequiresLogin(true);
        router.replace(`/login?next=${encodeURIComponent(`/meetings/${roomCode}`)}`);
        return;
      }
      if (!res.ok || !data.ok) {
        setRoomError(data.error || "Ruang Kelas Online tidak ditemukan.");
        setRoom(null);
        return;
      }
      setRoom(data.room);
      if (typeof data.guestName === "string" && data.guestName.trim()) {
        setDisplayName((prev) => prev || data.guestName);
      }
      setLivekitConfigured(Boolean(data.livekit?.configured));
      setMissingVars(Array.isArray(data.livekit?.missingVars) ? data.livekit.missingVars : []);
      if (data.room?.myStatus === "waiting") {
        setWaitingState("waiting");
      } else if (data.room?.myStatus === "rejected") {
        setWaitingState("rejected");
      }
    } catch {
      setRoomError("Gagal menghubungi server Kelas Online. Periksa koneksi internet Anda.");
    } finally {
      setLoadingRoom(false);
    }
  }, [roomCode, router]);

  useEffect(() => {
    if (isStoreHydrated && !isAuthenticated && roomCode) {
      router.replace(`/login?next=${encodeURIComponent(`/meetings/${roomCode}`)}`);
      return;
    }
    fetchRoomInfo();
  }, [fetchRoomInfo, isAuthenticated, isStoreHydrated, roomCode, router]);

  useEffect(() => {
    if (!room || room.roomStatus === "ended" || room.canModerate) return;
    if (room.hasActiveHost && !room.isLocked) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (res.ok && data.ok && data.room) {
          setRoom(data.room);
        }
      } catch {
        // ignore poll failure
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [room, roomCode]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const camList = list
        .filter((d) => d.kind === "videoinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Kamera ${idx + 1}`,
        }));
      const micList = list
        .filter((d) => d.kind === "audioinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Mikrofon ${idx + 1}`,
        }));
      const spkList = list
        .filter((d) => d.kind === "audiooutput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Speaker ${idx + 1}`,
        }));

      setCameras(camList);
      setMics(micList);
      setSpeakers(spkList);

      setSelectedCameraId((prev) => prev || camList[0]?.deviceId || "");
      setSelectedMicId((prev) => prev || micList[0]?.deviceId || "");
      setSelectedSpeakerId((prev) => prev || spkList[0]?.deviceId || "");
    } catch {
      // ignore enumeration errors prior to permission
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    const handler = () => refreshDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", handler);
    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", handler);
    };
  }, [refreshDevices]);

  const stopCameraStream = useCallback(() => {
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach((t) => t.stop());
      videoStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopAudioStream = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
    }
    setMicLevel(0);
  }, []);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      stopCameraStream();
      stopAudioStream();
    };
  }, [stopCameraStream, stopAudioStream]);

  const explainMediaError = (err: unknown, deviceLabel: string): string => {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return `Izin akses ${deviceLabel} ditolak browser. Klik ikon gembok di address bar lalu izinkan akses ${deviceLabel} dan coba lagi.`;
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return `Perangkat ${deviceLabel} tidak ditemukan pada perangkat Anda.`;
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return `${deviceLabel} sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.`;
    }
    if (name === "OverconstrainedError") {
      return `Pengaturan ${deviceLabel} yang dipilih tidak tersedia. Pilih perangkat lain.`;
    }
    return `Gagal mengakses ${deviceLabel}. Pastikan browser mendukung WebRTC dan halaman berjalan di HTTPS / localhost.`;
  };

  const startCamera = useCallback(
    async (deviceId?: string) => {
      if (!browserSupported) {
        setPermissionNotice("Browser ini tidak mendukung WebRTC kamera/mikrofon.");
        return;
      }
      setPermissionNotice(null);
      stopCameraStream();
      try {
        const constraints: MediaStreamConstraints = {
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
          audio: false,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        videoStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        const trackSettings = stream.getVideoTracks()[0]?.getSettings();
        if (trackSettings?.deviceId) {
          setSelectedCameraId(trackSettings.deviceId);
        }
        setCameraOn(true);
        await refreshDevices();
      } catch (err) {
        setCameraOn(false);
        setPermissionNotice(explainMediaError(err, "kamera"));
      }
    },
    [browserSupported, refreshDevices, stopCameraStream]
  );

  const startMic = useCallback(
    async (deviceId?: string) => {
      if (!browserSupported) {
        setPermissionNotice("Browser ini tidak mendukung WebRTC mikrofon.");
        return;
      }
      setPermissionNotice(null);
      stopAudioStream();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: {
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        audioStreamRef.current = stream;
        const trackSettings = stream.getAudioTracks()[0]?.getSettings();
        if (trackSettings?.deviceId) {
          setSelectedMicId(trackSettings.deviceId);
        }
        setMicOn(true);
        await refreshDevices();

        // Real-time Microphone Level Meter via Web Audio API
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const buffer = new Uint8Array(analyser.frequencyBinCount);

          const updateLevel = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteTimeDomainData(buffer);
            let sum = 0;
            for (let i = 0; i < buffer.length; i++) {
              const v = (buffer[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buffer.length);
            setMicLevel(Math.min(100, Math.round(rms * 320)));
            rafRef.current = requestAnimationFrame(updateLevel);
          };
          updateLevel();
        }
      } catch (err) {
        setMicOn(false);
        setPermissionNotice(explainMediaError(err, "mikrofon"));
      }
    },
    [browserSupported, refreshDevices, stopAudioStream]
  );

  const handleToggleCamera = () => {
    if (cameraOn) {
      stopCameraStream();
      setCameraOn(false);
    } else {
      startCamera(selectedCameraId || undefined);
    }
  };

  const handleToggleMic = () => {
    if (micOn) {
      stopAudioStream();
      setMicOn(false);
    } else {
      startMic(selectedMicId || undefined);
    }
  };

  const handleTestSpeaker = async () => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const dest = ctx.createMediaStreamDestination();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(dest);

      const audioEl = new Audio();
      audioEl.srcObject = dest.stream;
      if (
        speakerSupported &&
        selectedSpeakerId &&
        typeof (audioEl as unknown as { setSinkId?: (id: string) => Promise<void> }).setSinkId ===
          "function"
      ) {
        await (audioEl as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId(
          selectedSpeakerId
        );
      }
      await audioEl.play();
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
      setTimeout(() => {
        ctx.close().catch(() => undefined);
      }, 450);
    } catch {
      notify({
        type: "info",
        title: "Tes Speaker",
        message: "Pastikan volume perangkat aktif dan browser mengizinkan pemutaran audio.",
        category: "Meeting",
      });
    }
  };

  // Waiting room polling until Host admits or rejects
  useEffect(() => {
    if (waitingState !== "waiting" || !room) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(room.roomCode)}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok || !data.ok) return;
        const nextStatus = data.room?.myStatus;
        if (data.room?.roomStatus === "ended") {
          setRoom(data.room);
          setWaitingState("none");
          setJoinError("Meeting telah diakhiri oleh Host.");
          return;
        }
        if (nextStatus === "admitted" || nextStatus === "joined") {
          stopCameraStream();
          stopAudioStream();
          savePreJoinPreferences(room.roomCode, {
            displayName: displayName.trim() || currentUser?.fullName || "Peserta",
            cameraEnabled: cameraOn,
            microphoneEnabled: micOn,
            cameraDeviceId: selectedCameraId,
            microphoneDeviceId: selectedMicId,
            speakerDeviceId: selectedSpeakerId,
            passcode: passcode.trim() || undefined,
          });
          const liveTarget = isDedicatedMeetingTab
            ? `/meetings/${encodeURIComponent(room.roomCode)}/live`
            : `/meetings/${encodeURIComponent(room.roomCode)}/live?tab=meeting`;
          if (isDedicatedMeetingTab) {
            router.push(liveTarget);
          } else {
            const opened = window.open(liveTarget, "_blank", "noopener,noreferrer");
            if (!opened) router.push(liveTarget);
          }
        } else if (nextStatus === "rejected") {
          setWaitingState("rejected");
        }
      } catch {
        // retry on next tick
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [
    waitingState,
    room,
    router,
    displayName,
    currentUser?.fullName,
    cameraOn,
    micOn,
    selectedCameraId,
    selectedMicId,
    selectedSpeakerId,
    passcode,
    stopCameraStream,
    stopAudioStream,
    isDedicatedMeetingTab,
  ]);

  const handleJoinMeeting = async () => {
    if (!room || joining) return;
    setJoinError(null);

    const cleanName = (
      displayName.trim() || (isAuthenticated ? currentUser?.fullName || "" : "")
    ).trim();
    if (cleanName.length < 2) {
      setJoinError("Masukkan Nama Tampilan Anda (minimal 2 karakter) untuk bergabung.");
      return;
    }

    setJoining(true);

    savePreJoinPreferences(room.roomCode, {
      displayName: cleanName,
      cameraEnabled: cameraOn,
      microphoneEnabled: micOn,
      cameraDeviceId: selectedCameraId,
      microphoneDeviceId: selectedMicId,
      speakerDeviceId: selectedSpeakerId,
      passcode: passcode.trim() || undefined,
    });

    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(room.roomCode)}/token`, {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          displayName: cleanName,
          passcode: passcode.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.status === 401 || data?.requiresLogin) {
        router.replace(`/login?next=${encodeURIComponent(`/meetings/${room.roomCode}`)}`);
        return;
      }
      if (!res.ok || !data.ok) {
        setJoinError(data.error || "Tidak dapat bergabung ke ruang Kelas Online.");
        return;
      }

      if (data.status === "waiting") {
        setWaitingState("waiting");
        return;
      }

      // Release preview streams cleanly before LiveKit Room takes over media tracks
      stopCameraStream();
      stopAudioStream();
      const liveTarget = isDedicatedMeetingTab
        ? `/meetings/${encodeURIComponent(room.roomCode)}/live`
        : `/meetings/${encodeURIComponent(room.roomCode)}/live?tab=meeting`;
      if (isDedicatedMeetingTab) {
        router.push(liveTarget);
      } else {
        const opened = window.open(liveTarget, "_blank", "noopener,noreferrer");
        if (!opened) {
          router.push(liveTarget);
        }
      }
    } catch {
      setJoinError("Gagal terhubung ke server meeting. Periksa jaringan internet Anda.");
    } finally {
      setJoining(false);
    }
  };

  if (loadingRoom) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="max-w-3xl w-full">
          <ContentLoading
            size="lg"
            title={`Memuat ruang Kelas Online ${roomCode}...`}
            subtitle="Memeriksa otorisasi peserta dan status sesi kelas..."
            statusText="Menyiapkan ruang Kelas Online..."
          />
        </div>
      </div>
    );
  }

  if (roomError || !room) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="max-w-xl w-full bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-4 shadow-sm">
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-slate-900">
              {requiresLogin ? "Login Diperlukan untuk Kelas Online" : "Kelas Online Tidak Dapat Diakses"}
            </h1>
            <p className="text-xs text-slate-500">{roomError || "Room tidak ditemukan."}</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {requiresLogin && (
              <Link
                href={`/login?next=${encodeURIComponent(`/meetings/${roomCode}`)}`}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                Login Akun LMS
              </Link>
            )}
            <Link
              href={isAuthenticated ? "/meetings" : "/"}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
            >
              {isAuthenticated ? "Kembali ke Daftar Kelas Online" : "Ke Beranda"}
            </Link>
            <button
              type="button"
              onClick={fetchRoomInfo}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
            >
              Coba Lagi
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/meetings"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Daftar Kelas Online</span>
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/meetings/${encodeURIComponent(room.roomCode)}/detail`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <ClipboardList className="w-3.5 h-3.5 text-blue-600" />
            <span>Detail & Absensi</span>
          </Link>

          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(buildMeetingInviteUrl(room.roomCode));
                notify({
                  type: "success",
                  title: "Tautan Disalin",
                  message: `Link Kelas Online ${room.roomCode} berhasil disalin.`,
                  category: "Kelas Online",
                });
              } catch {
                // ignore
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Copy className="w-3.5 h-3.5 text-blue-600" />
            <span>Salin Link ({room.roomCode})</span>
          </button>
        </div>
      </div>

      {!browserSupported && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Browser Anda tidak mendukung WebRTC (`RTCPeerConnection` / `getUserMedia`). Gunakan
            Chrome, Edge, Safari, atau Firefox versi terbaru melalui HTTPS/localhost.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Camera Preview & Device Controls */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Pre-Join Lobby • Uji Perangkat</h2>
              <p className="text-[11px] text-slate-500">
                Kamera dan mikrofon dalam kondisi mati secara default hingga Anda mengaktifkannya.
              </p>
            </div>
            {!cameraOn && !micOn && (
              <button
                type="button"
                onClick={() => {
                  startCamera(selectedCameraId || undefined);
                  startMic(selectedMicId || undefined);
                }}
                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-semibold transition shrink-0"
              >
                Aktifkan Preview
              </button>
            )}
          </div>

          {/* Video Preview Box */}
          <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover -scale-x-100 transition-opacity ${
                cameraOn ? "opacity-100" : "opacity-0 pointer-events-none"
              }`}
            />

            {!cameraOn && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-4">
                <div
                  className={`w-20 h-20 rounded-full bg-gradient-to-br ${getAvatarGradient(
                    (isAuthenticated ? currentUser?.id : "") || displayName || "guest"
                  )} text-white font-bold text-2xl flex items-center justify-center shadow-lg`}
                >
                  {getInitials(displayName || (isAuthenticated ? currentUser?.fullName : "") || "T")}
                </div>
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-white">Kamera Mati</div>
                  <div className="text-[11px] text-slate-400">
                    Klik tombol kamera di bawah untuk menyalakan preview video
                  </div>
                </div>
              </div>
            )}

            {/* Top-left Name Pill */}
            <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-900/75 backdrop-blur-sm text-white text-xs font-medium flex items-center gap-2">
              <span>{displayName.trim() || currentUser?.fullName || "Peserta"}</span>
              {micOn ? (
                <Mic className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <MicOff className="w-3.5 h-3.5 text-rose-400" />
              )}
            </div>

            {/* Bottom Controls Overlay */}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-3">
              <button
                type="button"
                onClick={handleToggleMic}
                className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg transition border ${
                  micOn
                    ? "bg-slate-800/90 hover:bg-slate-700 text-white border-slate-600"
                    : "bg-rose-600 hover:bg-rose-700 text-white border-rose-500"
                }`}
                title={micOn ? "Matikan Mikrofon" : "Aktifkan Mikrofon"}
              >
                {micOn ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={handleToggleCamera}
                className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg transition border ${
                  cameraOn
                    ? "bg-slate-800/90 hover:bg-slate-700 text-white border-slate-600"
                    : "bg-rose-600 hover:bg-rose-700 text-white border-rose-500"
                }`}
                title={cameraOn ? "Matikan Kamera" : "Aktifkan Kamera"}
              >
                {cameraOn ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Real-time Microphone Test Bar */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center gap-3">
            <Mic className={`w-4 h-4 shrink-0 ${micOn ? "text-emerald-600" : "text-slate-400"}`} />
            <div className="flex-1 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-700">Tes Level Mikrofon</span>
                <span className="text-slate-500">
                  {micOn ? (micLevel > 12 ? "Suara terdeteksi" : "Bicara untuk menguji...") : "Mikrofon nonaktif"}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-75"
                  style={{ width: `${micOn ? micLevel : 0}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleTestSpeaker}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 shrink-0"
            >
              <Volume2 className="w-3.5 h-3.5 text-blue-600" />
              Tes Speaker
            </button>
          </div>

          {permissionNotice && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{permissionNotice}</span>
            </div>
          )}

          {/* Device Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Kamera
              </label>
              <select
                value={selectedCameraId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCameraId(id);
                  if (cameraOn) startCamera(id);
                }}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:border-blue-500"
              >
                {cameras.length === 0 ? (
                  <option value="">Default Kamera</option>
                ) : (
                  cameras.map((c) => (
                    <option key={c.deviceId} value={c.deviceId}>
                      {c.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Mikrofon
              </label>
              <select
                value={selectedMicId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedMicId(id);
                  if (micOn) startMic(id);
                }}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:border-blue-500"
              >
                {mics.length === 0 ? (
                  <option value="">Default Mikrofon</option>
                ) : (
                  mics.map((m) => (
                    <option key={m.deviceId} value={m.deviceId}>
                      {m.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Speaker {!speakerSupported && "(Default Sistem)"}
              </label>
              <select
                disabled={!speakerSupported}
                value={selectedSpeakerId}
                onChange={(e) => setSelectedSpeakerId(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:border-blue-500"
              >
                {speakers.length === 0 ? (
                  <option value="">Default Speaker</option>
                ) : (
                  speakers.map((s) => (
                    <option key={s.deviceId} value={s.deviceId}>
                      {s.label}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
        </div>

        {/* Right: Room Info & Join Box */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 space-y-5">
          <div className="space-y-2 border-b border-slate-100 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                {room.roomCode}
              </span>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                  room.roomStatus === "active"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : room.roomStatus === "ended"
                      ? "bg-slate-100 text-slate-600 border border-slate-200"
                      : "bg-blue-50 text-blue-700 border border-blue-200"
                }`}
              >
                {room.roomStatus === "active"
                  ? "Meeting Aktif"
                  : room.roomStatus === "ended"
                    ? "Meeting Berakhir"
                    : "Siap Dimulai"}
              </span>
            </div>

            <h1 className="text-xl font-bold text-slate-900 leading-snug">{room.roomName}</h1>
            {room.roomDescription && (
              <p className="text-xs text-slate-500 leading-relaxed">{room.roomDescription}</p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                {room.activeParticipantCount}/{room.maxParticipants} di dalam ruang
              </span>
              <span>
                Host: <strong className="text-slate-800">{room.hostName}</strong>
              </span>
            </div>
          </div>

          {!livekitConfigured && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 space-y-1">
              <div className="font-bold">Konfigurasi LiveKit belum lengkap</div>
              <p>
                Variabel berikut belum diset di <code className="font-mono">.env.local</code>:{" "}
                <code className="font-mono">{missingVars.join(", ")}</code>.
              </p>
            </div>
          )}

          {waitingState === "waiting" ? (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-5 text-center space-y-3">
              <Clock className="w-8 h-8 text-blue-600 mx-auto animate-pulse" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-blue-950">Menunggu Persetujuan Host</h3>
                <p className="text-xs text-blue-800 leading-relaxed">
                  Ruangan ini mengaktifkan Waiting Room. Halaman akan otomatis masuk ke meeting
                  begitu Host menerima permintaan Anda.
                </p>
              </div>
            </div>
          ) : waitingState === "rejected" ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-center space-y-2">
              <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
              <h3 className="text-sm font-bold text-rose-900">Permintaan Masuk Ditolak</h3>
              <p className="text-xs text-rose-700">
                Host menolak permintaan bergabung Anda untuk sesi ini.
              </p>
            </div>
          ) : room.roomStatus === "ended" ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center space-y-3">
              <Lock className="w-8 h-8 text-rose-500 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-800">
                  Kelas Online Telah Berakhir &amp; Terkunci
                </h3>
                <p className="text-xs text-slate-500">
                  Sesi ini sudah diakhiri oleh Trainer/Host dan otomatis dikunci sehingga peserta
                  tidak dapat bergabung ulang. Anda tetap dapat meninjau rekap absensi pada halaman
                  detail sesi.
                </p>
              </div>
              <Link
                href={`/meetings/${encodeURIComponent(room.roomCode)}/detail`}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
              >
                <ClipboardList className="w-4 h-4" />
                <span>Lihat Detail Sesi &amp; History Absensi</span>
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Tampilan (Display Name){!isAuthenticated ? <span className="text-rose-500"> *</span> : null}
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Nama Anda di ruang Kelas Online"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              {room.hasPassword && !room.canModerate && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password Kelas Online <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Masukkan password ruangan"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}

              {room.waitingRoomEnabled && !room.canModerate && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-blue-600" />
                  <span>Waiting Room aktif — Host akan meninjau sebelum Anda masuk.</span>
                </div>
              )}

              {!room.canModerate && (room.isLocked || !room.hasActiveHost) && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {room.isLocked
                      ? "Sesi ruangan terkunci oleh Trainer/Host. Trainee tidak dapat masuk atau bergabung ulang."
                      : "Sesi terkunci sementara karena belum ada Trainer/Host yang masuk. Anda tidak dapat masuk sendirian."}
                  </span>
                </div>
              )}

              {joinError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-medium">
                  {joinError}
                </div>
              )}

              <button
                type="button"
                disabled={
                  joining ||
                  !browserSupported ||
                  (!room.canModerate && (room.isLocked || !room.hasActiveHost))
                }
                onClick={handleJoinMeeting}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition"
              >
                {(!room.canModerate && (room.isLocked || !room.hasActiveHost)) ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Video className="w-4 h-4" />
                )}
                <span>
                  {joining
                    ? "Menyiapkan Koneksi..."
                    : !room.canModerate && (room.isLocked || !room.hasActiveHost)
                      ? "Sesi Terkunci (Menunggu Trainer / Host)"
                      : room.waitingRoomEnabled && !room.canModerate
                        ? "Minta Bergabung (Waiting Room)"
                        : "Gabung Meeting Sekarang"}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PreJoinLobbyPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center p-4">
          <OpenBookAnimation size="md" label="Memuat Lobi Kelas Online..." />
        </div>
      }
    >
      <PreJoinLobbyPageInner />
    </Suspense>
  );
}
