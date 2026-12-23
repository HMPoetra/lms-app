"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  HelpCircle,
  Play,
  QrCode,
  Radio,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
  Trophy,
  UserMinus,
  Users,
  XCircle,
} from "lucide-react";
import type { ModuleQuizPackage } from "@/lib/lms-types";
import { withCsrfHeaders } from "@/lib/client-csrf";
import {
  censorParticipantName,
  formatCheatEventLabel,
  type LiveQuizLeaderboardEntry,
  type LiveQuizQuestionReviewItem,
  type LiveQuizSessionState,
} from "@/lib/live-quiz-types";
import { QuizShareModal } from "@/components/QuizShareModal";
import { useFeedback } from "@/context/FeedbackContext";
import { useLMS } from "@/context/LMSContext";
import { ActionLoading, ContentLoading } from "@/components/loading";

type LiveControlTab = "live" | "cheats" | "review";

interface LiveControlResponse {
  ok: boolean;
  pkg: ModuleQuizPackage;
  shareCode: string;
  session: LiveQuizSessionState | null;
  leaderboard: LiveQuizLeaderboardEntry[];
  top3: LiveQuizLeaderboardEntry[];
  questionReviews: LiveQuizQuestionReviewItem[];
  error?: string;
}

function formatDurationSeconds(sec: number | null | undefined): string {
  if (sec === undefined || sec === null || !Number.isFinite(sec)) return "-";
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return mins > 0 ? `${mins}m ${rem}d` : `${rem} dtk`;
}

