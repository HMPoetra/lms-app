"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  Circle,
  ListTodo,
  Lock,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import type {
  ChatMessageRecord,
  ChatSessionRecord,
  PersonalTaskRecord,
} from "@/lib/server-enhancement-store";
import { FormattedBotContent } from "@/components/chatbot/LmsAssistantWidget";
import { dispatchNavigationStart, ActionLoading, OpenBookAnimation } from "@/components/loading";
import {
  hasActiveQuizAttemptSession,
  hasLocalViraAssessmentLock,
  VIRA_ASSESSMENT_LOCK_EVENT,
} from "@/lib/vira-assessment-lock";

const ROLE_QUICK_STARTERS: Record<string, string[]> = {
  kepala_admin: [
    "Apakah saya masih ada tugas?",
    "Bagaimana status antrean approval saya saat ini?",
    "Bagaimana prosedur sistem approval Head Admin?",
    "Bagaimana cara menerbitkan dan membatalkan (revoke) sertifikat pemateri?",
  ],
  admin: [
    "Apakah saya masih ada tugas?",
    "Bagaimana cara melakukan evaluasi peserta?",
    "Bagaimana cara mengatur distribusi Quiz, TTS, dan Games berdasarkan Job Level?",
    "Bagaimana cara menerbitkan sertifikat pemateri?",
  ],
  trainer: [
    "Apakah saya masih ada tugas?",
    "Bagaimana cara melakukan evaluasi peserta?",
    "Bagaimana alur mengajukan modul atau program agar disetujui Head Admin?",
    "Bagaimana cara menggunakan Kelas Online Local, Raise Hand, dan Rekam Sesi?",
  ],
  trainee: [
    "Apakah saya masih ada tugas?",
    "Bagaimana progres nilai, jadwal, dan sertifikat saya saat ini?",
    "Bagaimana cara belajar materi, mengerjakan kuis, dan mengunduh e-sertifikat?",
    "Bagaimana cara bergabung ke Kelas Online Local menggunakan kode?",
  ],
};

