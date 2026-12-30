"use client";

import React, { useEffect, useMemo, useState } from "react";
import { RotateCcw, Save, Settings2, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { ActionLoading } from "@/components/loading";
import { useLMS } from "@/context/LMSContext";
import {
  DEFAULT_PROGRAM_CATEGORIES,
  DEFAULT_SCORING_CONFIG,
  computeNextProgramCode,
  type AvgDenominatorMode,
  type ParticipantReportProgram,
  type ParticipantReportProgramStatus,
  type ProgramScoringConfig,
} from "@/lib/participant-reports-types";

interface ExistingProgramRef {
  programCode?: string;
  category?: string;
  targetDepartment?: string;
}

interface ProgramEditorModalProps {
  open: boolean;
  mode: "create" | "edit";
  program?: ParticipantReportProgram | null;
  existingPrograms?: ExistingProgramRef[];
  saving?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    programCode: string;
    title: string;
    subtitle: string;
    category: string;
    targetDepartment: string;
    totalDurationLabel: string;
    status: ParticipantReportProgramStatus;
    learningObjectives: string[];
    initialSessionCount?: number;
    scoringConfig: ProgramScoringConfig;
  }) => Promise<void>;
}

const DEFAULT_DEPARTMENTS = [
  "Operations & Logistics (OPS)",
  "Semua Departemen / Lintas Unit",
];

