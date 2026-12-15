"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Copy,
  Hand,
  LayoutGrid,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  MoreVertical,
  PhoneOff,
  Power,
  RefreshCcw,
  ShieldCheck,
  Smile,
  Square,
  SquareUser,
  Unlock,
  Users,
  VolumeX,
} from "lucide-react";
import {
  MEETING_REACTIONS,
  MeetingReactionKey,
  ScreenShareQualityMode,
  VirtualRoomDTO,
} from "@/lib/meeting-types";
import type { DeviceOption } from "./types";

interface MeetingControlBarProps {
  room: VirtualRoomDTO;
  isHost: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  canShareScreen: boolean;
  handRaised: boolean;
  sidebarOpen: boolean;
  sidebarTab: "participants" | "chat";
  unreadChatCount: number;
  participantCount: number;
  waitingCount: number;
  layoutMode: "grid" | "spotlight";
  screenShareMode: ScreenShareQualityMode;
  cameras: DeviceOption[];
  mics: DeviceOption[];
  speakers: DeviceOption[];
  selectedCameraId: string;
  selectedMicId: string;
  selectedSpeakerId: string;
  speakerSupported: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onToggleScreenShare: () => void;
  onChangeScreenShareMode: (mode: ScreenShareQualityMode) => void;
  onSendReaction: (key: MeetingReactionKey) => void;
  onToggleRaiseHand: () => void;
  onOpenSidebarTab: (tab: "participants" | "chat") => void;
  onChangeLayout: (mode: "grid" | "spotlight") => void;
  onSelectCamera: (deviceId: string) => void;
  onSelectMic: (deviceId: string) => void;
  onSelectSpeaker: (deviceId: string) => void;
  onCopyInvite: () => void;
  onMuteAll: () => void;
  onToggleLockRoom: () => void;
  onToggleWaitingRoom: () => void;
  onToggleAllowParticipantScreenShare: () => void;
  onLeaveClick: () => void;
  onEndForEveryoneClick: () => void;
  isRecording?: boolean;
  recordingSeconds?: number;
  onToggleRecording?: () => void;
}

