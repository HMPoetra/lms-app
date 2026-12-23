"use client";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Layers,
  Link2,
  Plus,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ActionLoading } from "@/components/loading";
import { useRouter } from "next/navigation";
import {
  useLMS,
  QuizCategory,
  QUIZ_CATEGORIES,
  DEFAULT_MODULE_WEIGHT_CONFIG,
} from "@/context/LMSContext";
import { QUIZ_CATEGORY_META } from "@/components/QuizCardHelpers";
import {
  MAX_MC_OPTIONS,
  MIN_MC_OPTIONS,
  appendMcOption,
  createDefaultMcOptions,
  getMcOptionLetter,
  removeMcOptionAt,
} from "@/lib/lms-engine";
import { QuizAttemptLimitField } from "@/components/QuizAttemptLimitField";
import { OptionalDurationField } from "@/components/OptionalDurationField";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { useFeedback } from "@/context/FeedbackContext";

type SubmitTarget = "detail" | "list";

export default function CreateQuizPage() {
  const router = useRouter();
  const { notify } = useFeedback();
  const {
    modules,
    moduleWeightModes,
    createQuizPackage,
    addMcQuestion,
    addEssayPrompt,
    addCaseTask,
    addCrosswordClue,
    cloneCrosswordCluesToModule,
    createSopGameChallenge,
    cloneSopGameToModule,
  } = useLMS();

  const defaultModId = modules[0]?.id ?? 0;

  const [selectedModuleId, setSelectedModuleId] = useState<number>(defaultModId);
  const [creatorCategory, setCreatorCategory] = useState<QuizCategory>("Pilihan Ganda");
  const [creatorQuizTitle, setCreatorQuizTitle] = useState("");
  const [creatorQuizDesc, setCreatorQuizDesc] = useState("");
  const [creatorMinutes, setCreatorMinutes] = useState<number>(25);
  const [creatorPassingGrade, setCreatorPassingGrade] = useState<number>(75);
  const [creatorAttemptLimit, setCreatorAttemptLimit] = useState<number>(0);
  const [creatorInstructions, setCreatorInstructions] = useState<string>("");
  const [creatorLinkedModuleIds, setCreatorLinkedModuleIds] = useState<number[]>(() =>
    defaultModId > 0 ? [defaultModId] : []
  );
  const [creatorStarterMode, setCreatorStarterMode] = useState<
    "custom" | "template" | "empty"
  >("custom");

  // Starter item states per category
  const [creatorQText, setCreatorQText] = useState("");
  const [creatorOpts, setCreatorOpts] = useState<string[]>(() => createDefaultMcOptions());
  const [creatorCorrectIdx, setCreatorCorrectIdx] = useState<number>(0);

  const [creatorTtsWord, setCreatorTtsWord] = useState("");
  const [creatorTtsDir, setCreatorTtsDir] = useState<"ACROSS" | "DOWN">("ACROSS");
  const [creatorTtsRow, setCreatorTtsRow] = useState<number>(0);
  const [creatorTtsCol, setCreatorTtsCol] = useState<number>(0);
  const [creatorTtsClue, setCreatorTtsClue] = useState("");

  const [creatorGameTitle, setCreatorGameTitle] = useState("");
  const [creatorGameDesc, setCreatorGameDesc] = useState(
    "Susun tahapan prosedur operasional standar (SOP) secara berurutan."
  );
  const [creatorGameStep1, setCreatorGameStep1] = useState("");
  const [creatorGameStep2, setCreatorGameStep2] = useState("");

  const [creatorEssayTitle, setCreatorEssayTitle] = useState("");
  const [creatorEssayPrompt, setCreatorEssayPrompt] = useState("");
  const [creatorEssayKeywords, setCreatorEssayKeywords] = useState(
    "SOP, K3, OPM, Verifikasi"
  );

  const [creatorTaskTitle, setCreatorTaskTitle] = useState("");
  const [creatorTaskScenario, setCreatorTaskScenario] = useState("");
  const [creatorTaskDeliverables, setCreatorTaskDeliverables] = useState(
    "Foto hasil praktik lapangan\nDokumen checklist verifikasi"
  );

  const [submittingTarget, setSubmittingTarget] = useState<SubmitTarget | null>(null);

  // Sync initial ?moduleId=...&category=... query params cleanly without Suspense requirement
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const modParam = Number(params.get("moduleId"));
    const catParam = params.get("category") as QuizCategory | null;

    if (modParam > 0 && modules.some((m) => m.id === modParam)) {
      const targetMod = modules.find((m) => m.id === modParam);
      setSelectedModuleId(modParam);
      setCreatorLinkedModuleIds([modParam]);
      if (targetMod?.passingGrade) {
        setCreatorPassingGrade(targetMod.passingGrade);
      }
    } else if (params.get("moduleId") === "0") {
      setSelectedModuleId(0);
      setCreatorLinkedModuleIds([]);
    }

    if (catParam && QUIZ_CATEGORIES.includes(catParam)) {
      setCreatorCategory(catParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const primarySelectedModule = useMemo(
    () =>
      creatorLinkedModuleIds.length > 0
        ? modules.find((m) => m.id === selectedModuleId && creatorLinkedModuleIds.includes(m.id)) ||
          modules.find((m) => m.id === creatorLinkedModuleIds[0])
        : undefined,
    [modules, selectedModuleId, creatorLinkedModuleIds]
  );

  const activeWeightConfig = useMemo(
    () => moduleWeightModes[selectedModuleId] || DEFAULT_MODULE_WEIGHT_CONFIG,
    [moduleWeightModes, selectedModuleId]
  );
  const quizMode = activeWeightConfig.quizMode;
  const ttsMode = activeWeightConfig.ttsMode;

  const activeMeta = QUIZ_CATEGORY_META[creatorCategory];

  const toggleLinkedModule = (modId: number) => {
    setCreatorLinkedModuleIds((prev) => {
      const next = prev.includes(modId)
        ? prev.filter((id) => id !== modId)
        : [...prev, modId];
      setSelectedModuleId(next[0] ?? 0);
      return next;
    });
  };

  const setStandaloneMode = () => {
    setCreatorLinkedModuleIds([]);
    setSelectedModuleId(0);
  };

  const executeCreateQuiz = (target: SubmitTarget) => {
    if (submittingTarget) return;
    setSubmittingTarget(target);

    const targetLinkedIds = creatorLinkedModuleIds.filter(
      (id) => id > 0 && modules.some((m) => m.id === id)
    );
    const primaryModId =
      targetLinkedIds.length > 0
        ? targetLinkedIds.includes(selectedModuleId)
          ? selectedModuleId
          : targetLinkedIds[0]
        : 0;
    const resolvedTitle =
      creatorQuizTitle.trim() ||
      `${activeMeta.title} — ${primarySelectedModule?.moduleCode || "Mandiri"}`;

    const createdPkg = createQuizPackage({
      title: resolvedTitle,
      category: creatorCategory,
      linkedModuleIds: targetLinkedIds,
      estimatedMinutes: Number(creatorMinutes) === 0 ? 0 : Math.max(1, Number(creatorMinutes) || 25),
      passingGrade: Math.min(100, Math.max(1, Number(creatorPassingGrade) || 75)),
      attemptLimit: creatorAttemptLimit > 0 ? creatorAttemptLimit : undefined,
      instructions: creatorInstructions.trim() || undefined,
      description: creatorQuizDesc.trim() || activeMeta.subtitle,
    });

    if (creatorStarterMode === "template") {
      if (creatorCategory === "Teka Teki Silang") {
        cloneCrosswordCluesToModule(primaryModId, 1, createdPkg.id, {
          skipCategorySync: true,
        });
      } else if (creatorCategory === "Games") {
        cloneSopGameToModule(primaryModId, 1, createdPkg.id, {
          skipCategorySync: true,
        });
      }
    } else if (creatorStarterMode === "custom") {
      if (creatorCategory === "Pilihan Ganda" && creatorQText.trim()) {
        addMcQuestion(
          {
            moduleId: primaryModId,
            quizPackageId: createdPkg.id,
            question: creatorQText.trim(),
            options: creatorOpts.map((o) => o.trim()),
            correctIndex: Math.min(creatorCorrectIdx, Math.max(0, creatorOpts.length - 1)),
            weight: quizMode === "manual" ? 100 : undefined,
          },
          { skipCategorySync: true }
        );
      } else if (
        creatorCategory === "Teka Teki Silang" &&
        creatorTtsWord.trim() &&
        creatorTtsClue.trim()
      ) {
        addCrosswordClue(
          {
            moduleId: primaryModId,
            quizPackageId: createdPkg.id,
            number: 1,
            direction: creatorTtsDir,
            word: creatorTtsWord.trim().toUpperCase(),
            clue: creatorTtsClue.trim(),
            row: creatorTtsRow,
            col: creatorTtsCol,
            weight: ttsMode === "manual" ? 100 : undefined,
          },
          { skipCategorySync: true }
        );
      } else if (
        creatorCategory === "Games" &&
        creatorGameTitle.trim() &&
        creatorGameStep1.trim() &&
        creatorGameStep2.trim()
      ) {
        createSopGameChallenge(
          {
            moduleId: primaryModId,
            quizPackageId: createdPkg.id,
            title: creatorGameTitle.trim(),
            description: creatorGameDesc.trim() || "Susun urutan SOP secara berurutan.",
            orderedSteps: [creatorGameStep1.trim(), creatorGameStep2.trim()],
          },
          { skipCategorySync: true }
        );
      } else if (
        creatorCategory === "Esay" &&
        creatorEssayTitle.trim() &&
        creatorEssayPrompt.trim()
      ) {
        const keywords = creatorEssayKeywords
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean);
        addEssayPrompt(
          {
            moduleId: primaryModId,
            quizPackageId: createdPkg.id,
            title: creatorEssayTitle.trim(),
            prompt: creatorEssayPrompt.trim(),
            rubricKeywords: keywords.length > 0 ? keywords : ["SOP", "Verifikasi"],
          },
          { skipCategorySync: true }
        );
      } else if (
        creatorCategory === "Tugas" &&
        creatorTaskTitle.trim() &&
        creatorTaskScenario.trim()
      ) {
        const deliv = creatorTaskDeliverables
          .split("\n")
          .map((d) => d.trim())
          .filter(Boolean);
        addCaseTask(
          {
            moduleId: primaryModId,
            quizPackageId: createdPkg.id,
            title: creatorTaskTitle.trim(),
            scenario: creatorTaskScenario.trim(),
            deliverables: deliv.length > 0 ? deliv : ["Dokumen hasil praktik lapangan"],
          },
          { skipCategorySync: true }
        );
      }
    }

    const nextUrl =
      target === "detail"
        ? primaryModId > 0
          ? `/quiz/${encodeURIComponent(createdPkg.id)}?moduleId=${primaryModId}`
          : `/quiz/${encodeURIComponent(createdPkg.id)}`
        : primaryModId > 0
          ? `/quiz?moduleId=${primaryModId}&quizId=${encodeURIComponent(createdPkg.id)}`
          : `/quiz?moduleId=0&quizId=${encodeURIComponent(createdPkg.id)}`;

    notify({
      type: "success",
      title: "Paket Evaluasi Dibuat",
      message: `Paket ${createdPkg.category} "${createdPkg.title}" berhasil dibuat.`,
      category: "Evaluasi",
    });

    dispatchNavigationStart(nextUrl);
    router.push(nextUrl);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeCreateQuiz("detail");
  };

  const handleSaveAndBackToList = () => {
    const form = document.getElementById("create-quiz-form") as HTMLFormElement | null;
    if (form && !form.reportValidity()) return;
    executeCreateQuiz("list");
  };

  return (
    <div className="space-y-6">
      {/* TOP PAGE CONTAINER + HEADER */}
      <div
        className={`bg-white rounded-2xl border ${activeMeta.cardBorder} border-t-4 ${activeMeta.topAccent} shadow-sm overflow-hidden`}
      >
        {/* Top Action Navigation Strip */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <Link
            href={selectedModuleId > 0 ? `/quiz?moduleId=${selectedModuleId}` : "/quiz"}
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 hover:text-blue-700 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Daftar Quiz</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500">
              Kategori Aktif:
            </span>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 ${activeMeta.badgeBg}`}
            >
              <activeMeta.icon className="w-3 h-3" />
              <span>{activeMeta.shortBadge}</span>
            </span>
          </div>
        </div>

        {/* Workspace Banner */}
        <div
          className={`px-4 sm:px-6 py-5 ${activeMeta.headerBg} border-b border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4`}
        >
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-blue-700 bg-white px-2.5 py-0.5 rounded-full border border-blue-200/80">
                Trainer Assessment Builder
              </span>
              {primarySelectedModule ? (
                <span className="font-mono text-[11px] font-semibold text-slate-700 bg-white px-2.5 py-0.5 rounded-full border border-slate-200">
                  Modul: {primarySelectedModule.moduleCode}
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  Mode: Mandiri (Tanpa Modul)
                </span>
              )}
            </div>
            <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
              <activeMeta.icon className={`w-5 h-5 shrink-0 ${activeMeta.iconText}`} />
              <span>Buat {activeMeta.title} Baru &amp; Tentukan Modul Terkait</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
              {activeMeta.subtitle}. Anda dapat mengganti kategori evaluasi, menghubungkan ke
              satu atau beberapa modul pelatihan, serta langsung menambahkan item soal/challenge awal.
            </p>
          </div>
        </div>
      </div>

      {/* MAIN FORM BODY */}
      <form
        id="create-quiz-form"
        onSubmit={handleFormSubmit}
        className="space-y-6 text-xs"
      >
        {/* STEP 1: PILIH JENIS / KATEGORI QUIZ */}
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="font-bold text-slate-800 text-xs flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600" />
              <span>1. Pilih Jenis / Kategori Evaluasi</span>
            </label>
            <span className="text-[11px] text-slate-500">
              Terpilih: <strong className="text-slate-900">{creatorCategory}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {QUIZ_CATEGORIES.map((cat) => {
              const meta = QUIZ_CATEGORY_META[cat];
              const selected = creatorCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCreatorCategory(cat);
                    setCreatorStarterMode("custom");
                  }}
                  className={`p-3.5 rounded-xl border text-left transition flex items-start gap-2.5 ${selected
                    ? `border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20 shadow-sm`
                    : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                >
                  <meta.icon className={`w-4 h-4 mt-0.5 shrink-0 ${meta.iconText}`} />
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                      <span>{meta.shortBadge}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 leading-snug mt-0.5 line-clamp-2">
                      {meta.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* STEP 2 & STEP 3 GRID */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* STEP 2: DETAIL PAKET QUIZ */}
          <div className="lg:col-span-6 bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-sm space-y-4">
            <div className="font-bold text-slate-800 text-xs flex items-center gap-2 pb-3 border-b border-slate-100">
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>2. Detail Paket {activeMeta.shortBadge}</span>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                Nama / Judul Quiz <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={creatorQuizTitle}
                onChange={(e) => setCreatorQuizTitle(e.target.value)}
                placeholder={`Contoh: ${activeMeta.title} — ${primarySelectedModule?.moduleCode || "FTTH"
                  } Batch 2`}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
              <OptionalDurationField
                label="Estimasi Durasi (Menit)"
                labelClassName="block font-semibold text-slate-700"
                value={creatorMinutes}
                onChange={(v) => setCreatorMinutes(Number(v))}
                defaultEnabledValue={25}
                minWhenEnabled={1}
                max={180}
                accentColor="blue"
                inputClassName="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  Passing Grade / KKM (%)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={creatorPassingGrade}
                  onChange={(e) => setCreatorPassingGrade(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <QuizAttemptLimitField
                  value={creatorAttemptLimit}
                  onChange={setCreatorAttemptLimit}
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                Instruksi Pengerjaan Trainee (Opsional)
              </label>
              <input
                type="text"
                value={creatorInstructions}
                onChange={(e) => setCreatorInstructions(e.target.value)}
                placeholder="Contoh: Kerjakan mandiri tanpa membuka tab lain. Nilai KKM minimal 75."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                Deskripsi Singkat (Opsional)
              </label>
              <textarea
                rows={3}
                value={creatorQuizDesc}
                onChange={(e) => setCreatorQuizDesc(e.target.value)}
                placeholder="Keterangan singkat materi yang diujikan, aturan pengerjaan, atau instruksi peserta..."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* STEP 3: CHECKLIST MULTI-SELECT MODUL TERKAIT (OPSIONAL) */}
          <div className="lg:col-span-6 bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <label className="font-bold text-slate-800 text-xs flex items-center gap-2">
                <Link2 className="w-3.5 h-3.5 text-blue-600" />
                <span>3. Tentukan Modul Terkait (Opsional)</span>
              </label>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                  creatorLinkedModuleIds.length === 0
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-blue-50 text-blue-700 border-blue-200"
                }`}
              >
                {creatorLinkedModuleIds.length === 0
                  ? "Mandiri (Tanpa Modul)"
                  : `${creatorLinkedModuleIds.length} Modul Dipilih`}
              </span>
            </div>

            <p className="text-[11px] text-slate-500">
              Anda dapat membuat quiz dan menambah soal secara <strong>mandiri tanpa modul</strong>{" "}
              terlebih dahulu, lalu membagikannya via kode unik/QR atau mengaitkannya ke satu atau
              lebih modul kapan saja.
            </p>

            <button
              type="button"
              onClick={setStandaloneMode}
              className={`w-full flex items-start gap-2.5 p-3 rounded-xl border text-left transition ${
                creatorLinkedModuleIds.length === 0
                  ? "bg-emerald-50/80 border-emerald-500 ring-1 ring-emerald-500/20"
                  : "bg-slate-50/70 border-slate-200 hover:bg-white"
              }`}
            >
              <input
                type="radio"
                readOnly
                checked={creatorLinkedModuleIds.length === 0}
                className="mt-0.5 text-emerald-600 focus:ring-emerald-500 pointer-events-none"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-emerald-800">
                  Quiz Mandiri (Tanpa Modul)
                </div>
                <div className="text-[10px] text-slate-600 leading-snug">
                  Buat soal langsung tanpa terikat modul. Tetap mendukung link publik, QR barcode,
                  Live Score, dan dapat dikaitkan ke modul nanti.
                </div>
              </div>
            </button>

            {modules.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-[11px] text-slate-600">
                Belum ada modul pembelajaran di database. Paket ini otomatis disimpan sebagai{" "}
                <strong>Quiz Mandiri (Tanpa Modul)</strong>.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1">
                {modules.map((mod) => {
                  const checked = creatorLinkedModuleIds.includes(mod.id);
                  return (
                    <label
                      key={mod.id}
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${checked
                        ? "bg-blue-50/70 border-blue-500 ring-1 ring-blue-500/20"
                        : "bg-slate-50/70 border-slate-200 hover:bg-white"
                        }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLinkedModule(mod.id)}
                        className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <div className="min-w-0">
                        <div className="font-mono text-[10px] font-semibold text-blue-600">
                          {mod.moduleCode}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-800 leading-snug line-clamp-2">
                          {mod.moduleTitle}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* STEP 4: KONTEN AWAL QUIZ */}
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100">
            <label className="font-bold text-slate-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>4. Konten Awal {creatorCategory}</span>
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCreatorStarterMode("custom")}
                className={`px-3 py-1.5 rounded-xl font-semibold border transition ${creatorStarterMode === "custom"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
              >
                Isi Item Pertama Sekarang
              </button>
              {(creatorCategory === "Teka Teki Silang" || creatorCategory === "Games") && (
                <button
                  type="button"
                  onClick={() => setCreatorStarterMode("template")}
                  className={`px-3 py-1.5 rounded-xl font-semibold border transition ${creatorStarterMode === "template"
                    ? "bg-amber-600 text-white border-amber-600"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                >
                  Salin Template MOD-FTTH-101
                </button>
              )}
              <button
                type="button"
                onClick={() => setCreatorStarterMode("empty")}
                className={`px-3 py-1.5 rounded-xl font-semibold border transition ${creatorStarterMode === "empty"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
              >
                Buat Kosong (Isi Soal di Halaman Detail)
              </button>
            </div>
          </div>

          {creatorStarterMode === "custom" && (
            <div className="p-4 sm:p-5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-4">
              {creatorCategory === "Pilihan Ganda" && (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Pertanyaan Pertama <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={3}
                      value={creatorQText}
                      onChange={(e) => setCreatorQText(e.target.value)}
                      placeholder="Tulis pertanyaan pilihan ganda..."
                      className="w-full rounded-xl border border-slate-200 p-3 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-slate-700">
                        Pilihan Jawaban (A–{getMcOptionLetter(creatorOpts.length - 1)}) &amp; Kunci Jawaban:
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {creatorOpts.length} Opsi (min. {MIN_MC_OPTIONS})
                      </span>
                    </div>
                    {creatorOpts.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="w-7 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono font-bold text-xs inline-flex items-center justify-center shrink-0">
                          {getMcOptionLetter(idx)}
                        </span>
                        <input
                          type="text"
                          value={opt}
                          placeholder={`Tulis pilihan jawaban ${getMcOptionLetter(idx)}...`}
                          onChange={(e) => {
                            const copy = [...creatorOpts];
                            copy[idx] = e.target.value;
                            setCreatorOpts(copy);
                          }}
                          className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                          required
                        />
                        <label className="flex items-center gap-1.5 font-semibold text-emerald-700 shrink-0 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
                          <input
                            type="radio"
                            name="creatorCorrect"
                            checked={creatorCorrectIdx === idx}
                            onChange={() => setCreatorCorrectIdx(idx)}
                          />
                          <span>Kunci</span>
                        </label>
                        <button
                          type="button"
                          disabled={creatorOpts.length <= MIN_MC_OPTIONS}
                          onClick={() => {
                            const next = removeMcOptionAt(creatorOpts, creatorCorrectIdx, idx);
                            setCreatorOpts(next.options);
                            setCreatorCorrectIdx(next.correctIndex);
                          }}
                          title={
                            creatorOpts.length <= MIN_MC_OPTIONS
                              ? `Minimal ${MIN_MC_OPTIONS} pilihan jawaban`
                              : `Hapus opsi ${getMcOptionLetter(idx)}`
                          }
                          aria-label={`Hapus opsi ${getMcOptionLetter(idx)}`}
                          className="p-2 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 disabled:opacity-35 disabled:cursor-not-allowed transition shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    {creatorOpts.length < MAX_MC_OPTIONS && (
                      <button
                        type="button"
                        onClick={() => setCreatorOpts((prev) => appendMcOption(prev))}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-blue-300 bg-blue-50/60 hover:bg-blue-50 text-blue-700 text-xs font-semibold transition"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah Opsi {getMcOptionLetter(creatorOpts.length)}</span>
                      </button>
                    )}
                  </div>
                </>
              )}

              {creatorCategory === "Teka Teki Silang" && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="lg:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1.5">
                        Kata Kunci <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        value={creatorTtsWord}
                        onChange={(e) => setCreatorTtsWord(e.target.value)}
                        placeholder="Contoh: GPON"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white uppercase font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        required
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">
                        Arah
                      </label>
                      <select
                        value={creatorTtsDir}
                        onChange={(e) =>
                          setCreatorTtsDir(e.target.value as "ACROSS" | "DOWN")
                        }
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="ACROSS">Mendatar (ACROSS)</option>
                        <option value="DOWN">Menurun (DOWN)</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1.5">
                          Row (0–8)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={8}
                          value={creatorTtsRow}
                          onChange={(e) => setCreatorTtsRow(Number(e.target.value))}
                          className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1.5">
                          Col (0–8)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={8}
                          value={creatorTtsCol}
                          onChange={(e) => setCreatorTtsCol(Number(e.target.value))}
                          className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Petunjuk (Clue) <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={creatorTtsClue}
                      onChange={(e) => setCreatorTtsClue(e.target.value)}
                      placeholder="Contoh: Teknologi jaringan akses serat optik Gigabit"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                </>
              )}

              {creatorCategory === "Games" && (
                <>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">
                        Judul Challenge Games Urutan SOP <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        value={creatorGameTitle}
                        onChange={(e) => setCreatorGameTitle(e.target.value)}
                        placeholder="Contoh: Urutan SOP Penanganan Gangguan..."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        required
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">
                        Deskripsi Challenge
                      </label>
                      <input
                        type="text"
                        value={creatorGameDesc}
                        onChange={(e) => setCreatorGameDesc(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">
                        Langkah #1 <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        value={creatorGameStep1}
                        onChange={(e) => setCreatorGameStep1(e.target.value)}
                        placeholder="1. Cek keselamatan kerja & tiket..."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        required
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">
                        Langkah #2 <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        value={creatorGameStep2}
                        onChange={(e) => setCreatorGameStep2(e.target.value)}
                        placeholder="2. Verifikasi hasil & submit report..."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        required
                      />
                    </div>
                  </div>
                </>
              )}

              {creatorCategory === "Esay" && (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Judul Soal Esay <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={creatorEssayTitle}
                      onChange={(e) => setCreatorEssayTitle(e.target.value)}
                      placeholder="Contoh: Analisa Masalah Koneksi Wi-Fi 6..."
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Pertanyaan Esay <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={3}
                      value={creatorEssayPrompt}
                      onChange={(e) => setCreatorEssayPrompt(e.target.value)}
                      placeholder="Tuliskan soal uraian analitis..."
                      className="w-full rounded-xl border border-slate-200 p-3 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Kata Kunci Rubrik (Pisahkan Koma)
                    </label>
                    <input
                      type="text"
                      value={creatorEssayKeywords}
                      onChange={(e) => setCreatorEssayKeywords(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </>
              )}

              {creatorCategory === "Tugas" && (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Judul Tugas Studi Kasus <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={creatorTaskTitle}
                      onChange={(e) => setCreatorTaskTitle(e.target.value)}
                      placeholder="Contoh: Uji Heatmapping Wi-Fi Dual Band"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Skenario Tugas <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={3}
                      value={creatorTaskScenario}
                      onChange={(e) => setCreatorTaskScenario(e.target.value)}
                      placeholder="Deskripsikan instruksi tugas praktik..."
                      className="w-full rounded-xl border border-slate-200 p-3 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Deliverables Wajib (1 Baris per Item)
                    </label>
                    <textarea
                      rows={3}
                      value={creatorTaskDeliverables}
                      onChange={(e) => setCreatorTaskDeliverables(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 p-3 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {creatorStarterMode === "template" && (
            <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-900">
              Quiz <strong>{creatorCategory}</strong> akan langsung dibuat dengan menyalin
              konten template siap pakai dari modul <strong>MOD-FTTH-101</strong>.
            </div>
          )}

          {creatorStarterMode === "empty" && (
            <div className="p-4 rounded-xl bg-blue-50/80 border border-blue-200 text-blue-900">
              {creatorLinkedModuleIds.length === 0 ? (
                <>
                  Paket Quiz akan dibuat sebagai <strong>Quiz Mandiri (Tanpa Modul)</strong>.
                  Setelah disimpan, Anda dapat langsung menambahkan item soal/builder di halaman{" "}
                  <strong>Detail</strong>.
                </>
              ) : (
                <>
                  Paket Quiz akan dibuat terkait ke{" "}
                  <strong>{creatorLinkedModuleIds.length} modul</strong>. Setelah disimpan, Anda
                  dapat langsung menambahkan item soal/builder di halaman <strong>Detail</strong>.
                </>
              )}
            </div>
          )}
        </div>

        {/* SUBMIT BAR */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
          <Link
            href={selectedModuleId > 0 ? `/quiz?moduleId=${selectedModuleId}` : "/quiz"}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Batal &amp; Kembali</span>
          </Link>

          <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={submittingTarget !== null}
              onClick={handleSaveAndBackToList}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold transition disabled:opacity-60"
            >
              {submittingTarget === "list" ? (
                <ActionLoading inline label="" />
              ) : (
                <Plus className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
              <span>Simpan &amp; Kembali ke Daftar</span>
            </button>

            <button
              type="submit"
              disabled={submittingTarget !== null}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-sm transition disabled:opacity-60"
            >
              {submittingTarget === "detail" ? (
                <ActionLoading inline tone="dark" label="" />
              ) : (
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>Simpan &amp; Buka Halaman Detail</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