export default function TrainerLiveQuizRoomPage() {
  const params = useParams<{ id: string }>();
  const quizId = decodeURIComponent(String(params?.id || "")).trim();
  const { notify, confirm } = useFeedback();
  const { refreshStateFromServer } = useLMS();

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pkg, setPkg] = useState<ModuleQuizPackage | null>(null);
  const [shareCode, setShareCode] = useState<string>("");
  const [session, setSession] = useState<LiveQuizSessionState | null>(null);
  const [leaderboard, setLeaderboard] = useState<LiveQuizLeaderboardEntry[]>([]);
  const [top3, setTop3] = useState<LiveQuizLeaderboardEntry[]>([]);
  const [questionReviews, setQuestionReviews] = useState<LiveQuizQuestionReviewItem[]>([]);

  const [activeTab, setActiveTab] = useState<LiveControlTab>("live");
  const [censorNames, setCensorNames] = useState<boolean>(false);
  const [reviewWrongOnly, setReviewWrongOnly] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [participantActionKey, setParticipantActionKey] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const prevStatusRef = useRef<LiveQuizSessionState["status"] | null>(null);
  const prevFinishedSignatureRef = useRef<string>("");
  const autoOpenedLobbyRef = useRef<boolean>(false);
  const fetchInFlightRef = useRef<boolean>(false);

  const applyPayload = useCallback(
    (data: LiveControlResponse) => {
      setPkg(data.pkg);
      setShareCode(data.shareCode);
      setSession(data.session);
      const nextBoard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
      setLeaderboard(nextBoard);
      setTop3(Array.isArray(data.top3) ? data.top3 : []);
      setQuestionReviews(
        Array.isArray(data.questionReviews) ? data.questionReviews : []
      );

      const finishedSig = nextBoard
        .filter((p) => p.status === "finished")
        .map((p) => `${p.participantKey}:${p.submissionId ?? ""}:${p.effectiveScore}`)
        .join("|");
      if (finishedSig !== prevFinishedSignatureRef.current) {
        const hadPrev = prevFinishedSignatureRef.current !== "";
        prevFinishedSignatureRef.current = finishedSig;
        if (hadPrev || finishedSig.length > 0) {
          void refreshStateFromServer({ silent: true });
        }
      }

      const nextStatus = data.session?.status || null;
      if (nextStatus === "completed" && prevStatusRef.current !== "completed") {
        setActiveTab("review");
        if (prevStatusRef.current === "active") {
          notify({
            type: "success",
            title: "Live Quiz Selesai Otomatis",
            message:
              "Semua peserta telah selesai mengerjakan. Halaman diarahkan otomatis ke Review Ranking 1–3 & Evaluasi Soal.",
            category: "Quiz Live",
          });
        }
      }
      prevStatusRef.current = nextStatus;
    },
    [notify, refreshStateFromServer]
  );

  const fetchControlData = useCallback(async () => {
    if (!quizId || fetchInFlightRef.current) return;
    fetchInFlightRef.current = true;
    try {
      const res = await fetch(`/api/quiz/live/${encodeURIComponent(quizId)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as LiveControlResponse;
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Gagal memuat ruang Live Quiz.");
        return;
      }
      setErrorMsg(null);
      applyPayload(data);
    } catch {
      setErrorMsg("Gagal menghubungi server Live Quiz.");
    } finally {
      fetchInFlightRef.current = false;
      setLoading(false);
    }
  }, [quizId, applyPayload]);

  // Initial load & auto-open lobby if no live session exists yet
  useEffect(() => {
    let active = true;
    const init = async () => {
      if (!quizId) return;
      try {
        const res = await fetch(`/api/quiz/live/${encodeURIComponent(quizId)}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as LiveControlResponse;
        if (!active) return;
        if (!res.ok || !data.ok) {
          setErrorMsg(data.error || "Gagal memuat ruang Live Quiz.");
          setLoading(false);
          return;
        }
        if (!data.session && !autoOpenedLobbyRef.current) {
          autoOpenedLobbyRef.current = true;
          const openRes = await fetch(`/api/quiz/live/${encodeURIComponent(quizId)}`, {
            method: "POST",
            headers: withCsrfHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ action: "open_lobby" }),
          });
          const opened = (await openRes.json()) as LiveControlResponse;
          if (active && openRes.ok && opened.ok) {
            applyPayload(opened);
            setLoading(false);
            return;
          }
        }
        setErrorMsg(null);
        applyPayload(data);
      } catch {
        if (active) setErrorMsg("Gagal menghubungi server Live Quiz.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [quizId, applyPayload]);

  // Visibility-aware, non-overlapping live polling (continues even after auto-completion so late/new submissions appear immediately without F5)
  useEffect(() => {
    if (!quizId) return;
    const isLite =
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("lms-lite");
    const isCompleted = session?.status === "completed";
    const intervalMs = isCompleted
      ? isLite
        ? 4500
        : 2800
      : isLite
        ? 3500
        : 2000;

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      void fetchControlData();
    }, intervalMs);

    const onVisibilityOrFocus = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void fetchControlData();
      }
    };
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, [quizId, session?.status, fetchControlData]);

  const sendControlAction = async (
    action: "open_lobby" | "start" | "end" | "reset_lobby"
  ) => {
    if (action === "reset_lobby") {
      const ok = await confirm({
        title: "Buat Sesi Live Baru?",
        message:
          "Daftar peserta live & log kecurangan sesi ini akan direset menjadi ruang tunggu baru. Riwayat nilai yang sudah tersimpan di database tetap aman.",
        confirmLabel: "Ya, Buat Sesi Baru",
        variant: "warning",
      });
      if (!ok) return;
    }

    if (action === "end") {
      const ok = await confirm({
        title: "Akhiri Live Quiz Sekarang?",
        message:
          "Sesi pengerjaan live akan ditutup dan halaman langsung menampilkan Review Ranking 1–3 serta Review Soal.",
        confirmLabel: "Ya, Akhiri & Review",
        variant: "danger",
      });
      if (!ok) return;
    }

    setActionLoading(true);
    try {
      const res = await fetch(`/api/quiz/live/${encodeURIComponent(quizId)}`, {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as LiveControlResponse;
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Gagal Mengubah Status Live Quiz",
          message: data.error || "Terjadi kesalahan.",
          category: "Quiz Live",
        });
        return;
      }
      applyPayload(data);
      if (action === "reset_lobby" || action === "start" || action === "open_lobby") {
        setActiveTab("live");
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleParticipantAction = async (
    participant: LiveQuizLeaderboardEntry,
    action: "kick_participant" | "delete_participant"
  ) => {
    const isDelete = action === "delete_participant";
    const displayName = participant.participantName || "Peserta";
    const ok = await confirm({
      title: isDelete
        ? "Hapus Data & Keluarkan Peserta?"
        : "Keluarkan Peserta dari Live Quiz?",
      message: isDelete
        ? `${displayName} akan dikeluarkan dari sesi live quiz dan seluruh data hasil pengerjaannya (skor ${participant.effectiveScore ?? 0}) dihapus permanen dari database. Tindakan ini tidak dapat dibatalkan.`
        : `${displayName} akan dikeluarkan dari sesi live quiz dan tidak dapat melanjutkan pengerjaan maupun bergabung kembali. Data jawaban yang sudah tersimpan tidak dihapus.`,
      confirmLabel: isDelete ? "Ya, Hapus Data" : "Ya, Keluarkan",
      variant: "danger",
    });
    if (!ok) return;

    setParticipantActionKey(participant.participantKey);
    try {
      const res = await fetch(`/api/quiz/live/${encodeURIComponent(quizId)}`, {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          action,
          participantKey: participant.participantKey,
          submissionId: participant.submissionId ?? undefined,
        }),
      });
      const data = (await res.json()) as LiveControlResponse;
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: isDelete ? "Gagal Menghapus Data Peserta" : "Gagal Mengeluarkan Peserta",
          message: data.error || "Terjadi kesalahan.",
          category: "Quiz Live",
        });
        return;
      }
      applyPayload(data);
      notify({
        type: "success",
        title: isDelete ? "Data Peserta Dihapus" : "Peserta Dikeluarkan",
        message: isDelete
          ? `${displayName} telah dikeluarkan dan data pengerjaannya dihapus permanen.`
          : `${displayName} telah dikeluarkan dari sesi live quiz.`,
        category: "Quiz Live",
      });
      void refreshStateFromServer({ silent: true });
    } catch {
      notify({
        type: "error",
        title: isDelete ? "Gagal Menghapus Data Peserta" : "Gagal Mengeluarkan Peserta",
        message: "Gagal menghubungi server Live Quiz.",
        category: "Quiz Live",
      });
    } finally {
      setParticipantActionKey(null);
    }
  };

  const handleCopyShareLink = async () => {
    if (typeof window === "undefined" || !shareCode) return;
    const url = `${window.location.origin}/quiz/play/${encodeURIComponent(shareCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  const displayCheatName = useCallback(
    (rawName: string) => (censorNames ? censorParticipantName(rawName) : rawName),
    [censorNames]
  );

  // Per-participant cheat summary
  const cheatSummaryByUser = useMemo(() => {
    const map = new Map<
      string,
      {
        participantKey: string;
        participantName: string;
        participantUnit: string;
        count: number;
        lastEvent: string;
        lastTimestamp: string;
      }
    >();

    for (const evt of session?.cheatEvents || []) {
      const existing = map.get(evt.participantKey);
      if (existing) {
        existing.count += 1;
        existing.lastEvent = formatCheatEventLabel(evt.eventType);
        existing.lastTimestamp = evt.timestamp;
      } else {
        map.set(evt.participantKey, {
          participantKey: evt.participantKey,
          participantName: evt.participantName,
          participantUnit: evt.participantUnit,
          count: 1,
          lastEvent: formatCheatEventLabel(evt.eventType),
          lastTimestamp: evt.timestamp,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [session?.cheatEvents]);

  const displayedQuestionReviews = useMemo(() => {
    if (!reviewWrongOnly) return questionReviews;
    return questionReviews.filter((q) => q.wrongCount > 0);
  }, [questionReviews, reviewWrongOnly]);

  const finishedCount = leaderboard.filter((p) => p.status === "finished").length;
  const inProgressCount = leaderboard.filter((p) => p.status === "in_progress").length;
  const waitingCount = leaderboard.filter((p) => p.status === "waiting").length;
  const avgLiveScore =
    leaderboard.length > 0
      ? Math.round(
          leaderboard.reduce((acc, p) => acc + p.effectiveScore, 0) / leaderboard.length
        )
      : 0;

  if (loading) {
    return (
      <div className="w-full max-w-none my-8">
        <ContentLoading
          size="lg"
          title="Menyiapkan Ruang Live Score & Pengawasan Quiz..."
          subtitle="Menghubungkan papan skor langsung dan data peserta..."
          statusText="Memuat sesi live quiz..."
        />
      </div>
    );
  }

  if (errorMsg || !pkg) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-4 w-full max-w-none my-8">
        <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Ruang Live Quiz Tidak Tersedia</h1>
        <p className="text-xs text-slate-500">{errorMsg || "Paket tidak ditemukan."}</p>
        <Link
          href="/quiz"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Daftar Quiz</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-none space-y-5 pb-10">
      {/* Top Header & Manual Trainer Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/quiz/${encodeURIComponent(pkg.id)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Detail Quiz</span>
            </Link>

            <Link
              href={`/quiz/${encodeURIComponent(pkg.id)}/detail-soal`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-bold text-indigo-800 transition"
            >
              <Award className="w-3.5 h-3.5" />
              <span>Laporan Detail Quiz</span>
            </Link>

            {session?.status === "active" ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-extrabold">
                <Radio className="w-3.5 h-3.5 animate-pulse text-emerald-600" />
                <span>LIVE BERLANGSUNG</span>
              </span>
            ) : session?.status === "completed" ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-100 border border-purple-200 text-purple-800 text-xs font-extrabold">
                <Trophy className="w-3.5 h-3.5 text-purple-700" />
                <span>SELESAI • REVIEW &amp; RANKING 1–3</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-extrabold">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>RUANG TUNGGU (LOBBY)</span>
              </span>
            )}

            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 border border-slate-200">
              Kode: {shareCode}
            </span>
          </div>

          {/* Share Link & QR */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              {copiedLink ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-purple-600" />
              )}
              <span>{copiedLink ? "Link Disalin!" : "Salin Link Peserta"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-800 text-xs font-bold transition"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Tampilkan QR Barcode</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-1">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-purple-700">
              {pkg.category} • KKM {pkg.passingGrade}%{" "}
              {pkg.attemptLimit === 1 ? "• Mode 1x Kesempatan (Tidak Bisa Ulang)" : ""}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              Live Control: {pkg.title}
            </h1>
            <p className="text-xs text-slate-500">
              Peserta dapat bergabung lewat kode <strong>{shareCode}</strong> atau scan
              QR. Ketika semua peserta selesai, sistem otomatis membuka tab Review Ranking 1–3
              dan rincian soal yang salah.
            </p>
          </div>

          {/* Manual Start / End / Reset Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {(!session || session.status === "waiting_lobby") && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => void sendControlAction("start")}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold shadow-sm transition"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Mulai Live Quiz Sekarang</span>
              </button>
            )}

            {session?.status === "active" && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => void sendControlAction("end")}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-bold shadow-sm transition"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Akhiri Sesi &amp; Masuk Review</span>
              </button>
            )}

            <button
              type="button"
              disabled={actionLoading}
              onClick={() => void sendControlAction("reset_lobby")}
              className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Sesi Live Baru</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] font-semibold text-slate-500">Total Peserta</div>
            <div className="text-xl font-extrabold text-slate-900">{leaderboard.length}</div>
          </div>
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
            <div className="text-[11px] font-semibold text-blue-700">
              {session?.status === "waiting_lobby" ? "Di Lobby" : "Mengerjakan"}
            </div>
            <div className="text-xl font-extrabold text-blue-900">
              {session?.status === "waiting_lobby" ? waitingCount : inProgressCount}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
            <div className="text-[11px] font-semibold text-emerald-700">Selesai</div>
            <div className="text-xl font-extrabold text-emerald-900">{finishedCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-purple-50/70 border border-purple-200">
            <div className="text-[11px] font-semibold text-purple-700">Rata-Rata Live</div>
            <div className="text-xl font-extrabold text-purple-900">{avgLiveScore}</div>
          </div>
          <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200">
            <div className="text-[11px] font-semibold text-rose-700">
              Kecurangan
            </div>
            <div className="text-xl font-extrabold text-rose-800">
              {session?.cheatEvents.length || 0}
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl bg-white p-1 border border-slate-200 shadow-sm gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("live")}
            className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
              activeTab === "live"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Live Score ({leaderboard.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("cheats")}
            className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
              activeTab === "cheats"
                ? "bg-rose-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Kecurangan ({session?.cheatEvents.length || 0})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("review")}
            className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
              activeTab === "review"
                ? "bg-purple-700 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Review Ranking 1–3 &amp; Soal</span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          TAB 1: LIVE SCORE & KLASEMEN REAL-TIME
         ===================================================================== */}
      {activeTab === "live" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {leaderboard.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Users className="w-10 h-10 text-slate-300 mx-auto" />
              <h2 className="text-sm font-bold text-slate-800">
                Belum Ada Peserta Bergabung di Sesi Live Ini
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Bagikan Kode Unik <strong>{shareCode}</strong> atau tampilkan QR Barcode di
                atas agar peserta masuk melalui menu Kerjakan Quiz (setelah login akun LMS).
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4 font-bold">Rank</th>
                    <th className="py-3 px-4 font-bold">Nama Peserta</th>
                    <th className="py-3 px-4 font-bold">Unit / Asal</th>
                    <th className="py-3 px-4 font-bold">Status &amp; Progres</th>
                    <th className="py-3 px-4 font-bold text-center">Skor Live</th>
                    <th className="py-3 px-4 font-bold text-center">Kecurangan</th>
                    <th className="py-3 px-4 font-bold text-right">Durasi</th>
                    <th className="py-3 px-4 font-bold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leaderboard.map((p) => {
                    const rankBadge =
                      p.rank === 1
                        ? "bg-amber-100 text-amber-800 border-amber-300"
                        : p.rank === 2
                          ? "bg-slate-200 text-slate-800 border-slate-300"
                          : p.rank === 3
                            ? "bg-orange-100 text-orange-800 border-orange-300"
                            : "bg-slate-100 text-slate-600 border-slate-200";
                    const pctProgress =
                      p.progressTotal > 0
                        ? Math.min(100, Math.round((p.progressCurrent / p.progressTotal) * 100))
                        : 0;

                    return (
                      <tr key={p.participantKey} className="hover:bg-slate-50/70 transition">
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border font-extrabold ${rankBadge}`}
                          >
                            #{p.rank}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">
                          {p.participantName}
                        </td>
                        <td className="py-3 px-4 text-slate-500">{p.participantUnit || "-"}</td>
                        <td className="py-3 px-4">
                          <div className="space-y-1 max-w-[160px]">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`font-bold ${
                                  p.status === "finished"
                                    ? "text-emerald-700"
                                    : p.status === "in_progress"
                                      ? "text-blue-700"
                                      : "text-amber-700"
                                }`}
                              >
                                {p.status === "finished"
                                  ? "Selesai"
                                  : p.status === "in_progress"
                                    ? "Mengerjakan"
                                    : "Di Lobby"}
                              </span>
                              <span className="font-mono text-slate-500">
                                {p.progressCurrent}/{p.progressTotal || "-"}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  p.status === "finished" ? "bg-emerald-500" : "bg-blue-500"
                                }`}
                                style={{ width: `${pctProgress}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-block font-mono text-sm font-extrabold px-2.5 py-1 rounded-lg ${
                              p.effectiveScore >= pkg.passingGrade
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-amber-50 text-amber-800 border border-amber-200"
                            }`}
                          >
                            {p.status === "waiting" ? "-" : p.effectiveScore}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          {p.violationCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => setActiveTab("cheats")}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200 font-bold text-[11px]"
                            >
                              <ShieldAlert className="w-3 h-3" />
                              {p.violationCount}x
                            </button>
                          ) : (
                            <span className="text-slate-400">Bersih</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">
                          {formatDurationSeconds(p.durationSeconds)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={participantActionKey === p.participantKey}
                              onClick={() => void handleParticipantAction(p, "kick_participant")}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-bold text-[11px] hover:bg-rose-100 transition disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Keluarkan peserta dari sesi live quiz"
                            >
                              {participantActionKey === p.participantKey ? (
                                <ActionLoading inline label="" size="xs" />
                              ) : (
                                <UserMinus className="w-3 h-3" />
                              )}
                              Keluarkan
                            </button>
                            {p.submissionId ? (
                              <button
                                type="button"
                                disabled={participantActionKey === p.participantKey}
                                onClick={() => void handleParticipantAction(p, "delete_participant")}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold text-[11px] hover:bg-slate-100 transition disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Keluarkan peserta dan hapus data pengerjaannya"
                              >
                                <Trash2 className="w-3 h-3" />
                                Hapus Data
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 2: KECURANGAN (ALT-TAB / KELUAR HALAMAN DENGAN SENSOR NAMA)
         ===================================================================== */}
      {activeTab === "cheats" && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900">
              <EyeOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Privasi Tampilan Layar Kecurangan</div>
                <p className="text-amber-800">
                  Aktifkan <strong>Sensor Nama</strong> bila halaman ini sedang dibagikan ke
                  layar peserta/proyektor agar identitas pelaku Alt-Tab tetap tersamarkan.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCensorNames((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                censorNames
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-800 border-amber-300 hover:bg-amber-100"
              }`}
            >
              {censorNames ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{censorNames ? "Tampilkan Nama Asli" : "Aktifkan Sensor Nama"}</span>
            </button>
          </div>

          {cheatSummaryByUser.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <h2 className="text-sm font-bold text-slate-900">
                Belum Ada Aktivitas Kecurangan Terdeteksi
              </h2>
              <p className="text-xs text-slate-500">
                Jika ada peserta yang melakukan Alt-Tab, membuka tab lain, atau meninggalkan
                website kuis saat sesi aktif, namanya langsung tercatat di sini.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Summary Per Participant */}
              <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-rose-700 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Rekap Kecurangan Peserta</span>
                </h2>
                <div className="space-y-2">
                  {cheatSummaryByUser.map((u) => (
                    <div
                      key={u.participantKey}
                      className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          {displayCheatName(u.participantName)}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {u.participantUnit} • Terakhir: {u.lastEvent}
                        </div>
                      </div>
                      <span className="shrink-0 px-2.5 py-1 rounded-full bg-rose-600 text-white font-extrabold text-[11px]">
                        {u.count}x
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Chronological Log */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  Log Kejadian Kronologis ({session?.cheatEvents.length || 0})
                </h2>
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {[...(session?.cheatEvents || [])].reverse().map((evt) => (
                    <div
                      key={evt.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 text-xs flex items-start justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">
                            {displayCheatName(evt.participantName)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                            {formatCheatEventLabel(evt.eventType)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">{evt.detail}</p>
                      </div>
                      <span className="shrink-0 text-[10px] font-mono text-slate-400">
                        {new Date(evt.timestamp).toLocaleTimeString("id-ID", {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 3: REVIEW RANKING 1-3 & EVALUASI SOAL SALAH PER PESERTA
         ===================================================================== */}
      {activeTab === "review" && (
        <div className="space-y-5">
          {/* Podium Ranking 1 - 3 */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-500" />
                <h2 className="text-base font-extrabold text-slate-900">
                  Podium Peringkat 1 sampai 3
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                Urutan ditentukan berdasarkan Skor Tertinggi &amp; Durasi Tercepat
              </span>
            </div>

            {top3.length === 0 ? (
              <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                Belum ada peserta yang menyelesaikan pengerjaan pada sesi ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {top3.map((winner, idx) => {
                  const medalStyle =
                    idx === 0
                      ? "bg-gradient-to-br from-amber-50 to-yellow-100/70 border-amber-300 ring-2 ring-amber-400/20"
                      : idx === 1
                        ? "bg-gradient-to-br from-slate-50 to-slate-100 border-slate-300"
                        : "bg-gradient-to-br from-orange-50/70 to-amber-50/50 border-orange-300";
                  const rankTitle =
                    idx === 0 ? "Juara 1" : idx === 1 ? "Juara 2" : "Juara 3";

                  return (
                    <div
                      key={winner.participantKey}
                      className={`rounded-2xl border p-5 space-y-3 ${medalStyle}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-800">
                          <Award
                            className={`w-4 h-4 ${
                              idx === 0
                                ? "text-amber-600"
                                : idx === 1
                                  ? "text-slate-600"
                                  : "text-orange-600"
                            }`}
                          />
                          {rankTitle}
                        </span>
                        <span className="font-mono text-xs font-bold text-slate-600">
                          {formatDurationSeconds(winner.durationSeconds)}
                        </span>
                      </div>

                      <div>
                        <div className="text-lg font-extrabold text-slate-900 truncate">
                          {winner.participantName}
                        </div>
                        <div className="text-xs text-slate-600 truncate">
                          {winner.participantUnit || "-"}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-900/10">
                        <div>
                          <div className="text-[10px] font-bold uppercase text-slate-500">
                            Skor Akhir
                          </div>
                          <div className="text-2xl font-black text-slate-900">
                            {winner.finalScore ?? winner.effectiveScore}
                          </div>
                        </div>
                        <div className="text-right text-xs font-semibold text-slate-700">
                          {winner.correctCount}/{winner.totalCount || "-"} Benar
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {leaderboard.length > 3 && (
              <div className="pt-2 border-t border-slate-100">
                <div className="text-xs font-bold text-slate-600 mb-2">
                  Peringkat Berikutnya (#4 – #{leaderboard.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {leaderboard.slice(3).map((p) => (
                    <div
                      key={p.participantKey}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <span className="font-mono font-bold text-slate-500 mr-1.5">
                          #{p.rank}
                        </span>
                        <span className="font-bold text-slate-900">
                          {p.participantName}
                        </span>
                      </div>
                      <span className="font-mono font-extrabold text-slate-800 shrink-0">
                        {p.effectiveScore} ({formatDurationSeconds(p.durationSeconds)})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Itemized Question Review: Mana yang Salah & Siapa Saja yang Menjawab Salah */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-purple-600" />
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Review Soal: Mana yang Salah &amp; Siapa yang Menjawab Salah
                  </h2>
                  <p className="text-xs text-slate-500">
                    Analisis setiap butir soal beserta daftar peserta yang menjawab kurang tepat.
                  </p>
                </div>
              </div>

              <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-100 text-xs">
                <button
                  type="button"
                  onClick={() => setReviewWrongOnly(false)}
                  className={`px-3 py-1.5 rounded-lg font-bold transition ${
                    !reviewWrongOnly
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Semua Soal ({questionReviews.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewWrongOnly(true)}
                  className={`px-3 py-1.5 rounded-lg font-bold transition ${
                    reviewWrongOnly
                      ? "bg-rose-600 text-white shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Hanya Ada Salah ({questionReviews.filter((q) => q.wrongCount > 0).length})
                </button>
              </div>
            </div>

            {displayedQuestionReviews.length === 0 ? (
              <div className="p-8 text-center rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                {questionReviews.length === 0
                  ? "Kategori quiz ini dinilai secara manual oleh Trainer atau belum memiliki butir otomatis."
                  : "Tidak ada butir soal yang salah pada sesi ini."}
              </div>
            ) : (
              <div className="space-y-3">
                {displayedQuestionReviews.map((q) => (
                  <div
                    key={q.itemNumber}
                    className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
                      q.wrongCount > 0
                        ? "border-rose-200 bg-rose-50/25"
                        : "border-emerald-200 bg-emerald-50/25"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="text-sm font-bold text-slate-900">
                          <span className="inline-block mr-2 px-2 py-0.5 rounded-md bg-slate-900 text-white text-xs font-extrabold">
                            Soal #{q.itemNumber}
                          </span>
                          {q.prompt}
                        </div>
                        <div className="text-xs text-emerald-800 font-semibold">
                          Kunci Jawaban Benar:{" "}
                          <span className="px-2 py-0.5 rounded bg-emerald-100 border border-emerald-200">
                            {q.correctAnswer}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-xs">
                        <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-bold text-slate-700">
                          Akurasi: {q.accuracyPct}%
                        </span>
                        <span
                          className={`px-2.5 py-1 rounded-full font-bold ${
                            q.wrongCount > 0
                              ? "bg-rose-100 text-rose-800 border border-rose-200"
                              : "bg-emerald-100 text-emerald-800 border border-emerald-200"
                          }`}
                        >
                          {q.wrongCount} Salah
                        </span>
                      </div>
                    </div>

                    {q.wrongParticipants.length === 0 ? (
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {q.totalAttempted === 0
                            ? "Belum ada peserta menjawab soal ini."
                            : "Seluruh peserta menjawab benar pada soal ini."}
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-1.5 pt-2 border-t border-rose-200/70">
                        <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700 flex items-center gap-1.5">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>
                            Peserta yang Menjawab Salah ({q.wrongParticipants.length} orang):
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {q.wrongParticipants.map((wp) => (
                            <div
                              key={`${q.itemNumber}-${wp.participantKey}`}
                              className="p-2.5 rounded-xl bg-white border border-rose-200 text-xs space-y-0.5"
                            >
                              <div className="font-bold text-slate-900 truncate">
                                {wp.participantName}
                              </div>
                              <div className="text-[11px] text-rose-700 truncate">
                                Menjawab: <strong>{wp.chosenAnswer}</strong>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <QuizShareModal
        pkg={shareModalOpen ? pkg : null}
        onClose={() => setShareModalOpen(false)}
      />
    </div>
  );
}