function dedupeSorted(values: Array<string | undefined | null>): string[] {
  const seen = new Map<string, string>();
  for (const raw of values) {
    const clean = String(raw || "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, "id"));
}

export const ProgramEditorModal: React.FC<ProgramEditorModalProps> = ({
  open,
  mode,
  program,
  existingPrograms = [],
  saving = false,
  onClose,
  onSubmit,
}) => {
  const { jobPositions, users } = useLMS();

  const departmentOptions = useMemo(() => {
    const fromPositions = (jobPositions || [])
      .filter((jp) => jp.isActive !== false)
      .map((jp) => jp.department);
    const fromUsers = (users || [])
      .filter((u) => u.isActive !== false)
      .map((u) => u.division);
    const fromPrograms = existingPrograms.map((p) => p.targetDepartment);
    return dedupeSorted([
      ...fromPositions,
      ...fromUsers,
      ...fromPrograms,
      program?.targetDepartment,
      ...DEFAULT_DEPARTMENTS,
    ]);
  }, [jobPositions, users, existingPrograms, program?.targetDepartment]);

  const categoryOptions = useMemo(() => {
    const fromPrograms = existingPrograms.map((p) => p.category);
    return dedupeSorted([
      ...DEFAULT_PROGRAM_CATEGORIES,
      ...fromPrograms,
      program?.category,
    ]);
  }, [existingPrograms, program?.category]);

  const [programCode, setProgramCode] = useState("");
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [category, setCategory] = useState("Blended/Mixed Category (BLD)");
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [targetDepartment, setTargetDepartment] = useState("Operations & Logistics (OPS)");
  const [isCustomDepartment, setIsCustomDepartment] = useState(false);
  const [totalDurationLabel, setTotalDurationLabel] = useState("");
  const [status, setStatus] = useState<ParticipantReportProgramStatus>("Active");
  const [objectivesText, setObjectivesText] = useState("");
  const [initialSessionCount, setInitialSessionCount] = useState(5);

  const [attLabel, setAttLabel] = useState(DEFAULT_SCORING_CONFIG.attendance.label);
  const [attWeight, setAttWeight] = useState(DEFAULT_SCORING_CONFIG.attendance.weight);
  const [attTarget, setAttTarget] = useState(DEFAULT_SCORING_CONFIG.attendance.target);
  const [partLabel, setPartLabel] = useState(DEFAULT_SCORING_CONFIG.participation.label);
  const [partWeight, setPartWeight] = useState(DEFAULT_SCORING_CONFIG.participation.weight);
  const [partTarget, setPartTarget] = useState(DEFAULT_SCORING_CONFIG.participation.target);
  const [knowLabel, setKnowLabel] = useState(DEFAULT_SCORING_CONFIG.knowledge.label);
  const [knowWeight, setKnowWeight] = useState(DEFAULT_SCORING_CONFIG.knowledge.weight);
  const [knowTarget, setKnowTarget] = useState(DEFAULT_SCORING_CONFIG.knowledge.target);
  const [passingGrade, setPassingGrade] = useState(DEFAULT_SCORING_CONFIG.passingGrade);
  const [avgDenominator, setAvgDenominator] = useState<AvgDenominatorMode>(
    DEFAULT_SCORING_CONFIG.avgDenominator
  );
  const [excellenceThreshold, setExcellenceThreshold] = useState(90);
  const [goodThreshold, setGoodThreshold] = useState(85);
  const [belowAverageThreshold, setBelowAverageThreshold] = useState(50);

  const [organizationName, setOrganizationName] = useState(DEFAULT_SCORING_CONFIG.organizationName);
  const [organizerText, setOrganizerText] = useState(DEFAULT_SCORING_CONFIG.organizerText);
  const [certificateSubtitle, setCertificateSubtitle] = useState(DEFAULT_SCORING_CONFIG.certificateSubtitle);
  const [roleStatement, setRoleStatement] = useState(DEFAULT_SCORING_CONFIG.roleStatement);
  const [signerName, setSignerName] = useState(DEFAULT_SCORING_CONFIG.signerName);
  const [signerTitle, setSignerTitle] = useState(DEFAULT_SCORING_CONFIG.signerTitle);
  const [certSeriesCode, setCertSeriesCode] = useState(DEFAULT_SCORING_CONFIG.certSeriesCode);

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && program) {
      setProgramCode(program.programCode || "");
      setCodeManuallyEdited(true);
      setTitle(program.title || "");
      setSubtitle(program.subtitle || "");
      setCategory(program.category || "Blended/Mixed Category (BLD)");
      setIsCustomCategory(false);
      setTargetDepartment(program.targetDepartment || "Operations & Logistics (OPS)");
      setIsCustomDepartment(false);
      setTotalDurationLabel(program.totalDurationLabel || "");
      setStatus(program.status || "Active");
      setObjectivesText((program.learningObjectives || []).join("\n"));
      const cfg = program.scoringConfig || DEFAULT_SCORING_CONFIG;
      setAttLabel(cfg.attendance.label);
      setAttWeight(cfg.attendance.weight);
      setAttTarget(cfg.attendance.target);
      setPartLabel(cfg.participation.label);
      setPartWeight(cfg.participation.weight);
      setPartTarget(cfg.participation.target);
      setKnowLabel(cfg.knowledge.label);
      setKnowWeight(cfg.knowledge.weight);
      setKnowTarget(cfg.knowledge.target);
      setPassingGrade(cfg.passingGrade);
      setAvgDenominator(cfg.avgDenominator);
      setExcellenceThreshold(cfg.excellenceThreshold);
      setGoodThreshold(cfg.goodThreshold);
      setBelowAverageThreshold(cfg.belowAverageThreshold);
      setOrganizationName(cfg.organizationName);
      setOrganizerText(cfg.organizerText);
      setCertificateSubtitle(cfg.certificateSubtitle);
      setRoleStatement(cfg.roleStatement);
      setSignerName(cfg.signerName);
      setSignerTitle(cfg.signerTitle);
      setCertSeriesCode(cfg.certSeriesCode || "SER-PST");
    } else {
      const defaultCat = "Blended/Mixed Category (BLD)";
      const defaultDept = departmentOptions[0] || "Operations & Logistics (OPS)";
      setCategory(defaultCat);
      setIsCustomCategory(false);
      setTargetDepartment(defaultDept);
      setIsCustomDepartment(false);
      setProgramCode(computeNextProgramCode(existingPrograms, defaultCat, defaultDept));
      setCodeManuallyEdited(false);
      setTitle("");
      setSubtitle("");
      setTotalDurationLabel("");
      setStatus("Active");
      setObjectivesText("");
      setInitialSessionCount(5);
      setAttLabel(DEFAULT_SCORING_CONFIG.attendance.label);
      setAttWeight(20);
      setAttTarget(100);
      setPartLabel(DEFAULT_SCORING_CONFIG.participation.label);
      setPartWeight(35);
      setPartTarget(80);
      setKnowLabel(DEFAULT_SCORING_CONFIG.knowledge.label);
      setKnowWeight(45);
      setKnowTarget(100);
      setPassingGrade(80);
      setAvgDenominator("all_sessions");
      setExcellenceThreshold(90);
      setGoodThreshold(85);
      setBelowAverageThreshold(50);
      setOrganizationName(DEFAULT_SCORING_CONFIG.organizationName);
      setOrganizerText(DEFAULT_SCORING_CONFIG.organizerText);
      setCertificateSubtitle(DEFAULT_SCORING_CONFIG.certificateSubtitle);
      setRoleStatement(DEFAULT_SCORING_CONFIG.roleStatement);
      setSignerName(DEFAULT_SCORING_CONFIG.signerName);
      setSignerTitle(DEFAULT_SCORING_CONFIG.signerTitle);
      setCertSeriesCode(DEFAULT_SCORING_CONFIG.certSeriesCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, program]);

  // Keep Kode Program synced automatically with sequence + Category + Department while creating
  const autoProgramCode = useMemo(
    () => computeNextProgramCode(existingPrograms, category, targetDepartment),
    [existingPrograms, category, targetDepartment]
  );

  useEffect(() => {
    if (open && mode === "create" && !codeManuallyEdited) {
      setProgramCode(autoProgramCode);
    }
  }, [open, mode, codeManuallyEdited, autoProgramCode]);

  if (!open) return null;

  const weightTotal = Number(attWeight) + Number(partWeight) + Number(knowWeight);

  const matchedCatOption = categoryOptions.find(
    (opt) => opt.toLowerCase() === category.trim().toLowerCase()
  );
  const matchedDeptOption = departmentOptions.find(
    (opt) => opt.toLowerCase() === targetDepartment.trim().toLowerCase()
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onSubmit({
      programCode:
        programCode.trim() ||
        (mode === "create" ? autoProgramCode : ""),
      title: title.trim(),
      subtitle: subtitle.trim(),
      category: category.trim() || "Blended/Mixed Category (BLD)",
      targetDepartment: targetDepartment.trim() || "Operations & Logistics (OPS)",
      totalDurationLabel: totalDurationLabel.trim(),
      status,
      learningObjectives: objectivesText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      initialSessionCount: mode === "create" ? initialSessionCount : undefined,
      scoringConfig: {
        attendance: { label: attLabel.trim() || "A. Attendance", weight: Number(attWeight), target: Number(attTarget) },
        participation: { label: partLabel.trim() || "B. Participation", weight: Number(partWeight), target: Number(partTarget) },
        knowledge: { label: knowLabel.trim() || "C. Knowledge Test", weight: Number(knowWeight), target: Number(knowTarget) },
        passingGrade: Number(passingGrade),
        avgDenominator,
        excellenceThreshold: Number(excellenceThreshold),
        goodThreshold: Number(goodThreshold),
        belowAverageThreshold: Number(belowAverageThreshold),
        organizationName: organizationName.trim() || DEFAULT_SCORING_CONFIG.organizationName,
        organizerText: organizerText.trim() || DEFAULT_SCORING_CONFIG.organizerText,
        certificateSubtitle: certificateSubtitle.trim() || DEFAULT_SCORING_CONFIG.certificateSubtitle,
        roleStatement: roleStatement.trim() || DEFAULT_SCORING_CONFIG.roleStatement,
        signerName: (signerName.trim() || DEFAULT_SCORING_CONFIG.signerName).toUpperCase(),
        signerTitle: signerTitle.trim() || DEFAULT_SCORING_CONFIG.signerTitle,
        certSeriesCode: (certSeriesCode.trim() || "SER-PST").toUpperCase(),
      },
    });
  };

  return (
    <ModalPortal onClick={onClose} role="dialog" aria-modal="true" zIndex={115}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
              <Settings2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {mode === "create"
                  ? "Buat Program Rapor & Sertifikat Baru"
                  : "Pengaturan Program & Bobot Penilaian"}
              </h2>
              <p className="text-[11px] text-slate-500">
                Atur identitas program, jumlah sesi awal, bobot komponen A/B/C, dan penandatangan sertifikat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-200 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 text-xs">
          {/* Identitas Program */}
          <div className="space-y-3">
            <h3 className="font-bold text-slate-900 text-sm">1. Informasi Umum Program</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <label className="block font-semibold text-slate-700">Kode Program</label>
                  {mode === "create" && (
                    !codeManuallyEdited ? (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Auto
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setCodeManuallyEdited(false);
                          setProgramCode(autoProgramCode);
                        }}
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-600 hover:text-blue-700"
                        title="Kembalikan ke urutan otomatis"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        Auto
                      </button>
                    )
                  )}
                </div>
                <input
                  type="text"
                  value={programCode}
                  onChange={(e) => {
                    setCodeManuallyEdited(true);
                    setProgramCode(e.target.value.toUpperCase());
                  }}
                  placeholder={autoProgramCode}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono"
                />
                {mode === "create" && (
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Otomatis mengikuti urutan program terakhir.
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Judul Monitoring / Program *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Masukkan judul program pelatihan..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Pelatihan (tampil di Sertifikat)</label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Kosongkan untuk mengikuti judul utama"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Departemen Target</label>
                <div className="space-y-1.5">
                  <select
                    value={
                      isCustomDepartment
                        ? "__custom__"
                        : matchedDeptOption || "__custom__"
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__custom__") {
                        setIsCustomDepartment(true);
                        if (matchedDeptOption) setTargetDepartment("");
                      } else {
                        setIsCustomDepartment(false);
                        setTargetDepartment(val);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {departmentOptions.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                    <option value="__custom__">+ Departemen Baru / Kustom...</option>
                  </select>
                  {(isCustomDepartment || !matchedDeptOption) && (
                    <input
                      type="text"
                      value={targetDepartment}
                      onChange={(e) => setTargetDepartment(e.target.value)}
                      placeholder="Ketik nama departemen target baru..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                  )}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kategori</label>
                <div className="space-y-1.5">
                  <select
                    value={
                      isCustomCategory
                        ? "__custom__"
                        : matchedCatOption || "__custom__"
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__custom__") {
                        setIsCustomCategory(true);
                        if (matchedCatOption) setCategory("");
                      } else {
                        setIsCustomCategory(false);
                        setCategory(val);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    <option value="__custom__">+ Buat Kategori Baru...</option>
                  </select>
                  {(isCustomCategory || !matchedCatOption) && (
                    <input
                      type="text"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="Ketik nama kategori baru..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                  )}
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Total Durasi <span className="font-normal text-slate-400">(Opsional)</span>
                </label>
                <input
                  type="text"
                  value={totalDurationLabel}
                  onChange={(e) => setTotalDurationLabel(e.target.value)}
                  placeholder="Kosongkan jika tidak menyertakan durasi"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ParticipantReportProgramStatus)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  <option value="Draft">Draft</option>
                  <option value="Active">Active</option>
                  <option value="Completed">Completed</option>
                  <option value="Archived">Archived</option>
                </select>
              </div>
            </div>
            {mode === "create" && (
              <div className="sm:w-64">
                <label className="block font-semibold text-slate-700 mb-1">
                  Jumlah Sesi Awal (dapat diubah nanti)
                </label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={initialSessionCount}
                  onChange={(e) => setInitialSessionCount(Math.max(0, Math.min(30, Number(e.target.value) || 0)))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
            )}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Tujuan Pembelajaran (1 baris per poin)
              </label>
              <textarea
                rows={3}
                value={objectivesText}
                onChange={(e) => setObjectivesText(e.target.value)}
                placeholder="Peserta mampu memahami SOP operasional&#10;Membangun kepemimpinan tim"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>

          {/* Bobot & Aturan Nilai */}
          <div className="space-y-3 pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-slate-900 text-sm">2. Komponen Penilaian, Bobot &amp; Target</h3>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                  weightTotal === 100
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }`}
              >
                Total Bobot: {weightTotal}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 space-y-2">
                <input
                  type="text"
                  value={attLabel}
                  onChange={(e) => setAttLabel(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-white font-semibold"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[10px] text-emerald-800 font-semibold">Bobot (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={attWeight}
                      onChange={(e) => setAttWeight(Number(e.target.value) || 0)}
                      className="w-full px-2 py-1.5 rounded-lg border border-emerald-200 bg-white"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-emerald-800 font-semibold">Target</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={attTarget}
                      onChange={(e) => setAttTarget(Number(e.target.value) || 100)}
                      className="w-full px-2 py-1.5 rounded-lg border border-emerald-200 bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 space-y-2">
                <input
                  type="text"
                  value={partLabel}
                  onChange={(e) => setPartLabel(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white font-semibold"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[10px] text-amber-800 font-semibold">Bobot (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={partWeight}
                      onChange={(e) => setPartWeight(Number(e.target.value) || 0)}
                      className="w-full px-2 py-1.5 rounded-lg border border-amber-200 bg-white"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-amber-800 font-semibold">Target</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={partTarget}
                      onChange={(e) => setPartTarget(Number(e.target.value) || 80)}
                      className="w-full px-2 py-1.5 rounded-lg border border-amber-200 bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-blue-200 bg-blue-50 space-y-2">
                <input
                  type="text"
                  value={knowLabel}
                  onChange={(e) => setKnowLabel(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white font-semibold"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[10px] text-blue-800 font-semibold">Bobot (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={knowWeight}
                      onChange={(e) => setKnowWeight(Number(e.target.value) || 0)}
                      className="w-full px-2 py-1.5 rounded-lg border border-blue-200 bg-white"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-blue-800 font-semibold">Target</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={knowTarget}
                      onChange={(e) => setKnowTarget(Number(e.target.value) || 100)}
                      className="w-full px-2 py-1.5 rounded-lg border border-blue-200 bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">KKM / Lulus</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={passingGrade}
                  onChange={(e) => setPassingGrade(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Batas Excellence</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={excellenceThreshold}
                  onChange={(e) => setExcellenceThreshold(Number(e.target.value) || 90)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Batas Good</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={goodThreshold}
                  onChange={(e) => setGoodThreshold(Number(e.target.value) || 85)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Batas Below Avg</label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={belowAverageThreshold}
                  onChange={(e) => setBelowAverageThreshold(Number(e.target.value) || 50)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Pembagi Rata-rata</label>
                <select
                  value={avgDenominator}
                  onChange={(e) => setAvgDenominator(e.target.value as AvgDenominatorMode)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  <option value="all_sessions">Semua sesi</option>
                  <option value="filled_sessions">Sesi terisi saja</option>
                </select>
              </div>
            </div>
          </div>

          {/* Pengaturan Sertifikat */}
          <div className="space-y-3 pt-4 border-t border-slate-200">
            <h3 className="font-bold text-slate-900 text-sm">3. Konfigurasi Sertifikat &amp; Penandatangan</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kode Seri Nomor</label>
                <input
                  type="text"
                  value={certSeriesCode}
                  onChange={(e) => setCertSeriesCode(e.target.value.toUpperCase())}
                  placeholder="SER-PST"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono"
                />
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Format: 001/{certSeriesCode || "SER-PST"}/XII/2026
                </p>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Subjudul Sertifikat</label>
                <input
                  type="text"
                  value={certificateSubtitle}
                  onChange={(e) => setCertificateSubtitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kalimat Pencapaian</label>
                <input
                  type="text"
                  value={roleStatement}
                  onChange={(e) => setRoleStatement(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Perusahaan</label>
                <input
                  type="text"
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Unit Penyelenggara</label>
                <input
                  type="text"
                  value={organizerText}
                  onChange={(e) => setOrganizerText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Penandatangan</label>
                <input
                  type="text"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Jabatan Penandatangan</label>
                <input
                  type="text"
                  value={signerTitle}
                  onChange={(e) => setSignerTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !title.trim()}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            {saving ? (
              <ActionLoading inline tone="dark" label="Menyimpan..." />
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>{mode === "create" ? "Buat Program" : "Simpan Pengaturan"}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </ModalPortal>
  );
};
