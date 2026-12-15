"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  Check,
  CheckCircle2,
  Clock,
  EyeOff,
  Gamepad2,
  Grid3X3,
  Loader2,
  Lock,
  Radio,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
  Users,
  XCircle,
} from "lucide-react";
import type {
  AssessmentSubmissionAnswerItem,
  QuizCategory,
} from "@/lib/lms-types";
import {
  formatMcOptionWithLetter,
  getMcOptionLetter,
  stripMcOptionPrefix,
  type TtsGridCellMeta,
} from "@/lib/lms-engine";
import { getQuizOptionPalette } from "@/lib/quiz-arena-theme";
import type { LiveQuizCheatEventType } from "@/lib/live-quiz-types";
import { useLMS } from "@/context/LMSContext";

interface PublicQuizMetadata {
  id: string;
  shareCode: string;
  moduleId: number;
  moduleCode: string;
  moduleTitle: string;
  category: QuizCategory;
  title: string;
  description: string;
  instructions: string;
  estimatedMinutes: number;
  passingGrade: number;
  attemptLimit?: number;
}

interface PublicLiveSessionSummary {
  sessionId: string;
  status: "waiting_lobby" | "active" | "completed";
  startedAt: string | null;
  endedAt: string | null;
  participantCount: number;
  finishedCount: number;
  myStatus: "waiting" | "in_progress" | "finished" | null;
  myViolationCount: number;
  kicked?: boolean;
}

interface PublicAttemptStatus {
  attemptLimit: number;
  usedAttempts: number;
  limitReached: boolean;
  lastScore?: number;
  lastPassed?: boolean | null;
  lastReviewStatus?: "graded" | "pending_review";
}

interface PublicMcQuestion {
  id: number;
  question: string;
  options: string[];
  weight?: number;
}

interface PublicTtsClue {
  id: number;
  number: number;
  direction: "ACROSS" | "DOWN";
  clue: string;
  row: number;
  col: number;
  wordLength: number;
  weight?: number;
}

interface PublicTtsPayload {
  rows: number;
  cols: number;
  cells: Record<string, TtsGridCellMeta>;
  clues: PublicTtsClue[];
}

interface PublicSopGamePayload {
  id: number;
  title: string;
  description: string;
  steps: string[];
  totalSteps: number;
}

interface PublicEssayPrompt {
  id: number;
  title: string;
  prompt: string;
}

interface PublicCaseTask {
  id: number;
  title: string;
  scenario: string;
  deliverables: string[];
}

interface PublicQuizSubmitResult {
  submissionId: number;
  shareCode: string;
  category: QuizCategory;
  title: string;
  score: number;
  passingGrade: number;
  passed: boolean | null;
  reviewStatus: "graded" | "pending_review";
  correctCount: number;
  totalCount: number;
  attemptLimit?: number;
  usedAttempts?: number;
  canRetry?: boolean;
  liveSessionStatus?: string | null;
  answers?: AssessmentSubmissionAnswerItem[];
}