function formatWaMessageTime(raw?: string): string {
  if (!raw) return "";
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .format(new Date(parsed))
      .replace(".", ":");
  }
  const m = raw.match(/(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : "";
}

export default function LocalAssistantPage() {
  const { currentUser, can, quizAttemptSessions } = useLMS();
  const { notify } = useFeedback();

  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [personalTasks, setPersonalTasks] = useState<PersonalTaskRecord[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [savingTask, setSavingTask] = useState(false);
  const [serverLockedMsg, setServerLockedMsg] = useState<string | null>(null);
  const [localLocked, setLocalLocked] = useState(false);

  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [question, setQuestion] = useState("");
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLocalLocked(hasLocalViraAssessmentLock());
    const onLockChange = () => setLocalLocked(hasLocalViraAssessmentLock());
    window.addEventListener(VIRA_ASSESSMENT_LOCK_EVENT, onLockChange);
    return () => window.removeEventListener(VIRA_ASSESSMENT_LOCK_EVENT, onLockChange);
  }, []);

  const isAssessmentLocked =
    Boolean(serverLockedMsg) ||
    localLocked ||
    hasActiveQuizAttemptSession(quizAttemptSessions, currentUser?.id);

  const loadState = useCallback(async (targetSessionId?: string) => {
    setLoading(true);
    try {
      const qs = targetSessionId ? `?sessionId=${encodeURIComponent(targetSessionId)}` : "";
      const res = await fetch(`/api/chatbot${qs}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sessions?: ChatSessionRecord[];
        activeSessionId?: string | null;
        messages?: ChatMessageRecord[];
        personalTasks?: PersonalTaskRecord[];
        assessmentLocked?: boolean;
        assessmentLockMessage?: string;
      };
      if (res.ok && json.ok) {
        if (json.assessmentLocked) {
          setServerLockedMsg(
            json.assessmentLockMessage ||
              "Vira dinonaktifkan sementara selama Anda sedang mengerjakan Quiz / Tugas / Ujian."
          );
          setSessions([]);
          setMessages([]);
          setPersonalTasks([]);
        } else {
          setServerLockedMsg(null);
          setSessions(json.sessions || []);
          setActiveSessionId(json.activeSessionId || undefined);
          setMessages(json.messages || []);
          if (json.personalTasks) setPersonalTasks(json.personalTasks);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const handleSelectSession = (sid: string) => {
    setActiveSessionId(sid);
    void loadState(sid);
  };

  const handleNewConversation = () => {
    setActiveSessionId(undefined);
    setMessages([]);
  };

  const handleDeleteSession = async (sid: string) => {
    const res = await fetch(`/api/chatbot?sessionId=${encodeURIComponent(sid)}`, {
      method: "DELETE", credentials: "same-origin", headers: withCsrfHeaders(),
    });
    if (res.ok) {
      if (activeSessionId === sid) {
        setActiveSessionId(undefined);
        setMessages([]);
      }
      await loadState();
    }
  };

  const handleAsk = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q || sending) return;
    setQuestion("");
    setSending(true);

    const tempUser: ChatMessageRecord = {
      id: `opt-${Date.now()}`,
      sessionId: activeSessionId || "pending",
      userId: currentUser.id,
      role: "user",
      content: q,
      sources: [],
      ctaLinks: [],
      grounded: true,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUser]);

    try {
      const res = await fetch("/api/chatbot", {
        method: "POST", credentials: "same-origin", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ question: q, sessionId: activeSessionId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        assessmentLocked?: boolean;
        session?: ChatSessionRecord;
        userMessage?: ChatMessageRecord;
        assistantMessage?: ChatMessageRecord;
        tasksMutated?: boolean;
        personalTasks?: PersonalTaskRecord[];
      };
      if (res.status === 403 && json.assessmentLocked) {
        setServerLockedMsg(
          json.error ||
            "Vira dinonaktifkan sementara selama Anda sedang mengerjakan Quiz / Tugas / Ujian."
        );
        setMessages((prev) => prev.filter((m) => m.id !== tempUser.id));
        return;
      }
      if (!res.ok || !json.ok || !json.assistantMessage) {
        notify({
          type: "error",
          title: "Gagal Memproses Pertanyaan",
          message: json.error || "Terjadi kesalahan pada layanan Vira.",
        });
        setMessages((prev) => prev.filter((m) => m.id !== tempUser.id));
        return;
      }
      if (json.session) {
        setActiveSessionId(json.session.id);
        setSessions((prev) => [
          json.session!,
          ...prev.filter((s) => s.id !== json.session!.id),
        ]);
      }
      if (json.tasksMutated && json.personalTasks) {
        setPersonalTasks(json.personalTasks);
      }
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempUser.id),
        ...(json.userMessage ? [json.userMessage] : [tempUser]),
        json.assistantMessage!,
      ]);
    } catch {
      notify({
        type: "error",
        title: "Koneksi Gagal",
        message: "Tidak dapat menghubungi layanan Vira (Virtual Assistant Megaversity). Silakan coba lagi.",
      });
      setMessages((prev) => prev.filter((m) => m.id !== tempUser.id));
    } finally {
      setSending(false);
    }
  };

  const handleReindex = async () => {
    setReindexing(true);
    try {
      const res = await fetch("/api/chatbot/reindex", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders(),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        documentCount?: number;
        chunkCount?: number;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Re-Index Gagal",
          message: json.error || "Gagal memperbarui basis pengetahuan lokal.",
        });
        return;
      }
      notify({
        type: "success",
        title: "Basis Pengetahuan Diperbarui",
        message: `${json.documentCount || 0} dokumen & ${json.chunkCount || 0} segmen pengetahuan terindeks secara lokal.`,
      });
    } finally {
      setReindexing(false);
    }
  };

  const handleAddPersonalTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (title.length < 2 || savingTask) return;
    setSavingTask(true);
    try {
      const res = await fetch("/api/chatbot/tasks", {
        method: "POST", credentials: "same-origin", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ title }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        tasks?: PersonalTaskRecord[];
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Menambah Agenda",
          message: json.error || "Tidak dapat menyimpan pengingat pribadi.",
        });
        return;
      }
      setNewTaskTitle("");
      if (json.tasks) setPersonalTasks(json.tasks);
    } finally {
      setSavingTask(false);
    }
  };

  const handleTogglePersonalTask = async (task: PersonalTaskRecord) => {
    const nextStatus = task.status === "done" ? "pending" : "done";
    const res = await fetch("/api/chatbot/tasks", {
      method: "PATCH", credentials: "same-origin", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ taskId: task.id, status: nextStatus }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      tasks?: PersonalTaskRecord[];
    };
    if (res.ok && json.ok && json.tasks) {
      setPersonalTasks(json.tasks);
    }
  };

  const handleDeletePersonalTask = async (taskId: string) => {
    const res = await fetch(`/api/chatbot/tasks?id=${encodeURIComponent(taskId)}`, {
      method: "DELETE", credentials: "same-origin", headers: withCsrfHeaders(),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      tasks?: PersonalTaskRecord[];
    };
    if (res.ok && json.ok && json.tasks) {
      setPersonalTasks(json.tasks);
    }
  };

  const starters =
    ROLE_QUICK_STARTERS[currentUser?.role || "trainee"] ||
    ROLE_QUICK_STARTERS.trainee;

  return (
    <div className="w-full max-w-[1600px] mx-auto space-y-4">
      {/* Compact Header */}
      <div className="bg-white rounded-2xl border border-[#dfe5e7] px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/vira-avatar.png"
            alt="Vira - Virtual Assistant Megaversity"
            className="h-14 w-auto object-contain shrink-0"
          />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[#111b21] tracking-tight">
                Vira
              </h1>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#006d5b]">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
                Asisten Pribadi Aktif
              </span>
            </div>
            <p className="text-sm text-[#54656f] mt-0.5">
              {currentUser?.role === "trainee"
                ? "Virtual Assistant Megaversity yang siap membantu cek tugas, jadwal, panduan fitur LMS, materi belajar, hingga pertanyaan umum."
                : "Virtual Assistant Megaversity untuk manajemen tugas/approval, panduan LMS, dokumentasi internal sesuai peran, dan pertanyaan umum."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {can("manage_kb_index") && (
            <button
              type="button"
              onClick={() => void handleReindex()}
              disabled={reindexing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#d1d7db] bg-white hover:bg-[#e7f8f3] hover:border-[#9cd8c8] text-xs font-semibold text-[#006d5b] disabled:opacity-50 transition"
            >
              {reindexing ? (
                <ActionLoading inline label="Mengindeks..." />
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Indeks Ulang KB</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Assessment Active Lock Guard */}
      {isAssessmentLocked ? (
        <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h2 className="text-base font-bold text-[#111b21]">
              Vira Dinonaktifkan Selama Quiz / Tugas Berlangsung
            </h2>
            <p className="text-xs text-[#54656f] leading-relaxed">
              {serverLockedMsg ||
                "Untuk menjaga integritas evaluasi, Vira tidak dapat diakses saat Anda sedang mengerjakan Quiz, Tugas, TTS, Games, maupun Ujian Akhir. Selesaikan dan kumpulkan sesi Anda terlebih dahulu."}
            </p>
          </div>
          <Link
            href="/trainee-portal/learn"
            onClick={() => dispatchNavigationStart("/trainee-portal/learn")}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#008069] hover:bg-[#006d5b] text-white text-xs font-semibold transition"
          >
            Kembali ke Sesi Belajar &amp; Evaluasi
          </Link>
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] xl:grid-cols-[320px_1fr] gap-4 items-stretch">
        {/* Session & Personal Assistant Sidebar */}
        <aside className="flex flex-col gap-4 lg:h-[calc(100vh-11.5rem)] lg:min-h-[680px]">
          <div className="bg-white rounded-2xl border border-[#dfe5e7] p-4 space-y-3 flex-1 min-h-0 flex flex-col">
            <button
              type="button"
              onClick={handleNewConversation}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#008069] hover:bg-[#006d5b] text-white text-xs font-semibold transition shrink-0"
            >
              <MessageSquarePlus className="w-4 h-4" />
              Chat Baru
            </button>

            <div className="space-y-1 flex-1 overflow-y-auto pr-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#667781] px-1 pt-1">
                Riwayat Chat ({sessions.length})
              </p>
              {sessions.length === 0 ? (
                <p className="text-xs text-slate-400 px-1 py-2">
                  Belum ada riwayat percakapan tersimpan.
                </p>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs cursor-pointer transition ${
                      activeSessionId === s.id
                        ? "bg-[#e7f8f3] text-[#006d5b] font-semibold border border-[#bfe8dc]"
                        : "hover:bg-[#f5f6f6] text-[#111b21] border border-transparent"
                    }`}
                    onClick={() => handleSelectSession(s.id)}
                  >
                    <span className="truncate flex-1">{s.title}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteSession(s.id);
                      }}
                      title="Hapus sesi"
                      className="opacity-60 group-hover:opacity-100 p-1 rounded hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Agenda & Pengingat Pribadi Vira */}
          <div className="bg-white rounded-2xl border border-[#dfe5e7] p-4 space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#111b21]">
                <ListTodo className="w-3.5 h-3.5 text-[#008069]" />
                Agenda Pribadi ({personalTasks.filter((t) => t.status === "pending").length})
              </span>
            </div>

            <form onSubmit={(e) => void handleAddPersonalTask(e)} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Tambah tugas/pengingat..."
                className="flex-1 min-w-0 px-3 py-1.5 rounded-full border border-[#d1d7db] text-xs text-[#111b21] focus:outline-none focus:ring-2 focus:ring-[#008069]/20 focus:border-[#008069]"
              />
              <button
                type="submit"
                disabled={savingTask || newTaskTitle.trim().length < 2}
                title="Tambah agenda"
                className="p-2 rounded-full bg-[#008069] hover:bg-[#006d5b] text-white disabled:opacity-40 transition"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>

            <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-0.5">
              {personalTasks.length === 0 ? (
                <p className="text-[11px] text-[#667781] leading-relaxed">
                  Belum ada catatan pribadi. Bisa ditambah di sini atau ketik ke Vira: &ldquo;Ingatkan saya besok jam 09:00 ...&rdquo;
                </p>
              ) : (
                personalTasks.map((t) => (
                  <div
                    key={t.id}
                    className="group flex items-start justify-between gap-2 px-2.5 py-2 rounded-xl border border-[#e7ecee] bg-[#f8faf9] hover:bg-[#f0f7f5] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => void handleTogglePersonalTask(t)}
                      className="flex items-start gap-2 text-left flex-1 min-w-0"
                    >
                      {t.status === "done" ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#008069] shrink-0 mt-0.5" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-[#667781] shrink-0 mt-0.5" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block leading-snug ${
                            t.status === "done"
                              ? "line-through text-slate-400"
                              : "text-[#111b21] font-medium"
                          }`}
                        >
                          {t.title}
                        </span>
                        {(t.dueDate || t.dueTime) && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-[#54656f] mt-0.5">
                            <CalendarClock className="w-2.5 h-2.5" />
                            {[t.dueDate, t.dueTime].filter(Boolean).join(" ")}
                          </span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePersonalTask(t.id)}
                      title="Hapus agenda"
                      className="opacity-60 group-hover:opacity-100 p-1 rounded hover:bg-rose-50 hover:text-rose-600 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>

        {/* Main Chat Area (WhatsApp Messaging Style & Expanded Canvas) */}
        <section className="bg-[#efeae2] rounded-2xl border border-[#d1d7db] flex flex-col h-[700px] lg:h-[calc(100vh-11.5rem)] lg:min-h-[680px] overflow-hidden shadow-xs">
          {/* WhatsApp Chat Room Header */}
          <div className="px-4 sm:px-5 py-3 bg-[#006d5b] text-white border-b border-[#005749] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/vira-avatar.png"
                alt="Vira"
                className="h-10 w-auto object-contain shrink-0"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold leading-tight truncate">Vira</p>
                <p className="text-[11px] text-emerald-100 truncate">
                  Virtual Assistant Megaversity · {sending ? "sedang mengetik..." : "Online"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleNewConversation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition shrink-0"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Percakapan Baru</span>
            </button>
          </div>

          {/* Chat Message Stream */}
          <div
            className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-2.5 bg-[#efeae2]"
            style={{
              backgroundImage: "radial-gradient(rgba(17, 27, 33, 0.06) 1px, transparent 1px)",
              backgroundSize: "20px 20px",
            }}
          >
            {loading ? (
              <div className="mx-auto w-fit mt-10 px-4 py-2 rounded-xl bg-white/90 border border-black/5 text-xs text-[#54656f]">
                Memuat riwayat chat...
              </div>
            ) : messages.length === 0 ? (
              <div className="max-w-2xl mx-auto py-6 space-y-5">
                <div className="mx-auto w-fit px-3.5 py-1 rounded-lg bg-white/90 border border-black/5 text-[11px] font-medium text-[#54656f]">
                  Hari Ini
                </div>
                <div className="bg-white rounded-2xl border border-[#e5e0d8] p-5 text-center space-y-2.5 shadow-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/vira-avatar.png"
                    alt="Vira - Virtual Assistant Megaversity"
                    className="h-32 w-auto object-contain mx-auto"
                  />
                  <h2 className="text-base font-bold text-[#111b21]">
                    Halo {currentUser?.fullName}, saya Vira! Ada yang bisa dibantu?
                  </h2>
                  <p className="text-xs text-[#54656f] leading-relaxed max-w-xl mx-auto">
                    {currentUser?.role === "trainee"
                      ? "Sebagai Virtual Assistant Megaversity, Vira memahami bahasa sehari-hari maupun singkatan dan siap membantu tugas Anda, jadwal, fitur LMS, materi belajar, serta topik umum."
                      : "Sebagai Virtual Assistant Megaversity, Vira memahami singkatan maupun typo dan siap membantu tanggungan kerja, approval, panduan LMS, dokumentasi internal sesuai peran, serta pertanyaan umum."}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {starters.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void handleAsk(q)}
                      className="text-left px-4 py-3 rounded-xl bg-white hover:bg-[#e7f8f3] border border-[#e2ddd5] hover:border-[#9cd8c8] text-xs font-medium text-[#111b21] transition shadow-xs"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div className="mx-auto w-fit px-3.5 py-1 rounded-lg bg-white/90 border border-black/5 text-[11px] font-medium text-[#54656f]">
                  Hari Ini
                </div>
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "items-start gap-2.5 justify-start"}`}
                  >
                    {m.role !== "user" && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src="/vira-avatar.png"
                        alt="Vira"
                        className="h-9 w-auto object-contain shrink-0 mt-0.5"
                      />
                    )}
                    <div
                      className={`${
                        m.role === "user"
                          ? "max-w-[82%] sm:max-w-[68%] bg-[#d9fdd3] border border-[#c2efc0] text-[#111b21] rounded-2xl rounded-tr-xs"
                          : "max-w-[86%] sm:max-w-[74%] bg-white border border-[#e5e0d8] text-[#111b21] rounded-2xl rounded-tl-xs"
                      } px-4 py-2.5 shadow-xs`}
                    >
                      {m.role === "user" ? (
                        <div className="space-y-1">
                          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                            {m.content}
                          </p>
                          <div className="flex items-center justify-end gap-1 text-[10px] text-[#667781]">
                            <span>{formatWaMessageTime(m.createdAt)}</span>
                            <CheckCheck className="w-3.5 h-3.5 text-[#027eb5]" />
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <FormattedBotContent content={m.content} />

                          {m.ctaLinks && m.ctaLinks.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                              {m.ctaLinks.map((cta) => (
                                <Link
                                  key={cta.href}
                                  href={cta.href}
                                  onClick={() => dispatchNavigationStart(cta.href)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e7f8f3] hover:bg-[#d2f2e9] border border-[#bfe8dc] text-[#006d5b] text-xs font-semibold transition"
                                >
                                  {cta.label}
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </Link>
                              ))}
                            </div>
                          )}

                          {m.sources &&
                            m.sources.length > 0 &&
                            (currentUser?.role === "trainer" ||
                              currentUser?.role === "admin" ||
                              currentUser?.role === "kepala_admin") && (
                            <div className="pt-2 border-t border-slate-100 space-y-1.5">
                              <p className="text-[11px] font-semibold text-[#006d5b] flex items-center gap-1.5">
                                <BookOpen className="w-3.5 h-3.5" />
                                Referensi Basis Pengetahuan Internal:
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {m.sources.map((src, idx) => (
                                  <div
                                    key={idx}
                                    className="rounded-lg bg-[#f7f5f0] border border-[#e5e0d8] px-2.5 py-2 text-[11px]"
                                  >
                                    <p className="font-semibold text-[#111b21] truncate">
                                      {src.title}
                                    </p>
                                    <p className="text-[#54656f] line-clamp-2 mt-0.5">
                                      {src.snippet}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-end text-[10px] text-[#667781]">
                            <span>{formatWaMessageTime(m.createdAt)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </>
            )}
            {sending && (
              <div className="flex items-center gap-2 text-xs text-[#54656f] bg-white/95 w-fit px-3.5 py-2 rounded-xl border border-black/5 shadow-xs">
                <OpenBookAnimation size="xs" />
                Vira sedang mengetik jawaban...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Shortcut Chips Bar */}
          <div className="px-4 pt-2.5 pb-1 bg-[#f0f2f5] border-t border-[#d1d7db] flex flex-wrap items-center gap-1.5 shrink-0">
            {[
              { label: "Cek Tugas Saya", prompt: "Apakah saya masih ada tugas?" },
              { label: "Briefing Hari Ini", prompt: "Ringkasan dan briefing saya hari ini" },
              { label: "Jadwal & Kelas", prompt: "Jadwal dan kelas online saya" },
              { label: "Notifikasi", prompt: "Cek notifikasi saya" },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={sending}
                onClick={() => void handleAsk(chip.prompt)}
                className="px-3 py-1 rounded-full bg-white hover:bg-[#e7f8f3] border border-[#d1d7db] hover:border-[#9cd8c8] text-[11px] font-semibold text-[#006d5b] transition disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* WhatsApp-style Message Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(question);
            }}
            className="px-4 pb-3.5 pt-2 bg-[#f0f2f5] flex items-center gap-2.5 shrink-0"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                currentUser?.role === "trainee"
                  ? "Ketik pesan ke Vira (tugas, jadwal, LMS, atau topik umum)..."
                  : "Ketik pesan ke Vira (tugas, approval, SOP, LMS, atau topik umum)..."
              }
              className="flex-1 px-4 py-2.5 rounded-full bg-white border border-[#d1d7db] text-sm text-[#111b21] focus:outline-none focus:ring-2 focus:ring-[#008069]/20 focus:border-[#008069]"
            />
            <button
              type="submit"
              disabled={sending || !question.trim()}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#008069] hover:bg-[#006d5b] text-white text-xs font-semibold transition disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </form>
        </section>
      </div>
      )}
    </div>
  );
}
