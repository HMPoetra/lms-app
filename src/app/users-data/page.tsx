"use client";

import {
  AlertTriangle,
  Award,
  BadgeCheck,
  Ban,
  CheckCircle2,
  CheckSquare,
  Download,
  Eye,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";

import React, { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import { useFeedback } from "@/context/FeedbackContext";
import { CertificateInspectorModal } from "@/components/CertificateInspectorModal";
import {
  useLMS,
  UserAccount,
  UserTrainingEnrollment,
  GenderType,
  TrainingMethod,
  EnrollmentStatus,
  DurationUnitType,
  QuizCategory,
  QUIZ_CATEGORIES,
  buildTranscriptEvaluationRows,
  convertDurationToHours,
  computeWeightedGrade,
} from "@/context/LMSContext";
import { ModalPortal } from "@/components/ui/ModalPortal";

export default function UsersDataMatrixPage() {
  const {
    can,
    users,
    enrollments,
    companies,
    placements,
    jobPositions,
    jobLevels,
    trainingNames,
    trainers,
    modules,
    materials,
    schedules,
    quizPackages,
    moduleWeights,
    moduleEnabledCategories,
    assessmentSubmissions,
    addEnrollment,
    importEnrollmentsBatch,
    updateEnrollment,
    deleteEnrollment,
    bulkUpdateEnrollmentStatus,
    updateAllEnrollmentQuizScores,
    updateTranscriptCategoryLabel,
    upsertManualTranscriptEntry,
    deleteManualTranscriptEntry,
    clearProctoringViolations,
    revokeCertificate,
    reissueCertificate,
    evaluateEnrollmentEligibility,
    getCompanyName,
    getPlacementName,
    getPositionName,
    getPositionDepartment,
    getUserDivision,
    getLevelName,
    getTrainingTitle,
    getModuleTitle,
    getUserName,
  } = useLMS();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Search, Multi-filter, Sort & Pagination State
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [filterPlacement, setFilterPlacement] = useState<string>("ALL");
  const [filterCompany, setFilterCompany] = useState<string>("ALL");
  const [filterMethod, setFilterMethod] = useState<string>("ALL");
  const [filterModuleId, setFilterModuleId] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<"id_desc" | "name_asc" | "grade_desc" | "hours_desc">("id_desc");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const { notify, confirm } = useFeedback();

  const showBanner = (type: "success" | "error", text: string) => {
    setFeedbackBanner({ type, text });
    notify({
      type,
      title: type === "error" ? "Operasi Peserta Gagal" : "Matriks Peserta Diperbarui",
      message: text,
      category: "Users Data",
    });
    setTimeout(() => setFeedbackBanner(null), 5000);
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const st = params.get("status");
    const pl = params.get("placementId");
    const co = params.get("companyId");
    const mo = params.get("moduleId");
    const sq = params.get("search");
    if (st) setFilterStatus(st);
    if (pl) setFilterPlacement(pl);
    if (co) setFilterCompany(co);
    if (mo) setFilterModuleId(mo);
    if (sq) setSearchQuery(sq);
  }, []);

  // Participant 360° Detail Modal & Certificate Revocation State
  const [detailTargetId, setDetailTargetId] = useState<number | null>(null);
  const [revokeReasonInput, setRevokeReasonInput] = useState("");
  const detailTarget = useMemo(
    () => enrollments.find((e) => e.id === detailTargetId) || null,
    [enrollments, detailTargetId]
  );

  // Bulk Selection State
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkStatusTarget, setBulkStatusTarget] =
    useState<EnrollmentStatus>("Completed");

  // CRUD Modal State (15 Explicit Attributes)
  const [crudModalOpen, setCrudModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string>("");

  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [jobPositionId, setJobPositionId] = useState<number>(0);
  const [jobLevelId, setJobLevelId] = useState<number>(0);
  const [placementId, setPlacementId] = useState<number>(0);
  const [gender, setGender] = useState<GenderType | "">("");
  const [companyId, setCompanyId] = useState<number>(0);
  const [trainingNameId, setTrainingNameId] = useState<number>(1);
  const [method, setMethod] = useState<TrainingMethod>("Offline");
  const [status, setStatus] = useState<EnrollmentStatus>("On Progress");
  const [trainerId, setTrainerId] = useState<string>("u-trainer-1");
  const [durationValue, setDurationValue] = useState<number>(2);
  const [durationUnit, setDurationUnit] = useState<DurationUnitType>("Day");
  const [hours, setHours] = useState<number>(16);
  const [moduleId, setModuleId] = useState<number>(1);
  const [scheduleId, setScheduleId] = useState<string>("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [formQuizScores, setFormQuizScores] = useState<Record<QuizCategory, number>>({
    "Pilihan Ganda": 0,
    Esay: 0,
    Tugas: 0,
    "Teka Teki Silang": 0,
    Games: 0,
  });

  // Transcript & Live Score Simulation Modal State
  const [transcriptTarget, setTranscriptTarget] =
    useState<UserTrainingEnrollment | null>(null);
  const liveTranscriptTarget = useMemo(
    () =>
      transcriptTarget
        ? enrollments.find((e) => e.id === transcriptTarget.id) || transcriptTarget
        : null,
    [enrollments, transcriptTarget]
  );
  const [simScores, setSimScores] = useState<Record<QuizCategory, number>>({
    "Pilihan Ganda": 85,
    Esay: 85,
    Tugas: 85,
    "Teka Teki Silang": 85,
    Games: 85,
  });
  const [simFeedback, setSimFeedback] = useState("");
  const [editingSimLabelCat, setEditingSimLabelCat] = useState<QuizCategory | null>(null);
  const [draftSimLabelText, setDraftSimLabelText] = useState("");
  const [manualEntryTitle, setManualEntryTitle] = useState("");
  const [manualEntryCategory, setManualEntryCategory] = useState<
    QuizCategory | "Manual Lainnya"
  >("Tugas");
  const [manualEntryWeight, setManualEntryWeight] = useState<number>(20);
  const [manualEntryScore, setManualEntryScore] = useState<number>(85);
  const [manualEntryNote, setManualEntryNote] = useState("");

  // Proctoring & Anti-Cheat Audit Modal State (Driven by LMSContext)
  const [proctoringModalTargetId, setProctoringModalTargetId] = useState<number | null>(null);
  const [inspectedCertEnrollmentId, setInspectedCertEnrollmentId] = useState<number | null>(null);
  const proctoringModalTarget = useMemo(
    () => enrollments.find((e) => e.id === proctoringModalTargetId) || null,
    [enrollments, proctoringModalTargetId]
  );

  const openProctoringModal = (enr: UserTrainingEnrollment) => {
    setProctoringModalTargetId(enr.id);
  };

  const handleClearProctoringViolations = () => {
    if (!proctoringModalTarget) return;
    clearProctoringViolations(proctoringModalTarget.id);
    notify({
      type: "success",
      title: "Catatan Pelanggaran Direset",
      message: `Catatan proctoring untuk ${proctoringModalTarget.fullName} telah dibersihkan.`,
      category: "Proctoring",
    });
  };

  // Only Approved modules appear in primary group, with non-archived modules available as fallback
  const approvedModules = useMemo(
    () => modules.filter((m) => m.verificationStatus === "Approved"),
    [modules]
  );
  const selectableEnrollmentModules = useMemo(
    () => modules.filter((m) => m.verificationStatus !== "Archived"),
    [modules]
  );

  const registeredTraineeAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users
      .filter((u) => u.role === "trainee")
      .filter((u) => {
        if (filterPlacement !== "ALL" && u.placementId !== Number(filterPlacement)) return false;
        if (filterCompany !== "ALL" && u.companyId !== Number(filterCompany)) return false;
        if (!q) return true;
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.phoneNumber || "").toLowerCase().includes(q) ||
          getUserDivision(u).toLowerCase().includes(q) ||
          getPositionName(u.jobPositionId).toLowerCase().includes(q) ||
          getLevelName(u.jobLevelId).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [users, searchQuery, filterPlacement, filterCompany, getUserDivision, getPositionName, getLevelName]);

  const filteredEnrollments = useMemo(() => {
    const base = enrollments.filter((enr) => {
      const q = searchQuery.toLowerCase();
      const matchSearch =
        !q ||
        enr.fullName.toLowerCase().includes(q) ||
        enr.phoneNumber.toLowerCase().includes(q) ||
        getCompanyName(enr.companyId).toLowerCase().includes(q) ||
        getModuleTitle(enr.moduleId).toLowerCase().includes(q);
      const matchStatus = filterStatus === "ALL" || enr.status === filterStatus;
      const matchPlacement =
        filterPlacement === "ALL" || enr.placementId === Number(filterPlacement);
      const matchCompany =
        filterCompany === "ALL" || enr.companyId === Number(filterCompany);
      const matchMethod = filterMethod === "ALL" || enr.method === filterMethod;
      const matchModule =
        filterModuleId === "ALL" || String(enr.moduleId) === filterModuleId;
      return (
        matchSearch &&
        matchStatus &&
        matchPlacement &&
        matchCompany &&
        matchMethod &&
        matchModule
      );
    });

    const sorted = [...base];
    if (sortBy === "name_asc") {
      sorted.sort((a, b) => a.fullName.localeCompare(b.fullName));
    } else if (sortBy === "grade_desc") {
      sorted.sort((a, b) => b.finalGrade - a.finalGrade);
    } else if (sortBy === "hours_desc") {
      sorted.sort((a, b) => b.hours - a.hours);
    } else {
      sorted.sort((a, b) => b.id - a.id);
    }
    return sorted;
  }, [
    users,
    enrollments,
    searchQuery,
    filterStatus,
    filterPlacement,
    filterCompany,
    filterMethod,
    filterModuleId,
    sortBy,
    getCompanyName,
    getModuleTitle,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredEnrollments.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedEnrollments = useMemo(
    () =>
      filteredEnrollments.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredEnrollments, safePage, pageSize]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterStatus, filterPlacement, filterCompany, filterMethod, filterModuleId, pageSize]);

  const toggleSelectRow = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredEnrollments.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredEnrollments.map((e) => e.id));
    }
  };

  const handleBulkApply = () => {
    if (selectedIds.length === 0) return;
    const res = bulkUpdateEnrollmentStatus(selectedIds, bulkStatusTarget);
    if (!res.ok) {
      showBanner("error", res.error || "Gagal memperbarui status massal.");
    } else if (res.data) {
      showBanner(
        res.data.skippedCount > 0 ? "error" : "success",
        `${res.data.updatedCount} peserta diperbarui ke ${bulkStatusTarget}.${res.data.skippedCount > 0
          ? ` ${res.data.skippedCount} dilewati karena syarat kelulusan belum terpenuhi.`
          : ""
        }`
      );
    }
    setSelectedIds([]);
  };

  const applySelectedUserToForm = (targetUser?: UserAccount) => {
    if (!targetUser) {
      setSelectedUserId("");
      return;
    }
    setSelectedUserId(targetUser.id);
    setFullName(targetUser.fullName);
    setPhoneNumber(targetUser.phoneNumber || "");
    setJobPositionId(Number(targetUser.jobPositionId || 0));
    setJobLevelId(Number(targetUser.jobLevelId || 0));
    setPlacementId(Number(targetUser.placementId || 0));
    setGender(
      targetUser.gender === "Male" || targetUser.gender === "Female"
        ? targetUser.gender
        : ""
    );
    setCompanyId(Number(targetUser.companyId || 0));
  };

  const openAddModalForUser = (targetUser?: UserAccount) => {
    setEditingId(null);
    setModalError(null);
    if (targetUser) {
      applySelectedUserToForm(targetUser);
    } else {
      const defaultPick = users.find((u) => u.role === "trainee" && u.isActive);
      if (defaultPick) {
        applySelectedUserToForm(defaultPick);
      } else {
        setSelectedUserId("");
        setFullName("");
        setPhoneNumber("");
        setJobPositionId(0);
        setJobLevelId(0);
        setPlacementId(0);
        setGender("");
        setCompanyId(0);
      }
    }
    setTrainingNameId(
      trainingNames.find((t) => t.isActive)?.id || trainingNames[0]?.id || 1
    );
    setMethod("Offline");
    setStatus("On Progress");
    setTrainerId(trainers.find((t) => t.isActive)?.id || trainers[0]?.id || "u-trainer-1");
    setDurationValue(2);
    setDurationUnit("Day");
    setHours(16);
    setModuleId(approvedModules[0]?.id || selectableEnrollmentModules[0]?.id || 1);
    setScheduleId("");
    setFormQuizScores({
      "Pilihan Ganda": 0,
      Esay: 0,
      Tugas: 0,
      "Teka Teki Silang": 0,
      Games: 0,
    });
    setCrudModalOpen(true);
  };

  const openAddModal = () => openAddModalForUser();

  const openEditModal = (enr: UserTrainingEnrollment) => {
    setEditingId(enr.id);
    setSelectedUserId(enr.traineeId);
    setModalError(null);
    setFullName(enr.fullName);
    setPhoneNumber(enr.phoneNumber);
    setJobPositionId(Number(enr.jobPositionId || 0));
    setJobLevelId(Number(enr.jobLevelId || 0));
    setPlacementId(Number(enr.placementId || 0));
    setGender(enr.gender === "Male" || enr.gender === "Female" ? enr.gender : "");
    setCompanyId(Number(enr.companyId || 0));
    setTrainingNameId(enr.trainingNameId);
    setMethod(enr.method);
    setStatus(enr.status);
    setTrainerId(enr.trainerId);
    setDurationValue(enr.durationValue);
    setDurationUnit(enr.durationUnit);
    setHours(enr.hours);
    setModuleId(enr.moduleId);
    setScheduleId(enr.scheduleId ? String(enr.scheduleId) : "");
    setFormQuizScores({ ...enr.quizScores });
    setCrudModalOpen(true);
  };

  const handleDurationValChange = (val: number) => {
    setDurationValue(val);
    setHours(convertDurationToHours(val, durationUnit));
  };

  const handleDurationUnitChange = (unit: DurationUnitType) => {
    setDurationUnit(unit);
    setHours(convertDurationToHours(durationValue, unit));
  };

  const previewModalFinalGrade = useMemo(() => {
    if (status === "Cancelled") return 0;
    const w = moduleWeights[moduleId] || moduleWeights[1];
    return computeWeightedGrade(formQuizScores, w);
  }, [moduleWeights, moduleId, formQuizScores, status]);

  const handleSaveCrud = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    const parsedScheduleId = scheduleId ? Number(scheduleId) : undefined;
    const res =
      editingId !== null
        ? updateEnrollment(editingId, {
          fullName,
          phoneNumber,
          jobPositionId,
          jobLevelId,
          placementId,
          ...(gender ? { gender } : {}),
          companyId,
          trainingNameId,
          method,
          status,
          trainerId,
          durationValue,
          durationUnit,
          hours,
          moduleId,
          scheduleId: parsedScheduleId,
          quizScores: formQuizScores,
        })
        : addEnrollment({
          traineeId:
            (selectedUserId && users.some((u) => u.id === selectedUserId) ? selectedUserId : "") ||
            users.find(
              (u) =>
                u.email.trim().toLowerCase() === fullName.trim().toLowerCase() ||
                u.fullName.trim().toLowerCase() === fullName.trim().toLowerCase()
            )?.id || `u-trainee-${Date.now()}`,
          fullName,
          phoneNumber,
          jobPositionId,
          jobLevelId,
          placementId,
          ...(gender ? { gender } : {}),
          companyId,
          trainingNameId,
          method,
          status,
          trainerId,
          durationValue,
          durationUnit,
          hours,
          moduleId,
          scheduleId: parsedScheduleId,
          quizScores: formQuizScores,
        });
    if (!res.ok) {
      setModalError(res.error || "Gagal menyimpan data peserta.");
      return;
    }
    setCrudModalOpen(false);
    showBanner("success", "Data peserta berhasil disimpan & disinkronkan.");
  };

  const handleImportCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length <= 1) {
        showBanner("error", "File CSV kosong atau hanya berisi header.");
        return;
      }
      const parseCsvCols = (line: string): string[] => {
        const result: string[] = [];
        let cur = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
              cur += '"';
              i += 1;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (ch === "," && !inQuotes) {
            result.push(cur.trim());
            cur = "";
          } else {
            cur += ch;
          }
        }
        result.push(cur.trim());
        return result;
      };
      const rows = lines.slice(1).map((line) => {
        const cols = parseCsvCols(line);
        const fullNameCol = cols[0] || "Peserta Impor";
        const phoneCol = cols[1] || "0812";
        const matchedPlacement =
          placements.find((p) =>
            p.placementName.toLowerCase().includes((cols[4] || "").toLowerCase())
          )?.id || placements[0]?.id || 1;
        const matchedCompany =
          companies.find((c) =>
            c.companyName.toLowerCase().includes((cols[6] || "").toLowerCase())
          )?.id || companies[0]?.id || 1;
        const matchedMod =
          approvedModules.find((m) =>
            m.moduleTitle.toLowerCase().includes((cols[13] || "").toLowerCase())
          )?.id || approvedModules[0]?.id || 1;
        const methodVal: TrainingMethod =
          cols[8]?.toLowerCase() === "online"
            ? "Online"
            : cols[8]?.toLowerCase() === "hybrid"
              ? "Hybrid"
              : "Offline";
        return {
          traineeId: `u-imp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          fullName: fullNameCol,
          phoneNumber: phoneCol,
          jobPositionId: jobPositions[0]?.id || 1,
          jobLevelId: jobLevels[0]?.id || 1,
          placementId: matchedPlacement,
          gender: (cols[5]?.toLowerCase() === "female" ? "Female" : "Male") as GenderType,
          companyId: matchedCompany,
          trainingNameId: trainingNames[0]?.id || 1,
          method: methodVal,
          status: "Pending" as EnrollmentStatus,
          trainerId: trainers[0]?.id || "u-trainer-1",
          durationValue: 2,
          durationUnit: "Day" as DurationUnitType,
          hours: Math.max(1, Number(cols[12]) || 16),
          moduleId: matchedMod,
          quizScores: {
            "Pilihan Ganda": 0,
            Esay: 0,
            Tugas: 0,
            "Teka Teki Silang": 0,
            Games: 0,
          },
        };
      });
      const res = importEnrollmentsBatch(rows);
      if (res.ok && res.data) {
        showBanner(
          "success",
          `Impor CSV selesai: ${res.data.importedCount} peserta ditambahkan, ${res.data.skippedCount} dilewati (duplikat/kosong).`
        );
      } else {
        showBanner("error", res.error || "Gagal mengimpor file CSV.");
      }
      if (fileInputRef.current) fileInputRef.current.value = "";
    };
    reader.readAsText(file);
  };

  const openTranscriptModal = (enr: UserTrainingEnrollment) => {
    setTranscriptTarget(enr);
    setSimScores({ ...enr.quizScores });
    setSimFeedback(enr.trainerFeedback || "");
    setEditingSimLabelCat(null);
    setDraftSimLabelText("");
    setManualEntryTitle("");
    setManualEntryNote("");
  };

  const handleSaveTranscriptSimulation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!transcriptTarget) return;
    updateAllEnrollmentQuizScores(transcriptTarget.id, simScores, simFeedback);
    notify({
      type: "success",
      title: "Transkrip Nilai Diperbarui",
      message: `Nilai & catatan trainer untuk ${transcriptTarget.fullName} berhasil disimpan.`,
      category: "Penilaian",
    });
    setTranscriptTarget(null);
  };

  // CSV Export (15 Explicit Columns)
  const handleExportCSV = () => {
    const headers = [
      "Nama",
      "Nomor Hp",
      "Job Position",
      "Job Level",
      "System Operasi",
      "Gender",
      "Company",
      "Training Name",
      "Metode",
      "Status",
      "Trainer",
      "Duration",
      "Hours",
      "Modul",
      "Penilaian",
    ];
    const safeCell = (val: string | number) => {
      const s = String(val ?? "").replace(/"/g, '""');
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized}"`;
    };
    const rows = filteredEnrollments.map((e) => [
      safeCell(e.fullName),
      safeCell(e.phoneNumber),
      safeCell(getPositionName(e.jobPositionId)),
      safeCell(getLevelName(e.jobLevelId)),
      safeCell(getPlacementName(e.placementId)),
      safeCell(e.gender || "Belum Diisi"),
      safeCell(getCompanyName(e.companyId)),
      safeCell(getTrainingTitle(e.trainingNameId)),
      safeCell(e.method),
      safeCell(e.status),
      safeCell(getUserName(e.trainerId)),
      safeCell(`${e.durationValue} ${e.durationUnit}`),
      safeCell(e.hours),
      safeCell(getModuleTitle(e.moduleId)),
      safeCell(e.finalGrade),
    ]);
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "matriks_data_user_lms_2026.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const statusBadge = (st: EnrollmentStatus) => {
    switch (st) {
      case "Completed":
        return "bg-emerald-100 text-emerald-800 border-emerald-300";
      case "On Progress":
        return "bg-blue-100 text-blue-800 border-blue-200";
      case "Pending":
        return "bg-amber-100 text-amber-800 border-amber-200";
      case "Suspended":
        return "bg-orange-100 text-orange-800 border-orange-300";
      case "Failed":
        return "bg-rose-100 text-rose-800 border-rose-200";
      case "Cancelled":
        return "bg-rose-100 text-rose-800 border-rose-200";
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-start sm:items-center gap-2.5">
            <Users className="text-xl sm:text-2xl text-blue-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>Peserta Training — Matriks Pelatihan &amp; Evaluasi (Training Management)</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Pengelolaan kepesertaan modul, metode pelatihan, trainer pengampu, durasi jam, serta{" "}
            <strong className="text-blue-700">Penilaian</strong> transkrip. Pembuatan &amp; pengelolaan akun pengguna dilakukan terpisah di{" "}
            <Link href="/users" className="font-semibold text-blue-700 hover:underline">
              Manajemen Pengguna (/users)
            </Link>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {can("manage_users") && (
            <Link
              href="/users/create"
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-sm"
            >
              <Plus className="w-3.5 h-3.5 text-slate-600" />
              Buat Akun Pengguna
            </Link>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            onChange={handleImportCSV}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-sm"
            title="Impor kepesertaan modul dari file CSV"
          >
            <Upload className="w-3.5 h-3.5 text-blue-600" />
            Import Enrollment CSV
          </button>
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-sm"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            Export CSV / Excel (15 Kolom)
          </button>
          <button
            onClick={openAddModal}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            Daftarkan Peserta ke Modul
          </button>
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-3 ${feedbackBanner.type === "error"
            ? "bg-rose-50 border-rose-200 text-rose-800"
            : "bg-emerald-50 border-emerald-200 text-emerald-800"
            }`}
        >
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="underline text-[11px] shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Multi-Filter & Bulk Update Bar */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              placeholder="Cari Nama, No HP, Company, Modul..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
          >
            <option value="ALL">Semua Status</option>
            <option value="Completed">Completed</option>
            <option value="On Progress">On Progress</option>
            <option value="Pending">Pending</option>
            <option value="Suspended">Suspended</option>
            <option value="Failed">Failed</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          <select
            value={filterPlacement}
            onChange={(e) => setFilterPlacement(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
          >
            <option value="ALL">Semua System Operasi</option>
            {placements.map((p) => (
              <option key={p.id} value={p.id}>
                {p.placementName}
              </option>
            ))}
          </select>

          <select
            value={filterCompany}
            onChange={(e) => setFilterCompany(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white max-w-[170px]"
          >
            <option value="ALL">Semua Company</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.companyName}
              </option>
            ))}
          </select>

          <select
            value={filterMethod}
            onChange={(e) => setFilterMethod(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
          >
            <option value="ALL">Semua Metode</option>
            <option value="Offline">Offline</option>
            <option value="Online">Online</option>
            <option value="Hybrid">Hybrid</option>
          </select>

          <select
            value={filterModuleId}
            onChange={(e) => setFilterModuleId(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white max-w-[190px]"
          >
            <option value="ALL">Semua Modul</option>
            {modules.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.moduleCode} - {m.moduleTitle}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as "id_desc" | "name_asc" | "grade_desc" | "hours_desc"
              )
            }
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white font-semibold"
          >
            <option value="id_desc">Urut: Terbaru</option>
            <option value="name_asc">Urut: Nama A-Z</option>
            <option value="grade_desc">Urut: Nilai Tertinggi</option>
            <option value="hours_desc">Urut: Jam Terbanyak</option>
          </select>
        </div>

        {/* Bulk Status Update Action */}
        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2 bg-blue-50 px-3 py-1.5 rounded-xl border border-blue-200">
            <span className="text-xs font-bold text-blue-800 flex items-center gap-1">
              <CheckSquare className="w-3.5 h-3.5" />
              {selectedIds.length} Terpilih:
            </span>
            <select
              value={bulkStatusTarget}
              onChange={(e) =>
                setBulkStatusTarget(e.target.value as EnrollmentStatus)
              }
              className="rounded-lg border border-blue-200 px-2 py-1 text-xs font-semibold bg-white"
            >
              <option value="Completed">Set Completed</option>
              <option value="On Progress">Set On Progress</option>
              <option value="Pending">Set Pending</option>
              <option value="Cancelled">Set Cancelled</option>
            </select>
            <button
              onClick={handleBulkApply}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-3 py-1 rounded-lg"
            >
              Update Massal
            </button>
          </div>
        )}
      </div>

      {/* REGISTERED TRAINEE ACCOUNTS DIRECTORY (Participants from User Accounts) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600" />
              <span>Direktori Akun Peserta Siap Training ({registeredTraineeAccounts.length})</span>
            </h2>
            <p className="text-[11px] text-slate-500">
              Identitas akun berasal dari Manajemen Pengguna (`/users`). Pilih peserta di bawah untuk mendaftarkannya ke modul pelatihan.
            </p>
          </div>
          {can("manage_users") && (
            <Link
              href="/users"
              className="text-[11px] font-semibold text-blue-700 hover:underline"
            >
              Kelola di Manajemen Pengguna →
            </Link>
          )}
        </div>
        {registeredTraineeAccounts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Belum ada akun Trainee yang cocok dengan filter pencarian.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse whitespace-nowrap text-xs">
              <thead>
                <tr className="bg-slate-50/60 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">NIK</th>
                  <th className="py-2.5 px-4">Nama Peserta</th>
                  <th className="py-2.5 px-4">Username</th>
                  <th className="py-2.5 px-4">Jabatan &amp; Job Level</th>
                  <th className="py-2.5 px-4">System Operasi</th>
                  <th className="py-2.5 px-4">Status Modul</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {registeredTraineeAccounts.map((u) => {
                  const userEnrs = enrollments.filter((e) => e.traineeId === u.id);
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono text-slate-700">
                        {u.nikMasked || (
                          <span className="font-sans italic text-slate-400">Belum Diisi</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-900">
                        <div className="flex items-center gap-2">
                          <span>{u.fullName}</span>
                          {!u.isActive && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-semibold">
                              Nonaktif
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">
                        {u.username ? `@${u.username}` : u.email}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {getPositionName(u.jobPositionId)} •{" "}
                        <span className="font-semibold text-indigo-700">
                          {getLevelName(u.jobLevelId)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{getPlacementName(u.placementId)}</td>
                      <td className="py-2.5 px-4">
                        {userEnrs.length > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                            {userEnrs.length} Modul Terdaftar
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                            Belum Terdaftar di Modul
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openAddModalForUser(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Daftarkan ke Modul</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 15-COLUMN INTERACTIVE MATRIX TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold">
                <th className="py-3.5 px-3">
                  <input
                    type="checkbox"
                    checked={
                      filteredEnrollments.length > 0 &&
                      selectedIds.length === filteredEnrollments.length
                    }
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="py-3.5 px-3">Nama</th>
                <th className="py-3.5 px-3">Nomor Hp</th>
                <th className="py-3.5 px-3">Job Position</th>
                <th className="py-3.5 px-3">Job Level</th>
                <th className="py-3.5 px-3">System Operasi</th>
                <th className="py-3.5 px-3">Gender</th>
                <th className="py-3.5 px-3">Company</th>
                <th className="py-3.5 px-3">Training Name</th>
                <th className="py-3.5 px-3">Metode</th>
                <th className="py-3.5 px-3">Status</th>
                <th className="py-3.5 px-3">Trainer</th>
                <th className="py-3.5 px-3">Duration</th>
                <th className="py-3.5 px-3">Hours</th>
                <th className="py-3.5 px-3">Modul</th>
                <th className="py-3.5 px-3 text-center bg-blue-50 text-blue-900 border-x border-blue-200">
                  Penilaian (Klik Nilai)
                </th>
                <th className="py-3.5 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {paginatedEnrollments.map((enr) => (
                <tr key={enr.id} className="hover:bg-slate-50 transition">
                  <td className="py-3 px-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(enr.id)}
                      onChange={() => toggleSelectRow(enr.id)}
                    />
                  </td>
                  <td className="py-3 px-3 font-bold text-slate-900">
                    {enr.fullName}
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-600">
                    {enr.phoneNumber}
                  </td>
                  <td className="py-3 px-3 text-slate-800">
                    {getPositionName(enr.jobPositionId)}
                  </td>
                  <td className="py-3 px-3 text-slate-600">
                    {getLevelName(enr.jobLevelId)}
                  </td>
                  <td className="py-3 px-3 font-semibold text-slate-800">
                    {getPlacementName(enr.placementId)}
                  </td>
                  <td className="py-3 px-3">
                    {enr.gender === "Male" || enr.gender === "Female" ? (
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          enr.gender === "Male"
                            ? "bg-blue-50 text-blue-700"
                            : "bg-pink-50 text-pink-700"
                        }`}
                      >
                        {enr.gender}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">Belum Diisi</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-slate-700">
                    {getCompanyName(enr.companyId)}
                  </td>
                  <td className="py-3 px-3 font-medium text-slate-900 max-w-[200px] truncate">
                    {getTrainingTitle(enr.trainingNameId)}
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${enr.method === "Online"
                        ? "bg-cyan-100 text-cyan-800"
                        : "bg-indigo-100 text-indigo-800"
                        }`}
                    >
                      {enr.method}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${statusBadge(
                        enr.status
                      )}`}
                    >
                      {enr.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-slate-700">
                    {getUserName(enr.trainerId)}
                  </td>
                  <td className="py-3 px-3 font-semibold text-slate-800">
                    {enr.durationValue} {enr.durationUnit}
                  </td>
                  <td className="py-3 px-3 font-bold text-indigo-700">
                    {enr.hours} Jam
                  </td>
                  <td className="py-3 px-3 text-slate-700 max-w-[180px] truncate">
                    {getModuleTitle(enr.moduleId)}
                  </td>
                  <td className="py-3 px-3 text-center bg-blue-50/40">
                    <div className="inline-flex flex-col items-center gap-1">
                      <button
                        onClick={() => openTranscriptModal(enr)}
                        title="Klik untuk membuka Rincian Transkrip Quiz & Simulasi Input Skor"
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl font-extrabold text-xs border shadow-sm transition hover:scale-105 ${enr.isPassed
                          ? "bg-emerald-600 text-white border-emerald-700"
                          : "bg-amber-500 text-slate-950 border-amber-600"
                          }`}
                      >
                        <Award className="w-3.5 h-3.5" />
                        {enr.finalGrade}
                      </button>
                      {(() => {
                        const remedialRecs = assessmentSubmissions.filter(
                          (s) => s.enrollmentId === enr.id && s.isRemedial
                        );
                        if (remedialRecs.length === 0) return null;
                        const latest = remedialRecs[0];
                        return (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-300 text-[9px] font-extrabold whitespace-nowrap"
                            title={`Remedial ${latest.category}: Sebelum ${latest.scoreBefore ?? "-"} → Sesudah ${latest.scoreAfter ?? latest.score}`}
                          >
                            Remedial {latest.scoreBefore ?? "-"} → {latest.scoreAfter ?? latest.score}
                          </span>
                        );
                      })()}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => {
                          setDetailTargetId(enr.id);
                          setRevokeReasonInput("");
                        }}
                        className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                        title="Lihat Profil 360° Peserta, Presensi Batch & Manajemen Sertifikat"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => openProctoringModal(enr)}
                        className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100"
                        title="Audit Integritas Ujian & Riwayat Pelanggaran Alt-Tab (Anti-Cheat)"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          window.open(
                            `/print/raport?enrollmentId=${enr.id}`,
                            "_blank"
                          )
                        }
                        className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                        title="Cetak Raport Nilai Peserta (Buka Halaman Baru Tanpa Tampilan Website)"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      {(() => {
                        const rowElig = evaluateEnrollmentEligibility(enr.id);
                        const canInspectCert = Boolean(
                          enr.certificateStatus !== "revoked" &&
                          rowElig?.isEligibleForCertificate
                        );
                        return (
                          <button
                            disabled={!canInspectCert}
                            onClick={() => setInspectedCertEnrollmentId(enr.id)}
                            className="p-1.5 rounded-lg bg-amber-100 text-amber-800 hover:bg-amber-200 disabled:bg-slate-100 disabled:text-slate-300 disabled:cursor-not-allowed"
                            title={
                              canInspectCert
                                ? "Inspect & Cetak E-Sertifikat Resmi"
                                : "Sertifikat terkunci (lengkapi materi, lulus quiz & ujian, atau sertifikat dicabut)"
                            }
                          >
                            <BadgeCheck className="w-3.5 h-3.5" />
                          </button>
                        );
                      })()}
                      <button
                        onClick={() => openEditModal(enr)}
                        className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100"
                        title="Edit Baris"
                      >
                        <SquarePen className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={async () => {
                          const ok = await confirm({
                            title: `Hapus Data Peserta ${enr.fullName}?`,
                            message:
                              "Baris enrollment beserta progres dan keterkaitan raport peserta ini akan dihapus.",
                            confirmLabel: "Ya, Hapus Peserta",
                            variant: "danger",
                          });
                          if (!ok) return;
                          const r = deleteEnrollment(enr.id);
                          if (!r.ok && r.error) showBanner("error", r.error);
                          else showBanner("success", `Data ${enr.fullName} dihapus.`);
                        }}
                        className="p-1.5 border border-slate-200 bg-red-50 text-rose-600 hover:bg-red-100"
                        title="Hapus Baris"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination Strip */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div>
            Menampilkan <strong>{paginatedEnrollments.length}</strong> dari{" "}
            <strong>{filteredEnrollments.length}</strong> peserta
          </div>
          <div className="flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold"
            >
              <option value={10}>10 / hal</option>
              <option value={15}>15 / hal</option>
              <option value={25}>25 / hal</option>
              <option value={50}>50 / hal</option>
            </select>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white disabled:opacity-40 font-semibold"
            >
              Prev
            </button>
            <span className="font-mono font-bold">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white disabled:opacity-40 font-semibold"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* MODAL 1: FORM CRUD DATA USER (15 ATRIBUT EKSPLISIT) */}
      {crudModalOpen && (
        <ModalPortal
          onClose={() => setCrudModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 my-8">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingId
                    ? "Edit Kepesertaan Training & Evaluasi"
                    : "Daftarkan Peserta ke Modul Pelatihan"}
                </h2>
                <p className="text-xs text-slate-500">
                  Pilih akun pengguna yang sudah terdaftar atau sesuaikan parameter training modul, batch, metode, dan trainer.
                </p>
              </div>
              <button
                onClick={() => setCrudModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCrud} className="space-y-4 mt-4">
              {!editingId && users.length > 0 && (
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
                  <label className="block text-[11px] font-bold text-blue-900 uppercase mb-1">
                    Pilih dari Akun Pengguna Terdaftar (Opsional)
                  </label>
                  <select
                    value={selectedUserId}
                    onChange={(e) => {
                      const picked = users.find((u) => u.id === e.target.value);
                      applySelectedUserToForm(picked);
                    }}
                    className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                  >
                    <option value="">-- Ketik Manual atau Pilih Akun Peserta --</option>
                    {[...users]
                      .sort((a, b) => (a.role === "trainee" ? -1 : 1) - (b.role === "trainee" ? -1 : 1) || a.fullName.localeCompare(b.fullName))
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName} ({u.email}) — {u.role} • {getUserDivision(u)} • {getLevelName(u.jobLevelId)}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    1. Nama Lengkap
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nama Lengkap Peserta"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    2. Nomor Hp
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    6. Gender
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as GenderType | "")}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <option value="">Belum Diisi</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    3. Job Position (Select Box)
                  </label>
                  <select
                    value={jobPositionId}
                    onChange={(e) => setJobPositionId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <option value={0}>Belum Diisi</option>
                    {jobPositions
                      .filter((jp) => jp.isActive || jp.id === jobPositionId)
                      .map((jp) => (
                        <option key={jp.id} value={jp.id}>
                          {jp.positionName} {!jp.isActive ? "(Arsip)" : ""}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    4. Job Level (Select Box)
                  </label>
                  <select
                    value={jobLevelId}
                    onChange={(e) => setJobLevelId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <option value={0}>Belum Diisi</option>
                    {jobLevels
                      .filter((jl) => jl.isActive || jl.id === jobLevelId)
                      .map((jl) => (
                        <option key={jl.id} value={jl.id}>
                          {jl.levelName} {!jl.isActive ? "(Arsip)" : ""}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    5. Placement (Select Box)
                  </label>
                  <select
                    value={placementId}
                    onChange={(e) => setPlacementId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <option value={0}>Belum Diisi</option>
                    {placements
                      .filter((pl) => pl.isActive || pl.id === placementId)
                      .map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.placementName} {!pl.isActive ? "(Arsip)" : ""}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    7. Company (Select Box)
                  </label>
                  <select
                    value={companyId}
                    onChange={(e) => setCompanyId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <option value={0}>Belum Diisi</option>
                    {companies
                      .filter((c) => c.isActive || c.id === companyId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.companyName} {!c.isActive ? "(Arsip)" : ""}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    8. Training Name (Select Box)
                  </label>
                  <select
                    value={trainingNameId}
                    onChange={(e) => setTrainingNameId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    {trainingNames
                      .filter((t) => t.isActive || t.id === trainingNameId)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.trainingTitle} {!t.isActive ? "(Arsip)" : ""}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    9. Metode (Online / Offline)
                  </label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as TrainingMethod)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <option value="Offline">Offline</option>
                    <option value="Online">Online</option>
                    <option value="Hybrid">Hybrid</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    10. Status Peserta
                  </label>
                  <select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as EnrollmentStatus)
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
                  >
                    <option value="Completed">Completed</option>
                    <option value="On Progress">On Progress</option>
                    <option value="Pending">Pending</option>
                    <option value="Suspended">Suspended</option>
                    <option value="Failed">Failed</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    11. Trainer (Select Box)
                  </label>
                  <select
                    value={trainerId}
                    onChange={(e) => setTrainerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    {trainers.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.fullName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    14. Modul (Select Box)
                  </label>
                  <select
                    value={moduleId}
                    onChange={(e) => setModuleId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    {selectableEnrollmentModules.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.moduleCode} - {m.moduleTitle}{m.verificationStatus !== "Approved" ? ` (${m.verificationStatus})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Jadwal Batch (Opsional)
                  </label>
                  <select
                    value={scheduleId}
                    onChange={(e) => setScheduleId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <option value="">-- Belum Ditautkan ke Batch --</option>
                    {schedules
                      .filter((s) => s.scheduleStatus !== "Cancelled")
                      .map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.batchCode} ({s.startDate} • {s.method})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {modalError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">
                  {modalError}
                </div>
              )}

              {/* Attributes 12, 13 & 15: Duration -> Hours & Auto-Calculated Penilaian */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-2xl bg-indigo-50 border border-indigo-200">
                <div>
                  <label className="block text-xs font-bold text-indigo-950 uppercase mb-1">
                    12. Duration (Angka + Satuan)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      value={durationValue}
                      onChange={(e) =>
                        handleDurationValChange(Number(e.target.value))
                      }
                      className="w-20 rounded-xl border border-indigo-200 px-2.5 py-2 text-xs font-bold bg-white"
                      required
                    />
                    <select
                      value={durationUnit}
                      onChange={(e) =>
                        handleDurationUnitChange(
                          e.target.value as DurationUnitType
                        )
                      }
                      className="flex-1 rounded-xl border border-indigo-200 px-2.5 py-2 text-xs font-bold bg-white"
                    >
                      <option value="Hour">Hour (x1 Jam)</option>
                      <option value="Day">Day (x8 Jam)</option>
                      <option value="Month">Month (x160 Jam)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-indigo-950 uppercase mb-1">
                    13. Hours (Otomatis & Editable)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={hours}
                    onChange={(e) => setHours(Number(e.target.value))}
                    className="w-full rounded-xl border border-indigo-300 px-3 py-2 text-xs font-extrabold text-indigo-700 bg-white"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-indigo-950 uppercase mb-1">
                    15. Penilaian (Auto-Calculated)
                  </label>
                  <div className="w-full rounded-xl border border-emerald-400 bg-emerald-600 text-white px-3 py-2 text-sm font-extrabold flex items-center justify-between">
                    <span>Nilai Akhir:</span>
                    <span>{previewModalFinalGrade} / 100</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCrudModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
                >
                  Simpan ke Matriks Data User
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* MODAL 2: RINCIAN TRANSKRIP QUIZ & SIMULASI INPUT SKOR REAL-TIME */}
      {liveTranscriptTarget && (() => {
        const targetMod = modules.find((m) => m.id === liveTranscriptTarget.moduleId);
        const targetWeights =
          moduleWeights[liveTranscriptTarget.moduleId] || moduleWeights[1];
        const targetActiveCats =
          moduleEnabledCategories[liveTranscriptTarget.moduleId] || QUIZ_CATEGORIES;
        const targetSubs = assessmentSubmissions.filter(
          (s) =>
            s.enrollmentId === liveTranscriptTarget.id ||
            (s.moduleId === liveTranscriptTarget.moduleId &&
              s.participantName.trim().toLowerCase() ===
              liveTranscriptTarget.fullName.trim().toLowerCase())
        );
        const simEvalRows = buildTranscriptEvaluationRows({
          enrollment: { ...liveTranscriptTarget, quizScores: simScores },
          module: targetMod,
          quizPackages,
          weights: targetWeights,
          activeCategories: targetActiveCats,
          submissions: targetSubs,
        });
        const modPackages = quizPackages.filter(
          (p) =>
            p.moduleId === liveTranscriptTarget.moduleId ||
            (p.linkedModuleIds || []).includes(liveTranscriptTarget.moduleId)
        );
        const categoryRows = simEvalRows.filter((r) => r.kind === "category");
        const manualRows = simEvalRows.filter((r) => r.kind === "manual");
        const liveComputedFinal = computeWeightedGrade(
          simScores,
          targetWeights,
          liveTranscriptTarget.manualTranscriptEntries || []
        );

        return (
          <ModalPortal
            onClose={() => setTranscriptTarget(null)}
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600 flex items-center gap-1">
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Rincian Transkrip Quiz, Custom Judul &amp; Nilai Manual
                  </span>
                  <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                    {liveTranscriptTarget.fullName} —{" "}
                    {getModuleTitle(liveTranscriptTarget.moduleId)}
                  </h2>
                </div>
                <button
                  onClick={() => setTranscriptTarget(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                onSubmit={handleSaveTranscriptSimulation}
                className="space-y-4 mt-4"
              >
                <div className="space-y-2.5">
                  {categoryRows.map((row) => {
                    const cat = row.category as QuizCategory;
                    const remedialCatRec = assessmentSubmissions.find(
                      (s) =>
                        s.enrollmentId === liveTranscriptTarget.id &&
                        s.category === cat &&
                        s.isRemedial
                    );
                    const isEditingThisLabel = editingSimLabelCat === cat;
                    return (
                      <div
                        key={row.rowKey}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex-1 min-w-0">
                          {isEditingThisLabel ? (
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <input
                                type="text"
                                value={draftSimLabelText}
                                onChange={(e) => setDraftSimLabelText(e.target.value)}
                                placeholder={`Judul kustom ${cat}...`}
                                className="flex-1 min-w-[180px] rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-xs font-semibold outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  updateTranscriptCategoryLabel(
                                    liveTranscriptTarget.moduleId,
                                    cat,
                                    draftSimLabelText,
                                    liveTranscriptTarget.id
                                  );
                                  setEditingSimLabelCat(null);
                                  showBanner("success", `Judul transkrip "${cat}" diperbarui.`);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-semibold"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  updateTranscriptCategoryLabel(
                                    liveTranscriptTarget.moduleId,
                                    cat,
                                    "",
                                    liveTranscriptTarget.id
                                  );
                                  setEditingSimLabelCat(null);
                                }}
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px]"
                              >
                                Reset
                              </button>
                            </div>
                          ) : (
                            <div className="text-xs font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                              <span>{row.displayTitle}</span>
                              <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 text-[10px] font-medium">
                                {cat}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSimLabelCat(cat);
                                  setDraftSimLabelText(row.displayTitle);
                                }}
                                className="inline-flex items-center gap-1 text-[10px] text-blue-600 hover:underline font-semibold"
                              >
                                <SquarePen className="w-3 h-3" />
                                Customize Judul
                              </button>
                              {remedialCatRec && (
                                <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200 text-[10px] font-semibold">
                                  Remedial #{remedialCatRec.remedialNumber || 1}:{" "}
                                  {remedialCatRec.scoreBefore ?? "-"} →{" "}
                                  {remedialCatRec.scoreAfter ?? remedialCatRec.score}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Bobot Efektif: <strong>{row.effectiveWeightPct}%</strong> → Kontribusi:{" "}
                            <strong className="text-blue-700">
                              +{row.contribution.toFixed(2)}
                            </strong>
                          </div>
                        </div>
                        <div className="w-28 shrink-0">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={simScores[cat]}
                            onChange={(e) =>
                              setSimScores((prev) => ({
                                ...prev,
                                [cat]: Number(e.target.value),
                              }))
                            }
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-extrabold text-center bg-white"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Manual Grade Entries Section */}
                <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-slate-900">
                      Nilai Manual Tambahan ({manualRows.length})
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Tambah penilaian manual dengan judul quiz/tugas kustom
                    </span>
                  </div>

                  {manualRows.length > 0 && (
                    <div className="space-y-2">
                      {manualRows.map((mrow) => (
                        <div
                          key={mrow.rowKey}
                          className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">
                              {mrow.displayTitle}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {mrow.categoryLabel} • Bobot: {mrow.effectiveWeightPct}% • Kontribusi:{" "}
                              <strong className="text-blue-700">
                                +{mrow.contribution.toFixed(2)}
                              </strong>
                              {mrow.manualEntry?.note ? ` • ${mrow.manualEntry.note}` : ""}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-900 font-bold tabular-nums">
                              {mrow.score}
                            </span>
                            {mrow.manualEntry && (
                              <button
                                type="button"
                                onClick={() => {
                                  deleteManualTranscriptEntry(
                                    liveTranscriptTarget.id,
                                    mrow.manualEntry!.id
                                  );
                                  showBanner("success", "Item nilai manual dihapus.");
                                }}
                                className="p-1.5 rounded-lg border border-slate-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                                title="Hapus nilai manual"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {modPackages.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-slate-600">
                        Judul Quiz/Tugas Modul:
                      </span>
                      {modPackages.map((pkg) => (
                        <button
                          key={pkg.id}
                          type="button"
                          onClick={() => {
                            setManualEntryTitle(pkg.title);
                            setManualEntryCategory(pkg.category);
                          }}
                          className="px-2 py-0.5 rounded-full bg-white hover:bg-blue-100 border border-blue-200 text-[10px] font-medium text-blue-700"
                        >
                          + {pkg.title}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={manualEntryTitle}
                      onChange={(e) => setManualEntryTitle(e.target.value)}
                      placeholder="Judul penilaian/tugas manual..."
                      className="sm:col-span-5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                    <select
                      value={manualEntryCategory}
                      onChange={(e) =>
                        setManualEntryCategory(
                          e.target.value as QuizCategory | "Manual Lainnya"
                        )
                      }
                      className="sm:col-span-3 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {QUIZ_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="Manual Lainnya">Manual Lainnya</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={manualEntryWeight}
                      onChange={(e) => setManualEntryWeight(Number(e.target.value))}
                      title="Bobot (%)"
                      placeholder="Bobot %"
                      className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs text-center font-semibold"
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={manualEntryScore}
                      onChange={(e) => setManualEntryScore(Number(e.target.value))}
                      title="Nilai (0-100)"
                      placeholder="Nilai"
                      className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs text-center font-bold"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={manualEntryNote}
                      onChange={(e) => setManualEntryNote(e.target.value)}
                      placeholder="Catatan penilaian manual (opsional)..."
                      className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const res = upsertManualTranscriptEntry(liveTranscriptTarget.id, {
                          title: manualEntryTitle,
                          category: manualEntryCategory,
                          weight: manualEntryWeight,
                          score: manualEntryScore,
                          note: manualEntryNote,
                        });
                        if (!res.ok) {
                          showBanner("error", res.error || "Judul wajib diisi.");
                          return;
                        }
                        setManualEntryTitle("");
                        setManualEntryNote("");
                        showBanner("success", "Nilai manual ditambahkan ke transkrip.");
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold inline-flex items-center justify-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Nilai Manual</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Catatan Evaluasi Trainer
                  </label>
                  <input
                    type="text"
                    value={simFeedback}
                    onChange={(e) => setSimFeedback(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>

                {/* Live Calculated Final Grade Banner */}
                <div className="p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-400">
                      Hasil Perhitungan Real-Time (Σ Skor × Bobot):
                    </div>
                    <div className="text-sm font-bold text-emerald-400">
                      Passing Grade Modul: {targetMod?.passingGrade || 75}
                    </div>
                  </div>
                  <div className="text-3xl font-extrabold text-white tabular-nums">
                    {liveComputedFinal}
                  </div>
                </div>

                {/* Cetak Raport & E-Sertifikat Cepat (Buka Tab Baru Bersih) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-2.5">
                  <div>
                    <div className="text-xs font-bold text-slate-800">
                      Dokumen Resmi Hasil Evaluasi Peserta
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Buka halaman baru untuk cetak PDF dokumen tanpa menyertakan elemen UI website.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        window.open(
                          `/print/raport?enrollmentId=${liveTranscriptTarget.id}`,
                          "_blank"
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition"
                    >
                      <Printer className="w-3 h-3 text-amber-400" />
                      <span>Cetak Raport</span>
                    </button>
                    {(() => {
                      const modalElig = evaluateEnrollmentEligibility(liveTranscriptTarget.id);
                      const canInspectModalCert = Boolean(
                        liveTranscriptTarget.certificateStatus !== "revoked" &&
                        modalElig?.isEligibleForCertificate
                      );
                      return (
                        <button
                          type="button"
                          disabled={!canInspectModalCert}
                          onClick={() => setInspectedCertEnrollmentId(liveTranscriptTarget.id)}
                          title={
                            canInspectModalCert
                              ? "Inspect dan cetak E-Sertifikat resmi peserta"
                              : "Sertifikat hanya terbuka jika materi selesai, seluruh quiz & ujian lulus, dan nilai memenuhi KKM"
                          }
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-sm transition"
                        >
                          <BadgeCheck className="w-3 h-3" />
                          <span>Inspect Sertifikat</span>
                        </button>
                      );
                    })()}
                  </div>
                </div>

                {/* Proctoring & Anti-Cheat Summary Card */}
                <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center font-bold text-xs shadow-sm">
                      <ShieldCheck />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-amber-950">
                        Audit Integritas Anti-Cheat Proctoring
                      </div>
                      <div className="text-[11px] text-amber-800">
                        Fullscreen otomatis & deteksi Alt+Tab terekam dalam profil pengguna.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openProctoringModal(liveTranscriptTarget)}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-sm flex items-center gap-1.5 transition"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    Lihat Riwayat
                  </button>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setTranscriptTarget(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
                  >
                    Terapkan Skor & Update Penilaian Seketika
                  </button>
                </div>
              </form>
            </div>
          </ModalPortal>
        );
      })()}

      {/* MODAL 3: AUDIT INTEGRITAS & DETEKSI KECURANGAN UJIAN (PROCTORING AUDIT LOG) */}
      {proctoringModalTarget && (
        <ModalPortal
          onClose={() => setProctoringModalTargetId(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 my-8">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Audit Integritas Ujian & Deteksi Alt-Tab
                  </h3>
                  <p className="text-xs text-slate-500">
                    Peserta: <strong className="text-slate-800">{proctoringModalTarget.fullName}</strong> • {getPlacementName(proctoringModalTarget.placementId)} ({getCompanyName(proctoringModalTarget.companyId)})
                  </p>
                </div>
              </div>
              <button
                onClick={() => setProctoringModalTargetId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const violations = proctoringModalTarget.proctoringViolations || [];
              const integrityScore = Math.max(0, 100 - violations.length * 10);
              return (
                <div className="space-y-4 my-5">
                  {/* Summary Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Skor Integritas
                      </div>
                      <div className="text-2xl font-black text-slate-900 mt-1 flex items-baseline gap-1">
                        <span>{integrityScore}%</span>
                        <span className={`text-[11px] font-semibold ${integrityScore >= 80 ? "text-emerald-600" : "text-amber-600"}`}>
                          {integrityScore >= 80 ? "Tinggi" : "Perlu Perhatian"}
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                        Insiden Kecurangan
                      </div>
                      <div className="text-2xl font-black text-amber-700 mt-1 flex items-baseline gap-1">
                        <span>{violations.length}</span>
                        <span className="text-[11px] font-semibold text-slate-500">Terdeteksi</span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                        Sistem Proctoring
                      </div>
                      <div className="text-xs font-extrabold text-emerald-800 mt-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        Deteksi Tab &amp; Fokus Aktif
                      </div>
                    </div>
                  </div>

                  {/* Protocol Note */}
                  <div className="p-3 rounded-xl bg-slate-900 text-slate-200 text-xs flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-bold text-white">Protokol Anti-Kecurangan Aktif:</div>
                      <p className="text-[11px] text-slate-300">
                        Saat peserta mengerjakan evaluasi Pilihan Ganda di Portal Trainee, tindakan berpindah tab atau keluar fokus jendela otomatis tercatat ke riwayat peserta.
                      </p>
                    </div>
                  </div>

                  {/* Violations List */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                      <span>Log Kronologis Pelanggaran ({violations.length}):</span>
                      {violations.length > 0 && (
                        <button
                          onClick={handleClearProctoringViolations}
                          className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 hover:underline"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset Riwayat Pelanggaran
                        </button>
                      )}
                    </div>

                    {violations.length === 0 ? (
                      <div className="p-6 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                        <div className="text-xs font-bold text-emerald-800">
                          ✓ Tidak ada riwayat kecurangan terdeteksi
                        </div>
                        <div className="text-[11px] text-emerald-600 mt-0.5">
                          Peserta mengerjakan seluruh evaluasi secara tertib.
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {violations.map((v) => (
                          <div
                            key={v.id}
                            className="p-3 rounded-xl bg-rose-50/60 border border-rose-200/90 flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                          >
                            <div className="space-y-1">
                              <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-extrabold text-[10px]">
                                Pelanggaran Fokus / Tab
                              </span>
                              <p className="text-xs text-slate-700 font-medium">{v.type}</p>
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 whitespace-nowrap self-start">
                              {v.timestamp}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setProctoringModalTargetId(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm"
              >
                Tutup Audit Integritas
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* MODAL 4: PROFIL 360° PESERTA, PROGRES, SUBMISSION & MANAJEMEN SERTIFIKAT */}
      {detailTarget && (() => {
        const linkedBatch =
          (detailTarget.scheduleId
            ? schedules.find((s) => s.id === detailTarget.scheduleId)
            : undefined) ||
          schedules.find((s) =>
            (s.participantEnrollmentIds || []).includes(detailTarget.id)
          );
        const modMats = materials.filter((m) => m.moduleId === detailTarget.moduleId);
        const doneCount = (detailTarget.completedMaterialIds || []).length;
        const elig = evaluateEnrollmentEligibility(detailTarget.id);
        const subs = assessmentSubmissions.filter(
          (s) =>
            s.enrollmentId === detailTarget.id ||
            (s.moduleId === detailTarget.moduleId &&
              s.participantName.toLowerCase() === detailTarget.fullName.toLowerCase())
        );

        return (
          <ModalPortal
            onClose={() => setDetailTargetId(null)}
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-5 text-xs">
              <div className="flex items-start justify-between border-b border-slate-200 pb-3">
                <div>
                  <span className="text-[10px] font-extrabold uppercase text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
                    Profil Terintegrasi 360° • Enrollment #{detailTarget.id}
                  </span>
                  <h3 className="text-lg font-black text-slate-900 mt-1">
                    {detailTarget.fullName}
                  </h3>
                  <p className="text-slate-500">
                    {getCompanyName(detailTarget.companyId)} • {getPlacementName(detailTarget.placementId)} •{" "}
                    {getPositionName(detailTarget.jobPositionId)} ({getLevelName(detailTarget.jobLevelId)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailTargetId(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Status</div>
                  <div className="font-black text-slate-900 mt-0.5">{detailTarget.status}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Nilai Akhir</div>
                  <div className="font-black text-blue-700 mt-0.5 font-mono">
                    {detailTarget.finalGrade.toFixed(1)} ({detailTarget.isPassed ? "Lulus" : "Belum"})
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Materi Selesai</div>
                  <div className="font-black text-slate-900 mt-0.5 font-mono">
                    {doneCount} / {modMats.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Presensi Batch</div>
                  <div className="font-black text-slate-900 mt-0.5">
                    {linkedBatch ? (
                      <Link href={`/schedule/${linkedBatch.id}`} className="text-blue-700 hover:underline">
                        {linkedBatch.batchCode}:{" "}
                        {linkedBatch.attendanceMap?.[detailTarget.id]?.status || "Belum Dicatat"}
                      </Link>
                    ) : (
                      "Belum terjadwal"
                    )}
                  </div>
                </div>
              </div>

              {elig && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="font-bold text-slate-800">
                    Validasi Kelayakan Kelulusan &amp; E-Sertifikat Aktual:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {elig.requirements.map((req) => (
                      <div
                        key={req.key}
                        className="p-2 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <span className={req.met ? "text-emerald-700 font-bold" : "text-rose-700 font-bold"}>
                          {req.met ? "✓" : "✕"} {req.label}
                        </span>
                        <span className="text-[11px] text-slate-500">{req.detail}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Certificate Issue / Revoke Controls */}
              <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <BadgeCheck className="w-4 h-4 text-amber-600" />
                      <span>Status E-Sertifikat: {detailTarget.certificateNumber || "Belum Terbit"}</span>
                    </div>
                    {detailTarget.certificateStatus === "revoked" && (
                      <div className="text-rose-700 font-semibold mt-0.5">
                        DICABUT ({detailTarget.certificateRevokedAt}): {detailTarget.certificateRevokedReason}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {elig?.isEligibleForCertificate && (
                      <button
                        type="button"
                        onClick={() => setInspectedCertEnrollmentId(detailTarget.id)}
                        className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold inline-flex items-center gap-1"
                      >
                        <Award className="w-3 h-3" />
                        Inspect Sertifikat
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const r = reissueCertificate(detailTarget.id);
                        showBanner(
                          r.ok ? "success" : "error",
                          r.ok
                            ? "E-Sertifikat berhasil diterbitkan / diaktifkan kembali."
                            : r.error || "Syarat kelulusan belum terpenuhi."
                        );
                      }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Terbitkan / Aktifkan Sertifikat
                    </button>
                  </div>
                </div>

                {detailTarget.certificateNumber &&
                  detailTarget.certificateStatus !== "revoked" && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-amber-200">
                      <input
                        type="text"
                        value={revokeReasonInput}
                        onChange={(e) => setRevokeReasonInput(e.target.value)}
                        placeholder="Alasan pencabutan sertifikat (jika ada pelanggaran)..."
                        className="flex-1 min-w-[200px] rounded-xl border border-amber-200 bg-white px-3 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirm({
                            title: `Cabut Sertifikat ${detailTarget.certificateNumber}?`,
                            message: `Sertifikat atas nama ${detailTarget.fullName} akan langsung ditandai REVOKED pada halaman verifikasi publik.`,
                            confirmLabel: "Cabut Sertifikat",
                            variant: "danger",
                          });
                          if (!ok) return;
                          const r = revokeCertificate(
                            detailTarget.id,
                            revokeReasonInput || "Dicabut oleh pengelola Training Center."
                          );
                          showBanner(
                            r.ok ? "success" : "error",
                            r.ok ? "Sertifikat berhasil dicabut (Revoked)." : r.error || "Gagal mencabut."
                          );
                        }}
                        className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        <Ban className="w-3 h-3" />
                        Cabut Sertifikat
                      </button>
                    </div>
                  )}
              </div>

              {/* Submission History */}
              <div className="space-y-1.5">
                <div className="font-bold text-slate-800">
                  Riwayat Evaluasi &amp; Submission ({subs.length}):
                </div>
                {subs.length === 0 ? (
                  <p className="text-slate-500">Belum ada submission quiz/exam.</p>
                ) : (
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                    {subs.map((s) => (
                      <div
                        key={s.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <div>
                          <strong>{s.category}</strong> • Skor:{" "}
                          <span className="font-mono font-bold">{s.score}</span>{" "}
                          {s.isRemedial ? "(Remedial)" : ""}{" "}
                          {s.reviewStatus === "pending_review" ? "• Menunggu Koreksi" : ""}
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">
                          {s.submittedAt}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </ModalPortal>
        );
      })()}

      {/* Certificate Inspector Modal */}
      {inspectedCertEnrollmentId !== null && (() => {
        const targetEnr = enrollments.find((e) => e.id === inspectedCertEnrollmentId);
        const targetElig = targetEnr ? evaluateEnrollmentEligibility(targetEnr.id) : null;
        if (!targetEnr || !targetElig) return null;
        const targetMod = modules.find((m) => m.id === targetEnr.moduleId);
        return (
          <CertificateInspectorModal
            enrollment={targetEnr}
            module={targetMod}
            eligibility={targetElig}
            companyName={getCompanyName(targetEnr.companyId)}
            trainerName={getUserName(targetEnr.trainerId)}
            onClose={() => setInspectedCertEnrollmentId(null)}
          />
        );
      })()}
    </div>
  );
}

