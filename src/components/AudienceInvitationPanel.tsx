"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Globe,
  GraduationCap,
  Layers,
  Lock,
  Save,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import {
  ParticipantInvitationRule,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  collectAvailableDepartments,
  formatInvitationSummary,
  normalizeInvitationRule,
  resolveInvitedUsersFromRule,
  resolveUserDepartment,
} from "@/lib/lms-audience";

interface AudienceInvitationPanelProps {
  title?: string;
  subtitle?: string;
  initialRule?: ParticipantInvitationRule | null;
  canEdit?: boolean;
  autoEnrollLabel?: string;
  saveLabel?: string;
  showExtendedCriteria?: boolean;
  compact?: boolean;
  id?: string;
  onSave: (
    rule: ParticipantInvitationRule,
    options: { autoEnrollMatched: boolean; allowAllModeAutoEnroll: boolean }
  ) => Promise<{ ok: boolean; enrolledCount?: number; error?: string }>;
}

export const AudienceInvitationPanel: React.FC<AudienceInvitationPanelProps> = ({
  title = "Target & Undangan Peserta",
  subtitle = "Tentukan target peserta berdasarkan Job Level, Department, Jabatan, Perusahaan, Program, Batch, atau Perorangan.",
  initialRule,
  canEdit = true,
  autoEnrollLabel = "Otomatis daftarkan peserta terundang ke modul terkait (Enrollment)",
  saveLabel = "Simpan Konfigurasi Target",
  showExtendedCriteria = true,
  compact = false,
  id,
  onSave,
}) => {
  const { notify } = useFeedback();
  const {
    users,
    companies,
    jobPositions,
    jobLevels,
    trainingNames,
    tieredPrograms,
    schedules,
    enrollments,
    getPositionName,
    getLevelName,
    getModuleTitle,
  } = useLMS();

  const normalizedInitial = useMemo(
    () => normalizeInvitationRule(initialRule),
    [initialRule]
  );

  const [mode, setMode] = useState<"all" | "targeted">(normalizedInitial.mode);
  const [matchLogic, setMatchLogic] = useState<"any" | "all">(
    normalizedInitial.matchLogic || "any"
  );
  const [departments, setDepartments] = useState<string[]>(normalizedInitial.departments);
  const [jobLevelIds, setJobLevelIds] = useState<number[]>(normalizedInitial.jobLevelIds);
  const [jobPositionIds, setJobPositionIds] = useState<number[]>(
    normalizedInitial.jobPositionIds || []
  );
  const [companyIds, setCompanyIds] = useState<number[]>(
    normalizedInitial.companyIds || []
  );
  const [programIds, setProgramIds] = useState<number[]>(
    normalizedInitial.programIds || []
  );
  const [scheduleIds, setScheduleIds] = useState<number[]>(
    normalizedInitial.scheduleIds || []
  );
  const [userIds, setUserIds] = useState<string[]>(normalizedInitial.userIds);
  const [userSearch, setUserSearch] = useState("");
  const [autoEnrollMatched, setAutoEnrollMatched] = useState(true);
  const [allowAllEnroll, setAllowAllEnroll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  useEffect(() => {
    setMode(normalizedInitial.mode);
    setMatchLogic(normalizedInitial.matchLogic || "any");
    setDepartments(normalizedInitial.departments);
    setJobLevelIds(normalizedInitial.jobLevelIds);
    setJobPositionIds(normalizedInitial.jobPositionIds || []);
    setCompanyIds(normalizedInitial.companyIds || []);
    setProgramIds(normalizedInitial.programIds || []);
    setScheduleIds(normalizedInitial.scheduleIds || []);
    setUserIds(normalizedInitial.userIds);
  }, [normalizedInitial]);

  const availableDepartments = useMemo(
    () => collectAvailableDepartments(users, jobPositions),
    [users, jobPositions]
  );

  const activeJobLevels = useMemo(
    () =>
      [...jobLevels]
        .filter((jl) => jl.isActive !== false || jobLevelIds.includes(jl.id))
        .sort((a, b) => a.levelRank - b.levelRank),
    [jobLevels, jobLevelIds]
  );

  const activeJobPositions = useMemo(
    () =>
      [...jobPositions]
        .filter((jp) => jp.isActive !== false || jobPositionIds.includes(jp.id))
        .sort((a, b) => a.positionName.localeCompare(b.positionName)),
    [jobPositions, jobPositionIds]
  );

  const activeCompanies = useMemo(
    () => companies.filter((c) => c.isActive !== false || companyIds.includes(c.id)),
    [companies, companyIds]
  );

  const availablePrograms = useMemo(() => {
    const out: Array<{ id: number; label: string }> = [];
    for (const tp of tieredPrograms || []) {
      out.push({ id: tp.id, label: `[MFL] ${tp.programCode} - ${tp.title}` });
    }
    for (const trn of trainingNames || []) {
      if (!out.some((x) => x.id === trn.id)) {
        out.push({ id: trn.id, label: `[Program] ${trn.trainingCode} - ${trn.trainingTitle}` });
      }
    }
    return out;
  }, [tieredPrograms, trainingNames]);

  const activeSchedules = useMemo(
    () =>
      schedules
        .filter((s) => s.scheduleStatus !== "Cancelled")
        .slice(0, 40),
    [schedules]
  );

  const activeUsers = useMemo(
    () =>
      [...users]
        .filter((u) => u.isActive || userIds.includes(u.id))
        .sort((a, b) => {
          const roleOrder = (r: string) => (r === "trainee" ? 0 : 1);
          return roleOrder(a.role) - roleOrder(b.role) || a.fullName.localeCompare(b.fullName);
        }),
    [users, userIds]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return activeUsers;
    return activeUsers.filter((u) => {
      const dept = resolveUserDepartment(u, jobPositions).toLowerCase();
      const lvl = getLevelName(u.jobLevelId).toLowerCase();
      const pos = getPositionName(u.jobPositionId).toLowerCase();
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        dept.includes(q) ||
        lvl.includes(q) ||
        pos.includes(q)
      );
    });
  }, [activeUsers, userSearch, jobPositions, getLevelName, getPositionName]);

  const draftRule: ParticipantInvitationRule = useMemo(
    () => ({
      mode,
      matchLogic,
      departments,
      jobLevelIds,
      ...(jobPositionIds.length > 0 ? { jobPositionIds } : {}),
      ...(companyIds.length > 0 ? { companyIds } : {}),
      ...(programIds.length > 0 ? { programIds } : {}),
      ...(scheduleIds.length > 0 ? { scheduleIds } : {}),
      userIds,
    }),
    [mode, matchLogic, departments, jobLevelIds, jobPositionIds, companyIds, programIds, scheduleIds, userIds]
  );

  const matchedPreview = useMemo(
    () =>
      resolveInvitedUsersFromRule({
        rule: draftRule,
        users: activeUsers,
        jobPositions,
        context: { enrollments, tieredPrograms, schedules },
      }),
    [draftRule, activeUsers, jobPositions, enrollments, tieredPrograms, schedules]
  );

  const countTraineesInDepartment = (dept: string) =>
    activeUsers.filter(
      (u) =>
        u.role === "trainee" &&
        resolveUserDepartment(u, jobPositions).toLowerCase() === dept.toLowerCase()
    ).length;

  const countTraineesInLevel = (levelId: number) =>
    activeUsers.filter((u) => u.role === "trainee" && u.jobLevelId === levelId).length;

  const toggleDept = (dept: string) => {
    setDepartments((prev) =>
      prev.some((d) => d.toLowerCase() === dept.toLowerCase())
        ? prev.filter((d) => d.toLowerCase() !== dept.toLowerCase())
        : [...prev, dept]
    );
  };

  const toggleNum = (setter: React.Dispatch<React.SetStateAction<number[]>>, val: number) => {
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  };

  const toggleUser = (uid: string) => {
    setUserIds((prev) =>
      prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]
    );
  };

  const handleSaveClick = async () => {
    if (!canEdit || saving) return;
    if (
      mode === "targeted" &&
      departments.length === 0 &&
      jobLevelIds.length === 0 &&
      jobPositionIds.length === 0 &&
      companyIds.length === 0 &&
      programIds.length === 0 &&
      scheduleIds.length === 0 &&
      userIds.length === 0
    ) {
      setFeedback({
        type: "error",
        text: "Pilih minimal 1 kriteria target peserta sebelum menyimpan mode khusus.",
      });
      notify({
        type: "warning",
        title: "Kriteria Belum Dipilih",
        message: "Pilih minimal 1 kriteria target peserta sebelum menyimpan mode khusus.",
        category: "Audience",
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await onSave(draftRule, {
        autoEnrollMatched,
        allowAllModeAutoEnroll: mode === "all" && allowAllEnroll,
      });
      if (!res.ok) {
        const errMsg = res.error || "Gagal menyimpan target peserta.";
        setFeedback({ type: "error", text: errMsg });
        notify({
          type: "error",
          title: "Gagal Menyimpan Target",
          message: errMsg,
          category: "Audience",
        });
      } else {
        const extra =
          res.enrolledCount && res.enrolledCount > 0
            ? ` (${res.enrolledCount} peserta baru otomatis ditautkan.)`
            : "";
        const okMsg = `Konfigurasi target peserta tersimpan.${extra}`;
        setFeedback({
          type: "success",
          text: okMsg,
        });
        notify({
          type: "success",
          title: "Target Peserta Disimpan",
          message: okMsg,
          category: "Audience",
        });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      id={id}
      className={`bg-white rounded-2xl border border-slate-200 shadow-sm ${compact ? "p-4" : "p-4 sm:p-5"} space-y-4`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-blue-600 shrink-0" />
            <span>{title}</span>
          </h2>
          <p className="text-[11px] text-slate-500">{subtitle}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-bold shrink-0">
          <Users className="w-3.5 h-3.5" />
          <span>{matchedPreview.length} Peserta Cocok</span>
        </span>
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setMode("all")}
          className={`p-3 rounded-xl border text-left transition flex items-start gap-2.5 ${
            mode === "all"
              ? "border-blue-500 bg-blue-50/70 text-blue-950"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
        >
          <Globe className={`w-4 h-4 mt-0.5 shrink-0 ${mode === "all" ? "text-blue-600" : "text-slate-400"}`} />
          <div className="min-w-0">
            <div className="text-xs font-bold">Semua Peserta LMS</div>
            <div className="text-[11px] opacity-80">
              Terbuka bagi seluruh akun Trainee aktif ({activeUsers.filter((u) => u.role === "trainee").length} akun).
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setMode("targeted")}
          className={`p-3 rounded-xl border text-left transition flex items-start gap-2.5 ${
            mode === "targeted"
              ? "border-indigo-500 bg-indigo-50/70 text-indigo-950"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
        >
          <Lock className={`w-4 h-4 mt-0.5 shrink-0 ${mode === "targeted" ? "text-indigo-600" : "text-slate-400"}`} />
          <div className="min-w-0">
            <div className="text-xs font-bold">Target Multi-Kriteria Dinamis</div>
            <div className="text-[11px] opacity-80">
              {formatInvitationSummary(draftRule, jobLevels)}
            </div>
          </div>
        </button>
      </div>

      {mode === "targeted" && (
        <div className="space-y-3.5">
          {/* Combination Logic */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">Logika Kombinasi Kriteria:</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setMatchLogic("any")}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold border transition ${
                  matchLogic === "any"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white text-slate-600 border-slate-200"
                }`}
              >
                Salah Satu Kriteria (OR)
              </button>
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setMatchLogic("all")}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold border transition ${
                  matchLogic === "all"
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-200"
                }`}
              >
                Penuhi Semua Kriteria (AND)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
            {/* 1. Department */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-blue-600" />
                  <span>Department ({departments.length})</span>
                </div>
                {departments.length > 0 && canEdit && (
                  <button
                    type="button"
                    onClick={() => setDepartments([])}
                    className="text-[10px] font-semibold text-rose-600 hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                {availableDepartments.length === 0 ? (
                  <span className="text-[11px] text-slate-400">Belum ada data Department.</span>
                ) : (
                  availableDepartments.map((dept) => {
                    const selected = departments.some((d) => d.toLowerCase() === dept.toLowerCase());
                    const cnt = countTraineesInDepartment(dept);
                    return (
                      <button
                        key={dept}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleDept(dept)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition ${
                          selected
                            ? "bg-blue-600 text-white border-blue-600"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-blue-50"
                        }`}
                      >
                        {selected && <Check className="w-3 h-3 shrink-0" />}
                        <span>{dept}</span>
                        <span
                          className={`text-[10px] px-1 rounded ${
                            selected ? "bg-blue-500 text-white" : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {cnt}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* 2. Job Level */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Job Level ({jobLevelIds.length})</span>
                </div>
                {jobLevelIds.length > 0 && canEdit && (
                  <button
                    type="button"
                    onClick={() => setJobLevelIds([])}
                    className="text-[10px] font-semibold text-rose-600 hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                {activeJobLevels.length === 0 ? (
                  <span className="text-[11px] text-slate-400">Belum ada data Job Level.</span>
                ) : (
                  activeJobLevels.map((jl) => {
                    const selected = jobLevelIds.includes(jl.id);
                    const cnt = countTraineesInLevel(jl.id);
                    return (
                      <button
                        key={jl.id}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleNum(setJobLevelIds, jl.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition ${
                          selected
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-indigo-50"
                        }`}
                      >
                        {selected && <Check className="w-3 h-3 shrink-0" />}
                        <span>{jl.levelName}</span>
                        <span
                          className={`text-[10px] px-1 rounded ${
                            selected ? "bg-indigo-500 text-white" : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {cnt}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* 3. Perorangan */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Perorangan ({userIds.length})</span>
                </div>
                {userIds.length > 0 && canEdit && (
                  <button
                    type="button"
                    onClick={() => setUserIds([])}
                    className="text-[10px] font-semibold text-rose-600 hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Cari nama, email @lms.id, dept..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                {filteredUsers.map((u) => {
                  const selected = userIds.includes(u.id);
                  const dept = resolveUserDepartment(u, jobPositions);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => toggleUser(u.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left text-[11px] transition ${
                        selected
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{u.fullName}</div>
                        <div className={`text-[10px] truncate ${selected ? "text-emerald-100" : "text-slate-500"}`}>
                          {u.email} • {dept || "-"} • {getLevelName(u.jobLevelId)}
                        </div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {showExtendedCriteria && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* 4. Jabatan / Posisi */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-slate-600" />
                    Jabatan ({jobPositionIds.length})
                  </span>
                  {jobPositionIds.length > 0 && canEdit && (
                    <button type="button" onClick={() => setJobPositionIds([])} className="text-[10px] text-rose-600 font-semibold">Reset</button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {activeJobPositions.map((jp) => {
                    const sel = jobPositionIds.includes(jp.id);
                    return (
                      <button
                        key={jp.id}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleNum(setJobPositionIds, jp.id)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-medium transition ${
                          sel ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {jp.positionName}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5. Perusahaan */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-slate-600" />
                    Perusahaan ({companyIds.length})
                  </span>
                  {companyIds.length > 0 && canEdit && (
                    <button type="button" onClick={() => setCompanyIds([])} className="text-[10px] text-rose-600 font-semibold">Reset</button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {activeCompanies.map((c) => {
                    const sel = companyIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleNum(setCompanyIds, c.id)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-medium transition ${
                          sel ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {c.companyName}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 6. Program Pelatihan */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5 text-slate-600" />
                    Program ({programIds.length})
                  </span>
                  {programIds.length > 0 && canEdit && (
                    <button type="button" onClick={() => setProgramIds([])} className="text-[10px] text-rose-600 font-semibold">Reset</button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {availablePrograms.map((pr) => {
                    const sel = programIds.includes(pr.id);
                    return (
                      <button
                        key={pr.id}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleNum(setProgramIds, pr.id)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-medium text-left transition ${
                          sel ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {pr.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 7. Kelas / Batch */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5 text-slate-600" />
                    Kelas / Batch ({scheduleIds.length})
                  </span>
                  {scheduleIds.length > 0 && canEdit && (
                    <button type="button" onClick={() => setScheduleIds([])} className="text-[10px] text-rose-600 font-semibold">Reset</button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {activeSchedules.map((sc) => {
                    const sel = scheduleIds.includes(sc.id);
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => toggleNum(setScheduleIds, sc.id)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-medium text-left transition ${
                          sel ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {sc.batchCode} ({getModuleTitle(sc.moduleId)})
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Preview matched participants */}
      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-slate-700">
            Pratinjau Peserta Terundang ({matchedPreview.length} orang):
          </span>
          {matchedPreview.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {matchedPreview.slice(0, 8).map(({ user, reasons }) => (
                <span
                  key={user.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] text-slate-700 font-semibold"
                  title={`${user.email} — Cocok via ${reasons.join(", ")}`}
                >
                  <span>{user.fullName}</span>
                  <span className="text-blue-600">({reasons.join("+")})</span>
                </span>
              ))}
              {matchedPreview.length > 8 && (
                <span className="text-[10px] font-bold text-slate-500 px-1.5 py-0.5">
                  +{matchedPreview.length - 8} lainnya
                </span>
              )}
            </div>
          )}
        </div>

        {canEdit && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-200/80">
            {mode === "targeted" ? (
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoEnrollMatched}
                  onChange={(e) => setAutoEnrollMatched(e.target.checked)}
                  className="accent-blue-600"
                />
                <span>{autoEnrollLabel}</span>
              </label>
            ) : (
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowAllEnroll}
                  onChange={(e) => setAllowAllEnroll(e.target.checked)}
                  className="accent-blue-600"
                />
                <span>Daftarkan otomatis semua akun Trainee aktif sekarang juga</span>
              </label>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={handleSaveClick}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-bold shadow-sm transition shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? "Menyimpan..." : saveLabel}</span>
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
            feedback.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}
    </section>
  );
};
