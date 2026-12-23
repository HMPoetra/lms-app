"use client";

import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Briefcase,
  CheckCheck,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Grid3X3,
  Hourglass,
  Inbox,
  ListChecks,
  Plus,
  RefreshCw,
  Scale,
  Search,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from "lucide-react";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useFeedback } from "@/context/FeedbackContext";
import { InAppResourceModal } from "@/components/InAppMaterialViewer";
import {
  AssessmentSubmissionAnswerItem,
  AssessmentSubmissionRecord,
  CaseStudyTask,
  CrosswordClueItem,
  EssayPrompt,
  ModuleItem,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  QuizCategory,
  SopGameChallenge,
  UserTrainingEnrollment,
  WeightingMode,
} from "@/lib/lms-types";
import { findLatestSubmissionForParticipant } from "@/context/LMSContext";
import {
  MAX_MC_OPTIONS,
  MIN_MC_OPTIONS,
  QuizQuestionAnalyticsReport,
  QuizRosterParticipantRow,
  appendMcOption,
  buildQuizParticipantRoster,
  extractAttachmentUrlAndNote,
  filterSubmissionsForQuizPackage,
  getMcOptionLetter,
  matchSubmissionMcAnswer,
  normalizeQuizItemLabel,
  removeMcOptionAt,
  stripMcOptionPrefix,
} from "@/lib/lms-engine";
import type { LucideIcon } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";

export interface QuizCategoryVisualMeta {
  shortBadge: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  modalHeading: string;
  icon: LucideIcon;
  cardBorder: string;
  topAccent: string;
  badgeBg: string;
  headerBg: string;
  buttonBg: string;
  iconText: string;
  pillText: string;
}

export const QUIZ_CATEGORY_META: Record<QuizCategory, QuizCategoryVisualMeta> = {
  "Pilihan Ganda": {
    shortBadge: "Quiz",
    title: "Quiz Pilihan Ganda",
    subtitle: "Evaluasi objektif pilihan ganda (default A–D, opsi fleksibel) + bobot per soal.",
    ctaLabel: "Detail",
    modalHeading: "Form Quiz Pilihan Ganda, Builder Soal & Data Pengisi",
    icon: ListChecks,
    cardBorder: "border-blue-200",
    topAccent: "border-t-blue-600",
    badgeBg: "bg-blue-100 text-blue-800",
    headerBg: "bg-blue-50/70",
    buttonBg: "bg-blue-600 hover:bg-blue-700",
    iconText: "text-blue-600",
    pillText: "text-blue-700",
  },
  "Teka Teki Silang": {
    shortBadge: "TTS 2D",
    title: "Teka-Teki Silang (TTS)",
    subtitle: "Gamifikasi matriks 9Ã—9 mendatar & menurun + bobot per clue.",
    ctaLabel: "Detail",
    modalHeading: "Form Teka-Teki Silang (TTS 2D), Builder Clue & Data Pengisi",
    icon: Grid3X3,
    cardBorder: "border-emerald-200",
    topAccent: "border-t-emerald-600",
    badgeBg: "bg-emerald-100 text-emerald-800",
    headerBg: "bg-emerald-50/70",
    buttonBg: "bg-emerald-600 hover:bg-emerald-700",
    iconText: "text-emerald-600",
    pillText: "text-emerald-700",
  },
  Games: {
    shortBadge: "Games",
    title: "Games Urutan SOP",
    subtitle: "Mini-game interaktif menyusun langkah kerja SOP + stopwatch.",
    ctaLabel: "Detail",
    modalHeading: "Form Games Urutan SOP, Builder Langkah & Data Pengisi",
    icon: Trophy,
    cardBorder: "border-indigo-200",
    topAccent: "border-t-indigo-600",
    badgeBg: "bg-indigo-100 text-indigo-800",
    headerBg: "bg-indigo-50/70",
    buttonBg: "bg-indigo-600 hover:bg-indigo-700",
    iconText: "text-indigo-600",
    pillText: "text-indigo-700",
  },
  Esay: {
    shortBadge: "Esay",
    title: "Esay & Rubrik Analitis",
    subtitle: "Uraian analitis + deteksi otomatis kata kunci rubrik trainer.",
    ctaLabel: "Detail",
    modalHeading: "Form Esay & Rubrik Analitis, Builder Soal & Data Pengisi",
    icon: SquarePen,
    cardBorder: "border-sky-200",
    topAccent: "border-t-sky-600",
    badgeBg: "bg-sky-100 text-sky-800",
    headerBg: "bg-sky-50/70",
    buttonBg: "bg-sky-600 hover:bg-sky-700",
    iconText: "text-sky-600",
    pillText: "text-sky-700",
  },
  Tugas: {
    shortBadge: "Tugas",
    title: "Tugas Studi Kasus",
    subtitle: "Pengumpulan eviden praktik lapangan + penilaian & feedback trainer.",
    ctaLabel: "Detail",
    modalHeading: "Form Tugas Studi Kasus, Builder Instruksi & Data Pengisi",
    icon: Briefcase,
    cardBorder: "border-amber-200",
    topAccent: "border-t-amber-600",
    badgeBg: "bg-amber-100 text-amber-800",
    headerBg: "bg-amber-50/70",
    buttonBg: "bg-amber-600 hover:bg-amber-700",
    iconText: "text-amber-600",
    pillText: "text-amber-800",
  },
};

export function createScrambledSteps(steps: string[]): string[] {
  if (steps.length <= 1) return [...steps];
  if (steps.length === 2) return [steps[1], steps[0]];
  const odd: string[] = [];
  const even: string[] = [];
  steps.forEach((s, i) => {
    if (i % 2 === 0) odd.push(s);
    else even.push(s);
  });
  const combined = [...even.reverse(), ...odd];
  if (combined.every((s, i) => s === steps[i])) {
    return [...steps.slice(1), steps[0]];
  }
  return combined;
}

export interface AnalyzedAnswerEntry {
  index: number;
  numberLabel: string;
  shortTag: string;
  item: AssessmentSubmissionAnswerItem;
}

export interface SubmissionAnswerAnalysis {
  total: number;
  entries: AnalyzedAnswerEntry[];
  wrongEntries: AnalyzedAnswerEntry[];
  correctEntries: AnalyzedAnswerEntry[];
}