export const MeetingControlBar: React.FC<MeetingControlBarProps> = ({
  room,
  isHost,
  micEnabled,
  cameraEnabled,
  screenSharing,
  canShareScreen,
  handRaised,
  sidebarOpen,
  sidebarTab,
  unreadChatCount,
  participantCount,
  waitingCount,
  layoutMode,
  screenShareMode,
  cameras,
  mics,
  speakers,
  selectedCameraId,
  selectedMicId,
  selectedSpeakerId,
  speakerSupported,
  onToggleMic,
  onToggleCamera,
  onSwitchCamera,
  onToggleScreenShare,
  onChangeScreenShareMode,
  onSendReaction,
  onToggleRaiseHand,
  onOpenSidebarTab,
  onChangeLayout,
  onSelectCamera,
  onSelectMic,
  onSelectSpeaker,
  onCopyInvite,
  onMuteAll,
  onToggleLockRoom,
  onToggleWaitingRoom,
  onToggleAllowParticipantScreenShare,
  onLeaveClick,
  onEndForEveryoneClick,
  isRecording = false,
  recordingSeconds = 0,
  onToggleRecording,
}) => {
  const [reactionMenuOpen, setReactionMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setReactionMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const hasMultipleCameras = cameras.length > 1;

  return (
    <div
      ref={containerRef}
      className="shrink-0 relative bg-slate-950/95 backdrop-blur-md border-t border-slate-800/90 px-2 sm:px-5 py-2.5 sm:py-3 z-30"
    >
      {/* Reaction Picker Popover */}
      {reactionMenuOpen && (
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 bg-slate-900 border border-slate-700/90 rounded-2xl p-2 shadow-2xl flex items-center gap-1 z-40">
          {MEETING_REACTIONS.map((rx) => (
            <button
              key={rx.key}
              type="button"
              onClick={() => {
                onSendReaction(rx.key);
                setReactionMenuOpen(false);
              }}
              title={rx.label}
              className="w-10 h-10 rounded-xl hover:bg-slate-800 active:scale-95 flex items-center justify-center text-xl transition"
            >
              {rx.emoji}
            </button>
          ))}
        </div>
      )}

      {/* More Settings & Moderator Controls Popover */}
      {moreMenuOpen && (
        <div className="absolute bottom-full right-3 sm:right-6 mb-2.5 w-[min(92vw,340px)] max-h-[70vh] overflow-y-auto bg-slate-900 border border-slate-700/90 rounded-2xl p-4 shadow-2xl space-y-4 text-xs text-slate-200 z-40">
          {/* Layout Mode */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Tampilan Video
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeLayout("grid")}
                className={`py-2 px-3 rounded-xl border font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                  layoutMode === "grid"
                    ? "bg-blue-600 border-blue-500 text-white"
                    : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Auto Grid
              </button>
              <button
                type="button"
                onClick={() => onChangeLayout("spotlight")}
                className={`py-2 px-3 rounded-xl border font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                  layoutMode === "spotlight"
                    ? "bg-blue-600 border-blue-500 text-white"
                    : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                }`}
              >
                <SquareUser className="w-3.5 h-3.5" />
                Spotlight
              </button>
            </div>
          </div>

          {/* Screen Share Smoothness / Quality Profile */}
          <div className="space-y-1.5 pt-2 border-t border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Optimasi Kualitas Share Screen
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: "smooth", label: "Smooth", sub: "720p 30fps" },
                  { key: "balanced", label: "HD 30fps", sub: "1080p 30fps" },
                  { key: "detail", label: "Teks Tajam", sub: "1080p Detail" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => onChangeScreenShareMode(opt.key)}
                  className={`py-1.5 px-2 rounded-xl border text-center transition ${
                    screenShareMode === opt.key
                      ? "bg-blue-600 border-blue-500 text-white"
                      : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">{opt.label}</div>
                  <div className="text-[9px] opacity-75 mt-0.5">{opt.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Device Selection */}
          <div className="space-y-2.5 pt-2 border-t border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Perangkat Audio &amp; Video
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Kamera</label>
              <select
                value={selectedCameraId}
                onChange={(e) => onSelectCamera(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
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
              <label className="block text-[11px] text-slate-400 mb-1">Mikrofon</label>
              <select
                value={selectedMicId}
                onChange={(e) => onSelectMic(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-blue-500"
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
              <label className="block text-[11px] text-slate-400 mb-1">
                Speaker {!speakerSupported && "(Ikuti Sistem)"}
              </label>
              <select
                disabled={!speakerSupported}
                value={selectedSpeakerId}
                onChange={(e) => onSelectSpeaker(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 disabled:opacity-50 text-xs focus:outline-none focus:border-blue-500"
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

            {hasMultipleCameras && (
              <button
                type="button"
                onClick={() => {
                  onSwitchCamera();
                  setMoreMenuOpen(false);
                }}
                className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold inline-flex items-center justify-center gap-2 transition"
              >
                <RefreshCcw className="w-3.5 h-3.5 text-sky-400" />
                Ganti Kamera Depan / Belakang
              </button>
            )}
          </div>

          {/* Quick Share Link */}
          <div className="pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                onCopyInvite();
                setMoreMenuOpen(false);
              }}
              className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold inline-flex items-center justify-center gap-2 transition"
            >
              <Copy className="w-3.5 h-3.5 text-blue-400" />
              Salin Tautan Undangan ({room.roomCode})
            </button>
          </div>

          {/* Host / Moderator Controls (Server-Validated) */}
          {room.canModerate && (
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-400">
                Kontrol Host &amp; Moderator
              </div>

              <button
                type="button"
                onClick={() => {
                  onMuteAll();
                  setMoreMenuOpen(false);
                }}
                className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left font-medium flex items-center justify-between transition"
              >
                <span className="inline-flex items-center gap-2">
                  <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                  Bisukan Semua Peserta (Mute All)
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleLockRoom();
                  setMoreMenuOpen(false);
                }}
                className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left font-medium flex items-center justify-between transition"
              >
                <span className="inline-flex items-center gap-2">
                  {room.isLocked ? (
                    <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-rose-400" />
                  )}
                  {room.isLocked ? "Buka Kunci Ruangan" : "Kunci Ruangan (Lock Room)"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleWaitingRoom();
                  setMoreMenuOpen(false);
                }}
                className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left font-medium flex items-center justify-between transition"
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
                  Waiting Room
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    room.waitingRoomEnabled
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-slate-700 text-slate-400"
                  }`}
                >
                  {room.waitingRoomEnabled ? "ON" : "OFF"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleAllowParticipantScreenShare();
                  setMoreMenuOpen(false);
                }}
                className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left font-medium flex items-center justify-between transition"
              >
                <span className="inline-flex items-center gap-2">
                  <MonitorUp className="w-3.5 h-3.5 text-sky-400" />
                  Screen Share Peserta
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    room.allowParticipantScreenShare
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-rose-500/20 text-rose-300"
                  }`}
                >
                  {room.allowParticipantScreenShare ? "Diizinkan" : "Dibatasi"}
                </span>
              </button>

              {isHost && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onEndForEveryoneClick();
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-rose-600/20 hover:bg-rose-600 border border-rose-500/50 text-rose-200 hover:text-white font-semibold inline-flex items-center justify-center gap-2 transition"
                >
                  <Power className="w-3.5 h-3.5" />
                  Akhiri Kelas Online untuk Semua
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main 9-Button Control Strip */}
      <div className="max-w-5xl mx-auto flex items-center justify-between sm:justify-center gap-1.5 sm:gap-2.5">
        {/* 1. Microphone Toggle */}
        <button
          type="button"
          onClick={onToggleMic}
          title={micEnabled ? "Bisukan Mikrofon" : "Aktifkan Mikrofon"}
          className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-4 h-11 rounded-2xl border text-[11px] font-semibold transition active:scale-95 ${
            micEnabled
              ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
              : "bg-rose-600 hover:bg-rose-700 border-rose-500 text-white"
          }`}
        >
          {micEnabled ? <Mic className="w-4 h-4 sm:w-5 sm:h-5" /> : <MicOff className="w-4 h-4 sm:w-5 sm:h-5" />}
          <span className="hidden md:inline">{micEnabled ? "Mic" : "Muted"}</span>
        </button>

        {/* 2. Camera Toggle */}
        <button
          type="button"
          onClick={onToggleCamera}
          title={cameraEnabled ? "Matikan Kamera" : "Aktifkan Kamera"}
          className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-4 h-11 rounded-2xl border text-[11px] font-semibold transition active:scale-95 ${
            cameraEnabled
              ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
              : "bg-rose-600 hover:bg-rose-700 border-rose-500 text-white"
          }`}
        >
          {cameraEnabled ? (
            <Camera className="w-4 h-4 sm:w-5 sm:h-5" />
          ) : (
            <CameraOff className="w-4 h-4 sm:w-5 sm:h-5" />
          )}
          <span className="hidden md:inline">{cameraEnabled ? "Kamera" : "Off"}</span>
        </button>

        {/* 3. Share Screen */}
        <button
          type="button"
          onClick={onToggleScreenShare}
          disabled={!canShareScreen && !screenSharing}
          title={
            screenSharing
              ? "Hentikan Berbagi Layar"
              : canShareScreen
                ? "Bagikan Layar"
                : "Screen sharing dibatasi oleh Host"
          }
          className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-4 h-11 rounded-2xl border text-[11px] font-semibold transition active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
            screenSharing
              ? "bg-blue-600 hover:bg-blue-700 border-blue-400 text-white shadow-lg shadow-blue-600/30"
              : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
          }`}
        >
          {screenSharing ? (
            <MonitorOff className="w-4 h-4 sm:w-5 sm:h-5" />
          ) : (
            <MonitorUp className="w-4 h-4 sm:w-5 sm:h-5" />
          )}
          <span className="hidden lg:inline">
            {screenSharing ? "Stop Share" : "Share Screen"}
          </span>
        </button>

        {/* 4. Send Reaction */}
        <button
          type="button"
          onClick={() => {
            setReactionMenuOpen((v) => !v);
            setMoreMenuOpen(false);
          }}
          title="Kirim Reaksi Emoji"
          className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 h-11 rounded-2xl border text-[11px] font-semibold transition active:scale-95 ${
            reactionMenuOpen
              ? "bg-blue-600 border-blue-500 text-white"
              : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
          }`}
        >
          <Smile className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="hidden xl:inline">Reaksi</span>
        </button>

        {/* 5. Raise Hand */}
        <button
          type="button"
          onClick={onToggleRaiseHand}
          title={handRaised ? "Turunkan Tangan" : "Angkat Tangan"}
          className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 h-11 rounded-2xl border text-[11px] font-semibold transition active:scale-95 ${
            handRaised
              ? "bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950"
              : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
          }`}
        >
          <Hand className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="hidden xl:inline">{handRaised ? "Turunkan" : "Angkat Tangan"}</span>
        </button>

        {/* 6. Open Chat */}
        <button
          type="button"
          onClick={() => onOpenSidebarTab("chat")}
          title="Buka Live Chat"
          className={`relative flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 h-11 rounded-2xl border text-[11px] font-semibold transition active:scale-95 ${
            sidebarOpen && sidebarTab === "chat"
              ? "bg-blue-600 border-blue-500 text-white"
              : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
          }`}
        >
          <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="hidden xl:inline">Chat</span>
          {unreadChatCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 border-2 border-slate-950 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {unreadChatCount > 99 ? "99+" : unreadChatCount}
            </span>
          )}
        </button>

        {/* 7. View Participants */}
        <button
          type="button"
          onClick={() => onOpenSidebarTab("participants")}
          title="Lihat Daftar Peserta"
          className={`relative flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 h-11 rounded-2xl border text-[11px] font-semibold transition active:scale-95 ${
            sidebarOpen && sidebarTab === "participants"
              ? "bg-blue-600 border-blue-500 text-white"
              : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
          }`}
        >
          <Users className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="hidden sm:inline tabular-nums">{participantCount}</span>
          {room.canModerate && waitingCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 border-2 border-slate-950 text-slate-950 text-[10px] font-bold flex items-center justify-center tabular-nums">
              {waitingCount}
            </span>
          )}
        </button>

        {/* Host / Moderator Only Recording Button */}
        {room.canModerate && onToggleRecording && (
          <button
            type="button"
            onClick={onToggleRecording}
            title={
              isRecording
                ? "Hentikan & Simpan Rekaman (Video+Audio & Audio Only)"
                : "Rekam Layar (Output Video+Audio & Audio Only ke perangkat)"
            }
            className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 h-11 rounded-2xl border text-[11px] font-semibold transition active:scale-95 ${
              isRecording
                ? "bg-rose-600 hover:bg-rose-500 border-rose-400 text-white animate-pulse"
                : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span className="tabular-nums">
                  {String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:
                  {String(recordingSeconds % 60).padStart(2, "0")}
                </span>
              </>
            ) : (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                <span className="hidden lg:inline">Rekam</span>
              </>
            )}
          </button>
        )}

        {/* 8. More Settings */}
        <button
          type="button"
          onClick={() => {
            setMoreMenuOpen((v) => !v);
            setReactionMenuOpen(false);
          }}
          title="Pengaturan & Kontrol Tambahan"
          className={`flex items-center justify-center px-2.5 sm:px-3.5 h-11 rounded-2xl border transition active:scale-95 ${
            moreMenuOpen
              ? "bg-blue-600 border-blue-500 text-white"
              : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
          }`}
        >
          <MoreVertical className="w-4 h-4 sm:w-5 sm:h-5" />
        </button>

        {/* Visual Separator */}
        <div className="hidden sm:block w-px h-7 bg-slate-700/80 mx-1" />

        {/* 9. Leave Meeting (Distinct Red Pill) */}
        <button
          type="button"
          onClick={onLeaveClick}
          title="Keluar dari Meeting"
          className="flex items-center justify-center gap-2 px-3.5 sm:px-5 h-11 rounded-full bg-rose-600 hover:bg-rose-700 border border-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-900/40 transition active:scale-95"
        >
          <PhoneOff className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="hidden sm:inline">Leave</span>
        </button>
      </div>
    </div>
  );
};
