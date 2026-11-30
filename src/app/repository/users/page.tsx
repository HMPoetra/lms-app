"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Eye, ShieldAlert, SquarePen, UserCheck, UserX, Users } from "lucide-react";
import {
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
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryDetailDrawer,
  RepositoryModalForm,
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
  SearchableSelect,
} from "@/components/repository";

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
    getCompanyName,
    getPlacementName,
    getPositionName,
    getLevelName,
  } = store;

  const allowed = canAccessRepositoryGroup(currentUser.role, "users");

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [companyFilter, setCompanyFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [role, setRole] = useState<UserRole>("trainee");
  const [gender, setGender] = useState<GenderType>("Male");
  const [companyId, setCompanyId] = useState<number>(1);
  const [placementId, setPlacementId] = useState<number>(1);
  const [jobPositionId, setJobPositionId] = useState<number>(1);
  const [jobLevelId, setJobLevelId] = useState<number>(1);
  const [initialSig, setInitialSig] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const r = p.get("role");
    const insp = p.get("inspect");
    if (r) setRoleFilter(r);
    if (insp) setDetailUserId(insp);
  }, []);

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
        u.id.toLowerCase().includes(q) ||
        getCompanyName(u.companyId).toLowerCase().includes(q) ||
        getPlacementName(u.placementId).toLowerCase().includes(q) ||
        getPositionName(u.jobPositionId).toLowerCase().includes(q)
      );
    });
    const sorted = [...list].sort((a, b) => {
      if (sortBy === "role") return a.role.localeCompare(b.role);
      if (sortBy === "createdAt") return a.createdAt.localeCompare(b.createdAt);
      return a.fullName.localeCompare(b.fullName);
    });
    return sortDir === "desc" ? sorted.reverse() : sorted;
  }, [users, search, roleFilter, statusFilter, companyFilter, sortBy, sortDir, getCompanyName, getPlacementName, getPositionName]);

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

  const openCreateModal = () => {
    const cId = companies.find((c) => c.isActive)?.id || 1;
    const pId = placements.find((p) => p.isActive)?.id || 1;
    const posId = jobPositions.find((p) => p.isActive)?.id || 1;
    const lvlId = jobLevels.find((l) => l.isActive)?.id || 1;
    setEditingUserId(null);
    setFormError(null);
    setFullName("");
    setEmail("");
    setPhoneNumber("");
    setRole("trainee");
    setGender("Male");
    setCompanyId(cId);
    setPlacementId(pId);
    setJobPositionId(posId);
    setJobLevelId(lvlId);
    setInitialSig(`||trainee|Male|${cId}|${pId}|${posId}|${lvlId}`);
    setModalOpen(true);
  };

  const openEditModal = (u: UserAccount) => {
    setEditingUserId(u.id);
    setFormError(null);
    setFullName(u.fullName);
    setEmail(u.email);
    setPhoneNumber(u.phoneNumber);
    setRole(u.role);
    setGender(u.gender);
    setCompanyId(u.companyId);
    setPlacementId(u.placementId);
    setJobPositionId(u.jobPositionId);
    setJobLevelId(u.jobLevelId);
    setInitialSig(
      `${u.fullName}|${u.email}|${u.role}|${u.gender}|${u.companyId}|${u.placementId}|${u.jobPositionId}|${u.jobLevelId}`
    );
    setModalOpen(true);
  };

  const handleToggleActive = async (u: UserAccount) => {
    const ok = await confirm({
      title: `${u.isActive ? "Nonaktifkan" : "Aktifkan"} Akun ${u.fullName}?`,
      message: u.isActive
        ? "Akun nonaktif tidak dapat masuk ke portal, namun seluruh riwayat pembelajaran dan nilai historisnya tetap terjaga."
        : "Akun akan diaktifkan kembali sesuai role yang ditetapkan.",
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

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!fullName.trim() || !email.trim()) {
      setFormError("Nama lengkap dan email wajib diisi.");
      return;
    }

    const res =
      editingUserId !== null
        ? updateUserAccount(editingUserId, {
            fullName: fullName.trim(),
            email: email.trim(),
            phoneNumber: phoneNumber.trim() || "0812",
            role,
            gender,
            companyId,
            placementId,
            jobPositionId,
            jobLevelId,
          })
        : addUserAccount({
            fullName: fullName.trim(),
            email: email.trim(),
            phoneNumber: phoneNumber.trim() || "0812",
            role,
            gender,
            companyId,
            placementId,
            jobPositionId,
            jobLevelId,
            isActive: true,
            password: "password123",
          });

    if (res.ok) {
      setModalOpen(false);
      notify({
        type: "success",
        title: editingUserId !== null ? "Akun Diperbarui" : "Akun Dibuat",
        message:
          editingUserId !== null
            ? `Data akun ${fullName.trim()} tersinkronisasi.`
            : `Akun ${fullName.trim()} ditambahkan ke sistem.`,
        category: "Pengguna",
      });
    } else {
      setFormError(res.error || "Gagal menyimpan akun pengguna.");
    }
  };

  if (!allowed) {
    return (
      <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          Manajemen Akun Pengguna Dibatasi
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Pengelolaan akun dan hak akses sistem hanya tersedia bagi Admin Operasional dan Kepala Admin.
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
          <div className="font-semibold text-slate-900">{u.fullName}</div>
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
      header: "Perusahaan & Penempatan",
      render: (u) => (
        <div>
          <div className="font-medium text-slate-800">{getCompanyName(u.companyId)}</div>
          <div className="text-[11px] text-slate-500">
            {getPlacementName(u.placementId)} • {getPositionName(u.jobPositionId)}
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

  const currentSig = `${fullName}|${email}|${role}|${gender}|${companyId}|${placementId}|${jobPositionId}|${jobLevelId}`;

  return (
    <div className="space-y-5">
      <RepositoryShellHeader
        breadcrumbs={[{ label: "Pengguna & Hak Akses" }]}
        title="Pengguna & Hak Akses"
        description="Kelola akun Kepala Admin, Admin Operasional, Trainer, dan Trainee lengkap dengan relasi perusahaan, wilayah penempatan, jabatan, level, dan batch pelatihan."
        totalCount={users.length}
        countLabel="akun pengguna"
        icon={<Users className="w-5 h-5" />}
        primaryAction={{
          label: "Tambah Akun Pengguna",
          onClick: openCreateModal,
        }}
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
        searchPlaceholder="Cari nama, email, ID akun, perusahaan, penempatan, atau jabatan..."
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
        onResetFilters={() => {
          setSearch("");
          setRoleFilter("ALL");
          setStatusFilter("ALL");
          setCompanyFilter("ALL");
          setPage(1);
        }}
        renderRowActions={(u) => {
          const lockedKepala =
            u.role === "kepala_admin" && currentUser.role !== "kepala_admin";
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
                title="Edit Akun"
              >
                <SquarePen className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={lockedKepala || u.id === currentUser.id}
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
                { label: "Lokasi Penempatan", value: getPlacementName(detailUser.placementId) },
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
            <button
              type="button"
              disabled={
                detailUser.role === "kepala_admin" &&
                currentUser.role !== "kepala_admin"
              }
              onClick={() => {
                const target = detailUser;
                setDetailUserId(null);
                openEditModal(target);
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-45"
            >
              Edit Profil &amp; Penempatan
            </button>
          )
        }
      />

      <RepositoryModalForm
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingUserId ? `Ubah Akun Pengguna (${editingUserId})` : "Tambah Akun Pengguna Baru"
        }
        subtitle="Hubungkan pengguna dengan perusahaan, wilayah penempatan, jabatan, level jabatan, dan role akses."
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
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Email Akun <span className="text-rose-600">*</span>
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nomor HP</label>
              <input
                type="text"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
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
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white font-semibold outline-none focus:border-blue-500"
                >
                  <option value="trainee">Trainee</option>
                  <option value="trainer">Trainer</option>
                  <option value="admin">Admin Operasional</option>
                  {currentUser.role === "kepala_admin" && (
                    <option value="kepala_admin">Kepala Admin</option>
                  )}
                </select>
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
              label="Lokasi Penempatan"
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
    </div>
  );
}