export function analyzeSubmissionAnswers(
  answers?: AssessmentSubmissionAnswerItem[]
): SubmissionAnswerAnalysis {
  if (!answers || answers.length === 0) {
    return { total: 0, entries: [], wrongEntries: [], correctEntries: [] };
  }

  const entries: AnalyzedAnswerEntry[] = answers.map((item, idx) => {
    const dirMatch = item.label.match(/#(\d+)\s+(MENDATAR|MENURUN)/i);
    if (dirMatch) {
      const n = dirMatch[1];
      const dir = dirMatch[2].toUpperCase() === "MENDATAR" ? "Mendatar" : "Menurun";
      return {
        index: idx,
        numberLabel: `No. ${n} (${dir})`,
        shortTag: `#${n} ${dir}`,
        item,
      };
    }

    const explicitNum = item.itemNumber;
    const hashMatch = item.label.match(/#(\d+)/);
    const num = explicitNum ?? (hashMatch ? Number(hashMatch[1]) : idx + 1);

    return {
      index: idx,
      numberLabel: `No. ${num}`,
      shortTag: `No. ${num}`,
      item,
    };
  });

  return {
    total: entries.length,
    entries,
    wrongEntries: entries.filter((e) => !e.item.isCorrect),
    correctEntries: entries.filter((e) => e.item.isCorrect),
  };
}

export interface RespondentFormState {
  mode: "enrolled" | "manual";
  enrollmentId: number;
  manualName: string;
  manualUnit: string;
}

interface RespondentIdentityPickerProps {
  idPrefix: string;
  accentColor: "blue" | "emerald" | "indigo" | "sky" | "amber";
  value: RespondentFormState;
  onChange: (next: RespondentFormState) => void;
  enrollments: UserTrainingEnrollment[];
  selectedModuleId: number;
  getPlacementName: (id?: number | null) => string;
  getCompanyName: (id?: number | null) => string;
}

export const RespondentIdentityPicker: React.FC<RespondentIdentityPickerProps> = ({
  idPrefix,
  accentColor,
  value,
  onChange,
  enrollments,
  selectedModuleId,
  getPlacementName,
  getCompanyName,
}) => {
  const accentClasses = {
    blue: "bg-blue-50/70 border-blue-200 text-blue-900",
    emerald: "bg-emerald-50/70 border-emerald-200 text-emerald-900",
    indigo: "bg-indigo-50/70 border-indigo-200 text-indigo-900",
    sky: "bg-sky-50/70 border-sky-200 text-sky-900",
    amber: "bg-amber-50/70 border-amber-200 text-amber-900",
  }[accentColor];

  const activePillClasses = {
    blue: "bg-blue-600 text-white",
    emerald: "bg-emerald-600 text-white",
    indigo: "bg-indigo-600 text-white",
    sky: "bg-sky-600 text-white",
    amber: "bg-amber-600 text-white",
  }[accentColor];

  const sortedEnrollments = useMemo(() => {
    const inMod = enrollments.filter((e) => e.moduleId === selectedModuleId);
    const others = enrollments.filter((e) => e.moduleId !== selectedModuleId);
    return [...inMod, ...others];
  }, [enrollments, selectedModuleId]);

  const selectedEnr = enrollments.find((e) => e.id === value.enrollmentId);

  return (
    <div className={`p-4 rounded-2xl border space-y-3 ${accentClasses}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5" />
          Identitas Pengisi Form
        </span>

        <div className="inline-flex rounded-xl bg-white/95 p-1 border border-slate-200">
          <button
            type="button"
            onClick={() => onChange({ ...value, mode: "enrolled" })}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition flex items-center gap-1 ${value.mode === "enrolled"
              ? activePillClasses
              : "text-slate-600 hover:text-slate-900"
              }`}
          >
            <UserCheck className="w-3 h-3" />
            Peserta Terdaftar
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...value, mode: "manual" })}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition flex items-center gap-1 ${value.mode === "manual"
              ? activePillClasses
              : "text-slate-600 hover:text-slate-900"
              }`}
          >
            <UserPlus className="w-3 h-3" />
            Input Nama Manual
          </button>
        </div>
      </div>

      {value.mode === "enrolled" ? (
        <div className="space-y-1.5">
          <label
            htmlFor={`${idPrefix}-enr-select`}
            className="block text-[11px] font-semibold text-slate-700"
          >
            Pilih Peserta (Skor otomatis masuk ke Data User &amp; Daftar Pengisi):
          </label>
          <select
            id={`${idPrefix}-enr-select`}
            value={value.enrollmentId}
            onChange={(e) =>
              onChange({ ...value, enrollmentId: Number(e.target.value) })
            }
            className="w-full min-w-0 truncate rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {sortedEnrollments.map((enr) => (
              <option key={enr.id} value={enr.id}>
                {enr.fullName} — {getPlacementName(enr.placementId)} (
                {enr.moduleId === selectedModuleId ? "Peserta Modul Ini" : `Modul #${enr.moduleId}`})
              </option>
            ))}
          </select>
          {selectedEnr && (
            <div className="text-[11px] text-slate-600">
              System Operasi / Instansi:{" "}
              <strong>
                {getPlacementName(selectedEnr.placementId)} •{" "}
                {getCompanyName(selectedEnr.companyId)}
              </strong>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor={`${idPrefix}-manual-name`}
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              Nama Lengkap Pengisi <span className="text-rose-600">*</span>
            </label>
            <input
              id={`${idPrefix}-manual-name`}
              type="text"
              value={value.manualName}
              onChange={(e) => onChange({ ...value, manualName: e.target.value })}
              placeholder="Contoh: Hendra Kusuma"
              required
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-manual-unit`}
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              System Operasi / Mitra / Instansi
            </label>
            <input
              id={`${idPrefix}-manual-unit`}
              type="text"
              value={value.manualUnit}
              onChange={(e) => onChange({ ...value, manualUnit: e.target.value })}
              placeholder="Contoh: Bandung Dago • PT Link Net"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      )}
    </div>
  );
};

export interface RemedialOptionState {
  isRemedial: boolean;
  scoreBefore: string; // string for clean numeric input editing
}

interface SameLinkRemedialControlProps {
  category: QuizCategory;
  moduleId: number;
  quizPackageId?: string;
  passingGrade: number;
  respondent: RespondentFormState;
  enrollments: UserTrainingEnrollment[];
  submissions: AssessmentSubmissionRecord[];
  value: RemedialOptionState;
  onChange: (next: RemedialOptionState) => void;
}

export const SameLinkRemedialControl: React.FC<SameLinkRemedialControlProps> = ({
  category,
  moduleId,
  quizPackageId,
  passingGrade,
  respondent,
  enrollments,
  submissions,
  value,
  onChange,
}) => {
  const targetParticipantName = useMemo(() => {
    if (respondent.mode === "enrolled") {
      return enrollments.find((e) => e.id === respondent.enrollmentId)?.fullName || "";
    }
    return respondent.manualName.trim();
  }, [respondent.mode, respondent.enrollmentId, respondent.manualName, enrollments]);

  const previousSubmission = useMemo(
    () =>
      findLatestSubmissionForParticipant(submissions, {
        category,
        moduleId,
        quizPackageId,
        enrollmentId: respondent.mode === "enrolled" ? respondent.enrollmentId : undefined,
        participantName: targetParticipantName,
      }),
    [
      submissions,
      category,
      moduleId,
      quizPackageId,
      respondent.mode,
      respondent.enrollmentId,
      targetParticipantName,
    ]
  );

  // Sync remedial defaults automatically when selected participant or latest score changes
  const prevKey = `${respondent.mode}:${respondent.enrollmentId}:${targetParticipantName.toLowerCase()}:${previousSubmission?.id ?? "none"}`;
  useEffect(() => {
    if (previousSubmission) {
      const belowKkm = previousSubmission.score < passingGrade || Boolean(previousSubmission.isRemedial);
      onChange({
        isRemedial: belowKkm,
        scoreBefore: String(previousSubmission.score),
      });
    } else {
      onChange({
        isRemedial: false,
        scoreBefore: "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevKey, passingGrade]);

  const prevScore = previousSubmission?.score;
  const isBelowKkm = prevScore !== undefined && prevScore < passingGrade;
  const nextRemedialNum =
    (previousSubmission?.remedialNumber ?? (previousSubmission?.isRemedial ? 1 : 0)) + 1;

  return (
    <div
      className={`p-3.5 rounded-xl border text-xs space-y-2 transition ${value.isRemedial
        ? "bg-purple-50/80 border-purple-200 text-purple-950"
        : previousSubmission
          ? "bg-slate-50/80 border-slate-200 text-slate-800"
          : "bg-slate-50/70 border-slate-200 text-slate-700"
        }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 font-bold cursor-pointer select-none">
          <input
            type="checkbox"
            checked={value.isRemedial}
            onChange={(e) =>
              onChange({
                isRemedial: e.target.checked,
                scoreBefore:
                  e.target.checked && value.scoreBefore === "" && prevScore !== undefined
                    ? String(prevScore)
                    : value.scoreBefore,
              })
            }
            className="rounded border-purple-400 text-purple-600 focus:ring-purple-500"
          />
          <span className="inline-flex items-center gap-1.5">
            <RefreshCw className={`w-3 h-3 ${value.isRemedial ? "text-purple-600" : "text-slate-500"}`} />
            <span>Catat Pengisian Ini sebagai REMEDIAL (Link Sama)</span>
          </span>
        </label>

        {previousSubmission ? (
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${isBelowKkm
              ? "bg-rose-100 text-rose-800 border-rose-300"
              : "bg-blue-100 text-blue-800 border-blue-200"
              }`}
          >
            Nilai Sebelumnya: {prevScore} {isBelowKkm ? `(< KKM ${passingGrade})` : `(>= KKM ${passingGrade})`}
          </span>
        ) : (
          <span className="text-[10px] font-semibold text-slate-500">
            Belum ada riwayat submit pada link ini
          </span>
        )}
      </div>

      {value.isRemedial && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-purple-200/80">
          <p className="text-[11px] text-purple-900 leading-relaxed">
            Menggunakan link yang sama — pada tabel pengisi akan muncul{" "}
            <strong>mark REMEDIAL #{nextRemedialNum}</strong> beserta perbandingan{" "}
            <strong>Nilai Sebelum → Nilai Sesudah</strong>.
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <label className="text-[11px] font-bold text-purple-900 whitespace-nowrap">
              Nilai Sebelum:
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={value.scoreBefore}
              onChange={(e) => onChange({ ...value, scoreBefore: e.target.value })}
              placeholder={prevScore !== undefined ? String(prevScore) : "0"}
              className="w-16 rounded-lg border border-purple-300 bg-white px-2 py-1 text-xs font-extrabold text-center text-purple-900 focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface TrainerManualGradePanelProps {
  category: QuizCategory;
  accentColor: "blue" | "emerald" | "indigo" | "sky" | "amber";
  quizTitle: string;
  passingGrade: number;
  selectedModuleId: number;
  quizPackageId: string;
  respondent: RespondentFormState;
  onRespondentChange: (next: RespondentFormState) => void;
  enrollments: UserTrainingEnrollment[];
  submissions: AssessmentSubmissionRecord[];
  getPlacementName: (id?: number | null) => string;
  getCompanyName: (id?: number | null) => string;
  onSaveManualGrade: (payload: {
    score: number;
    isRemedial: boolean;
    scoreBefore?: number;
    trainerNote: string;
  }) => void;
}

export const TrainerManualGradePanel: React.FC<TrainerManualGradePanelProps> = ({
  category,
  accentColor,
  quizTitle,
  passingGrade,
  selectedModuleId,
  quizPackageId,
  respondent,
  onRespondentChange,
  enrollments,
  submissions,
  getPlacementName,
  getCompanyName,
  onSaveManualGrade,
}) => {
  const [manualScore, setManualScore] = useState<string>("80");
  const [trainerNote, setTrainerNote] = useState<string>("");
  const [remedialState, setRemedialState] = useState<RemedialOptionState>({
    isRemedial: false,
    scoreBefore: "",
  });

  const btnBg = {
    blue: "bg-blue-600 hover:bg-blue-700",
    emerald: "bg-emerald-600 hover:bg-emerald-700",
    indigo: "bg-indigo-600 hover:bg-indigo-700",
    sky: "bg-sky-600 hover:bg-sky-700",
    amber: "bg-amber-600 hover:bg-amber-700",
  }[accentColor];

  const cleanNewScore = Math.min(100, Math.max(0, Math.round(Number(manualScore) || 0)));
  const hasBefore = remedialState.scoreBefore.trim() !== "";
  const cleanBefore = hasBefore
    ? Math.min(100, Math.max(0, Math.round(Number(remedialState.scoreBefore) || 0)))
    : undefined;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveManualGrade({
      score: cleanNewScore,
      isRemedial: remedialState.isRemedial,
      scoreBefore: remedialState.isRemedial ? cleanBefore : undefined,
      trainerNote: trainerNote.trim(),
    });
    setTrainerNote("");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="p-4 sm:p-5 rounded-2xl border border-slate-200/90 bg-slate-50/70 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80 text-[11px] font-semibold">
            <SlidersHorizontal className="w-3 h-3 text-blue-600" />
            <span>Input Nilai Manual Trainer</span>
          </div>
          <h3 className="text-sm font-bold text-slate-900 mt-1.5">
            Input Nilai Langsung {category} — {quizTitle}
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Gunakan form ini untuk menginput nilai secara manual oleh Trainer (hasil ujian offline,
            praktik, atau nilai remedial peserta pada link yang sama).
          </p>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-semibold text-slate-700">
          KKM: {passingGrade}%
        </span>
      </div>

      <RespondentIdentityPicker
        idPrefix={`manual-${category.replace(/\s+/g, "-").toLowerCase()}`}
        accentColor={accentColor}
        value={respondent}
        onChange={onRespondentChange}
        enrollments={enrollments}
        selectedModuleId={selectedModuleId}
        getPlacementName={getPlacementName}
        getCompanyName={getCompanyName}
      />

      <SameLinkRemedialControl
        category={category}
        moduleId={selectedModuleId}
        quizPackageId={quizPackageId}
        passingGrade={passingGrade}
        respondent={respondent}
        enrollments={enrollments}
        submissions={submissions}
        value={remedialState}
        onChange={setRemedialState}
      />

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-white p-4 rounded-xl border border-slate-200">
        <div className="sm:col-span-4">
          <label className="block font-semibold text-slate-700 mb-1">
            {remedialState.isRemedial ? "Nilai Sesudah Remedial (0–100)" : "Nilai Manual Trainer (0–100)"}{" "}
            <span className="text-rose-600">*</span>
          </label>
          <input
            type="number"
            min={0}
            max={100}
            value={manualScore}
            onChange={(e) => setManualScore(e.target.value)}
            required
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-lg font-bold tabular-nums text-slate-900 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="sm:col-span-8">
          <label className="block font-semibold text-slate-700 mb-1">
            Catatan Evaluasi / Keterangan Remedial Trainer (Opsional)
          </label>
          <input
            type="text"
            value={trainerNote}
            onChange={(e) => setTrainerNote(e.target.value)}
            placeholder={
              remedialState.isRemedial
                ? "Contoh: Remedial ke-1 melalui link yang sama, verifikasi trainer selesai"
                : "Contoh: Penilaian manual langsung oleh Trainer di ruang lab"
            }
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {remedialState.isRemedial && (
        <div className="p-3 rounded-xl bg-purple-50/80 border border-purple-200 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-semibold text-purple-900">
            Preview Perubahan Nilai di Tabel:
          </div>
          <div className="inline-flex items-center gap-2 font-mono text-xs font-extrabold">
            <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200">
              Sebelum: {cleanBefore ?? "-"}
            </span>
            <ArrowRight className="w-3 h-3 text-purple-600" />
            <span
              className={`px-2 py-0.5 rounded-md border ${cleanNewScore >= passingGrade
                ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                : "bg-amber-100 text-amber-800 border-amber-200"
                }`}
            >
              Sesudah: {cleanNewScore}
            </span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] text-slate-500">
          Nilai otomatis masuk ke <strong>Tabel Pengisi</strong> &amp; sinkron ke{" "}
          <strong>Data Peserta</strong> (jika peserta terdaftar).
        </span>
        <button
          type="submit"
          className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-semibold shadow-sm transition ${remedialState.isRemedial ? "bg-purple-600 hover:bg-purple-700" : btnBg
            }`}
        >
          {remedialState.isRemedial ? <RefreshCw className="w-3.5 h-3.5" /> : <SquarePen className="w-3.5 h-3.5" />}
          <span>
            {remedialState.isRemedial
              ? "Simpan Nilai Remedial (Sebelum → Sesudah)"
              : "Simpan Nilai Manual Trainer"}
          </span>
        </button>
      </div>
    </form>
  );
};

interface CardSubmissionTableProps {
  title: string;
  category: QuizCategory;
  accentColor: "blue" | "emerald" | "indigo" | "sky" | "amber";
  submissions: AssessmentSubmissionRecord[];
  selectedModuleId: number;
  selectedQuizPackageId?: string;
  quizTitle?: string;
  passingGradeOverride?: number;
  modules: ModuleItem[];
  onInspect: (sub: AssessmentSubmissionRecord) => void;
  onEditScore?: (
    submissionId: number,
    newScore: number,
    options: {
      isRemedial: boolean;
      scoreBefore?: number;
      trainerNote?: string;
      markAsManualTrainer?: boolean;
    }
  ) => void;
  onDelete: (id: number) => void;
}

export const CardSubmissionTable: React.FC<CardSubmissionTableProps> = ({
  title,
  category,
  accentColor,
  submissions,
  selectedModuleId,
  selectedQuizPackageId,
  quizTitle,
  passingGradeOverride,
  modules,
  onInspect,
  onEditScore,
  onDelete,
}) => {
  const { confirm, notify } = useFeedback();
  const [scope, setScope] = useState<"module" | "all">("module");
  const [statusFilter, setStatusFilter] = useState<"all" | "remedial" | "manual">("all");
  const [search, setSearch] = useState("");
  const [editingRow, setEditingRow] = useState<AssessmentSubmissionRecord | null>(null);
  const [editScoreVal, setEditScoreVal] = useState<string>("80");
  const [editIsRemedial, setEditIsRemedial] = useState<boolean>(false);
  const [editScoreBefore, setEditScoreBefore] = useState<string>("");
  const [editNote, setEditNote] = useState<string>("");

  const openEditScoreModal = (sub: AssessmentSubmissionRecord) => {
    setEditingRow(sub);
    setEditScoreVal(String(sub.score));
    const modKkm =
      passingGradeOverride ?? modules.find((m) => m.id === sub.moduleId)?.passingGrade ?? 75;
    const defaultRemedial = Boolean(sub.isRemedial) || sub.score < modKkm;
    setEditIsRemedial(defaultRemedial);
    setEditScoreBefore(
      sub.scoreBefore !== undefined ? String(sub.scoreBefore) : String(sub.score)
    );
    setEditNote(sub.trainerNote || "");
  };

  const handleSaveManualEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow || !onEditScore) return;
    const nextScore = Math.min(100, Math.max(0, Math.round(Number(editScoreVal) || 0)));
    const parsedBefore =
      editScoreBefore.trim() !== ""
        ? Math.min(100, Math.max(0, Math.round(Number(editScoreBefore) || 0)))
        : editingRow.score;

    onEditScore(editingRow.id, nextScore, {
      isRemedial: editIsRemedial,
      scoreBefore: editIsRemedial ? parsedBefore : undefined,
      trainerNote: editNote.trim(),
      markAsManualTrainer: true,
    });
    setEditingRow(null);
  };

  const badgeBg = {
    blue: "bg-blue-100 text-blue-800 border-blue-200",
    emerald: "bg-emerald-100 text-emerald-800 border-emerald-200",
    indigo: "bg-indigo-100 text-indigo-800 border-indigo-200",
    sky: "bg-sky-100 text-sky-800 border-sky-200",
    amber: "bg-amber-100 text-amber-800 border-amber-200",
  }[accentColor];

  const categorySubmissions = useMemo(
    () => submissions.filter((s) => s.category === category),
    [submissions, category]
  );

  const packageOrModuleSubmissions = useMemo(
    () =>
      categorySubmissions.filter((s) =>
        selectedQuizPackageId
          ? s.quizPackageId
            ? s.quizPackageId === selectedQuizPackageId
            : s.moduleId === selectedModuleId
          : s.moduleId === selectedModuleId
      ),
    [categorySubmissions, selectedQuizPackageId, selectedModuleId]
  );

  const scopedBaseList = useMemo(
    () => (scope === "module" ? packageOrModuleSubmissions : categorySubmissions),
    [scope, packageOrModuleSubmissions, categorySubmissions]
  );

  const remedialCount = useMemo(
    () => scopedBaseList.filter((s) => s.isRemedial).length,
    [scopedBaseList]
  );
  const manualEntryCount = useMemo(
    () => scopedBaseList.filter((s) => s.entrySource === "manual_trainer").length,
    [scopedBaseList]
  );

  const scopedList = useMemo(() => {
    let list = scopedBaseList;
    if (statusFilter === "remedial") {
      list = list.filter((s) => Boolean(s.isRemedial));
    } else if (statusFilter === "manual") {
      list = list.filter((s) => s.entrySource === "manual_trainer");
    }
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(
      (s) =>
        s.participantName.toLowerCase().includes(q) ||
        s.participantUnit.toLowerCase().includes(q) ||
        s.detailSummary.toLowerCase().includes(q) ||
        (s.trainerNote || "").toLowerCase().includes(q)
    );
  }, [scopedBaseList, statusFilter, search]);

  const modulePassingGrade =
    passingGradeOverride ??
    modules.find((m) => m.id === selectedModuleId)?.passingGrade ??
    75;

  const avgScore =
    scopedList.length > 0
      ? Number(
        (
          scopedList.reduce((acc, s) => acc + s.score, 0) / scopedList.length
        ).toFixed(1)
      )
      : 0;
  const maxScore =
    scopedList.length > 0 ? Math.max(...scopedList.map((s) => s.score)) : 0;
  const passedCount = scopedList.filter((s) => {
    if (s.reviewStatus === "pending_review") return false;
    const modKkm =
      modules.find((m) => m.id === s.moduleId)?.passingGrade ?? modulePassingGrade;
    const kkm =
      selectedQuizPackageId && s.quizPackageId === selectedQuizPackageId
        ? passingGradeOverride ?? modKkm
        : modKkm;
    return s.score >= kkm;
  }).length;

  return (
    <div className="mt-6 pt-5 border-t border-slate-200 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-600" />
              <span>{title}</span>
            </h4>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badgeBg}`}>
              {scopedList.length} Data Pengisi
            </span>
            {remedialCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200 inline-flex items-center gap-1">
                <RefreshCw className="w-2.5 h-2.5" />
                {remedialCount} Remedial
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Daftar riwayat peserta, input nilai manual trainer, dan mark remedial (nilai sebelum
            &amp; sesudah) pada <strong>{quizTitle || category}</strong>
            {quizTitle ? ` (${category})` : ""}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/80">
            <button
              type="button"
              onClick={() => setScope("module")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${scope === "module"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              {selectedQuizPackageId ? "Quiz Ini" : "Modul Ini"} ({packageOrModuleSubmissions.length})
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${scope === "all"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              {selectedQuizPackageId ? "Semua Quiz" : "Semua Modul"} ({categorySubmissions.length})
            </button>
          </div>

          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/80">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${statusFilter === "all"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              Semua
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("remedial")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${statusFilter === "remedial"
                ? "bg-purple-600 text-white shadow-sm"
                : "text-purple-700 hover:bg-purple-50"
                }`}
            >
              Remedial ({remedialCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("manual")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${statusFilter === "manual"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-700 hover:bg-slate-200/70"
                }`}
            >
              Manual ({manualEntryCount})
            </button>
          </div>

          <div className="relative min-w-[180px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama pengisi..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Ringkasan Statistik Pengisi */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80">
          <div className="text-[11px] font-medium text-slate-500">Total Pengisi</div>
          <div className="text-base font-bold tabular-nums text-slate-900 mt-0.5">{scopedList.length} Orang</div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80">
          <div className="text-[11px] font-medium text-slate-500">Rata-rata Skor</div>
          <div className="text-base font-bold tabular-nums text-blue-600 mt-0.5">{avgScore}</div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80">
          <div className="text-[11px] font-medium text-slate-500">Skor Tertinggi</div>
          <div className="text-base font-bold tabular-nums text-emerald-600 mt-0.5">{maxScore}</div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80">
          <div className="text-[11px] font-medium text-slate-500">Tuntas KKM</div>
          <div className="text-base font-bold tabular-nums text-indigo-600 mt-0.5">
            {passedCount} / {scopedList.length}
          </div>
        </div>
      </div>

      {scopedList.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 text-center text-xs text-slate-500">
          Belum ada data pengisi untuk filter ini. Silakan isi form / input nilai manual di atas
          dan klik <strong>Submit</strong> untuk mencatat peserta baru!
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200/90 overflow-hidden bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-semibold">
                  <th className="py-3 px-3.5">Pengisi &amp; Unit</th>
                  <th className="py-3 px-3">Modul</th>
                  <th className="py-3 px-3">Detail Hasil Pengisian</th>
                  <th className="py-3 px-3 text-center">Skor (Sebelum → Sesudah)</th>
                  <th className="py-3 px-3">Waktu Isi</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scopedList.map((sub) => {
                  const mod = modules.find((m) => m.id === sub.moduleId);
                  const modKkm = mod?.passingGrade ?? 75;
                  const kkm =
                    selectedQuizPackageId && sub.quizPackageId === selectedQuizPackageId
                      ? passingGradeOverride ?? modKkm
                      : modKkm;
                  const passed = sub.reviewStatus !== "pending_review" && sub.score >= kkm;
                  const answerAnalysis = analyzeSubmissionAnswers(sub.answers);
                  const initials = sub.participantName
                    .split(" ")
                    .filter(Boolean)
                    .map((w) => w[0])
                    .slice(0, 2)
                    .join("")
                    .toUpperCase();
                  const hasRemedialScores =
                    Boolean(sub.isRemedial) && sub.scoreBefore !== undefined;
                  const afterScore = sub.scoreAfter ?? sub.score;
                  const deltaScore =
                    hasRemedialScores && sub.scoreBefore !== undefined
                      ? afterScore - sub.scoreBefore
                      : 0;

                  return (
                    <tr
                      key={sub.id}
                      className={`transition ${sub.isRemedial
                        ? "bg-purple-50/35 hover:bg-purple-50/65"
                        : "hover:bg-slate-50/80"
                        }`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5 min-w-[200px]">
                          <div
                            className={`w-7 h-7 rounded-full text-white text-[10px] font-black flex items-center justify-center shrink-0 ${sub.isRemedial ? "bg-purple-700" : "bg-slate-800"
                              }`}
                          >
                            {initials || "P"}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <Link
                                href={`/users-data?search=${encodeURIComponent(sub.participantName)}`}
                                className="text-slate-900 hover:text-blue-700 hover:underline"
                                title="Lihat data peserta di Matriks Data Peserta"
                              >
                                {sub.participantName}
                              </Link>
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sub.enrollmentId
                                  ? "bg-blue-50 text-blue-700 border-blue-200/80"
                                  : "bg-slate-100 text-slate-600 border-slate-200"
                                  }`}
                              >
                                {sub.enrollmentId ? "Terdaftar" : "Manual"}
                              </span>
                              {sub.attemptNumber && sub.attemptNumber > 1 && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-mono">
                                  Percobaan #{sub.attemptNumber}
                                </span>
                              )}
                              {sub.isRemedial && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-600 text-white inline-flex items-center gap-1">
                                  <RefreshCw className="w-2.5 h-2.5" />
                                  Remedial #{sub.remedialNumber || 1}
                                </span>
                              )}
                              {sub.entrySource === "manual_trainer" && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                  Nilai Manual
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[240px]">
                              {sub.participantUnit}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
                          {mod?.moduleCode || `MOD-${sub.moduleId}`}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 min-w-[220px]">
                        <div className="text-slate-700 font-medium">{sub.detailSummary}</div>
                        {sub.trainerNote && (
                          <div className="text-[11px] text-purple-900 bg-purple-50 border border-purple-200 rounded-md px-2 py-0.5 mt-1 font-medium">
                            Catatan Trainer: {sub.trainerNote}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${sub.weightingMode === "auto"
                              ? "bg-indigo-50 text-indigo-700"
                              : "bg-amber-50 text-amber-800"
                              }`}
                          >
                            Bobot {sub.weightingMode === "auto" ? "Otomatis" : "Manual"}
                          </span>
                          {sub.durationSeconds !== undefined && (
                            <span className="text-[10px] font-mono text-slate-500 inline-flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5" />
                              {sub.durationSeconds} dtk
                            </span>
                          )}
                          {answerAnalysis.total > 0 &&
                            (answerAnalysis.wrongEntries.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => onInspect(sub)}
                                className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 inline-flex items-center gap-1 transition"
                                title="Klik untuk melihat detail kesalahan per nomor"
                              >
                                <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                                <span>
                                  Salah:{" "}
                                  {answerAnalysis.wrongEntries
                                    .map((w) => w.shortTag)
                                    .join(", ")}
                                </span>
                              </button>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                                <span>0 Kesalahan</span>
                              </span>
                            ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {hasRemedialScores ? (
                          <div className="inline-flex flex-col items-center gap-1">
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white border border-purple-200 shadow-sm">
                              <span
                                className="text-[11px] font-extrabold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded"
                                title="Nilai Sebelum Remedial"
                              >
                                Sebelum: {sub.scoreBefore}
                              </span>
                              <ArrowRight className="w-2.5 h-2.5 text-purple-600" />
                              <span
                                className={`text-xs font-black px-1.5 py-0.5 rounded border ${passed
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                                  : "bg-amber-50 text-amber-800 border-amber-300"
                                  }`}
                                title="Nilai Sesudah Remedial"
                              >
                                Sesudah: {afterScore}
                              </span>
                            </div>
                            <span
                              className={`text-[10px] font-extrabold ${deltaScore > 0
                                ? "text-emerald-700"
                                : deltaScore < 0
                                  ? "text-rose-700"
                                  : "text-slate-500"
                                }`}
                            >
                              {deltaScore > 0 ? `+${deltaScore} poin` : `${deltaScore} poin`}
                            </span>
                          </div>
                        ) : (
                          <span
                            className={`text-sm font-black px-2.5 py-1 rounded-lg ${passed
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-rose-50 text-rose-700 border border-rose-200"
                              }`}
                          >
                            {sub.score}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        <div>{sub.submittedAt}</div>
                        {sub.gradedByName && (
                          <div className="text-[10px] font-sans text-emerald-700 font-semibold mt-0.5">
                            Koreksi: {sub.gradedByName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {sub.reviewStatus === "pending_review" ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold">
                            Menunggu Koreksi Trainer
                          </span>
                        ) : sub.isRemedial ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${passed
                              ? "bg-purple-100 text-purple-800 border-purple-300"
                              : "bg-amber-100 text-amber-900 border-amber-300"
                              }`}
                          >
                            <RefreshCw className="w-2.5 h-2.5" />
                            {passed ? "Remedial • Lulus" : "Remedial • Belum Tuntas"}
                          </span>
                        ) : passed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            Lulus
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                            <XCircle className="w-3 h-3" />
                            Perlu Remedial
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {onEditScore && (
                            <button
                              type="button"
                              onClick={() => openEditScoreModal(sub)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold transition"
                              title="Input / Edit Nilai Manual Trainer atau Mark Remedial"
                            >
                              <SquarePen className="w-3 h-3" />
                              <span className="hidden md:inline">Nilai</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onInspect(sub)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold transition"
                            title="Lihat Rincian Isian"
                          >
                            <Eye className="w-3 h-3" />
                            <span className="hidden sm:inline">Detail</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirm({
                                title: `Hapus Submission ${sub.participantName}?`,
                                message: `Rekam nilai ${category} (${sub.score}) akan dihapus dari daftar pengisi dan nilai gabungan akan dihitung ulang.`,
                                confirmLabel: "Ya, Hapus Submission",
                                variant: "danger",
                              });
                              if (!ok) return;
                              onDelete(sub.id);
                              notify({
                                type: "success",
                                title: "Submission Dihapus",
                                message: `Data pengisian ${sub.participantName} telah dihapus.`,
                                category: "Evaluasi",
                              });
                            }}
                            className="p-1.5 rounded-lg border border-slate-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                            title="Hapus Data Pengisi"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL INPUT / EDIT NILAI MANUAL TRAINER PER BARIS */}
      {editingRow && (
        <ModalPortal
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingRow(null);
          }}
         zIndex={65} role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveManualEdit}
            className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 text-xs"
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  Input Nilai Manual Trainer
                </span>
                <h4 className="text-sm font-bold text-slate-900 mt-1.5">
                  {editingRow.participantName}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {editingRow.category} • Nilai saat ini:{" "}
                  <strong className="text-slate-900">{editingRow.score}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
              >
                Tutup
              </button>
            </div>

            <label className="flex items-center gap-2 p-3 rounded-xl border border-purple-200 bg-purple-50/70 text-purple-950 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={editIsRemedial}
                onChange={(e) => {
                  setEditIsRemedial(e.target.checked);
                  if (e.target.checked && editScoreBefore.trim() === "") {
                    setEditScoreBefore(String(editingRow.score));
                  }
                }}
                className="rounded border-purple-400 text-purple-600 focus:ring-purple-500"
              />
              <span className="inline-flex items-center gap-1.5">
                <RefreshCw className="w-3 h-3 text-purple-600" />
                <span>Tandai sebagai Remedial (Tampilkan Nilai Sebelum → Sesudah)</span>
              </span>
            </label>

            <div className={`grid gap-3 ${editIsRemedial ? "grid-cols-2" : "grid-cols-1"}`}>
              {editIsRemedial && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nilai Sebelum (0–100)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editScoreBefore}
                    onChange={(e) => setEditScoreBefore(e.target.value)}
                    className="w-full rounded-xl border border-rose-200 bg-rose-50/50 px-3 py-2 text-base font-bold text-rose-700 focus:outline-none focus:ring-2 focus:ring-purple-500"
                    required
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {editIsRemedial ? "Nilai Sesudah (0–100)" : "Nilai Manual Baru (0–100)"}
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editScoreVal}
                  onChange={(e) => setEditScoreVal(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Catatan Trainer (Opsional)
              </label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Contoh: Penyesuaian nilai manual / hasil remedial praktik"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-sm"
              >
                Simpan Perubahan Nilai
              </button>
            </div>
          </form>
        </ModalPortal>
      )}
    </div>
  );
};

