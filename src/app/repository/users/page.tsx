"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  KeyRound,
  ShieldAlert,
  SquarePen,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import {
  BulkUserImportRowInput,
  GenderType,
  ROLE_METADATA,
  UserAccount,
  UserRole,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  canAccessRepositoryGroup,
  getEntityRelationSummary,
  paginateItems,
} from "@/lib/lms-repository";
import {
  appendDefaultEmailDomain,
  buildAutoEmailFromName,
  parseDelimitedText,
  sanitizeCsvCell,
  validateEmail,
} from "@/lib/lms-validation";
import {
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryDetailDrawer,
  RepositoryModalForm,
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
  SearchableSelect,
} from "@/components/repository";
import { ModalPortal } from "@/components/ui/ModalPortal";

interface ParsedBulkUserPreview {
  rowNum: number;
  status: "valid" | "skip_duplicate" | "error";
  reason?: string;
  payload: BulkUserImportRowInput;
  roleLabel: string;
  isActiveResolved: boolean;
  passwordMode: "custom" | "default";
}

function resolvePreviewRole(raw: string): UserRole | null {
  const norm = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!norm || norm === "trainee" || norm === "peserta") return "trainee";
  if (norm === "trainer" || norm === "instruktur" || norm === "pengajar") return "trainer";
  if (norm === "admin" || norm === "admin_operasional") return "admin";
  if (
    norm === "kepala_admin" ||
    norm === "head_admin" ||
    norm === "kepalaadmin" ||
    norm === "kepala"
  ) {
    return "kepala_admin";
  }
  return null;
}

function resolvePreviewActive(raw: string): boolean {
  const norm = raw.trim().toLowerCase();
  if (
    norm === "nonaktif" ||
    norm === "non-aktif" ||
    norm === "inactive" ||
    norm === "false" ||
    norm === "0" ||
    norm === "tidak"
  ) {
    return false;
  }
  return true;
}

function resolvePreviewGender(raw: string): GenderType {
  const norm = raw.trim().toLowerCase();
  if (norm === "female" || norm === "perempuan" || norm === "p" || norm === "wanita") {
    return "Female";
  }
  return "Male";
}

const HEADER_ALIAS_MAP: Record<string, keyof BulkUserImportRowInput> = {
  nama: "fullName",
  "nama lengkap": "fullName",
  fullname: "fullName",
  full_name: "fullName",
  name: "fullName",
  email: "email",
  "email akun": "email",
  "no hp": "phoneNumber",
  no_hp: "phoneNumber",
  hp: "phoneNumber",
  telepon: "phoneNumber",
  phone: "phoneNumber",
  phonenumber: "phoneNumber",
  phone_number: "phoneNumber",
  role: "role",
  peran: "role",
  gender: "gender",
  "jenis kelamin": "gender",
  perusahaan: "company",
  company: "company",
  "system operasi": "placement",
  systemoperasi: "placement",
  cabang: "placement",
  penempatan: "placement",
  placement: "placement",
  lokasi: "placement",
  jabatan: "jobPosition",
  posisi: "jobPosition",
  position: "jobPosition",
  jobposition: "jobPosition",
  level: "jobLevel",
  "level jabatan": "jobLevel",
  joblevel: "jobLevel",
  status: "isActive",
  aktif: "isActive",
  isactive: "isActive",
  password: "password",
  "kata sandi": "password",
  sandi: "password",
};

const BULK_SAMPLE_CSV = [
  "Nama Lengkap,Email,No HP,Role,Gender,Perusahaan,System Operasi,Jabatan,Level,Status,Password",
  "Andi Wijaya,andi.wijaya@lms-ops.id,081234567890,trainee,Male,Megavision,Bandung Pusat,Teknisi FTTH,Junior,Aktif,Password123!",
  "Dewi Lestari,dewi.lestari@lms-ops.id,081298765432,trainer,Female,Megavision,Bandung Timur,Senior Trainer FTTH,Senior,Aktif,",
  "Bambang Prasetyo,bambang.nonaktif@lms-ops.id,081311223344,trainee,Male,Megavision,Cimahi,Teknisi OSP,Junior,Nonaktif,Rahasia123",
].join("\n");