export default function PublicQuizPlayerPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const { isAuthenticated, isStoreHydrated, currentUser } = useLMS();
  const rawCode = decodeURIComponent(String(params?.code || "")).trim();

  useEffect(() => {
    if (isStoreHydrated && !isAuthenticated && rawCode) {
      router.replace(`/login?next=${encodeURIComponent(`/quiz/play/${rawCode}`)}`);
    }
  }, [isStoreHydrated, isAuthenticated, rawCode, router]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quiz, setQuiz] = useState<PublicQuizMetadata | null>(null);
  const [liveSession, setLiveSession] = useState<PublicLiveSessionSummary | null>(null);
  const [attemptStatus, setAttemptStatus] = useState<PublicAttemptStatus | null>(null);

  const [mcQuestions, setMcQuestions] = useState<PublicMcQuestion[]>([]);
  const [ttsData, setTtsData] = useState<PublicTtsPayload | null>(null);
  const [gameData, setGameData] = useState<PublicSopGamePayload | null>(null);
  const [essayPrompts, setEssayPrompts] = useState<PublicEssayPrompt[]>([]);
  const [caseTasks, setCaseTasks] = useState<PublicCaseTask[]>([]);

  // Participant identity (authenticated user)
  const [participantName, setParticipantName] = useState(currentUser?.fullName || "");
  const [participantUnit, setParticipantUnit] = useState("");
  const [hasJoinedLive, setHasJoinedLive] = useState(false);
  const [joiningLive, setJoiningLive] = useState(false);
  const [joinLiveError, setJoinLiveError] = useState<string | null>(null);
  const [kickedNotice, setKickedNotice] = useState<string | null>(null);

  // Answers state per category
  const [mcAnswers, setMcAnswers] = useState<Record<number, number>>({});
  const [currentMcIdx, setCurrentMcIdx] = useState<number>(0);
  const [identityConfirmed, setIdentityConfirmed] = useState<boolean>(false);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [ttsInputs, setTtsInputs] = useState<Record<string, string>>({});
  const [activeTtsDir, setActiveTtsDir] = useState<"ACROSS" | "DOWN">("ACROSS");
  const ttsCellRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [orderedSteps, setOrderedSteps] = useState<string[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const [essayAnswer, setEssayAnswer] = useState("");
  const [taskUrl, setTaskUrl] = useState("");
  const [taskNotes, setTaskNotes] = useState("");

  // Lifecycle & Anti-Cheat Proctoring Telemetry
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicQuizSubmitResult | null>(null);
  const [violationCount, setViolationCount] = useState(0);
  const [lastViolationNote, setLastViolationNote] = useState<string | null>(null);
  const lastCheatMsRef = useRef<number>(0);

  const fetchPublicQuiz = useCallback(async () => {
    if (!rawCode) {
      setLoadError("Kode Quiz tidak valid.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/quiz/public/${encodeURIComponent(rawCode)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.status === 401 || data?.requiresLogin) {
        router.replace(`/login?next=${encodeURIComponent(`/quiz/play/${rawCode}`)}`);
        return;
      }
      if (!res.ok || !data.ok) {
        setLoadError(data.error || "Paket Quiz / Games / TTS tidak ditemukan.");
        setQuiz(null);
        return;
      }
      setQuiz(data.quiz);
      setLiveSession(data.liveSession || null);
      setAttemptStatus(data.attemptStatus || null);
      const resolvedParticipantName =
        (typeof data.participant?.fullName === "string" && data.participant.fullName.trim()) ||
        (typeof data.guestName === "string" && data.guestName.trim()) ||
        (isAuthenticated ? currentUser?.fullName || "" : "");
      if (resolvedParticipantName) {
        setParticipantName((prev) => prev || resolvedParticipantName);
      }
      if (typeof data.participant?.defaultUnit === "string" && data.participant.defaultUnit.trim()) {
        setParticipantUnit((prev) => prev || data.participant.defaultUnit);
      }
      if (data.liveSession?.myStatus === "waiting" || data.liveSession?.myStatus === "in_progress") {
        setHasJoinedLive(true);
        if (resolvedParticipantName.length >= 2) {
          setIdentityConfirmed(true);
        }
      }
      if (typeof data.liveSession?.myViolationCount === "number") {
        setViolationCount(data.liveSession.myViolationCount);
      }
      setMcQuestions(Array.isArray(data.mcQuestions) ? data.mcQuestions : []);
      setTtsData(data.tts || null);
      setGameData(data.game || null);
      setOrderedSteps(Array.isArray(data.game?.steps) ? data.game.steps : []);
      setEssayPrompts(Array.isArray(data.essayPrompts) ? data.essayPrompts : []);
      setCaseTasks(Array.isArray(data.caseTasks) ? data.caseTasks : []);
    } catch {
      setLoadError("Gagal memuat soal dari server.");
    } finally {
      setLoading(false);
    }
  }, [currentUser?.fullName, isAuthenticated, rawCode, router]);

  useEffect(() => {
    void fetchPublicQuiz();
  }, [fetchPublicQuiz]);

  // Are questions unlocked & actively being worked on?
  const isWaitingInLobby =
    Boolean(liveSession && liveSession.status === "waiting_lobby") && !result;

  const mustJoinActiveLiveFirst =
    Boolean(liveSession && liveSession.status === "active") &&
    !hasJoinedLive &&
    !result;

  const isLimitLocked = Boolean(attemptStatus?.limitReached && !result);

  const canAnswerNow =
    Boolean(quiz) &&
    !result &&
    !isLimitLocked &&
    !isWaitingInLobby &&
    !mustJoinActiveLiveFirst;

  const isMcCategory = quiz?.category === "Pilihan Ganda";
  const isActivelyWorkingOnQuestions =
    canAnswerNow && (!isMcCategory || identityConfirmed);

  // Restore forward-only MC progress from sessionStorage so mid-quiz browser reload cannot rewind to previous questions
  const progressStorageKey = quiz ? `lms_qplay_prog_${quiz.id}` : "";
  useEffect(() => {
    if (!progressStorageKey || !isMcCategory || mcQuestions.length === 0 || result) {
      return;
    }
    try {
      const raw = window.sessionStorage.getItem(progressStorageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        currentMcIdx?: number;
        mcAnswers?: Record<number, number>;
        participantName?: string;
        participantUnit?: string;
        identityConfirmed?: boolean;
        elapsedSeconds?: number;
      };
      if (saved.mcAnswers && typeof saved.mcAnswers === "object") {
        setMcAnswers(saved.mcAnswers);
      }
      if (typeof saved.currentMcIdx === "number" && saved.currentMcIdx >= 0) {
        setCurrentMcIdx(
          Math.min(mcQuestions.length - 1, Math.floor(saved.currentMcIdx))
        );
      }
      if (typeof saved.participantName === "string" && saved.participantName.trim()) {
        setParticipantName((prev) => prev || saved.participantName || "");
      }
      if (typeof saved.participantUnit === "string" && saved.participantUnit.trim()) {
        setParticipantUnit((prev) => prev || saved.participantUnit || "");
      }
      if (saved.identityConfirmed) {
        setIdentityConfirmed(true);
      }
      if (typeof saved.elapsedSeconds === "number" && saved.elapsedSeconds > 0) {
        setElapsedSeconds((prev) => Math.max(prev, Math.floor(saved.elapsedSeconds!)));
      }
    } catch {
      // ignore storage errors
    }
  }, [progressStorageKey, isMcCategory, mcQuestions.length, result]);

  useEffect(() => {
    if (
      !progressStorageKey ||
      !isMcCategory ||
      !identityConfirmed ||
      result ||
      mcQuestions.length === 0
    ) {
      return;
    }
    try {
      window.sessionStorage.setItem(
        progressStorageKey,
        JSON.stringify({
          currentMcIdx,
          mcAnswers,
          participantName,
          participantUnit,
          identityConfirmed,
          elapsedSeconds,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [
    progressStorageKey,
    isMcCategory,
    identityConfirmed,
    result,
    mcQuestions.length,
    currentMcIdx,
    mcAnswers,
    participantName,
    participantUnit,
    elapsedSeconds,
  ]);

  // Visibility-aware, non-overlapping live polling (discovers newly opened Trainer Live sessions too)
  useEffect(() => {
    if (!quiz || result || isLimitLocked) return;

    let inFlight = false;
    const isLite =
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("lms-lite");
    const intervalMs =
      liveSession?.status === "waiting_lobby"
        ? isLite
          ? 3200
          : 2000
        : isLite
          ? 7000
          : 4500;

    const pollOnce = async () => {
      if (inFlight) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      inFlight = true;
      try {
        const res = await fetch(
          `/api/quiz/public/${encodeURIComponent(quiz.shareCode || rawCode)}/live`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (res.ok && data.ok && data.liveSession) {
          setLiveSession(data.liveSession);
          if (data.liveSession.kicked) {
            setKickedNotice(
              "Anda telah dikeluarkan oleh Trainer dari sesi live quiz ini."
            );
            return;
          }
          if (
            data.liveSession.myStatus === "waiting" ||
            data.liveSession.myStatus === "in_progress"
          ) {
            setHasJoinedLive(true);
          }
        }
      } catch {
        // ignore transient polling failure
      } finally {
        inFlight = false;
      }
    };

    const timer = setInterval(() => {
      void pollOnce();
    }, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void pollOnce();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [quiz, liveSession?.status, rawCode, result, isLimitLocked]);

  // Elapsed timer when actively answering
  useEffect(() => {
    if (!isActivelyWorkingOnQuestions || kickedNotice) return;
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isActivelyWorkingOnQuestions, kickedNotice]);

  // Live Score Heartbeat (streams answer progress immediately to Trainer Live Score even if participant started first)
  const sendHeartbeat = useCallback(
    async (override?: { mcAnswers?: Record<number, number> }) => {
      if (!quiz || !canAnswerNow || kickedNotice) return;
      const cleanName = participantName.trim();
      if (cleanName.length < 2) return;
      const latestMc = override?.mcAnswers ?? mcAnswers;
      try {
        const res = await fetch(
          `/api/quiz/public/${encodeURIComponent(quiz.shareCode || rawCode)}/live`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "heartbeat",
              participantName: cleanName,
              participantUnit: participantUnit.trim(),
              durationSeconds: elapsedSeconds,
              mcAnswers: latestMc,
              ttsInputs,
              orderedSteps,
              hasEssayOrTaskContent: Boolean(
                essayAnswer.trim() || taskUrl.trim() || taskNotes.trim()
              ),
            }),
          }
        );
        const data = await res.json().catch(() => null);
        if (data?.kicked) {
          setKickedNotice(
            data.error ||
              "Anda telah dikeluarkan oleh Trainer dari sesi live quiz ini."
          );
          return;
        }
        if (res.ok && data?.ok) {
          setHasJoinedLive(true);
          if (data.sessionStatus) {
            setLiveSession((prev) =>
              prev
                ? { ...prev, status: data.sessionStatus }
                : {
                    sessionId: "live",
                    status: data.sessionStatus,
                    startedAt: null,
                    endedAt: null,
                    participantCount: 1,
                    finishedCount: 0,
                    myStatus: "in_progress",
                    myViolationCount: violationCount,
                  }
            );
          }
        }
      } catch {
        // non-fatal heartbeat failure
      }
    },
    [
      quiz,
      canAnswerNow,
      rawCode,
      participantName,
      participantUnit,
      elapsedSeconds,
      mcAnswers,
      ttsInputs,
      orderedSteps,
      essayAnswer,
      taskUrl,
      taskNotes,
      violationCount,
      kickedNotice,
    ]
  );

  // Trigger debounced heartbeat whenever answers change
  useEffect(() => {
    if (!isActivelyWorkingOnQuestions) return;
    const t = setTimeout(() => {
      void sendHeartbeat();
    }, 550);
    return () => clearTimeout(t);
  }, [
    isActivelyWorkingOnQuestions,
    mcAnswers,
    ttsInputs,
    orderedSteps,
    essayAnswer,
    taskUrl,
    taskNotes,
    sendHeartbeat,
  ]);

  // Periodic heartbeat so a Trainer kick is detected even when the participant is idle
  const sendHeartbeatRef = useRef(sendHeartbeat);
  useEffect(() => {
    sendHeartbeatRef.current = sendHeartbeat;
  }, [sendHeartbeat]);
  useEffect(() => {
    if (!isActivelyWorkingOnQuestions || kickedNotice) return;
    const timer = setInterval(() => {
      void sendHeartbeatRef.current();
    }, 12000);
    return () => clearInterval(timer);
  }, [isActivelyWorkingOnQuestions, kickedNotice]);

  // Anti-Cheat Telemetry (Alt-Tab / Window Blur / Leaving Quiz Website)
  useEffect(() => {
    if (!isActivelyWorkingOnQuestions || kickedNotice) return;

    const reportCheat = (
      eventType: LiveQuizCheatEventType,
      detail: string,
      useBeacon = false
    ) => {
      const now = Date.now();
      if (now - lastCheatMsRef.current < 1200) return;
      lastCheatMsRef.current = now;

      setViolationCount((c) => c + 1);
      setLastViolationNote(detail);

      if (!quiz) return;
      const payload = JSON.stringify({
        action: "cheat",
        participantName: participantName.trim() || "Peserta",
        participantUnit: participantUnit.trim(),
        eventType,
        detail,
      });
      const endpoint = `/api/quiz/public/${encodeURIComponent(
        quiz.shareCode || rawCode
      )}/live`;

      if (useBeacon && typeof navigator !== "undefined" && navigator.sendBeacon) {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon(endpoint, blob);
        return;
      }

      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: useBeacon,
      }).catch(() => undefined);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        reportCheat(
          "alt_tab",
          "Alt-Tab / berpindah ke tab atau aplikasi lain saat kuis berlangsung"
        );
      }
    };
    const onWindowBlur = () => {
      reportCheat(
        "window_blur",
        "Keluar fokus dari jendela browser kuis (Alt-Tab / klik luar)"
      );
    };
    const onPageHide = () => {
      reportCheat(
        "page_leave",
        "Keluar / menutup halaman website kuis sebelum selesai",
        true
      );
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [isActivelyWorkingOnQuestions, kickedNotice, quiz, rawCode, participantName, participantUnit]);

  const handleJoinLiveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quiz || joiningLive) return;
    const cleanName = participantName.trim();
    if (cleanName.length < 2) {
      setJoinLiveError("Nama lengkap wajib diisi minimal 2 karakter.");
      return;
    }

    setJoiningLive(true);
    setJoinLiveError(null);
    try {
      const res = await fetch(
        `/api/quiz/public/${encodeURIComponent(quiz.shareCode || rawCode)}/live`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "join",
            participantName: cleanName,
            participantUnit: participantUnit.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (data.limitReached) {
          await fetchPublicQuiz();
        }
        setJoinLiveError(data.error || "Gagal bergabung ke sesi live quiz.");
        return;
      }
      setHasJoinedLive(true);
      setIdentityConfirmed(true);
      setLiveSession((prev) =>
        prev
          ? {
              ...prev,
              status: data.sessionStatus || prev.status,
              participantCount: data.participantCount ?? prev.participantCount,
              myStatus: data.myStatus || prev.myStatus,
            }
          : prev
      );
    } catch {
      setJoinLiveError("Gagal terhubung ke server.");
    } finally {
      setJoiningLive(false);
    }
  };

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  };

  // Crossword helper: move cell focus cleanly after letter entry
  const focusTtsCell = (r: number, c: number) => {
    const el = ttsCellRefs.current[`${r}-${c}`];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const handleTtsCellChange = (r: number, c: number, val: string) => {
    const letter = val.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(-1);
    const key = `${r}-${c}`;
    setTtsInputs((prev) => ({ ...prev, [key]: letter }));

    if (letter && ttsData) {
      const nextR = activeTtsDir === "DOWN" ? r + 1 : r;
      const nextC = activeTtsDir === "ACROSS" ? c + 1 : c;
      if (ttsData.cells[`${nextR}-${nextC}`]?.active) {
        focusTtsCell(nextR, nextC);
      } else {
        const altR = activeTtsDir === "DOWN" ? r : r + 1;
        const altC = activeTtsDir === "ACROSS" ? c : c + 1;
        if (ttsData.cells[`${altR}-${altC}`]?.active) {
          focusTtsCell(altR, altC);
        }
      }
    }
  };

  const handleTtsCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    r: number,
    c: number
  ) => {
    if (e.key === "Backspace" && !ttsInputs[`${r}-${c}`] && ttsData) {
      const prevR = activeTtsDir === "DOWN" ? r - 1 : r;
      const prevC = activeTtsDir === "ACROSS" ? c - 1 : c;
      if (ttsData.cells[`${prevR}-${prevC}`]?.active) {
        focusTtsCell(prevR, prevC);
      }
    } else if (e.key === "ArrowRight" && ttsData?.cells[`${r}-${c + 1}`]?.active) {
      setActiveTtsDir("ACROSS");
      focusTtsCell(r, c + 1);
    } else if (e.key === "ArrowLeft" && ttsData?.cells[`${r}-${c - 1}`]?.active) {
      setActiveTtsDir("ACROSS");
      focusTtsCell(r, c - 1);
    } else if (e.key === "ArrowDown" && ttsData?.cells[`${r + 1}-${c}`]?.active) {
      setActiveTtsDir("DOWN");
      focusTtsCell(r + 1, c);
    } else if (e.key === "ArrowUp" && ttsData?.cells[`${r - 1}-${c}`]?.active) {
      setActiveTtsDir("DOWN");
      focusTtsCell(r - 1, c);
    }
  };

  const moveSopStep = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= orderedSteps.length) return;
    setOrderedSteps((prev) => {
      const copy = [...prev];
      const tmp = copy[index];
      copy[index] = copy[nextIdx];
      copy[nextIdx] = tmp;
      return copy;
    });
  };

  const ttsCluesAcross = useMemo(
    () => (ttsData?.clues || []).filter((c) => c.direction === "ACROSS"),
    [ttsData?.clues]
  );
  const ttsCluesDown = useMemo(
    () => (ttsData?.clues || []).filter((c) => c.direction === "DOWN"),
    [ttsData?.clues]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quiz || submitting) return;
    setSubmitError(null);

    const cleanName = participantName.trim();
    if (cleanName.length < 2) {
      setSubmitError("Mohon isi Nama Lengkap Anda terlebih dahulu (min. 2 karakter).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/quiz/public/${encodeURIComponent(quiz.shareCode || rawCode)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            participantName: cleanName,
            participantUnit: participantUnit.trim(),
            durationSeconds: elapsedSeconds,
            mcAnswers,
            ttsInputs,
            orderedSteps,
            essayAnswer,
            taskUrl,
            taskNotes,
          }),
        }
      );
      const data = await res.json();
      if (res.status === 401 || data?.requiresLogin) {
        router.replace(`/login?next=${encodeURIComponent(`/quiz/play/${rawCode}`)}`);
        return;
      }
      if (!res.ok || !data.ok) {
        setSubmitError(data.error || "Gagal mengirim jawaban ke server.");
        if (res.status === 403) {
          await fetchPublicQuiz();
        }
        return;
      }
      if (progressStorageKey) {
        try {
          window.sessionStorage.removeItem(progressStorageKey);
        } catch {
          // ignore
        }
      }
      setResult(data as PublicQuizSubmitResult);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setSubmitError("Koneksi gagal saat mengirim jawaban. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmIdentityAndStart = (e?: React.SyntheticEvent) => {
    if (e) e.preventDefault();
    const cleanName = participantName.trim();
    if (cleanName.length < 2) {
      setIdentityError("Mohon isi Nama Lengkap minimal 2 karakter untuk memulai.");
      return;
    }
    setIdentityError(null);
    setIdentityConfirmed(true);
    setCurrentMcIdx(0);
    void sendHeartbeat({ mcAnswers });
  };

  const handleAdvanceMcQuestion = () => {
    const activeQ = mcQuestions[currentMcIdx];
    if (!activeQ) return;
    if (mcAnswers[activeQ.id] === undefined) {
      setSubmitError("Pilih salah satu jawaban terlebih dahulu sebelum melanjutkan.");
      return;
    }
    setSubmitError(null);
    const nextIdx = Math.min(mcQuestions.length - 1, currentMcIdx + 1);
    setCurrentMcIdx(nextIdx);
    void sendHeartbeat({ mcAnswers });
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleResetAndRetry = () => {
    if (result?.canRetry === false) return;
    if (progressStorageKey) {
      try {
        window.sessionStorage.removeItem(progressStorageKey);
      } catch {
        // ignore
      }
    }
    setResult(null);
    setMcAnswers({});
    setCurrentMcIdx(0);
    setTtsInputs({});
    setEssayAnswer("");
    setTaskUrl("");
    setTaskNotes("");
    setElapsedSeconds(0);
    setSubmitError(null);
    void fetchPublicQuiz();
  };

  if (kickedNotice) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4 max-w-md w-full shadow-sm">
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-slate-900">
              Anda Dikeluarkan dari Sesi Live Quiz
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">{kickedNotice}</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <Link
              href="/quiz/play"
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition"
            >
              Masukkan Kode Lain
            </Link>
            <Link
              href="/"
              className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
            >
              Ke Beranda
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3 max-w-md w-full shadow-xs">
          <Loader2 className="w-7 h-7 text-purple-600 animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-700">
            Menyiapkan soal untuk kode{" "}
            <span className="font-mono text-purple-700">{rawCode}</span>...
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !quiz) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4 max-w-md w-full shadow-sm">
          <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-slate-900">
              Quiz / Games / TTS Tidak Ditemukan
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">{loadError}</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <Link
              href="/quiz/play"
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition"
            >
              Masukkan Kode Lain
            </Link>
            <Link
              href="/"
              className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
            >
              Ke Beranda
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activeMcQuestion = mcQuestions[currentMcIdx] || null;
  const isLastMcQuestion =
    mcQuestions.length > 0 && currentMcIdx >= mcQuestions.length - 1;
  const hasSelectedCurrentMcOption =
    activeMcQuestion !== null && mcAnswers[activeMcQuestion.id] !== undefined;
  const mcProgressPct =
    mcQuestions.length > 0
      ? Math.round(
          ((currentMcIdx + (hasSelectedCurrentMcOption ? 1 : 0)) /
            mcQuestions.length) *
            100
        )
      : 0;

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-indigo-50 via-fuchsia-50/45 to-cyan-50/70 text-slate-900 pb-14">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 border-b border-indigo-100 shadow-2xs">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            href="/quiz/play"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-indigo-700 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Ganti Kode</span>
          </Link>

          <div className="flex items-center gap-2">
            {(liveSession || hasJoinedLive) && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Radio className="w-3 h-3 animate-pulse text-emerald-600" />
                <span>
                  {liveSession?.status === "waiting_lobby"
                    ? "Live Lobby"
                    : "Live Sync"}
                </span>
              </span>
            )}
            <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-2xs">
              {quiz.shareCode}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-mono font-extrabold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              {formatTimer(elapsedSeconds)}
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        {/* Vibrant Arena Hero Title Card */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 p-5 sm:p-7 text-white shadow-lg shadow-indigo-500/15">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-12 left-1/3 h-32 w-32 rounded-full bg-cyan-300/15"
          />
          <div className="relative space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-white/20 text-white border border-white/25">
                {quiz.category === "Games" ? (
                  <Gamepad2 className="w-3.5 h-3.5" />
                ) : quiz.category === "Teka Teki Silang" ? (
                  <Grid3X3 className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {quiz.category}
              </span>
              <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-slate-950/25 text-white/95 border border-white/15">
                {quiz.moduleCode} • {quiz.moduleTitle}
              </span>
              <span className="text-[11px] font-extrabold px-3 py-1 rounded-full bg-emerald-400/20 text-emerald-100 border border-emerald-300/35">
                KKM {quiz.passingGrade}%
              </span>
              {quiz.attemptLimit === 1 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-3 py-1 rounded-full bg-rose-500/30 text-rose-100 border border-rose-300/40">
                  <Lock className="w-3 h-3" />
                  1x Kesempatan Final
                </span>
              )}
            </div>

            <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
              {quiz.title}
            </h1>
            {(quiz.description || quiz.instructions) && (
              <p className="text-xs sm:text-sm text-indigo-100 leading-relaxed max-w-3xl">
                {quiz.instructions || quiz.description}
              </p>
            )}
          </div>
        </div>

        {/* Proctoring Alt-Tab Violation Alert Banner */}
        {canAnswerNow && violationCount > 0 && (
          <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 flex items-start gap-2.5 shadow-2xs">
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold">
                Peringatan Pengawasan ({violationCount}x Terdeteksi)
              </div>
              <p className="text-rose-700">
                {lastViolationNote || "Terdeteksi meninggalkan layar kuis."} Aktivitas
                pindah tab/Alt-Tab tercatat secara langsung di panel Kecurangan Trainer.
              </p>
            </div>
          </div>
        )}

        {/* Screen 1: Strict Single-Attempt / Limit Reached Lock */}
        {isLimitLocked && (
          <div className="bg-white rounded-2xl border border-rose-200 p-6 sm:p-8 shadow-sm text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-extrabold text-slate-900">
                {attemptStatus?.attemptLimit === 1
                  ? "Kuis Selesai — Mode 1x Kesempatan"
                  : `Batas Percobaan (${attemptStatus?.attemptLimit}x) Tercapai`}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                Anda sudah menyelesaikan pengerjaan evaluasi ini. Sesuai pengaturan{" "}
                <strong>sekali kerjakan</strong>, jika ada kesalahan hasil tetap bersifat
                final dan tidak ada percobaan ulang.
              </p>
            </div>
            {attemptStatus?.lastScore !== undefined && (
              <div className="inline-flex flex-col items-center px-5 py-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-[11px] font-bold uppercase text-slate-400">
                  Skor Final Anda
                </span>
                <span className="text-2xl font-extrabold text-slate-900">
                  {attemptStatus.lastReviewStatus === "pending_review"
                    ? "Menunggu Koreksi"
                    : `${attemptStatus.lastScore} / 100`}
                </span>
              </div>
            )}
            <div className="pt-2">
              <Link
                href="/quiz/play"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition"
              >
                Masukkan Kode Quiz Lain
              </Link>
            </div>
          </div>
        )}

        {/* Screen 2: Live Waiting Lobby OR Live Active Name Gate */}
        {!isLimitLocked && !result && (isWaitingInLobby || mustJoinActiveLiveFirst) && (
          <div className="bg-white rounded-2xl border border-purple-200 p-6 sm:p-8 shadow-sm space-y-5">
            {hasJoinedLive && isWaitingInLobby ? (
              <div className="text-center space-y-4 py-3">
                <div className="w-14 h-14 rounded-2xl bg-purple-100 text-purple-700 mx-auto flex items-center justify-center">
                  <Radio className="w-7 h-7 animate-pulse" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-extrabold text-slate-900">
                    Menunggu Trainer Memulai Quiz...
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
                    Nama Anda (<strong className="text-purple-800">{participantName}</strong>)
                    sudah terdaftar di Ruang Tunggu. Soal akan terbuka otomatis begitu Trainer
                    menekan tombol Mulai.
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-purple-50 border border-purple-200 text-xs font-bold text-purple-800">
                  <Users className="w-4 h-4" />
                  <span>{liveSession?.participantCount || 1} Peserta Siap di Lobby</span>
                </div>
              </div>
            ) : (
              <form onSubmit={handleJoinLiveSession} className="space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                    <Radio className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      {isWaitingInLobby
                        ? "Gabung Ruang Tunggu Live Quiz"
                        : "Masuk Sesi Live Score Quiz"}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {isWaitingInLobby
                        ? "Isi identitas Anda untuk masuk ke lobi sebelum Trainer memulai soal."
                        : "Trainer telah memulai Live Quiz. Isi nama Anda untuk langsung mengerjakan."}
                    </p>
                  </div>
                </div>

                {joinLiveError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                    {joinLiveError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Lengkap <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={participantName}
                      onChange={(e) => setParticipantName(e.target.value)}
                      placeholder="Contoh: Budi Santoso"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-purple-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Department / Unit / System Operasi (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={participantUnit}
                      onChange={(e) => setParticipantUnit(e.target.value)}
                      placeholder="Contoh: Teknisi FTTH Bandung"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-purple-600 outline-none"
                    />
                  </div>
                </div>

                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-900 flex items-start gap-2">
                  <EyeOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Sistem pengawasan aktif selama sesi berlangsung. Jangan menekan Alt-Tab atau
                    berpindah tab/keluar website sebelum menekan tombol Kirim Jawaban.
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={joiningLive}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition"
                >
                  {joiningLive ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Users className="w-4 h-4" />
                  )}
                  <span>
                    {isWaitingInLobby ? "Masuk Ruang Tunggu" : "Mulai Mengerjakan Sekarang"}
                  </span>
                </button>
              </form>
            )}
          </div>
        )}

        {/* Screen 3: Celebratory Animated Result Card */}
        {result && (
          <div className="lms-quiz-result-pop bg-white rounded-3xl border border-indigo-100 overflow-hidden shadow-xl shadow-indigo-500/10">
            <div
              className={`p-6 sm:p-8 text-center text-white space-y-3 ${
                result.reviewStatus === "pending_review"
                  ? "bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600"
                  : result.passed
                    ? "bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-600"
                    : "bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500"
              }`}
            >
              <div className="w-16 h-16 rounded-2xl bg-white/20 border border-white/30 mx-auto flex items-center justify-center shadow-md">
                {result.reviewStatus === "pending_review" ? (
                  <ShieldCheck className="w-9 h-9 text-white" />
                ) : result.passed ? (
                  <Trophy className="w-9 h-9 text-yellow-200" />
                ) : (
                  <Award className="w-9 h-9 text-white" />
                )}
              </div>

              <div className="space-y-1.5">
                <span className="inline-block text-[11px] font-extrabold uppercase tracking-wider px-3 py-1 rounded-full bg-white/20 text-white">
                  Hasil Tersimpan • {participantName}
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
                  {result.reviewStatus === "pending_review"
                    ? "Jawaban Berhasil Dikirim!"
                    : `Skor Akhir: ${result.score} / 100`}
                </h2>
                <p className="text-xs sm:text-sm text-white/90 max-w-lg mx-auto">
                  {result.reviewStatus === "pending_review"
                    ? `Jawaban ${result.category} Anda telah terkirim otomatis ke Live Report Trainer.`
                    : result.passed
                      ? `Luar biasa! Nilai Anda melampaui KKM ${result.passingGrade}% (${result.correctCount} dari ${result.totalCount} soal benar).`
                      : `Tetap semangat! Anda menjawab benar ${result.correctCount} dari ${result.totalCount} soal (KKM ${result.passingGrade}%).`}
                </p>
                {result.canRetry === false && (
                  <p className="inline-flex items-center gap-1.5 mt-2 px-3.5 py-1 rounded-full bg-slate-950/25 border border-white/25 text-white text-xs font-bold">
                    <Lock className="w-3.5 h-3.5" />
                    Mode Sekali Kerjakan — Hasil Final
                  </p>
                )}
              </div>
            </div>

            <div className="p-6 sm:p-7 space-y-6">
              {result.answers && result.answers.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Rincian Jawaban Anda
                  </h3>
                  <div className="grid grid-cols-1 gap-2.5 max-h-96 overflow-y-auto pr-1">
                    {result.answers.map((ans) => (
                      <div
                        key={`${ans.itemNumber}-${ans.label}`}
                        className={`p-3.5 rounded-2xl border text-xs ${
                          ans.isCorrect
                            ? "bg-emerald-50/80 border-emerald-200"
                            : "bg-rose-50/75 border-rose-200"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 font-bold text-slate-800">
                          <span>
                            #{ans.itemNumber}. {ans.label}
                          </span>
                          <span
                            className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                              ans.isCorrect
                                ? "bg-emerald-500 text-white"
                                : "bg-rose-500 text-white"
                            }`}
                          >
                            {ans.isCorrect ? "Benar" : "Salah"}
                          </span>
                        </div>
                        <div className="mt-1.5 text-[11px] text-slate-600">
                          Jawaban Anda:{" "}
                          <strong className="text-slate-900">{ans.userAnswer}</strong>
                          {!ans.isCorrect && ans.correctAnswer && (
                            <span className="ml-2 text-emerald-700">
                              • Kunci: <strong>{ans.correctAnswer}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-center gap-3 pt-1">
                {result.canRetry !== false && (
                  <button
                    type="button"
                    onClick={handleResetAndRetry}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Kerjakan Lagi</span>
                  </button>
                )}
                <Link
                  href="/quiz/play"
                  className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
                >
                  Masukkan Kode Lain
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Screen 4A: Start Gate for Pilihan Ganda before Question #1 (so question screen stays 100% clean & focused) */}
        {canAnswerNow && isMcCategory && !identityConfirmed && (
          <div className="lms-quiz-card-enter bg-white rounded-3xl border border-indigo-100 p-6 sm:p-8 shadow-lg shadow-indigo-500/10 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white flex items-center justify-center shrink-0 shadow-md">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                  Siap Memulai Tantangan Quiz?
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Terdapat <strong>{mcQuestions.length} soal Pilihan Ganda</strong> yang
                  ditampilkan <strong>1 soal per layar</strong>. Setiap jawaban yang sudah
                  dilanjutkan bersifat satu arah dan <strong>tidak dapat kembali ke soal sebelumnya</strong>.
                </p>
              </div>
            </div>

            {identityError && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                {identityError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Nama Lengkap Peserta <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={participantName}
                  onChange={(e) => setParticipantName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleConfirmIdentityAndStart();
                    }
                  }}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full px-4 py-3 rounded-2xl border-2 border-slate-200 focus:border-indigo-500 text-sm font-semibold outline-none transition"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Department / Unit / System Operasi (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={participantUnit}
                  onChange={(e) => setParticipantUnit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleConfirmIdentityAndStart();
                    }
                  }}
                  placeholder="Contoh: Teknisi FTTH Bandung"
                  className="w-full px-4 py-3 rounded-2xl border-2 border-slate-200 focus:border-indigo-500 text-sm font-semibold outline-none transition"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="inline-flex items-center gap-2 text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-3 py-1.5 rounded-xl">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Mode Maju 1 Arah • Pilih Jawaban → Lanjutkan → Selesai</span>
              </div>

              <button
                type="button"
                onClick={() => handleConfirmIdentityAndStart()}
                className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 hover:from-indigo-700 hover:via-violet-700 hover:to-fuchsia-700 text-white text-sm font-extrabold shadow-md shadow-indigo-500/25 inline-flex items-center justify-center gap-2 transition active:scale-[0.99]"
              >
                <span>Mulai Kerjakan Soal #1</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Screen 4B: Active Questions Form */}
        {canAnswerNow && (!isMcCategory || identityConfirmed) && (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Participant Identity Display / Form */}
            {isMcCategory ? (
              <div className="bg-white/90 rounded-2xl border border-indigo-100 px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 truncate">
                      {participantName}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {participantUnit.trim() || "Peserta Quiz"}
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-50 border border-violet-200 text-[11px] font-extrabold text-violet-800">
                  <Lock className="w-3 h-3 text-violet-600" />
                  <span>1 Kali Pengisian Maju • Tanpa Kembali</span>
                </span>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <User className="w-4 h-4 text-purple-600" />
                  <span>Identitas Peserta Terdaftar</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Lengkap <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={participantName}
                      onChange={(e) => setParticipantName(e.target.value)}
                      placeholder="Contoh: Budi Santoso"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-purple-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Department / Unit / System Operasi (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={participantUnit}
                      onChange={(e) => setParticipantUnit(e.target.value)}
                      placeholder="Contoh: Teknisi FTTH Bandung"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-purple-600 outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Category 1: Pilihan Ganda — 1 Question at a Time + Colorful 2-Column Grid + Forward-Only (Lanjutkan -> Selesai) */}
            {quiz.category === "Pilihan Ganda" && (
              <div className="space-y-4">
                {mcQuestions.length === 0 || !activeMcQuestion ? (
                  <div className="bg-white rounded-2xl border border-amber-200 p-6 text-center text-xs text-amber-800">
                    Paket soal Pilihan Ganda ini belum memiliki pertanyaan di database.
                  </div>
                ) : (
                  <>
                    {/* Animated Progress Bar & Non-Clickable Step Dots */}
                    <div className="bg-white rounded-2xl border border-indigo-100 p-4 shadow-xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2">
                          <span className="px-3 py-1 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 text-white text-xs font-extrabold shadow-2xs">
                            Soal {currentMcIdx + 1} dari {mcQuestions.length}
                          </span>
                          {activeMcQuestion.weight !== undefined && (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                              Bobot {activeMcQuestion.weight} Poin
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-extrabold text-indigo-700">
                          Progres {mcProgressPct}%
                        </span>
                      </div>

                      <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden p-0.5">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 transition-all duration-500 ease-out"
                          style={{ width: `${Math.max(6, mcProgressPct)}%` }}
                        />
                      </div>

                      {/* Read-Only Step Indicators (strictly non-clickable so user cannot go back) */}
                      {mcQuestions.length <= 24 && (
                        <div
                          className="flex flex-wrap items-center gap-1.5 pt-0.5"
                          aria-label="Indikator urutan soal satu arah"
                        >
                          {mcQuestions.map((stepQ, idx) => {
                            const isDone = idx < currentMcIdx;
                            const isCurrent = idx === currentMcIdx;
                            return (
                              <span
                                key={stepQ.id}
                                className={`inline-flex items-center justify-center h-6 min-w-6 px-1.5 rounded-lg text-[10px] font-extrabold select-none transition-all ${
                                  isCurrent
                                    ? "bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white shadow-xs scale-105"
                                    : isDone
                                      ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                      : "bg-slate-100 text-slate-400"
                                }`}
                              >
                                {isDone ? (
                                  <Check className="w-3 h-3 stroke-[3]" />
                                ) : (
                                  idx + 1
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Single Animated Question Arena Card */}
                    <div
                      key={activeMcQuestion.id}
                      className="lms-quiz-card-enter bg-white rounded-3xl border border-indigo-100 shadow-xl shadow-indigo-500/10 overflow-hidden"
                    >
                      {/* Top Color Accent Strip */}
                      <div className="h-2 w-full bg-gradient-to-r from-blue-500 via-violet-500 via-pink-500 to-amber-400" />

                      <div className="p-5 sm:p-8 space-y-6">
                        {/* Question Text */}
                        <div className="space-y-2">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-violet-600">
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Pertanyaan #{currentMcIdx + 1}</span>
                          </div>
                          <h2 className="text-base sm:text-xl font-extrabold text-slate-900 leading-relaxed">
                            {activeMcQuestion.question}
                          </h2>
                        </div>

                        {/* Colorful 2-Column Option Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          {activeMcQuestion.options.map((opt, optIdx) => {
                            const selected =
                              mcAnswers[activeMcQuestion.id] === optIdx;
                            const palette = getQuizOptionPalette(optIdx);
                            const letter = getMcOptionLetter(optIdx);
                            const cleanText =
                              stripMcOptionPrefix(opt) ||
                              formatMcOptionWithLetter(opt, optIdx);

                            return (
                              <button
                                key={`${activeMcQuestion.id}-${optIdx}`}
                                type="button"
                                style={{ animationDelay: `${optIdx * 45}ms` }}
                                onClick={() => {
                                  setSubmitError(null);
                                  setMcAnswers((prev) => ({
                                    ...prev,
                                    [activeMcQuestion.id]: optIdx,
                                  }));
                                }}
                                className={`lms-quiz-option-enter group relative flex items-center justify-between gap-3.5 p-4 sm:p-5 rounded-2xl border-2 text-left transition-all duration-200 active:scale-[0.985] ${
                                  selected
                                    ? palette.selectedCard
                                    : palette.idleCard
                                }`}
                              >
                                <div className="flex items-center gap-3.5 min-w-0">
                                  <span
                                    className={`w-10 h-10 rounded-xl text-sm font-extrabold flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                                      selected
                                        ? palette.selectedBadge
                                        : palette.idleBadge
                                    }`}
                                  >
                                    {letter}
                                  </span>
                                  <span
                                    className={`text-sm sm:text-[15px] leading-snug break-words ${
                                      selected
                                        ? "font-extrabold text-white"
                                        : "font-bold text-slate-800"
                                    }`}
                                  >
                                    {cleanText}
                                  </span>
                                </div>

                                {selected ? (
                                  <span
                                    className={`lms-quiz-check-pop w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${palette.checkBadge}`}
                                  >
                                    <Check className="w-4 h-4 stroke-[3]" />
                                  </span>
                                ) : (
                                  <span
                                    className={`w-3 h-3 rounded-full opacity-35 group-hover:opacity-80 shrink-0 transition ${palette.accentDot}`}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* Forward-Only Action Footer (NO Back Button!) */}
                        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <p className="text-[11px] font-medium text-slate-500">
                            {hasSelectedCurrentMcOption
                              ? isLastMcQuestion
                                ? "Jawaban soal terakhir terpilih. Tekan Selesai untuk mengirim hasil."
                                : "Jawaban terpilih! Tekan Lanjutkan untuk masuk ke soal berikutnya."
                              : "Ketuk salah satu kartu jawaban berwarna di atas untuk memilih."}
                          </p>

                          {!isLastMcQuestion ? (
                            <button
                              type="button"
                              disabled={!hasSelectedCurrentMcOption}
                              onClick={handleAdvanceMcQuestion}
                              className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 hover:from-indigo-700 hover:via-violet-700 hover:to-fuchsia-700 disabled:from-slate-200 disabled:via-slate-200 disabled:to-slate-200 disabled:text-slate-400 disabled:shadow-none text-white text-sm font-extrabold shadow-md shadow-indigo-500/25 inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                            >
                              <span>Lanjutkan</span>
                              <ArrowRight className="w-4 h-4" />
                            </button>
                          ) : (
                            <button
                              type="submit"
                              disabled={!hasSelectedCurrentMcOption || submitting}
                              className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-600 hover:from-emerald-600 hover:via-teal-600 hover:to-cyan-700 disabled:from-slate-200 disabled:via-slate-200 disabled:to-slate-200 disabled:text-slate-400 disabled:shadow-none text-white text-sm font-extrabold shadow-md shadow-emerald-500/25 inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                            >
                              {submitting ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4" />
                              )}
                              <span>
                                {submitting ? "Menyimpan Jawaban..." : "Selesai"}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Category 2: Teka Teki Silang (TTS 2D) */}
            {quiz.category === "Teka Teki Silang" && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-5">
                {!ttsData || ttsData.clues.length === 0 ? (
                  <p className="text-xs text-amber-700 text-center py-4">
                    Paket Teka Teki Silang ini belum memiliki kisi/pertanyaan.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700">
                        Ketik huruf di kotak putih (Arah aktif:{" "}
                        <span className="text-purple-700">
                          {activeTtsDir === "ACROSS" ? "Mendatar" : "Menurun"}
                        </span>
                        )
                      </span>
                      <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100 text-xs">
                        <button
                          type="button"
                          onClick={() => setActiveTtsDir("ACROSS")}
                          className={`px-2.5 py-1 rounded-md font-semibold transition ${
                            activeTtsDir === "ACROSS"
                              ? "bg-white text-purple-700 shadow-2xs"
                              : "text-slate-600"
                          }`}
                        >
                          Mendatar
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTtsDir("DOWN")}
                          className={`px-2.5 py-1 rounded-md font-semibold transition ${
                            activeTtsDir === "DOWN"
                              ? "bg-white text-purple-700 shadow-2xs"
                              : "text-slate-600"
                          }`}
                        >
                          Menurun
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto pb-2">
                      <div
                        className="inline-grid gap-1 p-3 rounded-xl bg-slate-900 border border-slate-800 mx-auto"
                        style={{
                          gridTemplateColumns: `repeat(${ttsData.cols}, minmax(2rem, 2.5rem))`,
                        }}
                      >
                        {Array.from({ length: ttsData.rows }).map((_, r) =>
                          Array.from({ length: ttsData.cols }).map((__, c) => {
                            const key = `${r}-${c}`;
                            const meta = ttsData.cells[key];
                            if (!meta?.active) {
                              return (
                                <div
                                  key={key}
                                  className="w-8 h-8 sm:w-10 sm:h-10 rounded-md bg-slate-800/70"
                                />
                              );
                            }
                            return (
                              <div key={key} className="relative w-8 h-8 sm:w-10 sm:h-10">
                                {meta.number && (
                                  <span className="absolute top-0.5 left-1 text-[9px] font-bold text-purple-700 pointer-events-none leading-none">
                                    {meta.number}
                                  </span>
                                )}
                                <input
                                  ref={(el) => {
                                    ttsCellRefs.current[key] = el;
                                  }}
                                  type="text"
                                  maxLength={2}
                                  value={ttsInputs[key] || ""}
                                  onChange={(e) => handleTtsCellChange(r, c, e.target.value)}
                                  onKeyDown={(e) => handleTtsCellKeyDown(e, r, c)}
                                  className="w-full h-full rounded-md bg-white border border-slate-300 text-center font-mono text-sm sm:text-base font-extrabold uppercase text-slate-900 focus:border-purple-600 focus:ring-2 focus:ring-purple-500/30 outline-none"
                                />
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                      <div className="space-y-2">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-purple-700">
                          Mendatar ({ttsCluesAcross.length})
                        </h3>
                        <ul className="space-y-1.5 text-xs">
                          {ttsCluesAcross.map((clue) => (
                            <li key={clue.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTtsDir("ACROSS");
                                  focusTtsCell(clue.row, clue.col);
                                }}
                                className="w-full text-left p-2 rounded-lg hover:bg-purple-50 border border-transparent hover:border-purple-200 transition"
                              >
                                <span className="font-bold text-slate-900 mr-1.5">
                                  {clue.number}.
                                </span>
                                <span className="text-slate-700">{clue.clue}</span>
                                <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                                  ({clue.wordLength} huruf)
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-blue-700">
                          Menurun ({ttsCluesDown.length})
                        </h3>
                        <ul className="space-y-1.5 text-xs">
                          {ttsCluesDown.map((clue) => (
                            <li key={clue.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTtsDir("DOWN");
                                  focusTtsCell(clue.row, clue.col);
                                }}
                                className="w-full text-left p-2 rounded-lg hover:bg-blue-50 border border-transparent hover:border-blue-200 transition"
                              >
                                <span className="font-bold text-slate-900 mr-1.5">
                                  {clue.number}.
                                </span>
                                <span className="text-slate-700">{clue.clue}</span>
                                <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                                  ({clue.wordLength} huruf)
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Category 3: Games (Urutan SOP) */}
            {quiz.category === "Games" && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                {!gameData || orderedSteps.length === 0 ? (
                  <p className="text-xs text-amber-700 text-center py-4">
                    Paket Games Urutan SOP belum memiliki daftar langkah.
                  </p>
                ) : (
                  <>
                    <div className="space-y-1">
                      <h2 className="text-base font-bold text-slate-900">{gameData.title}</h2>
                      <p className="text-xs text-slate-500">
                        Susun urutan langkah di bawah dari awal hingga akhir (gunakan tombol panah
                        atas/bawah atau seret kartu).
                      </p>
                    </div>

                    <div className="space-y-2">
                      {orderedSteps.map((step, idx) => (
                        <div
                          key={`${step}-${idx}`}
                          draggable
                          onDragStart={() => setDragIdx(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragIdx === null || dragIdx === idx) return;
                            setOrderedSteps((prev) => {
                              const next = [...prev];
                              const [moved] = next.splice(dragIdx, 1);
                              next.splice(idx, 0, moved);
                              return next;
                            });
                            setDragIdx(null);
                          }}
                          className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-white cursor-move transition"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-7 h-7 rounded-lg bg-purple-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <span className="text-xs sm:text-sm font-medium text-slate-800">
                              {step}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveSopStep(idx, -1)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 text-slate-700"
                              title="Geser ke atas"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === orderedSteps.length - 1}
                              onClick={() => moveSopStep(idx, 1)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 text-slate-700"
                              title="Geser ke bawah"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Category 4: Esay */}
            {quiz.category === "Esay" && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                {essayPrompts.map((p, idx) => (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1"
                  >
                    <div className="text-xs font-bold text-slate-800">
                      Soal #{idx + 1}: {p.title}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-line">
                      {p.prompt}
                    </p>
                  </div>
                ))}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Jawaban Esay Anda *
                  </label>
                  <textarea
                    rows={6}
                    value={essayAnswer}
                    onChange={(e) => setEssayAnswer(e.target.value)}
                    placeholder="Tuliskan penjelasan lengkap Anda di sini..."
                    className="w-full p-3.5 rounded-xl border border-slate-300 text-sm focus:border-purple-600 outline-none"
                  />
                </div>
              </div>
            )}

            {/* Category 5: Tugas */}
            {quiz.category === "Tugas" && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                {caseTasks.map((t, idx) => (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                  >
                    <div className="text-xs font-bold text-slate-900">
                      Tugas #{idx + 1}: {t.title}
                    </div>
                    <p className="text-xs text-slate-700 whitespace-pre-line">{t.scenario}</p>
                    {t.deliverables.length > 0 && (
                      <ul className="list-disc pl-5 text-xs text-slate-600 space-y-0.5">
                        {t.deliverables.map((d, di) => (
                          <li key={di}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tautan Hasil Tugas (Google Drive / Dokumen URL)
                    </label>
                    <input
                      type="url"
                      value={taskUrl}
                      onChange={(e) => setTaskUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-purple-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Catatan Pengerjaan
                    </label>
                    <textarea
                      rows={4}
                      value={taskNotes}
                      onChange={(e) => setTaskNotes(e.target.value)}
                      placeholder="Tambahkan ringkasan hasil pengerjaan Anda..."
                      className="w-full p-3.5 rounded-xl border border-slate-300 text-sm focus:border-purple-600 outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {submitError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                {submitError}
              </div>
            )}

            {!isMcCategory && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 hover:from-indigo-700 hover:via-violet-700 hover:to-fuchsia-700 disabled:opacity-60 text-white text-sm font-extrabold shadow-md shadow-indigo-500/20 inline-flex items-center justify-center gap-2 transition"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>{submitting ? "Menyimpan Jawaban..." : "Selesai & Kirim Jawaban"}</span>
                </button>
              </div>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