export interface QuizParticipantScoreTableProps {
  quizPackage: ModuleQuizPackage;
  enrollments: UserTrainingEnrollment[];
  submissions: AssessmentSubmissionRecord[];
  modules: ModuleItem[];
  selectedModuleId: number;
  getCompanyName: (id?: number | null) => string;
  getPlacementName: (id?: number | null) => string;
  onInspect: (sub: AssessmentSubmissionRecord) => void;
  onEditScore?: (
    submissionId: number,
    newScore: number,
    options: {
      isRemedial: boolean;
      scoreBefore?: number;
      trainerNote?: string;
      markAsManualTrainer?: boolean;
    }
  ) => void;
  onCreateManualScore?: (params: {
    enrollment?: UserTrainingEnrollment;
    participantName: string;
    participantUnit: string;
    moduleId: number;
    score: number;
    trainerNote?: string;
    isRemedial: boolean;
    scoreBefore?: number;
  }) => void;
  onDeleteSubmission?: (id: number) => void;
  onDeleteSubmissionsBulk?: (
    ids: number[]
  ) => Promise<{ ok: boolean; error?: string; data?: { deletedCount: number } }>;
  detailSoalHref?: string;
}

export const QuizParticipantScoreTable: React.FC<QuizParticipantScoreTableProps> = ({
  quizPackage,
  enrollments,
  submissions,
  modules,
  selectedModuleId,
  getCompanyName,
  getPlacementName,
  onInspect,
  onEditScore,
  onCreateManualScore,
  onDeleteSubmission,
  onDeleteSubmissionsBulk,
  detailSoalHref,
}) => {
  const { confirm, notify } = useFeedback();
  const [viewMode, setViewMode] = useState<"roster" | "attempts">("roster");
  const [moduleScope, setModuleScope] = useState<"all_linked" | "selected">("all_linked");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "passed" | "remedial" | "pending" | "not_taken"
  >("all");
  const [search, setSearch] = useState("");
  const [expandedRosterKey, setExpandedRosterKey] = useState<string | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [inlineAlert, setInlineAlert] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [editingTarget, setEditingTarget] = useState<{
    submission?: AssessmentSubmissionRecord;
    rosterRow?: QuizRosterParticipantRow;
  } | null>(null);
  const [editScoreVal, setEditScoreVal] = useState("80");
  const [editIsRemedial, setEditIsRemedial] = useState(false);
  const [editScoreBefore, setEditScoreBefore] = useState("");
  const [editNote, setEditNote] = useState("");

  const moduleFilter = moduleScope === "selected" ? selectedModuleId : "all";
  const kkm = quizPackage.passingGrade || 75;

  const rosterRows = useMemo(
    () =>
      buildQuizParticipantRoster({
        pkg: quizPackage,
        enrollments,
        submissions,
        modules,
        getCompanyName,
        getPlacementName,
        moduleIdFilter: moduleFilter,
      }),
    [
      quizPackage,
      enrollments,
      submissions,
      modules,
      getCompanyName,
      getPlacementName,
      moduleFilter,
    ]
  );

  const allPackageAttempts = useMemo(
    () =>
      filterSubmissionsForQuizPackage({
        pkg: quizPackage,
        submissions,
        moduleIdFilter: moduleFilter,
      }),
    [quizPackage, submissions, moduleFilter]
  );

  const stats = useMemo(() => {
    const total = rosterRows.length;
    const submitted = rosterRows.filter((r) => r.submission !== undefined);
    const passed = submitted.filter((r) => r.status === "passed");
    const remedial = submitted.filter((r) => r.status === "remedial");
    const pending = submitted.filter((r) => r.status === "pending");
    const notTaken = rosterRows.filter((r) => r.status === "not_taken");
    const gradedScores = submitted
      .filter((r) => r.status !== "pending" && r.score !== null)
      .map((r) => r.score as number);
    const avgScore =
      gradedScores.length > 0
        ? (gradedScores.reduce((s, v) => s + v, 0) / gradedScores.length).toFixed(1)
        : "-";
    return {
      total,
      submittedCount: submitted.length,
      passedCount: passed.length,
      remedialCount: remedial.length,
      pendingCount: pending.length,
      notTakenCount: notTaken.length,
      avgScore,
    };
  }, [rosterRows]);

  const filteredRoster = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rosterRows.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (
        q &&
        !r.participantName.toLowerCase().includes(q) &&
        !r.unit.toLowerCase().includes(q) &&
        !r.moduleCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [rosterRows, statusFilter, search]);

  const filteredAttempts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPackageAttempts.filter((sub) => {
      const isPending = sub.reviewStatus === "pending_review";
      const isPassed = !isPending && sub.score >= kkm;
      if (statusFilter === "passed" && !isPassed) return false;
      if (statusFilter === "remedial" && (isPending || isPassed)) return false;
      if (statusFilter === "pending" && !isPending) return false;
      if (statusFilter === "not_taken") return false;
      if (
        q &&
        !sub.participantName.toLowerCase().includes(q) &&
        !(sub.participantUnit || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allPackageAttempts, statusFilter, search, kkm]);

  const openEditForRoster = (row: QuizRosterParticipantRow) => {
    const sub = row.submission;
    setEditingTarget({ submission: sub, rosterRow: row });
    setEditScoreVal(String(sub ? sub.score : kkm));
    setEditIsRemedial(Boolean(sub?.isRemedial) || (sub ? sub.score < kkm : false));
    setEditScoreBefore(
      sub?.scoreBefore !== undefined
        ? String(sub.scoreBefore)
        : sub
        ? String(sub.score)
        : ""
    );
    setEditNote(sub?.trainerNote || "");
  };

  const openEditForAttempt = (sub: AssessmentSubmissionRecord) => {
    setEditingTarget({ submission: sub });
    setEditScoreVal(String(sub.score));
    setEditIsRemedial(Boolean(sub.isRemedial) || sub.score < kkm);
    setEditScoreBefore(
      sub.scoreBefore !== undefined ? String(sub.scoreBefore) : String(sub.score)
    );
    setEditNote(sub.trainerNote || "");
  };

  const handleSaveScore = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTarget) return;
    const nextScore = Math.min(100, Math.max(0, Math.round(Number(editScoreVal) || 0)));
    const parsedBefore =
      editScoreBefore.trim() !== ""
        ? Math.min(100, Math.max(0, Math.round(Number(editScoreBefore) || 0)))
        : editingTarget.submission?.score;

    if (editingTarget.submission && onEditScore) {
      onEditScore(editingTarget.submission.id, nextScore, {
        isRemedial: editIsRemedial,
        scoreBefore: editIsRemedial ? parsedBefore : undefined,
        trainerNote: editNote.trim(),
        markAsManualTrainer: true,
      });
      notify({
        type: "success",
        title: "Nilai Diperbarui",
        message: `Nilai ${editingTarget.submission.participantName} disimpan (${nextScore}).`,
        category: "Penilaian",
      });
    } else if (editingTarget.rosterRow && onCreateManualScore) {
      onCreateManualScore({
        enrollment: editingTarget.rosterRow.enrollment,
        participantName: editingTarget.rosterRow.participantName,
        participantUnit: editingTarget.rosterRow.unit,
        moduleId: editingTarget.rosterRow.moduleId || selectedModuleId,
        score: nextScore,
        trainerNote: editNote.trim(),
        isRemedial: editIsRemedial,
        scoreBefore: editIsRemedial ? parsedBefore : undefined,
      });
      notify({
        type: "success",
        title: "Nilai Manual Ditambahkan",
        message: `Nilai ${editingTarget.rosterRow.participantName} disimpan (${nextScore}).`,
        category: "Penilaian",
      });
    }
    setEditingTarget(null);
  };

  const canDeleteAny = Boolean(onDeleteSubmissionsBulk || onDeleteSubmission);

  const executeDeleteSubmissionIds = async (params: {
    ids: number[];
    confirmTitle: string;
    confirmMessage: string;
    successMessage: string;
  }) => {
    const uniqueIds = Array.from(new Set(params.ids.filter((id) => id > 0)));
    if (uniqueIds.length === 0 || deletingBusy) return;

    const ok = await confirm({
      title: params.confirmTitle,
      message: params.confirmMessage,
      confirmLabel:
        uniqueIds.length > 1 ? `Ya, Hapus (${uniqueIds.length} Data)` : "Ya, Hapus Nilai",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;

    setDeletingBusy(true);
    setInlineAlert(null);
    try {
      if (onDeleteSubmissionsBulk) {
        const res = await onDeleteSubmissionsBulk(uniqueIds);
        if (!res.ok) {
          const errText =
            res.error || "Gagal menghapus data nilai & jawaban peserta dari server.";
          setInlineAlert({ type: "error", text: errText });
          notify({
            type: "error",
            title: "Gagal Menghapus Data Nilai",
            message: errText,
            category: "Evaluasi",
          });
          return;
        }
      } else if (onDeleteSubmission) {
        uniqueIds.forEach((id) => onDeleteSubmission(id));
      }

      setInlineAlert({ type: "success", text: params.successMessage });
      notify({
        type: "success",
        title: "Data Nilai & Jawaban Dihapus",
        message: params.successMessage,
        category: "Evaluasi",
      });
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-sm space-y-4">
      {/* Header + Detail Soal Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1">
              <Users className="w-3 h-3 text-emerald-400" />
              Rekap Nilai Seluruh Peserta
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
              {quizPackage.category} • KKM {kkm}%
            </span>
          </div>
          <h3 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1.5">
            Daftar Nilai &amp; Jawaban Seluruh Peserta — {quizPackage.title}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Menampilkan semua peserta terdaftar beserta nilai, letak kesalahan, dan tombol detail isi jawaban dalam satu tabel utuh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canDeleteAny && allPackageAttempts.length > 0 && (
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() =>
                void executeDeleteSubmissionIds({
                  ids: allPackageAttempts.map((s) => s.id),
                  confirmTitle: `Hapus Seluruh Nilai & Jawaban (${allPackageAttempts.length} Data)?`,
                  confirmMessage: `Seluruh nilai dan lembar jawaban peserta pada "${quizPackage.title}" akan dihapus permanen dari database & Live Score. Tindakan ini tidak dapat dibatalkan.`,
                  successMessage: `Berhasil menghapus ${allPackageAttempts.length} data nilai & jawaban peserta pada "${quizPackage.title}".`,
                })
              }
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition disabled:opacity-50"
              title="Hapus seluruh daftar nilai dan jawaban peserta pada kuis ini"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {deletingBusy
                  ? "Menghapus..."
                  : `Hapus Semua Nilai (${allPackageAttempts.length})`}
              </span>
            </button>
          )}
          {detailSoalHref && (
            <Link
              href={detailSoalHref}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition shrink-0"
            >
              <BarChart3 className="w-4 h-4" />
              <span>Laporan Detail Quiz</span>
            </Link>
          )}
        </div>
      </div>

      {inlineAlert && (
        <div
          role="alert"
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            inlineAlert.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span className="flex items-center gap-2">
            {inlineAlert.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{inlineAlert.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setInlineAlert(null)}
            className="text-[11px] font-bold underline opacity-75 hover:opacity-100"
          >
            Tutup
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="text-[10px] font-bold uppercase text-slate-500">Total Peserta</div>
          <div className="text-lg font-black text-slate-900 tabular-nums mt-0.5">
            {stats.total} Org
          </div>
        </div>
        <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80">
          <div className="text-[10px] font-bold uppercase text-blue-700">Sudah Mengisi</div>
          <div className="text-lg font-black text-blue-900 tabular-nums mt-0.5">
            {stats.submittedCount} / {stats.total}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
          <div className="text-[10px] font-bold uppercase text-emerald-700">Tuntas KKM</div>
          <div className="text-lg font-black text-emerald-800 tabular-nums mt-0.5">
            {stats.passedCount} Org
          </div>
        </div>
        <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200/80">
          <div className="text-[10px] font-bold uppercase text-rose-700">Remedial / Belum</div>
          <div className="text-lg font-black text-rose-800 tabular-nums mt-0.5">
            {stats.remedialCount} Rem • {stats.notTakenCount} Blm
          </div>
        </div>
        <div className="p-3 rounded-xl bg-purple-50/70 border border-purple-200/80 col-span-2 sm:col-span-1">
          <div className="text-[10px] font-bold uppercase text-purple-700">Rata-rata Nilai</div>
          <div className="text-lg font-black text-purple-900 tabular-nums mt-0.5">
            {stats.avgScore}
          </div>
        </div>
      </div>

      {/* Filter & View Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setViewMode("roster")}
              className={`px-3 py-1 rounded-lg transition ${
                viewMode === "roster"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Seluruh Peserta ({rosterRows.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode("attempts")}
              className={`px-3 py-1 rounded-lg transition ${
                viewMode === "attempts"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Semua Riwayat Pengisian ({allPackageAttempts.length})
            </button>
          </div>

          {quizPackage.linkedModuleIds.length > 1 && (
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setModuleScope("all_linked")}
                className={`px-2.5 py-1 rounded-lg transition ${
                  moduleScope === "all_linked"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600"
                }`}
              >
                Semua Modul Terkait
              </button>
              <button
                type="button"
                onClick={() => setModuleScope("selected")}
                className={`px-2.5 py-1 rounded-lg transition ${
                  moduleScope === "selected"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600"
                }`}
              >
                Modul Aktif Saja
              </button>
            </div>
          )}

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as "all" | "passed" | "remedial" | "pending" | "not_taken"
              )
            }
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Semua Status ({rosterRows.length})</option>
            <option value="passed">Lulus KKM ({stats.passedCount})</option>
            <option value="remedial">Remedial ({stats.remedialCount})</option>
            {stats.pendingCount > 0 && (
              <option value="pending">Menunggu Koreksi ({stats.pendingCount})</option>
            )}
            {viewMode === "roster" && (
              <option value="not_taken">Belum Mengisi ({stats.notTakenCount})</option>
            )}
          </select>
        </div>

        <div className="relative min-w-[200px] flex-1 sm:flex-initial">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau unit peserta..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Unified Roster Table */}
      {viewMode === "roster" ? (
        filteredRoster.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 text-center text-xs text-slate-500">
            Tidak ada peserta yang cocok dengan filter atau pencarian ini.
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                    <th className="py-3 px-3 w-10 text-center">#</th>
                    <th className="py-3 px-3.5">Nama Peserta &amp; Unit</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 text-center">Nilai</th>
                    <th className="py-3 px-3">Ringkasan Jawaban &amp; Kesalahan</th>
                    <th className="py-3 px-3 text-center">Waktu &amp; Percobaan</th>
                    <th className="py-3 px-3.5 text-right">Detail Jawaban &amp; Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRoster.map((row, rIdx) => {
                    const sub = row.submission;
                    const hasRemedialDelta =
                      Boolean(sub?.isRemedial) && sub?.scoreBefore !== undefined;
                    const afterScore = sub ? sub.scoreAfter ?? sub.score : 0;
                    const deltaScore = sub ? afterScore - (sub.scoreBefore ?? afterScore) : 0;
                    const isExpanded = expandedRosterKey === row.key;

                    return (
                      <React.Fragment key={row.key}>
                        <tr className="hover:bg-slate-50/80 transition">
                          <td className="py-3 px-3 text-center font-mono text-[11px] font-bold text-slate-400">
                            {rIdx + 1}
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-[11px] font-black flex items-center justify-center shrink-0">
                                {row.participantName.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                                  <Link
                                    href={`/users-data?search=${encodeURIComponent(row.participantName)}`}
                                    className="hover:text-blue-700 hover:underline"
                                  >
                                    {row.participantName}
                                  </Link>
                                  <span
                                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                      row.enrollment
                                        ? "bg-blue-50 text-blue-700 border-blue-200"
                                        : "bg-slate-100 text-slate-600 border-slate-200"
                                    }`}
                                  >
                                    {row.enrollment ? row.moduleCode : "Eksternal"}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 truncate max-w-[240px]">
                                  {row.unit}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            {row.status === "passed" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" />
                                Lulus KKM
                              </span>
                            ) : row.status === "remedial" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                                <XCircle className="w-3 h-3" />
                                Remedial
                              </span>
                            ) : row.status === "pending" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                                Menunggu Koreksi
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold">
                                Belum Mengisi
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            {row.score !== null ? (
                              hasRemedialDelta && sub ? (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <div className="inline-flex items-center gap-1 text-[11px] font-extrabold">
                                    <span className="text-rose-700">{sub.scoreBefore}</span>
                                    <ArrowRight className="w-2.5 h-2.5 text-purple-600" />
                                    <span
                                      className={
                                        row.isPassed ? "text-emerald-700" : "text-amber-800"
                                      }
                                    >
                                      {afterScore}
                                    </span>
                                  </div>
                                  <span className="text-[10px] font-bold text-slate-500">
                                    {deltaScore >= 0 ? `+${deltaScore}` : deltaScore} poin
                                  </span>
                                </div>
                              ) : (
                                <span
                                  className={`text-sm font-black px-2.5 py-1 rounded-lg border ${
                                    row.isPassed
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                      : "bg-rose-50 text-rose-700 border-rose-200"
                                  }`}
                                >
                                  {row.score}
                                </span>
                              )
                            ) : (
                              <span className="text-slate-400 font-mono">-</span>
                            )}
                          </td>
                          <td className="py-3 px-3 min-w-[210px]">
                            {sub ? (
                              <div className="space-y-1">
                                <div className="text-slate-700 font-medium line-clamp-1">
                                  {sub.detailSummary}
                                </div>
                                {row.answersCount > 0 ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      {row.correctAnswersCount} Benar
                                    </span>
                                    {row.wrongAnswersCount > 0 ? (
                                      <button
                                        type="button"
                                        onClick={() => onInspect(sub)}
                                        className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 inline-flex items-center gap-1 transition"
                                        title="Klik untuk melihat detail jawaban dan letak kesalahan"
                                      >
                                        <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                                        <span>
                                          Salah ({row.wrongAnswersCount}):{" "}
                                          {row.wrongAnswerNumbers.slice(0, 4).join(", ")}
                                          {row.wrongAnswerNumbers.length > 4
                                            ? ` +${row.wrongAnswerNumbers.length - 4}`
                                            : ""}
                                        </span>
                                      </button>
                                    ) : (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        0 Salah
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[10px] font-semibold text-amber-700">
                                    {sub.entrySource === "manual_trainer"
                                      ? "Input nilai manual Trainer"
                                      : "Tidak ada rincian per butir"}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">
                                Belum ada pengisian dari peserta ini
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap text-[11px] text-slate-600">
                            {sub ? (
                              <div className="space-y-0.5">
                                <div className="font-semibold text-slate-800">
                                  {row.attemptCount}x Percobaan
                                </div>
                                <div className="text-[10px] font-mono text-slate-500">
                                  {sub.submittedAt}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {sub && (
                                <button
                                  type="button"
                                  onClick={() => onInspect(sub)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold transition"
                                  title="Lihat detail isi jawaban peserta per nomor soal"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Lihat Jawaban</span>
                                </button>
                              )}
                              {row.attemptCount > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedRosterKey(isExpanded ? null : row.key)
                                  }
                                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold transition"
                                  title="Lihat semua percobaan peserta ini"
                                >
                                  {row.attemptCount}x
                                </button>
                              )}
                              {(sub ? Boolean(onEditScore) : Boolean(onCreateManualScore)) && (
                                <button
                                  type="button"
                                  onClick={() => openEditForRoster(row)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold transition"
                                >
                                  <SquarePen className="w-3 h-3" />
                                  <span>{sub ? "Nilai" : "Input"}</span>
                                </button>
                              )}
                              {sub && canDeleteAny && (
                                <button
                                  type="button"
                                  disabled={deletingBusy}
                                  onClick={() =>
                                    void executeDeleteSubmissionIds({
                                      ids:
                                        row.allSubmissions.length > 0
                                          ? row.allSubmissions.map((s) => s.id)
                                          : [sub.id],
                                      confirmTitle: `Hapus Nilai & Jawaban ${row.participantName}?`,
                                      confirmMessage:
                                        row.allSubmissions.length > 1
                                          ? `Seluruh ${row.allSubmissions.length} riwayat pengisian milik ${row.participantName} (nilai terakhir ${sub.score}) akan dihapus permanen.`
                                          : `Data nilai (${sub.score}) dan lembar jawaban milik ${row.participantName} (${sub.submittedAt}) akan dihapus permanen.`,
                                      successMessage: `Nilai & jawaban milik ${row.participantName} berhasil dihapus.`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold transition disabled:opacity-50"
                                  title="Hapus nilai dan jawaban peserta ini"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Hapus</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {isExpanded && row.allSubmissions.length > 1 && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={7} className="px-6 py-2.5">
                              <div className="text-[11px] font-bold text-slate-700 mb-1.5">
                                Riwayat Semua Percobaan ({row.participantName}):
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {row.allSubmissions.map((att, aIdx) => (
                                  <div
                                    key={att.id}
                                    className="inline-flex items-center rounded-lg bg-white border border-slate-200 text-xs shadow-sm overflow-hidden"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onInspect(att)}
                                      className="inline-flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 transition"
                                    >
                                      <span className="font-mono font-bold text-slate-600">
                                        #{att.attemptNumber || row.allSubmissions.length - aIdx}
                                      </span>
                                      <span
                                        className={`font-black ${
                                          att.score >= kkm ? "text-emerald-700" : "text-rose-700"
                                        }`}
                                      >
                                        Nilai {att.score}
                                      </span>
                                      <span className="text-[10px] text-slate-500">
                                        ({att.submittedAt})
                                      </span>
                                      <Eye className="w-3 h-3 text-blue-600" />
                                    </button>
                                    {canDeleteAny && (
                                      <button
                                        type="button"
                                        disabled={deletingBusy}
                                        onClick={() =>
                                          void executeDeleteSubmissionIds({
                                            ids: [att.id],
                                            confirmTitle: `Hapus Percobaan #${att.attemptNumber || row.allSubmissions.length - aIdx} (${row.participantName})?`,
                                            confirmMessage: `Riwayat skor ${att.score} pada ${att.submittedAt} akan dihapus permanen.`,
                                            successMessage: `Percobaan milik ${row.participantName} (skor ${att.score}) berhasil dihapus.`,
                                          })
                                        }
                                        className="px-2 py-1.5 border-l border-slate-200 text-rose-600 hover:bg-rose-50 transition"
                                        title="Hapus percobaan ini"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                ))}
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
          </div>
        )
      ) : filteredAttempts.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 text-center text-xs text-slate-500">
          Belum ada riwayat pengisian yang cocok dengan filter ini.
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                  <th className="py-3 px-3.5">Peserta &amp; Percobaan</th>
                  <th className="py-3 px-3">Modul</th>
                  <th className="py-3 px-3">Ringkasan Salah/Benar</th>
                  <th className="py-3 px-3 text-center">Skor</th>
                  <th className="py-3 px-3">Waktu</th>
                  <th className="py-3 px-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAttempts.map((sub) => {
                  const mod = modules.find((m) => m.id === sub.moduleId);
                  const ansStats = analyzeSubmissionAnswers(sub.answers);
                  const passed = sub.score >= kkm;
                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-2.5 px-3.5">
                        <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                          <span>{sub.participantName}</span>
                          {sub.attemptNumber && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                              #{sub.attemptNumber}
                            </span>
                          )}
                          {sub.isRemedial && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-600 text-white">
                              Remedial
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">{sub.participantUnit}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                          {mod?.moduleCode || `MOD-${sub.moduleId}`}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-700 font-medium">{sub.detailSummary}</div>
                        {ansStats.total > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {ansStats.wrongEntries.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => onInspect(sub)}
                                className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 inline-flex items-center gap-1"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                <span>
                                  Salah: {ansStats.wrongEntries.map((w) => w.shortTag).join(", ")}
                                </span>
                              </button>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                0 Kesalahan
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`text-sm font-black px-2.5 py-1 rounded-lg border ${
                            passed
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-rose-50 text-rose-700 border-rose-200"
                          }`}
                        >
                          {sub.score}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {sub.submittedAt}
                      </td>
                      <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onInspect(sub)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Jawaban</span>
                          </button>
                          {onEditScore && (
                            <button
                              type="button"
                              onClick={() => openEditForAttempt(sub)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold"
                            >
                              <SquarePen className="w-3 h-3" />
                            </button>
                          )}
                          {canDeleteAny && (
                            <button
                              type="button"
                              disabled={deletingBusy}
                              onClick={() =>
                                void executeDeleteSubmissionIds({
                                  ids: [sub.id],
                                  confirmTitle: `Hapus Riwayat ${sub.participantName}?`,
                                  confirmMessage: `Skor ${sub.score} (${sub.submittedAt}) beserta lembar jawabannya akan dihapus permanen.`,
                                  successMessage: `Data pengisian ${sub.participantName} berhasil dihapus.`,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold disabled:opacity-50"
                              title="Hapus Riwayat Ini"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Input / Koreksi Nilai */}
      {editingTarget && (
        <ModalPortal
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingTarget(null);
          }}
         zIndex={65} role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveScore}
            className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 text-xs"
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  {editingTarget.submission
                    ? "Koreksi / Update Nilai Peserta"
                    : "Input Nilai Manual Peserta"}
                </span>
                <h4 className="text-sm font-bold text-slate-900 mt-1.5">
                  {editingTarget.submission?.participantName ||
                    editingTarget.rosterRow?.participantName}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {quizPackage.category} • KKM {kkm}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTarget(null)}
                className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
              >
                Tutup
              </button>
            </div>

            <label className="flex items-center gap-2 p-3 rounded-xl border border-purple-200 bg-purple-50/70 text-purple-950 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={editIsRemedial}
                onChange={(e) => {
                  setEditIsRemedial(e.target.checked);
                  if (
                    e.target.checked &&
                    editScoreBefore.trim() === "" &&
                    editingTarget.submission
                  ) {
                    setEditScoreBefore(String(editingTarget.submission.score));
                  }
                }}
                className="rounded border-purple-400 text-purple-600 focus:ring-purple-500"
              />
              <span>Tandai sebagai Remedial (Nilai Sebelum → Sesudah)</span>
            </label>

            <div className={`grid gap-3 ${editIsRemedial ? "grid-cols-2" : "grid-cols-1"}`}>
              {editIsRemedial && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nilai Sebelum (0–100)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editScoreBefore}
                    onChange={(e) => setEditScoreBefore(e.target.value)}
                    className="w-full rounded-xl border border-rose-200 bg-rose-50/50 px-3 py-2 text-base font-bold text-rose-700 focus:outline-none focus:ring-2 focus:ring-purple-500"
                    required
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {editIsRemedial ? "Nilai Sesudah (0–100)" : "Nilai (0–100)"}
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editScoreVal}
                  onChange={(e) => setEditScoreVal(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Catatan Trainer (Opsional)
              </label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Contoh: Penyesuaian nilai / evaluasi langsung"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-sm"
              >
                Simpan Nilai
              </button>
            </div>
          </form>
        </ModalPortal>
      )}
    </div>
  );
};

export interface QuizQuestionBankTableProps {
  quizPackage: ModuleQuizPackage;
  analytics: QuizQuestionAnalyticsReport | null;
  mcQuestions: MultipleChoiceQuestion[];
  crosswordClues: CrosswordClueItem[];
  sopGame: SopGameChallenge | null;
  essayPrompts: EssayPrompt[];
  caseTasks: CaseStudyTask[];
  weightModeConfig: {
    quizMode: WeightingMode;
    ttsMode: WeightingMode;
    gamesMode: WeightingMode;
  };
  onChangeWeightMode?: (
    patch: Partial<{ quizMode: WeightingMode; ttsMode: WeightingMode; gamesMode: WeightingMode }>
  ) => void;
  onUpdateMcQuestion?: (
    questionId: number,
    patch: { question: string; options: string[]; correctIndex: number }
  ) => void;
  onUpdateMcWeight?: (questionId: number, weight: number) => void;
  onEqualizeMcWeights?: (mode: "equal" | "normalize") => void;
  onDeleteMcQuestion?: (questionId: number) => void;
  onUpdateTtsWeight?: (clueId: number, weight: number) => void;
  onEqualizeTtsWeights?: (mode: "equal" | "normalize") => void;
  onDeleteTtsClue?: (clueId: number) => void;
  onUpdateGameStepWeight?: (gameId: number, stepIdx: number, weight: number) => void;
  onEqualizeGameWeights?: (gameId: number, mode: "equal" | "normalize") => void;
  onDeleteGameStep?: (gameId: number, stepIdx: number) => void;
  onDeleteEssayPrompt?: (promptId: number) => void;
  onDeleteCaseTask?: (taskId: number) => void;
  detailSoalHref: string;
  onJumpToBuilder?: () => void;
  resetSearchSignal?: number;
}

export const QuizQuestionBankTable: React.FC<QuizQuestionBankTableProps> = ({
  quizPackage,
  analytics,
  mcQuestions,
  crosswordClues,
  sopGame,
  essayPrompts,
  caseTasks,
  weightModeConfig,
  onChangeWeightMode,
  onUpdateMcQuestion,
  onUpdateMcWeight,
  onEqualizeMcWeights,
  onDeleteMcQuestion,
  onUpdateTtsWeight,
  onEqualizeTtsWeights,
  onDeleteTtsClue,
  onUpdateGameStepWeight,
  onEqualizeGameWeights,
  onDeleteGameStep,
  onDeleteEssayPrompt,
  onDeleteCaseTask,
  detailSoalHref,
  onJumpToBuilder,
  resetSearchSignal,
}) => {
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (resetSearchSignal !== undefined && resetSearchSignal > 0) {
      setSearch("");
    }
  }, [resetSearchSignal]);
  const [editingMcId, setEditingMcId] = useState<number | null>(null);
  const [editMcText, setEditMcText] = useState("");
  const [editMcOpts, setEditMcOpts] = useState<string[]>([]);
  const [editMcCorrectIdx, setEditMcCorrectIdx] = useState<number>(0);
  const [editMcError, setEditMcError] = useState<string | null>(null);
  const q = search.trim().toLowerCase();

  const startEditMc = (ques: MultipleChoiceQuestion) => {
    setEditingMcId(ques.id);
    setEditMcText(ques.question);
    setEditMcOpts([...ques.options]);
    setEditMcCorrectIdx(Math.min(ques.correctIndex, Math.max(0, ques.options.length - 1)));
    setEditMcError(null);
  };

  const cancelEditMc = () => {
    setEditingMcId(null);
    setEditMcError(null);
  };

  const saveEditMc = (questionId: number) => {
    if (!onUpdateMcQuestion) return;
    const trimmedQ = editMcText.trim();
    const cleanedOpts = editMcOpts.map((o) => o.trim());
    if (!trimmedQ) {
      setEditMcError("Teks pertanyaan tidak boleh kosong.");
      return;
    }
    if (cleanedOpts.length < MIN_MC_OPTIONS || cleanedOpts.some((o) => o.length === 0)) {
      setEditMcError(`Minimal ${MIN_MC_OPTIONS} opsi dan semua pilihan wajib diisi.`);
      return;
    }
    onUpdateMcQuestion(questionId, {
      question: trimmedQ,
      options: editMcOpts,
      correctIndex: Math.min(editMcCorrectIdx, editMcOpts.length - 1),
    });
    setEditingMcId(null);
    setEditMcError(null);
  };

  const totalItems =
    quizPackage.category === "Pilihan Ganda"
      ? mcQuestions.length
      : quizPackage.category === "Teka Teki Silang"
      ? crosswordClues.length
      : quizPackage.category === "Games"
      ? sopGame?.orderedSteps.length || 0
      : quizPackage.category === "Esay"
      ? essayPrompts.length
      : caseTasks.length;

  const autoMcPct =
    mcQuestions.length > 0 ? Number((100 / mcQuestions.length).toFixed(1)) : 0;
  const totalManualMcWeight = mcQuestions.reduce(
    (s, item) => s + Math.max(0, Number(item.weight ?? 0)),
    0
  );

  const autoTtsPct =
    crosswordClues.length > 0 ? Number((100 / crosswordClues.length).toFixed(1)) : 0;
  const totalManualTtsWeight = crosswordClues.reduce(
    (s, item) => s + Math.max(0, Number(item.weight ?? 0)),
    0
  );

  const gameSteps = sopGame?.orderedSteps || [];
  const autoGamesPct =
    gameSteps.length > 0 ? Number((100 / gameSteps.length).toFixed(1)) : 0;
  const resolvedGameWeights = gameSteps.map((_, idx) => {
    if (sopGame?.stepWeights && sopGame.stepWeights.length === gameSteps.length) {
      return sopGame.stepWeights[idx] ?? 0;
    }
    return gameSteps.length > 0 ? Math.round(100 / gameSteps.length) : 0;
  });
  const totalManualGamesWeight = resolvedGameWeights.reduce(
    (s, val) => s + Math.max(0, Number(val || 0)),
    0
  );

  const filteredMc = useMemo(() => {
    if (!q) return mcQuestions.map((item, idx) => ({ item, idx }));
    return mcQuestions
      .map((item, idx) => ({ item, idx }))
      .filter(
        ({ item }) =>
          item.question.toLowerCase().includes(q) ||
          item.options.some((o) => o.toLowerCase().includes(q))
      );
  }, [mcQuestions, q]);

  const filteredClues = useMemo(() => {
    if (!q) return crosswordClues.map((item, idx) => ({ item, idx }));
    return crosswordClues
      .map((item, idx) => ({ item, idx }))
      .filter(
        ({ item }) =>
          item.clue.toLowerCase().includes(q) || item.word.toLowerCase().includes(q)
      );
  }, [crosswordClues, q]);

  const filteredSteps = useMemo(() => {
    if (!q) return gameSteps.map((step, idx) => ({ step, idx }));
    return gameSteps
      .map((step, idx) => ({ step, idx }))
      .filter(({ step }) => step.toLowerCase().includes(q));
  }, [gameSteps, q]);

  const filteredEssays = useMemo(() => {
    if (!q) return essayPrompts.map((item, idx) => ({ item, idx }));
    return essayPrompts
      .map((item, idx) => ({ item, idx }))
      .filter(
        ({ item }) =>
          item.title.toLowerCase().includes(q) ||
          item.prompt.toLowerCase().includes(q) ||
          item.rubricKeywords.some((kw) => kw.toLowerCase().includes(q))
      );
  }, [essayPrompts, q]);

  const filteredTasks = useMemo(() => {
    if (!q) return caseTasks.map((item, idx) => ({ item, idx }));
    return caseTasks
      .map((item, idx) => ({ item, idx }))
      .filter(
        ({ item }) =>
          item.title.toLowerCase().includes(q) ||
          item.scenario.toLowerCase().includes(q) ||
          item.deliverables.some((d) => d.toLowerCase().includes(q))
      );
  }, [caseTasks, q]);

  const supportsWeight =
    quizPackage.category === "Pilihan Ganda" ||
    quizPackage.category === "Teka Teki Silang" ||
    quizPackage.category === "Games";

  const activeWeightMode =
    quizPackage.category === "Pilihan Ganda"
      ? weightModeConfig.quizMode
      : quizPackage.category === "Teka Teki Silang"
      ? weightModeConfig.ttsMode
      : weightModeConfig.gamesMode;

  const activeManualTotal =
    quizPackage.category === "Pilihan Ganda"
      ? totalManualMcWeight
      : quizPackage.category === "Teka Teki Silang"
      ? totalManualTtsWeight
      : totalManualGamesWeight;

  const handleToggleWeightMode = (mode: WeightingMode) => {
    if (!onChangeWeightMode) return;
    if (quizPackage.category === "Pilihan Ganda") onChangeWeightMode({ quizMode: mode });
    else if (quizPackage.category === "Teka Teki Silang")
      onChangeWeightMode({ ttsMode: mode });
    else if (quizPackage.category === "Games") onChangeWeightMode({ gamesMode: mode });
  };

  const handleEqualize = (mode: "equal" | "normalize") => {
    if (quizPackage.category === "Pilihan Ganda" && onEqualizeMcWeights) {
      onEqualizeMcWeights(mode);
    } else if (quizPackage.category === "Teka Teki Silang" && onEqualizeTtsWeights) {
      onEqualizeTtsWeights(mode);
    } else if (quizPackage.category === "Games" && sopGame && onEqualizeGameWeights) {
      onEqualizeGameWeights(sopGame.id, mode);
    }
  };

  return (
    <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-sm space-y-4">
      {/* Top Header Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-blue-700 text-white text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1">
              <ListChecks className="w-3 h-3" />
              Tabel Daftar Isi Soal ({totalItems} Butir)
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
              {quizPackage.category} • KKM {quizPackage.passingGrade}%
            </span>
          </div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1.5">
            Daftar Soal &amp; Konten Evaluasi — {quizPackage.title}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Seluruh butir soal, kunci jawaban, bobot nilai, dan ringkasan kesalahan peserta ditampilkan langsung dalam tabel di bagian utama/atas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onJumpToBuilder && (
            <button
              type="button"
              onClick={onJumpToBuilder}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition shadow-sm"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-400" />
              <span>Tambah Soal di Form Builder</span>
            </button>
          )}
          <Link
            href={detailSoalHref}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Laporan Detail Quiz</span>
          </Link>
        </div>
      </div>

      {/* Weight Mode + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
        {supportsWeight ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-700 inline-flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5 text-blue-600" />
              Bobot Soal:
            </span>
            <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5 border border-slate-200 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => handleToggleWeightMode("auto")}
                className={`px-2.5 py-1 rounded-md transition ${
                  activeWeightMode === "auto"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Otomatis ({totalItems} Butir)
              </button>
              <button
                type="button"
                onClick={() => handleToggleWeightMode("manual")}
                className={`px-2.5 py-1 rounded-md transition ${
                  activeWeightMode === "manual"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Manual di Tabel
              </button>
            </div>
            {activeWeightMode === "manual" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-extrabold ${
                    activeManualTotal === 100
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  Total: {activeManualTotal}% / 100%
                </span>
                <button
                  type="button"
                  onClick={() => handleEqualize("equal")}
                  className="px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  Samakan Rata
                </button>
                <button
                  type="button"
                  onClick={() => handleEqualize("normalize")}
                  className="px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  Normalisasi 100%
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs font-semibold text-slate-600">
            Menampilkan seluruh butir {quizPackage.category} ({totalItems} item)
          </div>
        )}

        <div className="relative min-w-[210px] flex-1 sm:flex-initial">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari isi soal, kunci, atau kata..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Category Tables */}
      {totalItems === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 text-center text-xs text-slate-500 space-y-2">
          <div>
            Belum ada butir soal pada paket <strong>{quizPackage.title}</strong>.
          </div>
          {onJumpToBuilder && (
            <button
              type="button"
              onClick={onJumpToBuilder}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white font-bold text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Soal Pertama</span>
            </button>
          )}
        </div>
      ) : quizPackage.category === "Pilihan Ganda" ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                <th className="py-3 px-3 text-center w-12">No</th>
                <th className="py-3 px-3 min-w-[230px]">Pertanyaan &amp; Kunci Jawaban</th>
                <th className="py-3 px-3 min-w-[260px]">Pilihan Jawaban &amp; Pemilih</th>
                <th className="py-3 px-3 text-center">Benar / Salah</th>
                <th className="py-3 px-3 text-center">Bobot</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredMc.map(({ item: ques, idx: qIdx }) => {
                const stat = analytics?.mcItems.find((s) => s.questionId === ques.id);
                const correctLetter = getMcOptionLetter(ques.correctIndex);
                const isEditing = editingMcId === ques.id;
                const detailQuestionUrl = `${detailSoalHref}${
                  detailSoalHref.includes("?") ? "&" : "?"
                }questionId=${ques.id}`;
                if (isEditing) {
                  return (
                    <tr key={ques.id} className="bg-blue-50/40 align-top">
                      <td className="py-3 px-3 text-center font-mono font-bold text-blue-700">
                        {qIdx + 1}
                      </td>
                      <td colSpan={4} className="py-3 px-3 space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Edit Pertanyaan
                          </label>
                          <textarea
                            rows={2}
                            value={editMcText}
                            onChange={(e) => setEditMcText(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 p-2 bg-white text-xs"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                            <span>
                              Edit Pilihan Jawaban (A–{getMcOptionLetter(editMcOpts.length - 1)}) &amp; Kunci:
                            </span>
                            <span className="text-slate-500 font-semibold">
                              {editMcOpts.length} Opsi
                            </span>
                          </div>
                          {editMcOpts.map((optVal, oIdx) => {
                            const letter = getMcOptionLetter(oIdx);
                            return (
                              <div key={oIdx} className="flex items-center gap-1.5">
                                <span className="w-6 h-7 rounded-md bg-slate-100 border border-slate-200 text-slate-700 font-mono font-bold text-[11px] inline-flex items-center justify-center shrink-0">
                                  {letter}
                                </span>
                                <input
                                  type="text"
                                  value={optVal}
                                  placeholder={`Tulis pilihan jawaban ${letter}...`}
                                  onChange={(e) => {
                                    const copy = [...editMcOpts];
                                    copy[oIdx] = e.target.value;
                                    setEditMcOpts(copy);
                                  }}
                                  className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-xs"
                                />
                                <label className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-emerald-700 shrink-0 cursor-pointer">
                                  <input
                                    type="radio"
                                    name={`editCorrect-${ques.id}`}
                                    checked={editMcCorrectIdx === oIdx}
                                    onChange={() => setEditMcCorrectIdx(oIdx)}
                                  />
                                  Kunci
                                </label>
                                <button
                                  type="button"
                                  disabled={editMcOpts.length <= MIN_MC_OPTIONS}
                                  onClick={() => {
                                    const next = removeMcOptionAt(editMcOpts, editMcCorrectIdx, oIdx);
                                    setEditMcOpts(next.options);
                                    setEditMcCorrectIdx(next.correctIndex);
                                  }}
                                  title={
                                    editMcOpts.length <= MIN_MC_OPTIONS
                                      ? `Minimal ${MIN_MC_OPTIONS} pilihan jawaban`
                                      : `Hapus opsi ${letter}`
                                  }
                                  aria-label={`Hapus opsi ${letter}`}
                                  className="p-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                          {editMcOpts.length < MAX_MC_OPTIONS && (
                            <button
                              type="button"
                              onClick={() => setEditMcOpts((prev) => appendMcOption(prev))}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-blue-300 bg-white hover:bg-blue-50 text-blue-700 text-[11px] font-bold"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Tambah Opsi {getMcOptionLetter(editMcOpts.length)}</span>
                            </button>
                          )}
                        </div>
                        {editMcError && (
                          <div className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                            {editMcError}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex flex-col gap-1.5 items-end">
                          <button
                            type="button"
                            onClick={() => saveEditMc(ques.id)}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Simpan</span>
                          </button>
                          <button
                            type="button"
                            onClick={cancelEditMc}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Batal</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }
                return (
                  <tr key={ques.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-500">
                      {qIdx + 1}
                    </td>
                    <td className="py-3 px-3 space-y-1.5">
                      <div className="font-bold text-slate-900 leading-snug">
                        {ques.question}
                      </div>
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                        <span>Kunci: {correctLetter}.</span>
                        <span className="font-semibold">
                          {stripMcOptionPrefix(ques.options[ques.correctIndex] || "") || "-"}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="space-y-1">
                        {ques.options.map((opt, oIdx) => {
                          const optStat = stat?.optionStats[oIdx];
                          const letter = getMcOptionLetter(oIdx);
                          const isKey = oIdx === ques.correctIndex;
                          return (
                            <div
                              key={oIdx}
                              className={`flex items-center justify-between gap-2 px-2 py-1 rounded border text-[11px] ${
                                isKey
                                  ? "bg-emerald-50/80 border-emerald-200 text-emerald-900 font-semibold"
                                  : optStat && optStat.count > 0
                                  ? "bg-rose-50/60 border-rose-200 text-rose-900"
                                  : "bg-white border-slate-200 text-slate-600"
                              }`}
                            >
                              <span className="truncate max-w-[220px]">
                                <strong className="font-mono mr-1">{letter}.</strong>
                                {stripMcOptionPrefix(opt)}
                              </span>
                              <span className="font-mono font-bold shrink-0">
                                {optStat
                                  ? `${optStat.count} org (${optStat.percentage}%)`
                                  : "0 org"}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {stat && stat.totalResponses > 0 ? (
                        <div className="space-y-1">
                          <div className="text-[11px] font-bold text-emerald-700">
                            {stat.correctCount} Benar ({stat.correctRate}%)
                          </div>
                          <div
                            className={`text-[11px] font-bold ${
                              stat.wrongCount > 0 ? "text-rose-700" : "text-slate-400"
                            }`}
                          >
                            {stat.wrongCount} Salah ({stat.errorRate}%)
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Belum ada</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {weightModeConfig.quizMode === "manual" && onUpdateMcWeight ? (
                        <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg px-2 py-1 bg-white">
                          <input
                            type="number"
                            min={0}
                            max={1000}
                            value={ques.weight ?? 0}
                            onChange={(e) =>
                              onUpdateMcWeight(ques.id, Number(e.target.value))
                            }
                            className="w-14 text-right font-extrabold text-slate-900 focus:outline-none"
                          />
                          <span className="text-[10px] font-bold text-slate-400">%</span>
                        </div>
                      ) : (
                        <span className="font-mono font-bold text-slate-700">
                          {autoMcPct}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href={detailQuestionUrl}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <BarChart3 className="w-3 h-3" />
                          <span>Detail</span>
                        </Link>
                        {onUpdateMcQuestion && (
                          <button
                            type="button"
                            onClick={() => startEditMc(ques)}
                            className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700"
                            title="Edit Soal & Pilihan Jawaban"
                          >
                            <SquarePen className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onDeleteMcQuestion && (
                          <button
                            type="button"
                            onClick={() => onDeleteMcQuestion(ques.id)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                            title="Hapus Soal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : quizPackage.category === "Teka Teki Silang" ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                <th className="py-3 px-3 text-center w-14">No</th>
                <th className="py-3 px-3 text-center">Arah</th>
                <th className="py-3 px-3 min-w-[240px]">Petunjuk (Clue)</th>
                <th className="py-3 px-3">Kata Kunci</th>
                <th className="py-3 px-3 text-center">Koordinat</th>
                <th className="py-3 px-3 text-center">Benar / Salah</th>
                <th className="py-3 px-3 text-center">Bobot</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredClues.map(({ item: clue }) => {
                const stat = analytics?.crosswordItems.find((c) => c.clueId === clue.id);
                return (
                  <tr key={clue.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-700">
                      #{clue.number}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          clue.direction === "ACROSS"
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : "bg-indigo-50 text-indigo-700 border-indigo-200"
                        }`}
                      >
                        {clue.direction === "ACROSS" ? "Mendatar" : "Menurun"}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800">
                      {clue.clue}
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-mono font-black px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {clue.word} ({clue.word.length})
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-[11px] text-slate-500">
                      B{clue.row}, K{clue.col}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {stat && stat.totalResponses > 0 ? (
                        <div className="space-y-0.5 text-[11px] font-bold">
                          <div className="text-emerald-700">{stat.correctCount} Benar</div>
                          <div
                            className={
                              stat.wrongCount > 0 ? "text-rose-700" : "text-slate-400"
                            }
                          >
                            {stat.wrongCount} Salah
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Belum ada</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {weightModeConfig.ttsMode === "manual" && onUpdateTtsWeight ? (
                        <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg px-2 py-1 bg-white">
                          <input
                            type="number"
                            min={0}
                            max={1000}
                            value={clue.weight ?? 0}
                            onChange={(e) =>
                              onUpdateTtsWeight(clue.id, Number(e.target.value))
                            }
                            className="w-14 text-right font-extrabold text-slate-900 focus:outline-none"
                          />
                          <span className="text-[10px] font-bold text-slate-400">%</span>
                        </div>
                      ) : (
                        <span className="font-mono font-bold text-slate-700">
                          {autoTtsPct}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href={detailSoalHref}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <BarChart3 className="w-3 h-3" />
                          <span>Detail</span>
                        </Link>
                        {onDeleteTtsClue && (
                          <button
                            type="button"
                            onClick={() => onDeleteTtsClue(clue.id)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                            title="Hapus Clue"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : quizPackage.category === "Games" ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                <th className="py-3 px-3 text-center w-20">Urutan</th>
                <th className="py-3 px-3 min-w-[280px]">Deskripsi Langkah SOP (Kunci)</th>
                <th className="py-3 px-3 text-center">Ketepatan Peserta</th>
                <th className="py-3 px-3 text-center">Bobot</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSteps.map(({ step, idx }) => {
                const stat = analytics?.gameStepItems.find(
                  (g) => g.stepNumber === idx + 1
                );
                return (
                  <tr key={`${idx}-${step}`} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3 text-center">
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono font-bold text-[11px]">
                        Pos #{idx + 1}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-900">{step}</td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {stat && stat.totalResponses > 0 ? (
                        <div className="space-y-0.5 text-[11px] font-bold">
                          <div className="text-emerald-700">
                            {stat.correctCount} Tepat ({stat.correctRate}%)
                          </div>
                          <div
                            className={
                              stat.wrongCount > 0 ? "text-rose-700" : "text-slate-400"
                            }
                          >
                            {stat.wrongCount} Salah Urutan
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Belum ada</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {weightModeConfig.gamesMode === "manual" &&
                      sopGame &&
                      onUpdateGameStepWeight ? (
                        <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg px-2 py-1 bg-white">
                          <input
                            type="number"
                            min={0}
                            max={1000}
                            value={resolvedGameWeights[idx] ?? 0}
                            onChange={(e) =>
                              onUpdateGameStepWeight(
                                sopGame.id,
                                idx,
                                Number(e.target.value)
                              )
                            }
                            className="w-14 text-right font-extrabold text-slate-900 focus:outline-none"
                          />
                          <span className="text-[10px] font-bold text-slate-400">%</span>
                        </div>
                      ) : (
                        <span className="font-mono font-bold text-slate-700">
                          {autoGamesPct}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href={detailSoalHref}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <BarChart3 className="w-3 h-3" />
                          <span>Detail</span>
                        </Link>
                        {sopGame && onDeleteGameStep && (
                          <button
                            type="button"
                            disabled={gameSteps.length <= 2}
                            onClick={() => onDeleteGameStep(sopGame.id, idx)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 disabled:opacity-30"
                            title="Hapus Langkah (Min. 2 langkah)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : quizPackage.category === "Esay" ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                <th className="py-3 px-3 text-center w-12">No</th>
                <th className="py-3 px-3 min-w-[180px]">Judul Soal Esay</th>
                <th className="py-3 px-3 min-w-[260px]">Pertanyaan / Skenario Analisa</th>
                <th className="py-3 px-3 min-w-[180px]">Kata Kunci Rubrik</th>
                <th className="py-3 px-3 text-center">Pengumpul</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEssays.map(({ item: prompt, idx }) => {
                const stat = analytics?.subjectiveItems.find(
                  (s) => s.promptId === prompt.id || s.itemNumber === idx + 1
                );
                return (
                  <tr key={prompt.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3 font-bold text-slate-900">{prompt.title}</td>
                    <td className="py-3 px-3 text-slate-700 leading-relaxed">
                      {prompt.prompt}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {prompt.rubricKeywords.length > 0 ? (
                          prompt.rubricKeywords.map((kw) => (
                            <span
                              key={kw}
                              className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold"
                            >
                              {kw}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap font-bold text-slate-700">
                      {stat ? `${stat.totalResponses} Org` : "0 Org"}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href={detailSoalHref}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <BarChart3 className="w-3 h-3" />
                          <span>Detail</span>
                        </Link>
                        {onDeleteEssayPrompt && (
                          <button
                            type="button"
                            onClick={() => onDeleteEssayPrompt(prompt.id)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                            title="Hapus Soal Esay"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                <th className="py-3 px-3 text-center w-12">No</th>
                <th className="py-3 px-3 min-w-[180px]">Judul Tugas</th>
                <th className="py-3 px-3 min-w-[240px]">Skenario &amp; Instruksi</th>
                <th className="py-3 px-3 min-w-[200px]">Deliverables Wajib</th>
                <th className="py-3 px-3 text-center">Pengumpul</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTasks.map(({ item: task, idx }) => {
                const stat = analytics?.subjectiveItems.find(
                  (s) => s.promptId === task.id || s.itemNumber === idx + 1
                );
                return (
                  <tr key={task.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3 font-bold text-slate-900">{task.title}</td>
                    <td className="py-3 px-3 text-slate-700 leading-relaxed">
                      {task.scenario}
                    </td>
                    <td className="py-3 px-3">
                      <ul className="list-disc list-inside space-y-0.5 text-[11px] text-slate-700">
                        {task.deliverables.map((d, dIdx) => (
                          <li key={dIdx}>{d}</li>
                        ))}
                      </ul>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap font-bold text-slate-700">
                      {stat ? `${stat.totalResponses} Org` : "0 Org"}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          href={detailSoalHref}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <BarChart3 className="w-3 h-3" />
                          <span>Detail</span>
                        </Link>
                        {onDeleteCaseTask && (
                          <button
                            type="button"
                            onClick={() => onDeleteCaseTask(task.id)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                            title="Hapus Tugas"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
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
  );
};

interface SubmissionDetailModalProps {
  submission: AssessmentSubmissionRecord | null;
  modules: ModuleItem[];
  mcQuestions?: MultipleChoiceQuestion[];
  quizPackage?: ModuleQuizPackage | null;
  passingGradeOverride?: number;
  detailSoalHref?: string;
  onClose: () => void;
}

export const SubmissionDetailModal: React.FC<SubmissionDetailModalProps> = ({
  submission,
  modules,
  mcQuestions = [],
  quizPackage = null,
  passingGradeOverride,
  detailSoalHref,
  onClose,
}) => {
  const [answerFilter, setAnswerFilter] = useState<"all" | "wrong" | "correct">("all");
  const [highlightedIdx, setHighlightedIdx] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<{ url: string; title?: string } | null>(null);

  useEffect(() => {
    setAnswerFilter("all");
    setHighlightedIdx(null);
  }, [submission?.id]);

  const analysis = useMemo(
    () => analyzeSubmissionAnswers(submission?.answers),
    [submission?.answers]
  );

  const visibleEntries = useMemo(() => {
    if (answerFilter === "wrong") return analysis.wrongEntries;
    if (answerFilter === "correct") return analysis.correctEntries;
    return analysis.entries;
  }, [analysis, answerFilter]);

  const scopedMcQuestions = useMemo(() => {
    if (!submission || submission.category !== "Pilihan Ganda") return [];
    const targetPkgId = submission.quizPackageId || quizPackage?.id;
    return mcQuestions.filter((q) =>
      targetPkgId
        ? q.quizPackageId
          ? q.quizPackageId === targetPkgId
          : q.moduleId === submission.moduleId
        : q.moduleId === submission.moduleId
    );
  }, [submission, mcQuestions, quizPackage?.id]);

  if (!submission) return null;
  const mod = modules.find((m) => m.id === submission.moduleId);
  const kkm =
    passingGradeOverride ?? quizPackage?.passingGrade ?? mod?.passingGrade ?? 75;
  const passed = submission.score >= kkm;

  const handleJumpToMistake = (entryIdx: number) => {
    if (answerFilter === "correct") {
      setAnswerFilter("all");
    }
    setHighlightedIdx(entryIdx);
    setTimeout(() => {
      document
        .getElementById(`submission-answer-row-${entryIdx}`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 40);
  };

  return (
    <ModalPortal scrollInContent onClose={onClose} zIndex={60} role="dialog" aria-modal="true">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-semibold">
                {submission.category}
              </span>
              <span className="font-mono text-xs font-semibold text-blue-600">
                {mod?.moduleCode || `MOD-${submission.moduleId}`}
              </span>
              {submission.isRemedial && (
                <span className="px-2.5 py-0.5 rounded-full bg-purple-600 text-white text-[10px] font-semibold inline-flex items-center gap-1">
                  <RefreshCw className="w-2.5 h-2.5" />
                  Remedial #{submission.remedialNumber || 1}
                </span>
              )}
              {submission.entrySource === "manual_trainer" && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                  Input Manual Trainer
                </span>
              )}
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-1.5">
              Detail Pengisian: {submission.participantName}
            </h3>
            <p className="text-xs text-slate-500">
              {submission.participantUnit} • Dikirim pada {submission.submittedAt}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold"
          >
            Tutup
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200">
            <div className="text-[11px] font-medium text-slate-500">Skor Akhir Komponen</div>
            <div className="text-xl font-bold tabular-nums text-slate-900 flex items-center gap-2 mt-1">
              <span>{submission.score} / 100</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${passed ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                  }`}
              >
                {passed ? "Lulus" : "Remedial"}
              </span>
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 sm:col-span-2">
            <div className="text-[11px] font-medium text-slate-500">Ringkasan Evaluasi</div>
            <div className="text-xs font-medium text-slate-800 mt-1 leading-relaxed">
              {submission.detailSummary}
            </div>
          </div>
        </div>

        {submission.isRemedial && (
          <div className="p-3.5 rounded-xl bg-purple-50/80 border border-purple-200 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-purple-900 inline-flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 text-purple-600" />
                Mark Remedial ke-{submission.remedialNumber || 1} (Link Evaluasi yang Sama)
              </span>
              <div className="inline-flex items-center gap-2 font-mono font-extrabold">
                <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                  Nilai Sebelum: {submission.scoreBefore ?? "-"}
                </span>
                <ArrowRight className="w-3 h-3 text-purple-600" />
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                  Nilai Sesudah: {submission.scoreAfter ?? submission.score}
                </span>
              </div>
            </div>
            {submission.trainerNote && (
              <div className="text-[11px] text-purple-900 font-medium">
                Catatan Trainer: {submission.trainerNote}
              </div>
            )}
          </div>
        )}

        {/* Ringkasan Letak Kesalahan per Nomor */}
        {analysis.total > 0 && (
          <div
            className={`p-3.5 rounded-xl border text-xs space-y-2 ${analysis.wrongEntries.length > 0
              ? "bg-rose-50/80 border-rose-200 text-rose-950"
              : "bg-emerald-50/80 border-emerald-200 text-emerald-950"
              }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold flex items-center gap-1.5">
                {analysis.wrongEntries.length > 0 ? <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                <span>
                  {analysis.wrongEntries.length > 0
                    ? `Letak Kesalahan (${analysis.wrongEntries.length} dari ${analysis.total} nomor):`
                    : `Semua Jawaban Tepat (0 Kesalahan dari ${analysis.total} nomor)`}
                </span>
              </div>
              <span className="text-[11px] font-semibold">
                {analysis.correctEntries.length} Benar • {analysis.wrongEntries.length} Salah
              </span>
            </div>

            {analysis.wrongEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11px] font-semibold text-rose-800 mr-1">
                  Kesalahan ada di nomor:
                </span>
                {analysis.wrongEntries.map((w) => (
                  <button
                    key={w.index}
                    type="button"
                    onClick={() => handleJumpToMistake(w.index)}
                    className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] border transition ${highlightedIdx === w.index
                      ? "bg-rose-700 text-white border-rose-800 ring-2 ring-rose-400"
                      : "bg-white hover:bg-rose-100 text-rose-800 border-rose-200"
                      }`}
                    title={`Klik untuk melihat rincian ${w.numberLabel}`}
                  >
                    {w.numberLabel}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {analysis.total > 0 ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-blue-600" />
                Rincian Jawaban / Isian Pengisi ({analysis.total} item)
              </div>

              <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/80 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setAnswerFilter("all")}
                  className={`px-2.5 py-1 rounded-lg transition ${answerFilter === "all"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                    }`}
                >
                  Semua ({analysis.total})
                </button>
                <button
                  type="button"
                  onClick={() => setAnswerFilter("wrong")}
                  className={`px-2.5 py-1 rounded-lg transition ${answerFilter === "wrong"
                    ? "bg-rose-600 text-white shadow-sm"
                    : analysis.wrongEntries.length > 0
                      ? "text-rose-700 hover:bg-rose-50"
                      : "text-slate-500"
                    }`}
                >
                  Salah ({analysis.wrongEntries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAnswerFilter("correct")}
                  className={`px-2.5 py-1 rounded-lg transition ${answerFilter === "correct"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-emerald-700 hover:bg-emerald-50"
                    }`}
                >
                  Benar ({analysis.correctEntries.length})
                </button>
              </div>
            </div>

            {visibleEntries.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                {answerFilter === "wrong"
                  ? "Tidak ada kesalahan pada pengisian ini — seluruh nomor dijawab dengan tepat."
                  : "Belum ada item jawaban pada filter ini."}
              </div>
            ) : (
              <div className="space-y-2.5">
                {visibleEntries.map(({ index, numberLabel, item: ans }) => {
                  const matchedMcQuestion =
                    submission.category === "Pilihan Ganda"
                      ? scopedMcQuestions.find(
                          (q, qIdx) =>
                            normalizeQuizItemLabel(q.question) ===
                              normalizeQuizItemLabel(ans.label) ||
                            ans.itemNumber === qIdx + 1
                        ) || null
                      : null;

                  const matchedOptionResolution = matchedMcQuestion
                    ? matchSubmissionMcAnswer({
                        question: matchedMcQuestion,
                        questionIndex: index,
                        answers: [ans],
                      })
                    : null;

                  const parsedAttachment = extractAttachmentUrlAndNote(
                    ans.userAnswer
                  );

                  return (
                    <div
                      id={`submission-answer-row-${index}`}
                      key={index}
                      className={`p-3.5 rounded-xl border text-xs space-y-2.5 transition ${
                        ans.isCorrect
                          ? "bg-emerald-50/50 border-emerald-200"
                          : "bg-rose-50/60 border-rose-200"
                      } ${highlightedIdx === index ? "ring-2 ring-rose-500 ring-offset-1" : ""}`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span
                            className={`px-2 py-1 rounded-lg font-mono font-black text-[11px] shrink-0 border ${
                              ans.isCorrect
                                ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                : "bg-rose-600 text-white border-rose-700"
                            }`}
                          >
                            {numberLabel}
                          </span>
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="font-bold text-slate-900 leading-snug">
                              {ans.label}
                            </div>
                            <div className="text-slate-700">
                              Jawaban Pengisi:{" "}
                              {parsedAttachment.url ? (
                                <div className="mt-1 space-y-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewUrl({
                                        url: parsedAttachment.url!,
                                        title: `${submission.participantName} — ${ans.label}`,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 font-semibold text-[11px] transition text-left break-all"
                                  >
                                    <Eye className="w-3 h-3 shrink-0" />
                                    <span>
                                      Buka Lampiran Di Halaman:{" "}
                                      {parsedAttachment.url}
                                    </span>
                                  </button>
                                  {parsedAttachment.note && (
                                    <div className="p-2 rounded-lg bg-white/80 border border-slate-200 text-[11px] text-slate-700 whitespace-pre-wrap">
                                      <span className="font-bold text-slate-500">
                                        Catatan Peserta:{" "}
                                      </span>
                                      {parsedAttachment.note}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <strong
                                  className={
                                    ans.isCorrect ? "text-emerald-900" : "text-rose-800"
                                  }
                                >
                                  {matchedOptionResolution?.selectedOptionIndex !== null &&
                                  matchedOptionResolution?.selectedOptionIndex !== undefined
                                    ? `${
                                        getMcOptionLetter(
                                          matchedOptionResolution.selectedOptionIndex
                                        )
                                      }. `
                                    : ""}
                                  {ans.userAnswer || "-"}
                                </strong>
                              )}
                            </div>
                            {!ans.isCorrect && ans.correctAnswer && (
                              <div className="text-[11px] text-emerald-800">
                                Kunci Seharusnya:{" "}
                                <strong>
                                  {matchedMcQuestion
                                    ? `${
                                        getMcOptionLetter(matchedMcQuestion.correctIndex)
                                      }. `
                                    : ""}
                                  {ans.correctAnswer}
                                </strong>
                              </div>
                            )}
                          </div>
                        </div>
                        <span
                          className={`self-start shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                            ans.isCorrect
                              ? "bg-emerald-600 text-white"
                              : "bg-rose-600 text-white"
                          }`}
                        >
                          {ans.isCorrect ? "Tepat" : "Salah"}
                        </span>
                      </div>

                      {matchedMcQuestion && (
                        <div className="grid grid-cols-1 gap-1 pl-0 sm:pl-10 pt-1">
                          {matchedMcQuestion.options.map((optText, oIdx) => {
                            const letter = getMcOptionLetter(oIdx);
                            const isPicked =
                              matchedOptionResolution?.selectedOptionIndex === oIdx;
                            const isKey = matchedMcQuestion.correctIndex === oIdx;
                            return (
                              <div
                                key={oIdx}
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                                  isPicked && isKey
                                    ? "bg-emerald-100/90 border-emerald-300 text-emerald-950 font-bold"
                                    : isPicked && !isKey
                                    ? "bg-rose-100/90 border-rose-300 text-rose-950 font-bold"
                                    : isKey
                                    ? "bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold"
                                    : "bg-white/80 border-slate-200 text-slate-600"
                                }`}
                              >
                                <span className="min-w-0">
                                  <strong className="font-mono mr-1.5">{letter}.</strong>
                                  <span>{stripMcOptionPrefix(optText)}</span>
                                </span>
                                <span className="flex items-center gap-1 shrink-0">
                                  {isPicked && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                        isKey
                                          ? "bg-emerald-700 text-white"
                                          : "bg-rose-600 text-white"
                                      }`}
                                    >
                                      Dipilih Peserta
                                    </span>
                                  )}
                                  {isKey && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-emerald-700 text-white">
                                      Kunci Jawaban
                                    </span>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
            Data nilai tersimpan dari sinkronisasi modul ({submission.detailSummary}).
          </div>
        )}

        {detailSoalHref && (
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">
              Ingin melihat sebaran pilihan seluruh peserta per nomor soal?
            </span>
            <Link
              href={detailSoalHref}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition shrink-0"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Halaman Detail Soal</span>
            </Link>
          </div>
        )}
      </div>

      <InAppResourceModal
        resource={previewUrl}
        onClose={() => setPreviewUrl(null)}
      />
    </ModalPortal>
  );
};

// =============================================================================
// SHARED TRAINER SUBMISSION INBOX PANEL (ACC & PENILAIAN TUGAS MANDIRI / ESAY)
// =============================================================================
export interface TrainerSubmissionInboxPanelProps {
  submissions: AssessmentSubmissionRecord[];
  modules: ModuleItem[];
  quizPackages: ModuleQuizPackage[];
  fixedModuleId?: number;
  canGrade?: boolean;
  onFinalizeGrade: (
    submissionId: number,
    score: number,
    trainerNote: string
  ) => void;
  onInspectSubmission?: (submission: AssessmentSubmissionRecord) => void;
  onPreviewAttachment?: (resource: { url: string; title: string }) => void;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  defaultStatusFilter?: "pending" | "graded" | "all";
  defaultCategoryFilter?: "ALL" | "Tugas" | "Esay";
}

export const TrainerSubmissionInboxPanel: React.FC<
  TrainerSubmissionInboxPanelProps
> = ({
  submissions,
  modules,
  quizPackages,
  fixedModuleId,
  canGrade = true,
  onFinalizeGrade,
  onInspectSubmission,
  onPreviewAttachment,
  onClose,
  title,
  subtitle,
  defaultStatusFilter,
  defaultCategoryFilter = "ALL",
}) => {
  const scopedSubmissions = useMemo(() => {
    const base =
      fixedModuleId !== undefined
        ? submissions.filter((s) => s.moduleId === fixedModuleId)
        : submissions;
    return base.filter(
      (s) =>
        s.reviewStatus === "pending_review" ||
        s.category === "Tugas" ||
        s.category === "Esay" ||
        s.reviewStatus === "graded"
    );
  }, [submissions, fixedModuleId]);

  const pendingSubmissions = useMemo(
    () =>
      scopedSubmissions
        .filter((s) => s.reviewStatus === "pending_review")
        .sort((a, b) => b.id - a.id),
    [scopedSubmissions]
  );

  const gradedSubmissions = useMemo(
    () =>
      scopedSubmissions
        .filter((s) => s.reviewStatus !== "pending_review")
        .sort((a, b) => b.id - a.id),
    [scopedSubmissions]
  );

  const allInboxSubmissions = useMemo(
    () => [...pendingSubmissions, ...gradedSubmissions],
    [pendingSubmissions, gradedSubmissions]
  );

  const [statusFilter, setStatusFilter] = useState<"pending" | "graded" | "all">(
    () =>
      defaultStatusFilter ??
      (pendingSubmissions.length > 0
        ? "pending"
        : gradedSubmissions.length > 0
        ? "all"
        : "pending")
  );
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | "Tugas" | "Esay">(
    defaultCategoryFilter
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [draftScores, setDraftScores] = useState<Record<number, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<number, string>>({});
  const [internalPreview, setInternalPreview] = useState<{
    url: string;
    title?: string;
  } | null>(null);

  const openAttachmentPreview = (url: string, previewTitle: string) => {
    if (onPreviewAttachment) {
      onPreviewAttachment({ url, title: previewTitle });
    } else {
      setInternalPreview({ url, title: previewTitle });
    }
  };

  const tugasCount = useMemo(
    () => allInboxSubmissions.filter((s) => s.category === "Tugas").length,
    [allInboxSubmissions]
  );
  const esayCount = useMemo(
    () => allInboxSubmissions.filter((s) => s.category === "Esay").length,
    [allInboxSubmissions]
  );

  const visibleSubmissions = useMemo(() => {
    const statusList =
      statusFilter === "pending"
        ? pendingSubmissions
        : statusFilter === "graded"
        ? gradedSubmissions
        : allInboxSubmissions;

    const q = searchQuery.trim().toLowerCase();

    return statusList.filter((sub) => {
      const matchCategory =
        categoryFilter === "ALL" || sub.category === categoryFilter;
      if (!matchCategory) return false;
      if (!q) return true;

      const pkg = quizPackages.find((p) => p.id === sub.quizPackageId);
      const answerBlob = (sub.answers || [])
        .map((a) => `${a.label || ""} ${a.userAnswer || ""}`)
        .join(" ");

      return (
        sub.participantName.toLowerCase().includes(q) ||
        sub.participantUnit.toLowerCase().includes(q) ||
        (pkg?.title || "").toLowerCase().includes(q) ||
        (sub.detailSummary || "").toLowerCase().includes(q) ||
        answerBlob.toLowerCase().includes(q)
      );
    });
  }, [
    statusFilter,
    categoryFilter,
    searchQuery,
    pendingSubmissions,
    gradedSubmissions,
    allInboxSubmissions,
    quizPackages,
  ]);

  const getInitialScore = (sub: AssessmentSubmissionRecord): number => {
    const isPending = sub.reviewStatus === "pending_review";
    if (isPending) {
      return sub.suggestedScore ?? (sub.score > 0 ? sub.score : 80);
    }
    return sub.score ?? sub.suggestedScore ?? 80;
  };

  const handleSubmitAccAndGrade = (sub: AssessmentSubmissionRecord) => {
    if (!canGrade) return;
    const rawScoreStr = draftScores[sub.id];
    const parsedScore =
      rawScoreStr !== undefined
        ? rawScoreStr.trim() === ""
          ? getInitialScore(sub)
          : Number(rawScoreStr)
        : getInitialScore(sub);

    const safeScore = Number.isFinite(parsedScore)
      ? Math.min(100, Math.max(0, Math.round(parsedScore)))
      : getInitialScore(sub);

    const rawNote =
      draftNotes[sub.id] !== undefined
        ? draftNotes[sub.id]
        : sub.trainerNote || "";
    const finalNote =
      rawNote.trim() ||
      (sub.category === "Tugas"
        ? "Tugas mandiri disetujui (ACC) & dinilai oleh Trainer"
        : "Jawaban disetujui (ACC) & dinilai oleh Trainer");

    onFinalizeGrade(sub.id, safeScore, finalNote);
  };

  return (
    <div className="bg-white rounded-2xl p-4 sm:p-6 border border-amber-200/90 shadow-sm space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-amber-100 border border-amber-200 text-amber-700 inline-flex items-center justify-center shrink-0">
                <Inbox className="w-4 h-4" />
              </span>
              <span>
                {title || "Inbox ACC & Penilaian Tugas Mandiri Peserta"}
              </span>
            </h3>
            {pendingSubmissions.length > 0 ? (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-amber-500 text-slate-950">
                {pendingSubmissions.length} Menunggu ACC
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                Semua Sudah Di-ACC
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {subtitle ||
              "Periksa tautan / dokumen tugas mandiri maupun esai peserta, lalu lakukan ACC dan berikan nilai akhir (0–100) serta catatan feedback."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setStatusFilter("pending")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              statusFilter === "pending"
                ? "bg-amber-500 text-slate-950 font-black shadow-sm"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Menunggu ACC ({pendingSubmissions.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("graded")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              statusFilter === "graded"
                ? "bg-emerald-700 text-white shadow-sm"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Sudah Di-ACC ({gradedSubmissions.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              statusFilter === "all"
                ? "bg-slate-900 text-white shadow-sm"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Semua ({allInboxSubmissions.length})
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 transition ml-1"
              title="Tutup panel inbox"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Kategori & Pencarian */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter("ALL")}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              categoryFilter === "ALL"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Semua Jenis ({allInboxSubmissions.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter("Tugas")}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              categoryFilter === "Tugas"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Tugas Mandiri ({tugasCount})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter("Esay")}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              categoryFilter === "Esay"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Esay ({esayCount})
          </button>
        </div>

        <div className="relative sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari peserta, unit, atau judul tugas..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:border-blue-400 outline-none"
          />
        </div>
      </div>

      {visibleSubmissions.length === 0 ? (
        <div className="p-8 sm:p-10 rounded-2xl border-2 border-dashed border-slate-200 text-center space-y-2 text-xs text-slate-500">
          <CheckCheck className="w-8 h-8 text-emerald-500 mx-auto" />
          <div className="text-sm font-bold text-slate-800">
            {statusFilter === "pending"
              ? "Tidak Ada Kiriman Tugas Mandiri / Esai yang Menunggu ACC"
              : "Belum Ada Data Kiriman pada Filter Ini"}
          </div>
          <p className="max-w-lg mx-auto">
            Saat peserta mengumpulkan tugas mandiri (upload file atau tautan)
            maupun jawaban esai pada modul ini, kiriman akan otomatis masuk ke
            inbox ini untuk Anda ACC dan beri nilai.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleSubmissions.map((sub) => {
            const mod = modules.find((m) => m.id === sub.moduleId);
            const pkg = quizPackages.find((p) => p.id === sub.quizPackageId);
            const passingGrade = pkg?.passingGrade ?? 70;
            const isPending = sub.reviewStatus === "pending_review";
            const currentInputScore =
              draftScores[sub.id] !== undefined
                ? draftScores[sub.id]
                : String(getInitialScore(sub));
            const draftNote =
              draftNotes[sub.id] !== undefined
                ? draftNotes[sub.id]
                : sub.trainerNote || "";
            const isPassing = !isPending && sub.score >= passingGrade;
            const answerItems =
              sub.answers && sub.answers.length > 0 ? sub.answers : [];

            return (
              <div
                key={sub.id}
                className={`rounded-2xl border p-4 sm:p-5 space-y-4 transition ${
                  isPending
                    ? "bg-amber-50/40 border-amber-200"
                    : "bg-slate-50/70 border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                          isPending
                            ? "bg-amber-100 text-amber-900 border-amber-200"
                            : "bg-emerald-100 text-emerald-800 border-emerald-200"
                        }`}
                      >
                        {isPending ? (
                          <Hourglass className="w-2.5 h-2.5" />
                        ) : (
                          <CheckCheck className="w-2.5 h-2.5" />
                        )}
                        {isPending ? "Menunggu ACC & Nilai" : "Sudah Di-ACC"}
                      </span>

                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          sub.category === "Tugas"
                            ? "bg-indigo-100 text-indigo-800"
                            : "bg-purple-100 text-purple-800"
                        }`}
                      >
                        {sub.category === "Tugas" ? "Tugas Mandiri" : sub.category}
                      </span>

                      {pkg && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-200">
                          {pkg.title} (KKM {passingGrade})
                        </span>
                      )}

                      <span className="font-mono text-[10px] font-bold text-slate-500">
                        {mod?.moduleCode || `MOD-${sub.moduleId}`} •{" "}
                        {sub.submittedAt}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <h4 className="text-sm font-black text-slate-900">
                        {sub.participantName}
                      </h4>
                      <span className="text-xs text-slate-500">
                        ({sub.participantUnit})
                      </span>
                      {sub.isRemedial && (
                        <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[10px] font-bold">
                          Remedial #{sub.remedialNumber || 1}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {onInspectSubmission && (
                      <button
                        type="button"
                        onClick={() => onInspectSubmission(sub)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 transition"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-500" />
                        <span>Rincian</span>
                      </button>
                    )}

                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase text-slate-500">
                        {isPending
                          ? "Saran Skor"
                          : isPassing
                          ? "Nilai Final • Lulus"
                          : "Nilai Final • < KKM"}
                      </div>
                      <div
                        className={`text-2xl font-black font-mono ${
                          isPending
                            ? "text-amber-700"
                            : isPassing
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {isPending
                          ? sub.suggestedScore ?? (sub.score > 0 ? sub.score : 80)
                          : sub.score}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Jawaban / Lampiran Tugas Mandiri */}
                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {sub.category === "Tugas"
                        ? "Lampiran / Hasil Tugas Mandiri Peserta"
                        : "Jawaban Peserta"}
                    </span>
                    {!isPending && sub.gradedByName && (
                      <span className="text-[10px] font-semibold text-emerald-700">
                        Di-ACC oleh {sub.gradedByName}
                        {sub.gradedAt ? ` • ${sub.gradedAt}` : ""}
                      </span>
                    )}
                  </div>

                  {answerItems.length > 0 ? (
                    <div className="space-y-2.5">
                      {answerItems.map((ans, idx) => {
                        const parsed = extractAttachmentUrlAndNote(
                          ans.userAnswer
                        );
                        return (
                          <div
                            key={`${sub.id}-ans-${idx}`}
                            className={
                              answerItems.length > 1
                                ? "p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5"
                                : "space-y-1.5"
                            }
                          >
                            {ans.label && (
                              <div className="font-bold text-slate-800">
                                {answerItems.length > 1
                                  ? `${ans.itemNumber || idx + 1}. `
                                  : ""}
                                {ans.label}
                              </div>
                            )}

                            {parsed.url ? (
                              <div className="space-y-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAttachmentPreview(
                                      parsed.url!,
                                      `Lampiran ${sub.category} — ${sub.participantName}`
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 font-semibold text-xs transition text-left break-all"
                                >
                                  <Eye className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    Buka Lampiran Di Halaman: {parsed.url}
                                  </span>
                                </button>
                                {parsed.note && (
                                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2">
                                    <span className="font-bold text-slate-500">
                                      Catatan Peserta:{" "}
                                    </span>
                                    {parsed.note}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                                {parsed.note || sub.detailSummary || "-"}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {sub.detailSummary || "-"}
                    </p>
                  )}
                </div>

                {/* Form ACC & Nilai Trainer */}
                {canGrade ? (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-1">
                    <div className="md:col-span-3 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <label className="block text-[10px] font-bold uppercase text-slate-600">
                          Nilai Final (0–100)
                        </label>
                        <div className="flex items-center gap-1">
                          {[passingGrade, 85, 95].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setDraftScores((prev) => ({
                                  ...prev,
                                  [sub.id]: String(preset),
                                }))
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-200/80 hover:bg-slate-300 text-[9px] font-mono font-bold text-slate-700"
                              title={`Isi cepat nilai ${preset}`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={currentInputScore}
                        onChange={(e) =>
                          setDraftScores((prev) => ({
                            ...prev,
                            [sub.id]: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono font-black bg-white focus:border-emerald-500 outline-none"
                      />
                    </div>

                    <div className="md:col-span-6">
                      <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                        Catatan / Feedback Trainer
                      </label>
                      <input
                        type="text"
                        value={draftNote}
                        placeholder="Catatan ACC / masukan untuk peserta..."
                        onChange={(e) =>
                          setDraftNotes((prev) => ({
                            ...prev,
                            [sub.id]: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:border-emerald-500 outline-none"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <button
                        type="button"
                        onClick={() => handleSubmitAccAndGrade(sub)}
                        className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {isPending ? "ACC & Simpan Nilai" : "Update ACC & Nilai"}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>
                      Mode baca saja — hanya Trainer atau Admin yang berwenang
                      melakukan ACC dan memberikan nilai.
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!onPreviewAttachment && (
        <InAppResourceModal
          resource={internalPreview}
          onClose={() => setInternalPreview(null)}
        />
      )}
    </div>
  );
};