export default function RepositoryUsersPage() {
  const store = useLMS();
  const { notify, confirm } = useFeedback();
  const {
    currentUser,
    isStoreHydrated,
    users,
    companies,
    placements,
    jobPositions,
    jobLevels,
    addUserAccount,
    updateUserAccount,
    toggleUserStatus,
    bulkUpdateUserStatus,
    deleteUserAccount,
    bulkDeleteUsers,
    importUsersBatch,
    getCompanyName,
    getPlacementName,
    getPositionName,
    getLevelName,
    getUserDivision,
  } = store;

  const allowed = canAccessRepositoryGroup(currentUser.role, "users");
  const isKepalaAdmin = currentUser.role === "kepala_admin";

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [companyFilter, setCompanyFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [emailManuallyEdited, setEmailManuallyEdited] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("trainee");
  const [gender, setGender] = useState<GenderType>("Male");
  const [isActiveField, setIsActiveField] = useState<boolean>(true);
  const [companyId, setCompanyId] = useState<number>(1);
  const [placementId, setPlacementId] = useState<number>(1);
  const [jobPositionId, setJobPositionId] = useState<number>(1);
  const [jobLevelId, setJobLevelId] = useState<number>(1);
  const [initialSig, setInitialSig] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  // Bulk import modal states
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkRawText, setBulkRawText] = useState("");
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const bulkFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const r = p.get("role");
    const insp = p.get("inspect");
    if (r) setRoleFilter(r);
    if (insp) setDetailUserId(insp);
  }, []);

  const activeKepalaCount = useMemo(
    () => users.filter((u) => u.role === "kepala_admin" && u.isActive).length,
    [users]
  );

  const otherUserEmails = useMemo(
    () =>
      new Set(
        users
          .filter((u) => u.id !== editingUserId)
          .map((u) => u.email.toLowerCase())
      ),
    [users, editingUserId]
  );

  const isLockedKepala = (u: UserAccount) =>
    u.role === "kepala_admin" && !isKepalaAdmin;

  const isLastActiveKepala = (u: UserAccount) =>
    u.role === "kepala_admin" && u.isActive && activeKepalaCount <= 1;

  const isRowSelectable = (u: UserAccount) =>
    u.id !== currentUser.id && !isLockedKepala(u);

  const effectiveSelectedIds = useMemo(() => {
    const allowedSet = new Set(users.filter(isRowSelectable).map((u) => u.id));
    return selectedUserIds.filter((id) => allowedSet.has(id));
  }, [users, selectedUserIds, currentUser.id, isKepalaAdmin]);

  const snapshot = useMemo(
    () => ({
      schemaVersion: 2,
      users: store.users,
      companies: store.companies,
      placements: store.placements,
      jobPositions: store.jobPositions,
      jobLevels: store.jobLevels,
      trainingNames: store.trainingNames,
      modules: store.modules,
      materials: store.materials,
      moduleEnabledCategories: store.moduleEnabledCategories,
      moduleWeights: store.moduleWeights,
      moduleWeightModes: store.moduleWeightModes,
      schedules: store.schedules,
      quizPackages: store.quizPackages,
      mcQuestions: store.mcQuestions,
      essayPrompts: store.essayPrompts,
      caseTasks: store.caseTasks,
      crosswordClues: store.crosswordClues,
      sopGames: store.sopGames,
      assessmentSubmissions: store.assessmentSubmissions,
      enrollments: store.enrollments,
      reports: store.reports,
      auditLogs: store.auditLogs,
      tieredPrograms: store.tieredPrograms,
      personalNotesByUserMaterial: store.personalNotesByUserMaterial,
    }),
    [store]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (statusFilter === "ACTIVE" && !u.isActive) return false;
      if (statusFilter === "ARCHIVED" && u.isActive) return false;
      if (companyFilter !== "ALL" && String(u.companyId) !== companyFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phoneNumber.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q) ||
        getCompanyName(u.companyId).toLowerCase().includes(q) ||
        getPlacementName(u.placementId).toLowerCase().includes(q) ||
        getPositionName(u.jobPositionId).toLowerCase().includes(q)
      );
    });
    const sorted = [...list].sort((a, b) => {
      if (sortBy === "role") return a.role.localeCompare(b.role);
      if (sortBy === "createdAt") return a.createdAt.localeCompare(b.createdAt);
      if (sortBy === "status") return Number(b.isActive) - Number(a.isActive);
      return a.fullName.localeCompare(b.fullName);
    });
    return sortDir === "desc" ? sorted.reverse() : sorted;
  }, [
    users,
    search,
    roleFilter,
    statusFilter,
    companyFilter,
    sortBy,
    sortDir,
    getCompanyName,
    getPlacementName,
    getPositionName,
  ]);

  const paged = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const detailUser = useMemo(
    () => (detailUserId ? users.find((u) => u.id === detailUserId) || null : null),
    [users, detailUserId]
  );

  const detailRel = useMemo(
    () =>
      detailUser ? getEntityRelationSummary(snapshot, "user", detailUser.id) : null,
    [snapshot, detailUser]
  );

  const bulkPreviews = useMemo<ParsedBulkUserPreview[]>(() => {
    const matrix = parseDelimitedText(bulkRawText);
    if (matrix.length === 0) return [];

    const firstRowLower = matrix[0].map((c) => c.toLowerCase().trim());
    const hasHeader = firstRowLower.some(
      (c) =>
        c === "email" ||
        c === "email akun" ||
        c === "nama" ||
        c === "nama lengkap" ||
        c === "fullname" ||
        c === "full_name"
    );

    const headerKeys: Array<keyof BulkUserImportRowInput | null> = hasHeader
      ? firstRowLower.map((h) => HEADER_ALIAS_MAP[h] || null)
      : [
          "fullName",
          "email",
          "phoneNumber",
          "role",
          "gender",
          "company",
          "placement",
          "jobPosition",
          "jobLevel",
          "isActive",
          "password",
        ];

    const dataRows = hasHeader ? matrix.slice(1) : matrix;
    const existingEmails = new Set(users.map((u) => u.email.toLowerCase()));
    const seenBatchEmails = new Set<string>();

    return dataRows.map((cells, idx) => {
      const rowObj: Record<string, string> = {};
      headerKeys.forEach((key, colIdx) => {
        if (!key) return;
        const val = cells[colIdx];
        if (val !== undefined) rowObj[key] = val;
      });

      const fullNameVal = (rowObj.fullName || "").trim();
      const rawEmailVal = (rowObj.email || "").trim();
      const usedEmails = new Set([...existingEmails, ...seenBatchEmails]);
      const resolvedEmailVal = rawEmailVal
        ? appendDefaultEmailDomain(rawEmailVal)
        : fullNameVal.length >= 2
          ? buildAutoEmailFromName(fullNameVal, usedEmails)
          : "";
      const emailCheck = validateEmail(resolvedEmailVal);
      const roleVal = resolvePreviewRole(rowObj.role || "trainee");
      const activeBool = resolvePreviewActive(rowObj.isActive || "Aktif");
      const genderVal = resolvePreviewGender(rowObj.gender || "Male");
      const pwVal = (rowObj.password || "").trim();

      const payload: BulkUserImportRowInput = {
        fullName: fullNameVal,
        email: emailCheck.data || (rowObj.email || "").trim().toLowerCase(),
        phoneNumber: (rowObj.phoneNumber || "").trim() || "0812",
        role: roleVal || (rowObj.role || "trainee"),
        gender: genderVal,
        company: (rowObj.company || "").trim() || undefined,
        placement: (rowObj.placement || "").trim() || undefined,
        jobPosition: (rowObj.jobPosition || "").trim() || undefined,
        jobLevel: (rowObj.jobLevel || "").trim() || undefined,
        isActive: activeBool,
        password: pwVal || undefined,
      };

      const baseMeta = {
        rowNum: idx + 1,
        payload,
        roleLabel: roleVal ? ROLE_METADATA[roleVal]?.label || roleVal : String(rowObj.role || "-"),
        isActiveResolved: activeBool,
        passwordMode: (pwVal ? "custom" : "default") as "custom" | "default",
      };

      if (fullNameVal.length < 2) {
        return { ...baseMeta, status: "error", reason: "Nama min. 2 karakter" };
      }
      if (!emailCheck.ok || !emailCheck.data) {
        return { ...baseMeta, status: "error", reason: emailCheck.error || "Email tidak valid" };
      }
      if (existingEmails.has(emailCheck.data) || seenBatchEmails.has(emailCheck.data)) {
        return { ...baseMeta, status: "skip_duplicate", reason: "Email sudah terdaftar / duplikat" };
      }
      if (!roleVal) {
        return { ...baseMeta, status: "error", reason: `Role "${rowObj.role}" tidak dikenal` };
      }
      if (roleVal === "kepala_admin" && !isKepalaAdmin) {
        return { ...baseMeta, status: "error", reason: "Hanya Kepala Admin dapat membuat Kepala Admin" };
      }
      if (pwVal.length > 0 && pwVal.length < 6) {
        return { ...baseMeta, status: "error", reason: "Password min. 6 karakter" };
      }

      seenBatchEmails.add(emailCheck.data);
      return { ...baseMeta, status: "valid" };
    });
  }, [bulkRawText, users, isKepalaAdmin]);

  const validBulkRows = useMemo(
    () => bulkPreviews.filter((p) => p.status === "valid").map((p) => p.payload),
    [bulkPreviews]
  );

  const openCreateModal = () => {
    const cId = companies.find((c) => c.isActive)?.id || 1;
    const pId = placements.find((p) => p.isActive)?.id || 1;
    const posId = jobPositions.find((p) => p.isActive)?.id || 1;
    const lvlId = jobLevels.find((l) => l.isActive)?.id || 1;
    setEditingUserId(null);
    setFormError(null);
    setFullName("");
    setEmail("");
    setEmailManuallyEdited(false);
    setPhoneNumber("");
    setPassword("");
    setRole("trainee");
    setGender("Male");
    setIsActiveField(true);
    setCompanyId(cId);
    setPlacementId(pId);
    setJobPositionId(posId);
    setJobLevelId(lvlId);
    setInitialSig(`|||trainee|Male|true|${cId}|${pId}|${posId}|${lvlId}`);
    setModalOpen(true);
  };

  const openEditModal = (u: UserAccount) => {
    setEditingUserId(u.id);
    setFormError(null);
    setFullName(u.fullName);
    setEmail(u.email);
    setEmailManuallyEdited(true);
    setPhoneNumber(u.phoneNumber);
    setPassword("");
    setRole(u.role);
    setGender(u.gender);
    setIsActiveField(u.isActive);
    setCompanyId(u.companyId);
    setPlacementId(u.placementId);
    setJobPositionId(u.jobPositionId);
    setJobLevelId(u.jobLevelId);
    setInitialSig(
      `${u.fullName}|${u.email}|${u.phoneNumber}||${u.role}|${u.gender}|${u.isActive}|${u.companyId}|${u.placementId}|${u.jobPositionId}|${u.jobLevelId}`
    );
    setModalOpen(true);
  };

  const handleToggleActive = async (u: UserAccount) => {
    if (isLastActiveKepala(u)) {
      notify({
        type: "error",
        title: "Operasi Ditolak",
        message: "Sistem wajib memiliki minimal 1 akun Kepala Admin yang aktif.",
        category: "Pengguna",
      });
      return;
    }
    const ok = await confirm({
      title: `${u.isActive ? "Nonaktifkan" : "Aktifkan"} Akun ${u.fullName}?`,
      message: u.isActive
        ? "Akun nonaktif langsung terputus sesinya dan tidak dapat login ke portal, namun seluruh riwayat pembelajaran dan nilai tetap tersimpan."
        : "Akun akan diaktifkan kembali sehingga dapat login sesuai role yang ditetapkan.",
      confirmLabel: u.isActive ? "Ya, Nonaktifkan" : "Ya, Aktifkan",
      variant: u.isActive ? "warning" : "default",
    });
    if (!ok) return;
    const res = toggleUserStatus(u.id);
    if (res.ok) {
      notify({
        type: "success",
        title: "Status Akun Diperbarui",
        message: `Akun ${u.fullName} kini ${u.isActive ? "Nonaktif" : "Aktif"}.`,
        category: "Pengguna",
      });
    } else if (res.error) {
      notify({
        type: "error",
        title: "Operasi Ditolak",
        message: res.error,
        category: "Pengguna",
      });
    }
  };

  const handleDeleteUser = async (u: UserAccount) => {
    if (u.id === currentUser.id || isLockedKepala(u) || isLastActiveKepala(u)) {
      notify({
        type: "error",
        title: "Hapus Akun Ditolak",
        message: "Akun Anda sendiri, akun Kepala Admin oleh Admin, atau Kepala Admin aktif terakhir tidak dapat dihapus.",
        category: "Pengguna",
      });
      return;
    }

    const rel = getEntityRelationSummary(snapshot, "user", u.id);
    const totalRel = rel.links.reduce((acc, item) => acc + item.count, 0);

    const step1 = await confirm({
      title: `Hapus Permanen Akun ${u.fullName}?`,
      message:
        totalRel > 0
          ? `Akun ${u.email} (${ROLE_METADATA[u.role]?.label}) memiliki ${totalRel} keterkaitan data (enrollment, modul, atau batch). Data peserta milik akun ini akan ikut dihapus permanen, sedangkan kepemilikan modul/batch akan dialihkan otomatis.`
          : `Akun ${u.email} (${ROLE_METADATA[u.role]?.label}) akan dihapus permanen dari sistem.`,
      confirmLabel: "Lanjutkan Hapus",
      variant: "danger",
    });
    if (!step1) return;

    const step2 = await confirm({
      title: `Konfirmasi Akhir Hapus ${u.fullName}`,
      message:
        "Tindakan ini bersifat PERMANEN dan tidak dapat dibatalkan. Pastikan Anda benar-benar ingin menghapus akun ini.",
      confirmLabel: "Ya, Hapus Permanen",
      variant: "danger",
    });
    if (!step2) return;

    const res = await deleteUserAccount(u.id);
    if (res.ok) {
      setSelectedUserIds((prev) => prev.filter((id) => id !== u.id));
      if (detailUserId === u.id) setDetailUserId(null);
      notify({
        type: "success",
        title: "Akun Dihapus Permanen",
        message: `Akun ${u.fullName} berhasil dihapus.${
          res.data?.removedEnrollments
            ? ` (${res.data.removedEnrollments} enrollment terkait ikut dibersihkan)`
            : ""
        }`,
        category: "Pengguna",
      });
    } else if (res.error) {
      notify({
        type: "error",
        title: "Hapus Akun Gagal",
        message: res.error,
        category: "Pengguna",
      });
    }
  };

  const handleBulkStatus = async (targetActive: boolean) => {
    if (effectiveSelectedIds.length === 0) return;
    const actionText = targetActive ? "Aktifkan" : "Nonaktifkan";
    const ok = await confirm({
      title: `${actionText} ${effectiveSelectedIds.length} Akun Terpilih?`,
      message: targetActive
        ? "Seluruh akun terpilih (yang memenuhi otorisasi role) akan diaktifkan agar dapat login."
        : "Seluruh akun terpilih (kecuali Kepala Admin terakhir) akan dinonaktifkan dan akses loginnya ditutup.",
      confirmLabel: `Ya, ${actionText}`,
      variant: targetActive ? "default" : "warning",
    });
    if (!ok) return;

    setBulkBusy(true);
    try {
      const res = await bulkUpdateUserStatus(effectiveSelectedIds, targetActive);
      if (res.ok) {
        setSelectedUserIds([]);
        const warnText = res.warnings?.length ? ` (${res.warnings.join(" ")})` : "";
        notify({
          type: "success",
          title: "Pembaruan Massal Berhasil",
          message: `${res.data?.updatedCount ?? 0} akun berhasil di-${
            targetActive ? "aktifkan" : "nonaktifkan"
          }.${warnText}`,
          category: "Pengguna",
        });
      } else if (res.error) {
        notify({
          type: "error",
          title: "Pembaruan Massal Gagal",
          message: res.error,
          category: "Pengguna",
        });
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    if (effectiveSelectedIds.length === 0) return;
    const step1 = await confirm({
      title: `Hapus Permanen ${effectiveSelectedIds.length} Akun Terpilih?`,
      message:
        "Enrollment, riwayat kuis, dan catatan belajar milik peserta yang dihapus akan ikut terhapus permanen. Kepemilikan modul/jadwal trainer akan dialihkan otomatis ke staf aktif.",
      confirmLabel: "Lanjutkan Hapus Massal",
      variant: "danger",
    });
    if (!step1) return;

    const step2 = await confirm({
      title: `Konfirmasi Akhir Hapus ${effectiveSelectedIds.length} Akun`,
      message:
        "Penghapusan massal ini bersifat PERMANEN dan tidak dapat dibatalkan.",
      confirmLabel: `Ya, Hapus ${effectiveSelectedIds.length} Akun`,
      variant: "danger",
    });
    if (!step2) return;

    setBulkBusy(true);
    try {
      const res = await bulkDeleteUsers(effectiveSelectedIds);
      if (res.ok) {
        setSelectedUserIds([]);
        if (detailUserId && effectiveSelectedIds.includes(detailUserId)) {
          setDetailUserId(null);
        }
        const warnText = res.warnings?.length ? ` (${res.warnings.join(" ")})` : "";
        notify({
          type: "success",
          title: "Hapus Massal Berhasil",
          message: `${res.data?.deletedCount ?? 0} akun dihapus permanen.${warnText}`,
          category: "Pengguna",
        });
      } else if (res.error) {
        notify({
          type: "error",
          title: "Hapus Massal Gagal",
          message: res.error,
          category: "Pengguna",
        });
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = fullName.trim();
    const trimmedEmailRaw = email.trim();
    const resolvedEmail = trimmedEmailRaw
      ? appendDefaultEmailDomain(trimmedEmailRaw)
      : !editingUserId
        ? buildAutoEmailFromName(trimmedName, otherUserEmails)
        : "";
    if (resolvedEmail !== email) {
      setEmail(resolvedEmail);
    }
    const trimmedPassword = password.trim();

    if (trimmedName.length < 2 || !resolvedEmail) {
      setFormError("Nama lengkap (minimal 2 karakter) dan email wajib diisi.");
      return;
    }
    const emailValidation = validateEmail(resolvedEmail);
    if (!emailValidation.ok || !emailValidation.data) {
      setFormError(emailValidation.error || "Format email tidak valid.");
      return;
    }
    const finalEmail = emailValidation.data;
    if (trimmedPassword.length > 0 && trimmedPassword.length < 6) {
      setFormError("Password minimal 6 karakter (atau kosongkan untuk tidak mengubah/pakai default).");
      return;
    }

    const res =
      editingUserId !== null
        ? updateUserAccount(editingUserId, {
            fullName: trimmedName,
            email: finalEmail,
            phoneNumber: phoneNumber.trim() || "0812",
            role,
            gender,
            isActive: isActiveField,
            companyId,
            placementId,
            jobPositionId,
            jobLevelId,
            ...(trimmedPassword.length >= 6 ? { password: trimmedPassword } : {}),
          })
        : addUserAccount({
            fullName: trimmedName,
            email: finalEmail,
            phoneNumber: phoneNumber.trim() || "0812",
            role,
            gender,
            companyId,
            placementId,
            jobPositionId,
            jobLevelId,
            isActive: isActiveField,
            password: trimmedPassword.length >= 6 ? trimmedPassword : "Password123!",
          });

    if (res.ok) {
      setModalOpen(false);
      notify({
        type: "success",
        title: editingUserId !== null ? "Akun Diperbarui" : "Akun Dibuat",
        message:
          editingUserId !== null
            ? `Data akun ${trimmedName} berhasil diperbarui.`
            : `Akun ${trimmedName} ditambahkan ke sistem.`,
        category: "Pengguna",
      });
    } else {
      setFormError(res.error || "Gagal menyimpan akun pengguna.");
    }
  };

  const handleDownloadBulkTemplate = () => {
    const blob = new Blob([`\uFEFF${BULK_SAMPLE_CSV}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-bulk-user-lms.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadBulkFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setBulkRawText(text);
    } catch {
      notify({
        type: "error",
        title: "Gagal Membaca File",
        message: "Pastikan file berformat CSV atau teks UTF-8.",
        category: "Pengguna",
      });
    } finally {
      e.target.value = "";
    }
  };

  const handleSubmitBulkImport = async () => {
    if (validBulkRows.length === 0) return;
    setBulkSubmitting(true);
    try {
      let totalImported = 0;
      let totalSkipped = 0;
      const allWarnings: string[] = [];

      for (let offset = 0; offset < validBulkRows.length; offset += 200) {
        const chunk = validBulkRows.slice(offset, offset + 200);
        const res = await importUsersBatch(chunk);
        if (!res.ok) {
          notify({
            type: "error",
            title: "Impor Bulk Gagal",
            message: res.error || "Gagal memproses batch impor user.",
            category: "Pengguna",
          });
          return;
        }
        totalImported += res.data?.importedCount ?? 0;
        totalSkipped += res.data?.skippedCount ?? 0;
        if (res.warnings?.length) allWarnings.push(...res.warnings);
      }

      setBulkModalOpen(false);
      setBulkRawText("");
      notify({
        type: "success",
        title: "Impor Bulk User Selesai",
        message: `${totalImported} akun berhasil dibuat${
          totalSkipped > 0 ? `, ${totalSkipped} dilewati` : ""
        }.${allWarnings.length ? ` Catatan: ${allWarnings[0]}` : ""}`,
        category: "Pengguna",
      });
    } finally {
      setBulkSubmitting(false);
    }
  };

  const exportUsersCsv = () => {
    const header = [
      "ID",
      "Nama Lengkap",
      "Email",
      "No HP",
      "Role",
      "Gender",
      "Perusahaan",
      "System Operasi",
      "Jabatan",
      "Level",
      "Status",
      "Tanggal Dibuat",
    ];
    const rowsCsv = filtered.map((u) => [
      sanitizeCsvCell(u.id),
      sanitizeCsvCell(u.fullName),
      sanitizeCsvCell(u.email),
      sanitizeCsvCell(u.phoneNumber),
      sanitizeCsvCell(u.role),
      sanitizeCsvCell(u.gender),
      sanitizeCsvCell(getCompanyName(u.companyId)),
      sanitizeCsvCell(getPlacementName(u.placementId)),
      sanitizeCsvCell(getPositionName(u.jobPositionId)),
      sanitizeCsvCell(getLevelName(u.jobLevelId)),
      sanitizeCsvCell(u.isActive ? "Aktif" : "Nonaktif"),
      sanitizeCsvCell(u.createdAt),
    ]);
    const csv = [`\uFEFF${header.join(",")}`, ...rowsCsv.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kelola-data-user-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!allowed) {
    return (
      <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          Kelola Data User Dibatasi
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Pengelolaan akun pengguna (CRUD, Aktif/Nonaktif, &amp; Input Bulk) hanya tersedia bagi Admin Operasional dan Kepala Admin.
        </p>
      </div>
    );
  }

  const columns: RepositoryColumn<UserAccount>[] = [
    {
      key: "id",
      header: "ID",
      render: (u) => (
        <span className="font-mono text-[11px] text-slate-500 font-semibold">
          {u.id}
        </span>
      ),
    },
    {
      key: "name",
      header: "Nama & Kontak",
      render: (u) => (
        <div>
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <span>{u.fullName}</span>
            {u.id === currentUser.id && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-bold border border-blue-200">
                Anda
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">
            {u.email} • <span className="font-mono">{u.phoneNumber}</span>
          </div>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (u) => (
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
            ROLE_METADATA[u.role]?.badgeClass || "bg-slate-100 text-slate-700"
          }`}
        >
          {ROLE_METADATA[u.role]?.label || u.role}
        </span>
      ),
    },
    {
      key: "org",
      header: "Perusahaan, Department & Job Level",
      render: (u) => (
        <div className="space-y-0.5">
          <div className="font-medium text-slate-800">{getCompanyName(u.companyId)}</div>
          <div className="text-[11px] text-slate-500">
            {getPlacementName(u.placementId)} • {getPositionName(u.jobPositionId)}
          </div>
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
              {getLevelName(u.jobLevelId)}
            </span>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700">
              {getUserDivision(u)}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (u) => <RepositoryStatusBadge status={u.isActive ? "Aktif" : "Nonaktif"} />,
    },
  ];

  const currentSig = `${fullName}|${email}|${phoneNumber}|${password}|${role}|${gender}|${isActiveField}|${companyId}|${placementId}|${jobPositionId}|${jobLevelId}`;
  const editingTarget = editingUserId ? users.find((u) => u.id === editingUserId) || null : null;

  return (
    <div className="space-y-5">
      <RepositoryShellHeader
        breadcrumbs={[{ label: "Kelola Data User" }]}
        title="Kelola Data User"
        description="Kelola akun Kepala Admin, Admin Operasional, Trainer, dan Trainee: input manual, input bulk CSV/Excel, aktivasi & nonaktifkan user, ubah profil, hingga hapus permanen."
        totalCount={users.length}
        countLabel="akun pengguna"
        icon={<Users className="w-5 h-5" />}
        primaryAction={{
          label: "Input User Manual",
          onClick: openCreateModal,
        }}
        secondaryActions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setBulkModalOpen(true)}
              className="px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Input Bulk User</span>
            </button>
            <button
              type="button"
              onClick={exportUsersCsv}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>
          </div>
        }
        tabs={[
          { key: "ALL", label: "Semua Peran", count: users.length },
          {
            key: "kepala_admin",
            label: "Kepala Admin",
            count: users.filter((u) => u.role === "kepala_admin").length,
          },
          {
            key: "admin",
            label: "Admin Operasional",
            count: users.filter((u) => u.role === "admin").length,
          },
          {
            key: "trainer",
            label: "Trainer",
            count: users.filter((u) => u.role === "trainer").length,
          },
          {
            key: "trainee",
            label: "Trainee",
            count: users.filter((u) => u.role === "trainee").length,
          },
        ]}
        activeTabKey={roleFilter}
        onSelectTab={(k) => {
          setRoleFilter(k);
          setPage(1);
        }}
      />

      <RepositoryToolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Cari nama, email, no HP, ID akun, perusahaan, system operasi, atau jabatan..."
        statusFilter={statusFilter}
        onStatusFilterChange={(val) => {
          setStatusFilter(val);
          setPage(1);
        }}
        statusOptions={[
          { value: "ALL", label: "Semua Status" },
          { value: "ACTIVE", label: "Aktif" },
          { value: "ARCHIVED", label: "Nonaktif" },
        ]}
        relationLabel="Perusahaan"
        relationFilter={companyFilter}
        onRelationFilterChange={(val) => {
          setCompanyFilter(val);
          setPage(1);
        }}
        relationOptions={[
          { value: "ALL", label: "Semua Perusahaan" },
          ...companies.map((c) => ({ value: String(c.id), label: c.companyName })),
        ]}
        sortBy={sortBy}
        onSortByChange={setSortBy}
        sortOptions={[
          { value: "name", label: "Nama Lengkap" },
          { value: "role", label: "Role" },
          { value: "status", label: "Status Aktif" },
          { value: "createdAt", label: "Tanggal Dibuat" },
        ]}
        sortDir={sortDir}
        onSortDirToggle={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
        pageSize={pageSize}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
        onResetFilters={() => {
          setSearch("");
          setRoleFilter("ALL");
          setStatusFilter("ALL");
          setCompanyFilter("ALL");
          setPage(1);
        }}
        hasActiveFilters={
          Boolean(search) ||
          roleFilter !== "ALL" ||
          statusFilter !== "ALL" ||
          companyFilter !== "ALL"
        }
      />

      {/* Bulk Action Bar */}
      {effectiveSelectedIds.length > 0 && (
        <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="text-xs font-semibold flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white font-bold tabular-nums">
              {effectiveSelectedIds.length}
            </span>
            <span>akun dipilih untuk aksi massal</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus(true)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Aktifkan Terpilih</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus(false)}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <UserX className="w-3.5 h-3.5" />
              <span>Nonaktifkan Terpilih</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={handleBulkDelete}
              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Permanen</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setSelectedUserIds([])}
              className="px-3 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold"
            >
              Batal Pilih
            </button>
          </div>
        </div>
      )}

      <RepositoryDataTable
        rows={paged.slice}
        columns={columns}
        keyExtractor={(u) => u.id}
        totalItems={paged.totalItems}
        currentPage={paged.currentPage}
        totalPages={paged.totalPages}
        startIndex={paged.startIndex}
        endIndex={paged.endIndex}
        onPageChange={setPage}
        isLoading={!isStoreHydrated}
        onRowClick={(u) => setDetailUserId(u.id)}
        selectedKeys={effectiveSelectedIds}
        isRowSelectable={isRowSelectable}
        onToggleRowSelect={(key) => {
          const id = String(key);
          setSelectedUserIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
          );
        }}
        onToggleSelectAllVisible={(visibleKeys, allSelected) => {
          const visibleStr = visibleKeys.map((k) => String(k));
          setSelectedUserIds((prev) => {
            if (allSelected) {
              const removeSet = new Set(visibleStr);
              return prev.filter((id) => !removeSet.has(id));
            }
            const next = new Set(prev);
            visibleStr.forEach((id) => next.add(id));
            return Array.from(next);
          });
        }}
        onResetFilters={() => {
          setSearch("");
          setRoleFilter("ALL");
          setStatusFilter("ALL");
          setCompanyFilter("ALL");
          setPage(1);
        }}
        renderRowActions={(u) => {
          const lockedKepala = isLockedKepala(u);
          const cannotToggleOrDelete =
            lockedKepala || u.id === currentUser.id || isLastActiveKepala(u);
          return (
            <>
              <button
                type="button"
                onClick={() => setDetailUserId(u.id)}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
              >
                <Eye className="w-3 h-3" />
                <span>Detail</span>
              </button>
              <button
                type="button"
                disabled={lockedKepala}
                onClick={() => openEditModal(u)}
                className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
                title="Edit Akun & Password"
              >
                <SquarePen className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={cannotToggleOrDelete}
                onClick={() => handleToggleActive(u)}
                className={`p-1.5 rounded-lg border disabled:opacity-40 disabled:cursor-not-allowed ${
                  u.isActive
                    ? "border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800"
                    : "border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                }`}
                title={u.isActive ? "Nonaktifkan Akun" : "Aktifkan Akun"}
              >
                {u.isActive ? (
                  <UserX className="w-3.5 h-3.5" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                disabled={cannotToggleOrDelete}
                onClick={() => handleDeleteUser(u)}
                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed"
                title="Hapus Permanen Akun"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          );
        }}
      />

      <RepositoryDetailDrawer
        open={Boolean(detailUser)}
        onClose={() => setDetailUserId(null)}
        title={detailUser?.fullName || ""}
        subtitle={detailUser ? `${ROLE_METADATA[detailUser.role]?.label} • ${detailUser.email}` : ""}
        recordId={detailUser?.id || ""}
        status={detailUser ? (detailUser.isActive ? "Aktif" : "Nonaktif") : undefined}
        generalFields={
          detailUser
            ? [
                { label: "Nama Lengkap", value: detailUser.fullName },
                { label: "Email Akun", value: detailUser.email },
                { label: "Nomor HP", value: detailUser.phoneNumber },
                { label: "Jenis Kelamin", value: detailUser.gender },
                { label: "Perusahaan", value: getCompanyName(detailUser.companyId) },
                { label: "System Operasi", value: getPlacementName(detailUser.placementId) },
                { label: "Jabatan", value: getPositionName(detailUser.jobPositionId) },
                { label: "Level Jabatan", value: getLevelName(detailUser.jobLevelId) },
                { label: "Tanggal Terdaftar", value: detailUser.createdAt },
                { label: "Kewenangan Role", value: ROLE_METADATA[detailUser.role]?.summary },
              ]
            : []
        }
        relations={
          detailRel?.links.map((l) => ({
            label: l.label,
            count: l.count,
            href: l.href,
            description: "Relasi aktif pada kurikulum, batch, dan evaluasi LMS.",
          })) || []
        }
        auditLogs={detailRel?.matchingAuditLogs || []}
        footerActions={
          detailUser && (
            <div className="flex flex-wrap items-center gap-2 w-full justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isLockedKepala(detailUser)}
                  onClick={() => {
                    const target = detailUser;
                    setDetailUserId(null);
                    openEditModal(target);
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-45"
                >
                  Edit Profil &amp; System Operasi
                </button>
                <button
                  type="button"
                  disabled={
                    isLockedKepala(detailUser) ||
                    detailUser.id === currentUser.id ||
                    isLastActiveKepala(detailUser)
                  }
                  onClick={() => handleToggleActive(detailUser)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border disabled:opacity-45 ${
                    detailUser.isActive
                      ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                      : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                  }`}
                >
                  {detailUser.isActive ? "Nonaktifkan Akun" : "Aktifkan Akun"}
                </button>
              </div>
              <button
                type="button"
                disabled={
                  isLockedKepala(detailUser) ||
                  detailUser.id === currentUser.id ||
                  isLastActiveKepala(detailUser)
                }
                onClick={() => handleDeleteUser(detailUser)}
                className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Permanen</span>
              </button>
            </div>
          )
        }
      />

      {/* Manual Create / Edit Modal */}
      <RepositoryModalForm
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingUserId ? `Ubah Akun Pengguna (${editingUserId})` : "Input Akun Pengguna Baru (Manual)"
        }
        subtitle="Lengkapi profil akun, password login, status aktif/nonaktif, role akses, dan system operasi organisasi."
        onSubmit={handleSubmitForm}
        submitLabel={editingUserId ? "Simpan Perubahan" : "Buat Akun Pengguna"}
        isDirty={currentSig !== initialSig}
        validationError={formError}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Nama Lengkap <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setFullName(nextName);
                  if (!editingUserId && !emailManuallyEdited) {
                    setEmail(buildAutoEmailFromName(nextName, otherUserEmails));
                  }
                }}
                placeholder="Contoh: Budi Santoso"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block font-semibold text-slate-700">
                  Email Akun <span className="text-rose-600">*</span>
                </label>
                {!editingUserId && emailManuallyEdited && fullName.trim().length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailManuallyEdited(false);
                      setEmail(buildAutoEmailFromName(fullName, otherUserEmails));
                    }}
                    className="text-[10px] font-semibold text-blue-600 hover:underline"
                  >
                    Auto @lms-ops.id
                  </button>
                )}
              </div>
              <input
                type="text"
                inputMode="email"
                required
                value={email}
                onChange={(e) => {
                  const nextEmail = e.target.value;
                  setEmail(nextEmail);
                  if (!editingUserId) {
                    setEmailManuallyEdited(nextEmail.trim().length > 0);
                  }
                }}
                onBlur={() => {
                  const trimmed = email.trim();
                  if (trimmed && !trimmed.includes("@")) {
                    setEmail(appendDefaultEmailDomain(trimmed));
                  }
                }}
                placeholder="otomatis: nama@lms-ops.id"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
              {!editingUserId && (
                <p className="mt-1 text-[10px] text-slate-500">
                  Otomatis mendapat akhiran <span className="font-mono font-semibold text-slate-700">@lms-ops.id</span> setelah mengisi nama (dapat diubah manual).
                </p>
              )}
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nomor HP</label>
              <input
                type="text"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                <span>{editingUserId ? "Reset Password (Opsional)" : "Password Login (Opsional)"}</span>
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  editingUserId
                    ? "Kosongkan jika tidak mengubah password"
                    : "Kosongkan = default Password123!"
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Role <span className="text-rose-600">*</span>
                </label>
                <select
                  value={role}
                  disabled={editingUserId !== null && !isKepalaAdmin}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white font-semibold outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value="trainee">Trainee</option>
                  <option value="trainer">Trainer</option>
                  <option value="admin">Admin Operasional</option>
                  {isKepalaAdmin && (
                    <option value="kepala_admin">Kepala Admin</option>
                  )}
                </select>
                {editingUserId !== null && !isKepalaAdmin && (
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Ubah role hanya oleh Kepala Admin.
                  </p>
                )}
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Gender</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as GenderType)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white outline-none focus:border-blue-500"
                >
                  <option value="Male">Laki-laki (Male)</option>
                  <option value="Female">Perempuan (Female)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status Akun</label>
              <select
                value={isActiveField ? "ACTIVE" : "INACTIVE"}
                disabled={
                  editingUserId === currentUser.id ||
                  (editingTarget ? isLastActiveKepala(editingTarget) : false)
                }
                onChange={(e) => setIsActiveField(e.target.value === "ACTIVE")}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white font-semibold outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="ACTIVE">Aktif (Dapat Login)</option>
                <option value="INACTIVE">Nonaktif (Akses Ditutup)</option>
              </select>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <SearchableSelect
              label="Perusahaan"
              required
              value={String(companyId)}
              onChange={(v) => setCompanyId(Number(v))}
              options={companies
                .filter((c) => c.isActive || c.id === companyId)
                .map((c) => ({
                  value: String(c.id),
                  label: c.companyName,
                  hint: c.companyCode,
                }))}
            />
            <SearchableSelect
              label="System Operasi"
              required
              value={String(placementId)}
              onChange={(v) => setPlacementId(Number(v))}
              options={placements
                .filter((p) => p.isActive || p.id === placementId)
                .map((p) => ({
                  value: String(p.id),
                  label: p.placementName,
                  hint: p.region,
                }))}
            />
            <SearchableSelect
              label="Jabatan"
              required
              value={String(jobPositionId)}
              onChange={(v) => setJobPositionId(Number(v))}
              options={jobPositions
                .filter((jp) => jp.isActive || jp.id === jobPositionId)
                .map((jp) => ({
                  value: String(jp.id),
                  label: jp.positionName,
                  hint: jp.department,
                }))}
            />
            <SearchableSelect
              label="Level Jabatan"
              required
              value={String(jobLevelId)}
              onChange={(v) => setJobLevelId(Number(v))}
              options={jobLevels
                .filter((jl) => jl.isActive || jl.id === jobLevelId)
                .map((jl) => ({
                  value: String(jl.id),
                  label: jl.levelName,
                  hint: `Rank ${jl.levelRank}`,
                }))}
            />
          </div>
        </div>
      </RepositoryModalForm>

      {/* Bulk Input User Modal */}
      {bulkModalOpen && (
        <ModalPortal
          onClick={(e) => {
            if (e.target === e.currentTarget && !bulkSubmitting) setBulkModalOpen(false);
          }}
         role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Input Bulk User (Upload CSV atau Paste Data)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Impor hingga ratusan user sekaligus via file CSV/TSV atau copy-paste langsung dari Excel / Google Sheets.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={bulkSubmitting}
                onClick={() => setBulkModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 text-slate-600">
                  <div className="font-semibold text-slate-800">
                    Format Kolom Standar (pemisah koma, titik koma, atau Tab Excel):
                  </div>
                  <div className="font-mono text-[11px] text-slate-700 break-all">
                    Nama Lengkap, Email, No HP, Role, Gender, Perusahaan, System Operasi, Jabatan, Level, Status, Password
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Nilai opsional (Email/Perusahaan/System Operasi/Jabatan/Level/Status/Password) otomatis diisi default sistem jika dikosongkan (Email otomatis <span className="font-mono font-semibold">@lms-ops.id</span> dari Nama; Password default: <span className="font-mono font-semibold">Password123!</span>).
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadBulkTemplate}
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Template CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => bulkFileInputRef.current?.click()}
                    className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Pilih File CSV/TSV</span>
                  </button>
                  <input
                    ref={bulkFileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt"
                    className="hidden"
                    onChange={handleUploadBulkFile}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-semibold text-slate-700">
                    Tempel (Paste) Data Baris User atau Edit Hasil Upload
                  </label>
                  <button
                    type="button"
                    onClick={() => setBulkRawText(BULK_SAMPLE_CSV)}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline"
                  >
                    Muat Contoh 3 Baris
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={bulkRawText}
                  onChange={(e) => setBulkRawText(e.target.value)}
                  placeholder={`Nama Lengkap,Email,No HP,Role,Gender,Perusahaan,System Operasi,Jabatan,Level,Status,Password\nAndi Wijaya,andi.wijaya@lms-ops.id,08123456789,trainee,Male,Megavision,Bandung Pusat,Teknisi FTTH,Junior,Aktif,Password123!`}
                  className="w-full rounded-xl border border-slate-200 p-3 font-mono text-[11px] outline-none focus:border-indigo-500"
                />
              </div>

              {bulkPreviews.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold">
                      Total: {bulkPreviews.length} baris
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      Siap Impor: {validBulkRows.length}
                    </span>
                    {bulkPreviews.some((p) => p.status === "skip_duplicate") && (
                      <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                        Dilewati (Duplikat):{" "}
                        {bulkPreviews.filter((p) => p.status === "skip_duplicate").length}
                      </span>
                    )}
                    {bulkPreviews.some((p) => p.status === "error") && (
                      <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-semibold inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        Error Validasi:{" "}
                        {bulkPreviews.filter((p) => p.status === "error").length}
                      </span>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                        <tr>
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Nama &amp; Email</th>
                          <th className="px-3 py-2">Role &amp; Status</th>
                          <th className="px-3 py-2">System Operasi / Jabatan</th>
                          <th className="px-3 py-2">Password</th>
                          <th className="px-3 py-2">Validasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {bulkPreviews.slice(0, 60).map((item) => (
                          <tr
                            key={item.rowNum}
                            className={
                              item.status === "error"
                                ? "bg-rose-50/50"
                                : item.status === "skip_duplicate"
                                  ? "bg-amber-50/40"
                                  : ""
                            }
                          >
                            <td className="px-3 py-2 font-mono text-slate-500">
                              {item.rowNum}
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-slate-900">
                                {item.payload.fullName || "-"}
                              </div>
                              <div className="text-slate-500 font-mono">
                                {item.payload.email || "-"}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-slate-700">
                                {item.roleLabel}
                              </div>
                              <span
                                className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  item.isActiveResolved
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-slate-200 text-slate-600"
                                }`}
                              >
                                {item.isActiveResolved ? "Aktif" : "Nonaktif"}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {item.payload.placement || "Default"} •{" "}
                              {item.payload.jobPosition || "Default"}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-500">
                              {item.passwordMode === "custom" ? "Custom (****)" : "Password123!"}
                            </td>
                            <td className="px-3 py-2">
                              {item.status === "valid" ? (
                                <span className="text-emerald-700 font-semibold">Valid</span>
                              ) : item.status === "skip_duplicate" ? (
                                <span className="text-amber-700 font-semibold">
                                  Dilewati: {item.reason}
                                </span>
                              ) : (
                                <span className="text-rose-700 font-semibold">
                                  Error: {item.reason}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Baris duplikat atau error dilewati; hanya baris bertanda <strong>Valid</strong> yang akan dibuat.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={bulkSubmitting}
                  onClick={() => setBulkModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={validBulkRows.length === 0 || bulkSubmitting}
                  onClick={handleSubmitBulkImport}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {bulkSubmitting
                      ? "Mengimpor Akun..."
                      : `Impor ${validBulkRows.length} Akun Valid`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
