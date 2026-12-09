import type {
  AssessmentSubmissionAnswerItem,
  QuizCategory,
} from "./lms-types";

export type LiveQuizStatus = "waiting_lobby" | "active" | "completed";

export type LiveQuizCheatEventType =
  | "alt_tab"
  | "window_blur"
  | "page_leave"
  | "fullscreen_exit"
  | "copy_attempt";

export interface LiveQuizParticipantEntry {
  participantKey: string;
  participantName: string;
  participantUnit: string;
  joinedAt: string;
  lastHeartbeatAt: string;
  status: "waiting" | "in_progress" | "finished";
  progressCurrent: number;
  progressTotal: number;
  liveScore: number | null;
  finalScore: number | null;
  passed: boolean | null;
  correctCount: number;
  totalCount: number;
  durationSeconds: number | null;
  finishedAt: string | null;
  submissionId: number | null;
  violationCount: number;
  answers?: AssessmentSubmissionAnswerItem[];
}

export interface LiveQuizCheatEvent {
  id: string;
  participantKey: string;
  participantName: string;
  participantUnit: string;
  eventType: LiveQuizCheatEventType;
  detail: string;
  timestamp: string;
}

export interface LiveQuizSessionState {
  sessionId: string;
  quizPackageId: string;
  shareCode: string;
  title: string;
  category: QuizCategory;
  moduleId: number;
  passingGrade: number;
  attemptLimit: number;
  status: LiveQuizStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  manualEnded?: boolean;
  resetMinSubmissionId?: number;
  kickedParticipantKeys?: string[];
  kickedSubmissionIds?: number[];
  participants: LiveQuizParticipantEntry[];
  cheatEvents: LiveQuizCheatEvent[];
}

export interface LiveQuizWrongRespondent {
  participantKey: string;
  participantName: string;
  participantUnit: string;
  chosenAnswer: string;
}

export interface LiveQuizQuestionReviewItem {
  itemNumber: number;
  prompt: string;
  correctAnswer: string;
  totalAttempted: number;
  correctCount: number;
  wrongCount: number;
  accuracyPct: number;
  wrongParticipants: LiveQuizWrongRespondent[];
}

export interface LiveQuizLeaderboardEntry extends LiveQuizParticipantEntry {
  rank: number;
  effectiveScore: number;
}

/**
 * Masks participant names cleanly for projector/screen-sharing safety on cheating tab.
 * Example: "Budi Santoso" -> "B*** S******"
 */
export function censorParticipantName(rawName: string): string {
  const clean = String(rawName || "").trim();
  if (!clean) return "P******";
  return clean
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 1) return "*";
      if (word.length === 2) return `${word[0]}*`;
      return `${word[0]}${"*".repeat(Math.min(8, word.length - 1))}`;
    })
    .join(" ");
}

export function formatCheatEventLabel(type: LiveQuizCheatEventType): string {
  switch (type) {
    case "alt_tab":
      return "Alt-Tab / Pindah Tab";
    case "window_blur":
      return "Keluar Jendela Browser";
    case "page_leave":
      return "Keluar dari Halaman Kuis";
    case "fullscreen_exit":
      return "Keluar Fullscreen";
    case "copy_attempt":
      return "Percobaan Salin Teks";
  }
}
