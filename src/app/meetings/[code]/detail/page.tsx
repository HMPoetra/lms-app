"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ContentLoading, OpenBookAnimation } from "@/components/loading";
import { useParams, useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Globe,
  History,
  Hourglass,
  Lock,
  LogIn,
  LogOut,
  MessageSquare,
  Radio,
  RefreshCw,
  Search,
  Timer,
  UserCheck,
  Users,
  Video,
} from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";
import { buildMeetingInviteUrl } from "@/lib/meeting-client-prefs";
import {
  formatDurationCompact,
  formatDurationHuman,
  getAvatarGradient,
  getInitials,
  MeetingParticipantAttendanceDTO,
  MeetingSessionDetailDTO,
  VirtualMessageDTO,
} from "@/lib/meeting-types";

type DetailTab = "attendance" | "timeline" | "chat";
type AttendanceFilter = "all" | "inside" | "left" | "late";
type AttendanceSort = "first_joined" | "duration_desc" | "percent_desc" | "name_asc";
type TimelineFilter = "all" | "join_leave" | "system";

function formatDateTimeFull(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatClockOnly(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const str = String(val ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export default function MeetingSessionDetailPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const { notify } = useFeedback();

  const roomCode = (params?.code || "").toUpperCase();

  const [detail, setDetail] = useState<MeetingSessionDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<DetailTab>("attendance");
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  // Filters & UI states for Attendance tab
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AttendanceFilter>("all");
  const [sortBy, setSortBy] = useState<AttendanceSort>("first_joined");
  const [expandedUserIds, setExpandedUserIds] = useState<Record<string, boolean>>({});

  // Timeline filter
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("all");

  // Chat history state (read-only archive without join/leave noise)
  const [chatMessages, setChatMessages] = useState<VirtualMessageDTO[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatLoaded, setChatLoaded] = useState(false);
  const [chatHasMore, setChatHasMore] = useState(false);
  const [chatCursor, setChatCursor] = useState<string | null>(null);

  const fetchDetail = useCallback(
    async (silent = false) => {
      if (!roomCode) return;
      if (!silent) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError(null);
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}/attendance`, {
          cache: "no-store",
        });
        if (res.status === 401) {
          const nextPath = `/meetings/${encodeURIComponent(roomCode)}/detail`;
          router.replace(`/login?redirect=${encodeURIComponent(nextPath)}`);
          return;
        }
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setError(data.error || "Gagal memuat detail sesi Kelas Online.");
          return;
        }
        setDetail(data.detail as MeetingSessionDetailDTO);
        setNowTickMs(Date.now());
      } catch {
        setError("Terjadi kesalahan jaringan saat memuat detail sesi & absensi.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [roomCode, router]
  );

  const fetchChatPage = useCallback(
    async (beforeCursor?: string | null) => {
      if (!roomCode) return;
      setChatLoading(true);
      try {
        const qs = new URLSearchParams({ limit: "100" });
        if (beforeCursor) qs.set("before", beforeCursor);
        const res = await fetch(
          `/api/meetings/${encodeURIComponent(roomCode)}/messages?${qs.toString()}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (res.ok && data.ok) {
          const incoming = (data.messages || []) as VirtualMessageDTO[];
          setChatMessages((prev) => (beforeCursor ? [...incoming, ...prev] : incoming));
          setChatHasMore(Boolean(data.hasMore));
          setChatCursor(data.nextCursor || null);
          setChatLoaded(true);
        }
      } catch {
        // non-fatal chat archive error
      } finally {
        setChatLoading(false);
      }
    },
    [roomCode]
  );

  useEffect(() => {
    void fetchDetail(false);
  }, [fetchDetail]);

  // Live ticker when class is currently ongoing
  useEffect(() => {
    if (!detail?.timing.isOngoing) return;
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [detail?.timing.isOngoing]);

  // Auto-refresh server attendance state every 15s while class is ongoing
  useEffect(() => {
    if (!detail?.timing.isOngoing) return;
    const poll = window.setInterval(() => {
      void fetchDetail(true);
    }, 15_000);
    return () => window.clearInterval(poll);
  }, [detail?.timing.isOngoing, fetchDetail]);

  // Lazy-load chat history when switching to Chat tab
  useEffect(() => {
    if (activeTab === "chat" && !chatLoaded && !chatLoading) {
      void fetchChatPage(null);
    }
  }, [activeTab, chatLoaded, chatLoading, fetchChatPage]);

  // Live class duration calculation on client so ongoing rooms tick smoothly
  const liveClassDurationSeconds = useMemo(() => {
    if (!detail) return 0;
    if (!detail.timing.isOngoing) {
      return detail.timing.classDurationSeconds;
    }
    if (!detail.timing.classStartAt) return 0;
    const startMs = Date.parse(detail.timing.classStartAt);
    if (!Number.isFinite(startMs)) return detail.timing.classDurationSeconds;
    return Math.max(0, Math.round((nowTickMs - startMs) / 1000));
  }, [detail, nowTickMs]);

  const computeLiveParticipantDuration = useCallback(
    (p: MeetingParticipantAttendanceDTO): number => {
      if (!detail?.timing.isOngoing || !p.isCurrentlyInside) {
        return p.totalDurationSeconds;
      }
      const generatedMs = Date.parse(detail.generatedAt);
      const extraSeconds = Number.isFinite(generatedMs)
        ? Math.max(0, Math.round((nowTickMs - generatedMs) / 1000))
        : 0;
      return p.totalDurationSeconds + extraSeconds;
    },
    [detail?.generatedAt, detail?.timing.isOngoing, nowTickMs]
  );

  const filteredAttendance = useMemo(() => {
    if (!detail) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = detail.attendance.filter((p) => {
      if (statusFilter === "inside" && !p.isCurrentlyInside) return false;
      if (statusFilter === "left" && p.isCurrentlyInside) return false;
      if (
        statusFilter === "late" &&
        (p.lateSecondsFromStart === null || p.lateSecondsFromStart <= 0)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.displayName.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.lmsRole.toLowerCase().includes(q)
      );
    });

    const withLive = list.map((p) => {
      const liveDur = computeLiveParticipantDuration(p);
      const livePct =
        liveClassDurationSeconds > 0
          ? Math.min(100, Math.round((liveDur / liveClassDurationSeconds) * 100))
          : p.attendancePercent;
      return {
        ...p,
        _liveDurationSeconds: liveDur,
        _livePercent: livePct,
      };
    });

    withLive.sort((a, b) => {
      if (sortBy === "duration_desc") {
        return b._liveDurationSeconds - a._liveDurationSeconds;
      }
      if (sortBy === "percent_desc") {
        return b._livePercent - a._livePercent;
      }
      if (sortBy === "name_asc") {
        return a.fullName.localeCompare(b.fullName, "id-ID");
      }
      return (a.firstJoinedAt || "").localeCompare(b.firstJoinedAt || "");
    });

    return withLive;
  }, [detail, searchQuery, statusFilter, sortBy, computeLiveParticipantDuration, liveClassDurationSeconds]);

  const filteredTimeline = useMemo(() => {
    if (!detail) return [];
    return detail.timeline.filter((ev) => {
      if (timelineFilter === "join_leave") {
        return (
          ev.eventType === "participant_joined" ||
          ev.eventType === "participant_left" ||
          ev.eventType === "participant_removed"
        );
      }
      if (timelineFilter === "system") {
        return (
          ev.eventType !== "participant_joined" &&
          ev.eventType !== "participant_left" &&
          ev.eventType !== "participant_removed"
        );
      }
      return true;
    });
  }, [detail, timelineFilter]);

  const handleExportCsv = () => {
    if (!detail) return;
    const headers = [
      "Kode Kelas",
      "Nama Kelas Online",
      "Jam Mulai Kelas",
      "Jam Selesai Kelas",
      "Lama Kelas (Detik)",
      "Nama Peserta",
      "Nama Tampilan",
      "Email",
      "Peran Kelas",
      "Status Saat Ini",
      "Jam Pertama Masuk",
      "Jam Keluar Terakhir",
      "Selisih Masuk Dari Mulai (Detik)",
      "Jumlah Sesi Masuk",
      "Total Durasi Masuk",
      "Total Durasi Masuk (Detik)",
      "Kehadiran (%)",
      "Rincian Sesi",
    ];

    const rows = filteredAttendance.map((p) => {
      const intervalSummary = p.sessions
        .map((s, i) => {
          const startStr = formatClockOnly(s.joinedAt);
          const endStr = s.leftAt ? formatClockOnly(s.leftAt) : "Masih di kelas";
          return `#${i + 1}: ${startStr} - ${endStr} (${formatDurationCompact(s.durationSeconds)})`;
        })
        .join(" | ");

      return [
        detail.room.roomCode,
        detail.room.roomName,
        formatDateTimeFull(detail.timing.classStartAt),
        detail.timing.isOngoing
          ? "Sedang Berlangsung"
          : formatDateTimeFull(detail.timing.classEndAt),
        liveClassDurationSeconds,
        p.fullName,
        p.displayName,
        p.email,
        p.participantRole,
        p.isCurrentlyInside ? "Masih di kelas" : "Sudah keluar",
        formatDateTimeFull(p.firstJoinedAt),
        p.isCurrentlyInside ? "Masih di kelas" : formatDateTimeFull(p.lastLeftAt),
        p.lateSecondsFromStart ?? 0,
        p.joinCount,
        formatDurationHuman(p._liveDurationSeconds),
        p._liveDurationSeconds,
        `${p._livePercent}%`,
        intervalSummary,
      ]
        .map(escapeCsvCell)
        .join(",");
    });

    const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `absensi-kelas-${detail.room.roomCode}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-16">
        <ContentLoading
          size="lg"
          title="Memuat Detail Sesi & Riwayat Absensi"
          subtitle="Mengambil log kehadiran, durasi peserta, dan riwayat percakapan..."
          statusText="Memuat detail sesi..."
        />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <div className="bg-white rounded-2xl border border-rose-200 shadow-sm p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-slate-900">
              Detail Sesi Tidak Dapat Dibuka
            </h1>
            <p className="text-sm text-slate-600">{error || "Data sesi tidak ditemukan."}</p>
          </div>
          <div className="flex justify-center gap-2">
            <Link
              href="/meetings"
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              Kembali ke Daftar Kelas Online
            </Link>
            <button
              type="button"
              onClick={() => void fetchDetail(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Coba Lagi
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { room, timing, summary, canViewFullRoster } = detail;

  const statusMeta =
    room.roomStatus === "active"
      ? {
          label: "Sedang Berlangsung",
          badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
          dot: "bg-emerald-500 animate-pulse",
        }
      : room.roomStatus === "scheduled"
        ? {
            label: "Terjadwal",
            badge: "bg-amber-50 text-amber-700 border-amber-200",
            dot: "bg-amber-500",
          }
        : {
            label: "Sesi Selesai",
            badge: "bg-slate-100 text-slate-600 border-slate-200",
            dot: "bg-slate-400",
          };

  const liveTotalDurationAll = detail.attendance.reduce(
    (sum, p) => sum + computeLiveParticipantDuration(p),
    0
  );
  const displayAverageDuration =
    canViewFullRoster && detail.attendance.length > 0
      ? Math.round(liveTotalDurationAll / detail.attendance.length)
      : summary.averageDurationSeconds;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Top navigation & quick actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/meetings"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Daftar Kelas Online</span>
          </Link>
          {room.canModerate && (
            <Link
              href="/meetings/manage"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              <span>Kelola Semua Sesi</span>
            </Link>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void fetchDetail(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
          >
            {refreshing ? (
              <OpenBookAnimation size="xs" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Segarkan</span>
          </button>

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
                // ignore clipboard failure
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
          >
            <Copy className="w-3.5 h-3.5 text-blue-600" />
            <span>Salin Link ({room.roomCode})</span>
          </button>

          {room.roomStatus !== "ended" && (
            <Link
              href={`/meetings/${room.roomCode}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition"
            >
              <Video className="w-3.5 h-3.5" />
              <span>Masuk ke Ruangan</span>
            </Link>
          )}
        </div>
      </div>

      {/* Header Session Overview Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${statusMeta.badge}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                {statusMeta.label}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-mono font-bold">
                {room.roomCode}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-50 text-slate-600 border border-slate-200 text-[11px] font-medium">
                {room.roomVisibility === "private" ? (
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

            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
              {room.roomName}
            </h1>
            {room.roomDescription && (
              <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
                {room.roomDescription}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
              <span>
                Host: <strong className="text-slate-800">{room.hostName}</strong>
              </span>
              <span>
                Dibuat oleh: <strong className="text-slate-700">{room.createdByName}</strong>
              </span>
              <span>
                Dibuat: <strong className="text-slate-700">{formatDateTimeFull(room.createdAt)}</strong>
              </span>
            </div>
          </div>

          {/* Highlighted Duration Box */}
          <div className="shrink-0 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-4 sm:min-w-[260px] shadow-sm">
            <div className="flex items-center justify-between gap-2 text-blue-100 text-[11px] font-semibold uppercase tracking-wider">
              <span className="inline-flex items-center gap-1.5">
                <Hourglass className="w-3.5 h-3.5" />
                Lama Kelas Online
              </span>
              {timing.isOngoing && (
                <span className="px-2 py-0.5 rounded-full bg-white/20 text-white text-[10px]">
                  Live
                </span>
              )}
            </div>
            <p className="text-2xl font-extrabold mt-1.5 tabular-nums tracking-tight">
              {timing.classStartAt ? formatDurationHuman(liveClassDurationSeconds) : "Belum Dimulai"}
            </p>
            <p className="text-[11px] text-blue-100 mt-1 tabular-nums">
              {timing.classStartAt
                ? `${Math.floor(liveClassDurationSeconds / 60)} menit total (${liveClassDurationSeconds.toLocaleString("id-ID")} detik)`
                : "Kelas menunggu peserta pertama masuk."}
            </p>
          </div>
        </div>

        {/* Timing & Calculation Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <CalendarClock className="w-3.5 h-3.5 text-amber-600" />
              <span>Jadwal Sesi</span>
            </div>
            <p className="text-xs sm:text-sm font-bold text-slate-900">
              {timing.scheduledFor ? formatDateTimeFull(timing.scheduledFor) : "Langsung / Fleksibel"}
            </p>
            {timing.startedRelativeToScheduleSeconds !== null && (
              <p className="text-[11px] text-slate-500">
                {Math.abs(timing.startedRelativeToScheduleSeconds) <= 60
                  ? "Dimulai tepat sesuai jadwal"
                  : timing.startedRelativeToScheduleSeconds > 0
                    ? `Dimulai ${formatDurationCompact(timing.startedRelativeToScheduleSeconds)} setelah jadwal`
                    : `Dimulai ${formatDurationCompact(Math.abs(timing.startedRelativeToScheduleSeconds))} lebih awal`}
              </p>
            )}
          </div>

          <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <LogIn className="w-3.5 h-3.5 text-emerald-600" />
              <span>Jam Masuk / Mulai Kelas</span>
            </div>
            <p className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
              {timing.classStartAt ? formatClockOnly(timing.classStartAt) : "-"}
            </p>
            <p className="text-[11px] text-slate-500">
              {timing.classStartAt ? formatShortDate(timing.classStartAt) : "Belum dimulai"}
            </p>
          </div>

          <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <LogOut className="w-3.5 h-3.5 text-rose-600" />
              <span>Jam Selesai Kelas</span>
            </div>
            <p className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
              {timing.isOngoing
                ? "Sedang Berjalan"
                : timing.classEndAt
                  ? formatClockOnly(timing.classEndAt)
                  : "-"}
            </p>
            <p className="text-[11px] text-slate-500">
              {timing.isOngoing
                ? "Durasi terus dihitung otomatis"
                : timing.classEndAt
                  ? formatShortDate(timing.classEndAt)
                  : "Menunggu sesi berjalan"}
            </p>
          </div>

          <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <Users className="w-3.5 h-3.5 text-blue-600" />
              <span>Kehadiran Peserta</span>
            </div>
            <p className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
              {summary.totalParticipantsEntered} Peserta Masuk
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {timing.isOngoing
                ? `${summary.currentlyInsideCount} sedang aktif di dalam kelas`
                : `Rata-rata durasi: ${formatDurationCompact(displayAverageDuration)}`}
            </p>
          </div>
        </div>
      </div>

      {/* Secondary Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">Total Peserta Masuk</p>
            <p className="text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalParticipantsEntered}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Timer className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">Rata-rata Durasi Masuk</p>
            <p className="text-lg font-bold text-slate-900 tabular-nums">
              {formatDurationCompact(displayAverageDuration)}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">Log Masuk / Keluar</p>
            <p className="text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalJoinEvents} / {summary.totalLeaveEvents}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">Pesan Riwayat Chat</p>
            <p className="text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalChatMessages}
            </p>
          </div>
        </div>
      </div>

      {/* Tabs Container */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 pt-3 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab("attendance")}
              className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition inline-flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === "attendance"
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span>History Absensi</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-200/80 text-slate-700 tabular-nums">
                {detail.attendance.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("timeline")}
              className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition inline-flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === "timeline"
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <History className="w-4 h-4" />
              <span>Log Keluar Masuk & Aktivitas</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-200/80 text-slate-700 tabular-nums">
                {detail.timeline.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition inline-flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === "chat"
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Riwayat Chat</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-200/80 text-slate-700 tabular-nums">
                {summary.totalChatMessages}
              </span>
            </button>
          </div>
        </div>

        {/* Tab 1: History Absensi */}
        {activeTab === "attendance" && (
          <div className="p-4 sm:p-5 space-y-4">
            {!canViewFullRoster && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-blue-600 mt-0.5" />
                <span>
                  Anda melihat catatan absensi pribadi Anda untuk sesi Kelas Online ini. Daftar absensi
                  lengkap seluruh peserta tersedia bagi Host, Moderator, Trainer, dan Admin.
                </span>
              </div>
            )}

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama peserta, email, atau peran..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl">
                  {(
                    [
                      { key: "all", label: "Semua" },
                      { key: "inside", label: "Masih di Kelas" },
                      { key: "left", label: "Sudah Keluar" },
                      { key: "late", label: "Terlambat" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setStatusFilter(item.key)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
                        statusFilter === item.key
                          ? "bg-white text-blue-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as AttendanceSort)}
                    className="bg-transparent text-xs font-medium focus:outline-none"
                  >
                    <option value="first_joined">Urut: Pertama Masuk</option>
                    <option value="duration_desc">Urut: Durasi Terlama</option>
                    <option value="percent_desc">Urut: % Kehadiran</option>
                    <option value="name_asc">Urut: Nama A-Z</option>
                  </select>
                </div>

                {filteredAttendance.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor CSV</span>
                  </button>
                )}
              </div>
            </div>

            {filteredAttendance.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  Belum ada catatan absensi peserta
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Peserta yang bergabung ke sesi Kelas Online ini akan otomatis tercatat jam masuk,
                  jam keluar, dan total durasinya di sini.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Peserta</th>
                      <th className="py-3 px-4">Jam Masuk & Ketepatan</th>
                      <th className="py-3 px-4">Jam Keluar</th>
                      <th className="py-3 px-4 text-center">Frekuensi</th>
                      <th className="py-3 px-4">Durasi Masuk</th>
                      <th className="py-3 px-4">Kehadiran</th>
                      <th className="py-3 px-4 text-right">Detail Sesi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredAttendance.map((p) => {
                      const isExpanded = Boolean(expandedUserIds[p.userId]);
                      const lateSec = p.lateSecondsFromStart;
                      return (
                        <React.Fragment key={p.userId}>
                          <tr className="hover:bg-slate-50/70 transition">
                            <td className="py-3 px-4 align-top">
                              <div className="flex items-start gap-2.5">
                                <div
                                  className={`w-8 h-8 rounded-full bg-gradient-to-br ${getAvatarGradient(
                                    p.userId
                                  )} text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5`}
                                >
                                  {getInitials(p.fullName)}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-slate-900">
                                      {p.fullName}
                                    </span>
                                    {p.participantRole === "host" && (
                                      <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                                        Host
                                      </span>
                                    )}
                                    {p.participantRole === "moderator" && (
                                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                                        Moderator
                                      </span>
                                    )}
                                  </div>
                                  {p.displayName !== p.fullName && (
                                    <p className="text-[11px] text-slate-500">
                                      Tampilan: {p.displayName}
                                    </p>
                                  )}
                                  <p className="text-[11px] text-slate-400 truncate max-w-[210px]">
                                    {p.email || p.lmsRole}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-4 align-top">
                              <div className="space-y-1">
                                <p className="font-semibold text-slate-800 tabular-nums">
                                  {formatClockOnly(p.firstJoinedAt)}
                                </p>
                                <p className="text-[11px] text-slate-400">
                                  {formatShortDate(p.firstJoinedAt)}
                                </p>
                                {lateSec !== null && (
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                      lateSec === 0
                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                        : lateSec <= 300
                                          ? "bg-amber-50 text-amber-700 border-amber-200"
                                          : "bg-rose-50 text-rose-700 border-rose-200"
                                    }`}
                                  >
                                    {lateSec === 0
                                      ? "Tepat waktu"
                                      : `Terlambat ${formatDurationCompact(lateSec)}`}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-3 px-4 align-top">
                              {p.isCurrentlyInside ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                  <Radio className="w-3 h-3 animate-pulse" />
                                  Masih di kelas
                                </span>
                              ) : (
                                <div className="space-y-0.5">
                                  <p className="font-semibold text-slate-800 tabular-nums">
                                    {formatClockOnly(p.lastLeftAt)}
                                  </p>
                                  <p className="text-[11px] text-slate-400">
                                    {formatShortDate(p.lastLeftAt)}
                                  </p>
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-4 align-top text-center">
                              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold tabular-nums">
                                {p.joinCount}x
                              </span>
                            </td>

                            <td className="py-3 px-4 align-top">
                              <p className="font-bold text-slate-900 tabular-nums">
                                {formatDurationHuman(p._liveDurationSeconds)}
                              </p>
                              <p className="text-[11px] text-slate-400 tabular-nums">
                                {Math.round(p._liveDurationSeconds / 60)} mnt (
                                {p._liveDurationSeconds.toLocaleString("id-ID")} dtk)
                              </p>
                            </td>

                            <td className="py-3 px-4 align-top min-w-[130px]">
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums">
                                  <span className="text-slate-700">{p._livePercent}%</span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      p._livePercent >= 75
                                        ? "bg-emerald-500"
                                        : p._livePercent >= 40
                                          ? "bg-amber-500"
                                          : "bg-rose-500"
                                    }`}
                                    style={{ width: `${Math.max(4, p._livePercent)}%` }}
                                  />
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-4 align-top text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedUserIds((prev) => ({
                                    ...prev,
                                    [p.userId]: !prev[p.userId],
                                  }))
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 transition"
                              >
                                <span>{isExpanded ? "Tutup" : "Rincian"}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/90">
                              <td colSpan={7} className="px-4 py-3">
                                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Rincian Interval Masuk & Keluar ({p.sessions.length} Sesi)
                                  </p>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                    {p.sessions.map((iv, idx) => {
                                      const liveIvDur =
                                        iv.isOngoing && detail.timing.isOngoing
                                          ? Math.max(
                                              0,
                                              Math.round((nowTickMs - Date.parse(iv.joinedAt)) / 1000)
                                            )
                                          : iv.durationSeconds;
                                      return (
                                        <div
                                          key={`${p.userId}-iv-${idx}`}
                                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs"
                                        >
                                          <div className="min-w-0 space-y-0.5">
                                            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px]">
                                                Sesi #{idx + 1}
                                              </span>
                                              <span className="tabular-nums">
                                                {formatClockOnly(iv.joinedAt)} →{" "}
                                                {iv.leftAt ? formatClockOnly(iv.leftAt) : "Sekarang"}
                                              </span>
                                            </div>
                                            <p className="text-[11px] text-slate-500">
                                              {iv.wasRemoved
                                                ? "Dikeluarkan oleh Host/Moderator"
                                                : iv.endedByRoomClose
                                                  ? "Otomatis selesai saat kelas ditutup"
                                                  : iv.isOngoing
                                                    ? "Sedang aktif di dalam kelas"
                                                    : "Keluar mandiri"}
                                            </p>
                                          </div>
                                          <span className="font-bold text-slate-900 tabular-nums shrink-0">
                                            {formatDurationCompact(liveIvDur)}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Log Keluar Masuk & Aktivitas */}
        {activeTab === "timeline" && (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                Seluruh catatan peserta masuk, keluar, dan moderasi kelas dicatat terpisah di sini
                agar tidak memenuhi Riwayat Chat.
              </p>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                {(
                  [
                    { key: "all", label: "Semua Aktivitas" },
                    { key: "join_leave", label: "Keluar / Masuk" },
                    { key: "system", label: "Sistem & Moderasi" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTimelineFilter(item.key)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
                      timelineFilter === item.key
                        ? "bg-white text-blue-700 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredTimeline.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center space-y-2">
                <Clock className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  Belum ada log aktivitas sesi
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {filteredTimeline.map((ev) => {
                  const isJoin = ev.eventType === "participant_joined";
                  const isLeave =
                    ev.eventType === "participant_left" || ev.eventType === "participant_removed";
                  return (
                    <div
                      key={ev.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 text-xs hover:bg-slate-50/70"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isJoin
                              ? "bg-emerald-50 text-emerald-600"
                              : isLeave
                                ? "bg-rose-50 text-rose-600"
                                : "bg-blue-50 text-blue-600"
                          }`}
                        >
                          {isJoin ? (
                            <LogIn className="w-3.5 h-3.5" />
                          ) : isLeave ? (
                            <LogOut className="w-3.5 h-3.5" />
                          ) : (
                            <Activity className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900">{ev.label}</p>
                          <p className="text-slate-600">{ev.detail}</p>
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0 pl-10 sm:pl-0">
                        {formatDateTimeFull(ev.createdAt)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Arsip Riwayat Chat */}
        {activeTab === "chat" && (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                Riwayat chat hanya memuat pesan diskusi dan pengumuman penting kelas (log
                keluar/masuk peserta tidak ditampilkan di sini).
              </p>
              <button
                type="button"
                disabled={chatLoading}
                onClick={() => void fetchChatPage(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                {chatLoading ? (
                  <OpenBookAnimation size="xs" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Muat Ulang Chat</span>
              </button>
            </div>

            {chatLoading && !chatLoaded ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Memuat riwayat chat kelas...
              </div>
            ) : chatMessages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center space-y-2">
                <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">Belum ada pesan chat</p>
                <p className="text-xs text-slate-500">
                  Pesan percakapan peserta di dalam sesi Kelas Online akan muncul di sini.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {chatHasMore && (
                  <div className="text-center">
                    <button
                      type="button"
                      disabled={chatLoading}
                      onClick={() => void fetchChatPage(chatCursor)}
                      className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      {chatLoading ? "Memuat..." : "Muat Pesan Lebih Lama"}
                    </button>
                  </div>
                )}

                <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                  {chatMessages.map((msg) => {
                    if (msg.messageType === "system" || msg.messageType === "notification") {
                      return (
                        <div key={msg.id} className="flex justify-center py-1">
                          <span className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-[11px] text-slate-600">
                            {msg.messageContent} • {formatClockOnly(msg.createdAt)}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div
                        key={msg.id}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-slate-900">
                            {msg.senderName}
                            {msg.senderRole === "host" ? " (Host)" : ""}
                          </span>
                          <span className="text-slate-400 tabular-nums">
                            {formatDateTimeFull(msg.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 whitespace-pre-wrap break-words leading-relaxed">
                          {msg.messageContent}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
