"use client";

import {
  AlertTriangle,
  Building2,
  Calculator,
  CalendarDays,
  Clock,
  MapPin,
  Plus,
  ShieldCheck,
  SquarePen,
  Table2,
  Trash2,
  User,
  UserCheck,
  Users,
  Video,
  X,
} from "lucide-react";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useFeedback } from "@/context/FeedbackContext";
import {
  useLMS,
  TrainingSchedule,
  TrainingMethod,
  DurationUnitType,
  EnrollmentStatus,
  convertDurationToHours,
  validateScheduleProposal,
} from "@/context/LMSContext";
import { getScheduleSyllabusComponents } from "@/lib/lms-audience";
import { ModalPortal } from "@/components/ui/ModalPortal";

const MONTHS = [
  { num: "01", name: "Januari" },
  { num: "02", name: "Februari" },
  { num: "03", name: "Maret" },
  { num: "04", name: "April" },
  { num: "05", name: "Mei" },
  { num: "06", name: "Juni" },
  { num: "07", name: "Juli" },
  { num: "08", name: "Agustus" },
  { num: "09", name: "September" },
  { num: "10", name: "Oktober" },
  { num: "11", name: "November" },
  { num: "12", name: "Desember" },
];

export default function SchedulePage() {
  const {
    currentUser,
    schedules,
    enrollments,
    trainingNames,
    modules,
    materials,
    tieredPrograms,
    trainers,
    placements,
    addSchedule,
    updateSchedule,
    deleteSchedule,
    getTrainingTitle,
    getModuleTitle,
    getUserName,
    getPlacementName,
  } = useLMS();

  const { notify, confirm } = useFeedback();
  const [viewMode, setViewMode] = useState<"calendar" | "table">("calendar");
  const [selectedYear, setSelectedYear] = useState<string>(String(new Date().getFullYear()));
  const [selectedMonth, setSelectedMonth] = useState<string>("ALL");
  const [methodFilter, setMethodFilter] = useState<string>("ALL");
  const [moduleFilter, setModuleFilter] = useState<string>("ALL");
  const [trainerFilter, setTrainerFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [pageError, setPageError] = useState<string | null>(null);

  const handleConfirmDeleteSchedule = async (id: number, batchLabel: string) => {
    const ok = await confirm({
      title: `Hapus Jadwal Batch ${batchLabel}?`,
      message: "Jadwal batch beserta rekaman presensi terkait akan dihapus dari kalender 2026.",
      confirmLabel: "Ya, Hapus Batch",
      variant: "danger",
    });
    if (!ok) return;
    const r = deleteSchedule(id);
    if (!r.ok && r.error) {
      setPageError(r.error);
      notify({ type: "error", title: "Gagal Hapus Jadwal", message: r.error, category: "Jadwal" });
    } else {
      notify({ type: "success", title: "Jadwal Dihapus", message: `Batch ${batchLabel} telah dihapus.`, category: "Jadwal" });
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const modParam = params.get("moduleId");
    if (modParam) setModuleFilter(modParam);
  }, []);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const [batchCode, setBatchCode] = useState("");
  const [trainingNameId, setTrainingNameId] = useState<number>(1);
  const [moduleId, setModuleId] = useState<number>(1);
  const [trainerId, setTrainerId] = useState<string>("u-trainer-1");
  const [placementId, setPlacementId] = useState<number>(1);
  const [method, setMethod] = useState<TrainingMethod>("Offline");
  const [startDate, setStartDate] = useState("2026-06-15");
  const [endDate, setEndDate] = useState("2026-06-16");
  const [startTime, setStartTime] = useState("08:30");
  const [endTime, setEndTime] = useState("17:00");
  const [durationValue, setDurationValue] = useState<number>(2);
  const [durationUnit, setDurationUnit] = useState<DurationUnitType>("Day");
  const [totalHours, setTotalHours] = useState<number>(16);
  const [roomOrLink, setRoomOrLink] = useState("TC Lab Fiber Regional");
  const [maxQuota, setMaxQuota] = useState<number>(25);
  const [scheduleStatus, setScheduleStatus] = useState<EnrollmentStatus>("On Progress");
  const [allowUnapprovedOverride, setAllowUnapprovedOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [modalErrors, setModalErrors] = useState<string[]>([]);

  const approvedModules = useMemo(
    () => modules.filter((m) => m.verificationStatus === "Approved"),
    [modules]
  );

  const selectableModulesForModal = useMemo(
    () =>
      currentUser.role === "kepala_admin" && allowUnapprovedOverride
        ? modules.filter((m) => m.verificationStatus !== "Archived")
        : approvedModules,
    [currentUser.role, allowUnapprovedOverride, modules, approvedModules]
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear()), "2026", "2027"]);
    schedules.forEach((s) => {
      if (s.startDate && /^\d{4}/.test(s.startDate)) years.add(s.startDate.slice(0, 4));
    });
    return Array.from(years).sort();
  }, [schedules]);

  const syllabusComponentsByScheduleId = useMemo(() => {
    const map = new Map<number, ReturnType<typeof getScheduleSyllabusComponents>>();
    for (const s of schedules) {
      map.set(s.id, getScheduleSyllabusComponents(s, materials, tieredPrograms));
    }
    return map;
  }, [schedules, materials, tieredPrograms]);

  const filteredSchedules = useMemo(() => {
    return schedules.filter((s) => {
      const matchMonth =
        selectedMonth === "ALL"
          ? selectedYear === "ALL" || s.startDate.startsWith(selectedYear)
          : selectedYear === "ALL"
            ? s.startDate.slice(5, 7) === selectedMonth
            : s.startDate.startsWith(`${selectedYear}-${selectedMonth}`);
      const matchMethod = methodFilter === "ALL" || s.method === methodFilter;
      const matchModule =
        moduleFilter === "ALL" || String(s.moduleId) === moduleFilter;
      const matchTrainer =
        trainerFilter === "ALL" || s.trainerId === trainerFilter;
      const matchStatus =
        statusFilter === "ALL" || s.scheduleStatus === statusFilter;
      return matchMonth && matchMethod && matchModule && matchTrainer && matchStatus;
    });
  }, [schedules, selectedYear, selectedMonth, methodFilter, moduleFilter, trainerFilter, statusFilter]);

  const openCreateModal = () => {
    const nextNum = String(schedules.length + 1).padStart(2, "0");
    setEditingId(null);
    setModalErrors([]);
    setAllowUnapprovedOverride(false);
    setOverrideReason("");
    setBatchCode(`BATCH-2026-${nextNum}-OPS`);
    setTrainingNameId(
      trainingNames.find((t) => t.isActive)?.id || trainingNames[0]?.id || 1
    );
    setModuleId(approvedModules[0]?.id || modules[0]?.id || 1);
    setTrainerId(trainers.find((t) => t.isActive)?.id || trainers[0]?.id || "u-trainer-1");
    setPlacementId(placements.find((p) => p.isActive)?.id || placements[0]?.id || 1);
    setMethod("Offline");
    setStartDate("2026-07-14");
    setEndDate("2026-07-15");
    setStartTime("08:30");
    setEndTime("17:00");
    setDurationValue(2);
    setDurationUnit("Day");
    setTotalHours(16);
    setRoomOrLink("TC Regional Hall Lt. 2");
    setMaxQuota(30);
    setScheduleStatus("On Progress");
    setModalOpen(true);
  };

  const openEditModal = (sched: TrainingSchedule) => {
    setEditingId(sched.id);
    setModalErrors([]);
    setAllowUnapprovedOverride(Boolean(sched.overrideUnapprovedReason));
    setOverrideReason(sched.overrideUnapprovedReason || "");
    setBatchCode(sched.batchCode);
    setTrainingNameId(sched.trainingNameId);
    setModuleId(sched.moduleId);
    setTrainerId(sched.trainerId);
    setPlacementId(sched.placementId);
    setMethod(sched.method);
    setStartDate(sched.startDate);
    setEndDate(sched.endDate);
    setStartTime(sched.startTime);
    setEndTime(sched.endTime);
    setDurationValue(sched.durationValue);
    setDurationUnit(sched.durationUnit);
    setTotalHours(sched.totalHours);
    setRoomOrLink(sched.roomOrLink);
    setMaxQuota(sched.maxQuota);
    setScheduleStatus(sched.scheduleStatus);
    setModalOpen(true);
  };

  const handleDurationValueChange = (val: number) => {
    setDurationValue(val);
    setTotalHours(convertDurationToHours(val, durationUnit));
  };

  const handleDurationUnitChange = (unit: DurationUnitType) => {
    setDurationUnit(unit);
    setTotalHours(convertDurationToHours(durationValue, unit));
  };

  const liveConflictPreview = useMemo(() => {
    if (!modalOpen) return { ok: true, errors: [], warnings: [] };
    return validateScheduleProposal({
      proposal: {
        batchCode,
        trainingNameId,
        moduleId,
        trainerId,
        placementId,
        method,
        startDate,
        endDate,
        startTime,
        endTime,
        durationValue,
        durationUnit,
        totalHours,
        roomOrLink,
        maxQuota,
        scheduleStatus,
      },
      editingScheduleId: editingId,
      schedules,
      modules,
      enrollments,
      allowUnapprovedOverride:
        currentUser.role === "kepala_admin" && allowUnapprovedOverride,
    });
  }, [
    modalOpen,
    batchCode,
    trainingNameId,
    moduleId,
    trainerId,
    placementId,
    method,
    startDate,
    endDate,
    startTime,
    endTime,
    durationValue,
    durationUnit,
    totalHours,
    roomOrLink,
    maxQuota,
    scheduleStatus,
    editingId,
    schedules,
    modules,
    enrollments,
    currentUser.role,
    allowUnapprovedOverride,
  ]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setModalErrors([]);
    const payload = {
      batchCode,
      trainingNameId,
      moduleId,
      trainerId,
      placementId,
      method,
      startDate,
      endDate,
      startTime,
      endTime,
      durationValue,
      durationUnit,
      totalHours,
      roomOrLink,
      maxQuota,
      scheduleStatus,
    };

    const opts = {
      allowUnapprovedOverride:
        currentUser.role === "kepala_admin" && allowUnapprovedOverride,
      overrideReason,
    };
    const res =
      editingId !== null
        ? updateSchedule(editingId, payload, opts)
        : addSchedule(payload, opts);

    if (!res.ok) {
      const msg = res.error || "Konflik atau data jadwal tidak valid.";
      setModalErrors([msg]);
      notify({
        type: "error",
        title: "Jadwal Belum Disimpan",
        message: msg,
        category: "Jadwal",
      });
      return;
    }
    notify({
      type: "success",
      title: editingId !== null ? "Jadwal Diperbarui" : "Jadwal Batch Ditambahkan",
      message: `Batch ${batchCode} berhasil ${editingId !== null ? "diperbarui" : "ditambahkan"}.`,
      category: "Jadwal",
    });
    setModalOpen(false);
  };

  const statusBadge = (st: EnrollmentStatus) => {
    switch (st) {
      case "Completed":
        return "bg-emerald-100 text-emerald-800 border-emerald-200";
      case "On Progress":
        return "bg-blue-100 text-blue-800 border-blue-200";
      case "Pending":
        return "bg-amber-100 text-amber-800 border-amber-200";
      case "Suspended":
        return "bg-orange-100 text-orange-800 border-orange-200";
      case "Failed":
        return "bg-rose-100 text-rose-800 border-rose-300";
      case "Cancelled":
        return "bg-rose-100 text-rose-800 border-rose-200";
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-start sm:items-center gap-2.5">
            <CalendarDays className="w-6 h-6 text-blue-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>Training Schedule & Kalender Kegiatan 2026</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manajemen jadwal batch pelatihan tahunan dengan Kalkulator Konversi Durasi Otomatis (Hour / Day / Month ke Hours).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Dual View Toggle */}
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/80">
            <button
              onClick={() => setViewMode("calendar")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${viewMode === "calendar"
                ? "bg-white text-blue-600 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Kalender Visual 2026
            </button>
            <button
              onClick={() => setViewMode("table")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${viewMode === "table"
                ? "bg-white text-blue-600 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Tabel Daftar Batch
            </button>
          </div>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="ALL">Semua Tahun</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                Tahun {y}
              </option>
            ))}
          </select>

          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="ALL">Semua Bulan (Jan - Des)</option>
            {MONTHS.map((m) => (
              <option key={m.num} value={m.num}>
                {m.name} {selectedYear !== "ALL" ? selectedYear : ""}
              </option>
            ))}
          </select>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="ALL">Semua Metode</option>
            <option value="Offline">Offline</option>
            <option value="Online">Online</option>
            <option value="Hybrid">Hybrid</option>
          </select>

          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white max-w-[200px] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="ALL">Semua Modul</option>
            {modules.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.moduleCode} - {m.moduleTitle}
              </option>
            ))}
          </select>

          <select
            value={trainerFilter}
            onChange={(e) => setTrainerFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="ALL">Semua Trainer</option>
            {trainers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="ALL">Semua Status</option>
            <option value="Pending">Pending</option>
            <option value="On Progress">On Progress</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          <button
            onClick={openCreateModal}
            className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-sm transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Jadwal Batch
          </button>
        </div>
      </div>

      {pageError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{pageError}</span>
          </div>
          <button type="button" onClick={() => setPageError(null)} className="underline">
            Tutup
          </button>
        </div>
      )}

      {/* DUAL VIEW MODE: CALENDAR VS TABLE */}
      {viewMode === "calendar" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {MONTHS.filter(
            (m) => selectedMonth === "ALL" || m.num === selectedMonth
          ).map((monthObj) => {
            const monthEvents = filteredSchedules.filter((s) =>
              selectedYear === "ALL"
                ? s.startDate.slice(5, 7) === monthObj.num
                : s.startDate.startsWith(`${selectedYear}-${monthObj.num}`)
            );
            return (
              <div
                key={monthObj.num}
                className="bg-white rounded-2xl border border-slate-200/90 shadow-sm flex flex-col overflow-hidden"
              >
                <div className="bg-slate-50/90 border-b border-slate-200 text-slate-900 px-4 py-3 flex items-center justify-between">
                  <span className="font-bold text-sm">
                    {monthObj.name} {selectedYear !== "ALL" ? selectedYear : ""}
                  </span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80 font-semibold">
                    {monthEvents.length} Batch
                  </span>
                </div>

                <div className="p-4 flex-1 space-y-3">
                  {monthEvents.length === 0 ? (
                    <div className="text-xs text-slate-400 py-8 text-center border border-dashed border-slate-200 rounded-xl">
                      Belum ada jadwal batch pada bulan ini
                    </div>
                  ) : (
                    monthEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="p-3.5 rounded-xl border border-slate-200/90 bg-slate-50/60 hover:bg-white hover:border-blue-200 hover:shadow-sm transition space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/70">
                            {ev.batchCode}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${statusBadge(
                              ev.scheduleStatus
                            )}`}
                          >
                            {ev.scheduleStatus}
                          </span>
                        </div>

                        <div className="text-sm font-bold text-slate-900 leading-snug">
                          {getTrainingTitle(ev.trainingNameId)}
                        </div>
                        <div className="text-xs text-slate-600">
                          Modul: <span className="font-medium">{getModuleTitle(ev.moduleId)}</span>
                        </div>
                        {(() => {
                          const comps = syllabusComponentsByScheduleId.get(ev.id) || [];
                          if (comps.length === 0) return null;
                          return (
                            <div className="space-y-1 pt-0.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                                Komponen Silabus
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {comps.map((c, idx) => (
                                  <span
                                    key={`${ev.id}-comp-${idx}`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200/80 text-[11px] font-semibold text-indigo-900 max-w-full"
                                    title={`${c.title} (${c.contentType})${c.sessionTitle ? ` • ${c.sessionTitle}` : ""}`}
                                  >
                                    <span className="truncate">{c.title}</span>
                                    <span className="text-[9px] px-1 rounded bg-white text-indigo-700 border border-indigo-200/60 shrink-0 font-bold">
                                      {c.contentType}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })()}

                        <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-slate-600">
                          <div className="flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span className="truncate">{getPlacementName(ev.placementId)}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">{getUserName(ev.trainerId)}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                            <span>
                              {ev.durationValue} {ev.durationUnit} ({ev.totalHours} Jam)
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            {ev.method === "Online" ? (
                              <Video className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
                            ) : (
                              <Building2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            )}
                            <span className="font-semibold">{ev.method}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                          <div>
                            <div>
                              {ev.startDate} s/d {ev.endDate} ({ev.startTime}-{ev.endTime})
                            </div>
                            {(() => {
                              const ids = ev.participantEnrollmentIds || [];
                              const hadirCount = ids.filter(
                                (eid) => ev.attendanceMap?.[eid]?.status === "Hadir"
                              ).length;
                              return (
                                <div className="mt-1 inline-flex items-center gap-1.5 font-semibold text-slate-700">
                                  <Users className="w-3 h-3 text-blue-600" />
                                  <span>
                                    Peserta: {ids.length}/{ev.maxQuota}
                                  </span>
                                  <span className="text-emerald-700">({hadirCount} Hadir)</span>
                                </div>
                              );
                            })()}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/schedule/${ev.id}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[11px] transition"
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Presensi</span>
                            </Link>
                            <button
                              onClick={() => openEditModal(ev)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 text-blue-600 transition"
                              title="Edit Jadwal"
                            >
                              <SquarePen className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() =>
                                void handleConfirmDeleteSchedule(ev.id, ev.batchCode)
                              }
                              className="p-1.5 rounded-lg border border-slate-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                              title="Hapus Jadwal"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold">
                  <th className="py-3.5 px-4">Batch Code</th>
                  <th className="py-3.5 px-4">Training Name, Modul &amp; Komponen Silabus</th>
                  <th className="py-3.5 px-4">Trainer</th>
                  <th className="py-3.5 px-4">System Operasi & Metode</th>
                  <th className="py-3.5 px-4">Tanggal & Jam</th>
                  <th className="py-3.5 px-4">Duration</th>
                  <th className="py-3.5 px-4">Hours</th>
                  <th className="py-3.5 px-4">Peserta &amp; Presensi</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredSchedules.map((sched) => (
                  <tr key={sched.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-bold text-blue-700">
                      {sched.batchCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">
                        {getTrainingTitle(sched.trainingNameId)}
                      </div>
                      <div className="text-slate-500">
                        {getModuleTitle(sched.moduleId)}
                      </div>
                      {(syllabusComponentsByScheduleId.get(sched.id) || []).length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(syllabusComponentsByScheduleId.get(sched.id) || []).map((c, idx) => (
                            <span
                              key={`${sched.id}-tbl-comp-${idx}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[10px] font-semibold text-indigo-800"
                              title={c.sessionTitle || undefined}
                            >
                              <span>{c.title}</span>
                              <span className="text-[9px] text-indigo-600 font-bold">
                                ({c.contentType})
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800">
                      {getUserName(sched.trainerId)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800">
                        {getPlacementName(sched.placementId)}
                      </div>
                      <span
                        className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold ${sched.method === "Online"
                          ? "bg-cyan-100 text-cyan-800"
                          : "bg-indigo-100 text-indigo-800"
                          }`}
                      >
                        {sched.method}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      <div>
                        {sched.startDate} s/d {sched.endDate}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Pukul {sched.startTime} - {sched.endTime} WIB
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-800">
                      {sched.durationValue} {sched.durationUnit}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200">
                        {sched.totalHours} Jam
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      {(() => {
                        const ids = sched.participantEnrollmentIds || [];
                        const hadirCount = ids.filter(
                          (eid) => sched.attendanceMap?.[eid]?.status === "Hadir"
                        ).length;
                        return (
                          <Link
                            href={`/schedule/${sched.id}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-[11px] transition"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>
                              {ids.length}/{sched.maxQuota} ({hadirCount} Hadir)
                            </span>
                          </Link>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${statusBadge(
                          sched.scheduleStatus
                        )}`}
                      >
                        {sched.scheduleStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/schedule/${sched.id}`}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-blue-600 text-white text-[11px] font-semibold transition"
                        >
                          Kelola Presensi
                        </Link>
                        <button
                          onClick={() => openEditModal(sched)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-blue-50 text-blue-600 hover:bg-blue-100 transition"
                          title="Edit Jadwal"
                        >
                          <SquarePen className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            void handleConfirmDeleteSchedule(sched.id, sched.batchCode)
                          }
                          className="p-1.5 rounded-lg border border-slate-200 bg-rose-50 text-rose-600 hover:bg-rose-100 transition"
                          title="Hapus Jadwal"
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
        </div>
      )}

      {/* MODAL FORM TAMBAH / EDIT JADWAL */}
      {modalOpen && (
        <ModalPortal
          scrollInContent
          onClose={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col p-6 shadow-2xl border border-slate-200">
            <div className="shrink-0 flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingId ? "Edit Jadwal Batch Pelatihan" : "Tambah Jadwal Batch Baru 2026"}
                </h2>
                <p className="text-xs text-slate-500">
                  Dilengkapi kalkulator durasi otomatis (1 Hour = 1 Jam, 1 Day = 8 Jam, 1 Month = 160 Jam)
                </p>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto space-y-4 pr-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Batch Code (Auto-Generated)
                  </label>
                  <input
                    type="text"
                    value={batchCode}
                    onChange={(e) => setBatchCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status Batch
                  </label>
                  <select
                    value={scheduleStatus}
                    onChange={(e) => setScheduleStatus(e.target.value as EnrollmentStatus)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="Pending">Pending</option>
                    <option value="On Progress">On Progress</option>
                    <option value="Completed">Completed</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Training Name
                  </label>
                  <select
                    value={trainingNameId}
                    onChange={(e) => setTrainingNameId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    {trainingNames.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.trainingCode} - {t.trainingTitle}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Modul Pelatihan {allowUnapprovedOverride ? "(Termasuk Non-Approved)" : "(Approved Only)"}
                  </label>
                  <select
                    value={moduleId}
                    onChange={(e) => setModuleId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    {selectableModulesForModal.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.moduleCode} - {m.moduleTitle}{" "}
                        {m.verificationStatus !== "Approved" ? `[${m.verificationStatus}]` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Trainer / Instruktur
                  </label>
                  <select
                    value={trainerId}
                    onChange={(e) => setTrainerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    {trainers.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.fullName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    System Operasi / Lokasi
                  </label>
                  <select
                    value={placementId}
                    onChange={(e) => setPlacementId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    {placements.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.placementName} ({p.region})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Pelatihan
                  </label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as TrainingMethod)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="Offline">Offline (Tatap Muka / Lab TC)</option>
                    <option value="Online">Online (Virtual / Zoom)</option>
                    <option value="Hybrid">Hybrid (Tatap Muka &amp; Virtual)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ruangan TC / Link Virtual
                  </label>
                  <input
                    type="text"
                    value={roomOrLink}
                    onChange={(e) => setRoomOrLink(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Selesai
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jam Mulai
                  </label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jam Selesai
                  </label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    required
                  />
                </div>
              </div>

              {/* Automatic Duration Calculator Box */}
              <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200">
                <div className="text-xs font-semibold text-indigo-900 flex items-center gap-1.5 mb-3">
                  <Calculator className="w-3.5 h-3.5 text-indigo-600" />
                  Kalkulator Konversi Durasi ke Hours Otomatis
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Duration (Angka)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={durationValue}
                      onChange={(e) => handleDurationValueChange(Number(e.target.value))}
                      className="w-full rounded-xl border border-indigo-200 px-3 py-2 text-sm font-bold bg-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Satuan (Hour / Day / Month)
                    </label>
                    <select
                      value={durationUnit}
                      onChange={(e) =>
                        handleDurationUnitChange(e.target.value as DurationUnitType)
                      }
                      className="w-full rounded-xl border border-indigo-200 px-3 py-2 text-sm font-bold bg-white"
                    >
                      <option value="Hour">Hour (x1 Jam)</option>
                      <option value="Day">Day (x8 Jam)</option>
                      <option value="Month">Month (x160 Jam)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Total Hours (Otomatis & Editable)
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="0.5"
                      value={totalHours}
                      onChange={(e) => setTotalHours(Number(e.target.value))}
                      className="w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 text-sm font-bold text-indigo-700"
                      required
                    />
                  </div>
                </div>
              </div>

              {currentUser.role === "kepala_admin" && (
                <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs space-y-2">
                  <label className="flex items-center gap-2 font-semibold text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowUnapprovedOverride}
                      onChange={(e) => setAllowUnapprovedOverride(e.target.checked)}
                    />
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                    <span>Override Kepala Admin: Izinkan penjadwalan modul non-Approved</span>
                  </label>
                  {allowUnapprovedOverride && (
                    <input
                      type="text"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Alasan override (misal: Uji coba kurikulum batch pilot)..."
                      className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-xs"
                    />
                  )}
                </div>
              )}

              {(modalErrors.length > 0 || !liveConflictPreview.ok) && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                    <span>Validasi &amp; Deteksi Bentrok Jadwal:</span>
                  </div>
                  <ul className="list-disc list-inside space-y-0.5">
                    {(modalErrors.length > 0 ? modalErrors : liveConflictPreview.errors).map(
                      (err, idx) => (
                        <li key={idx}>{err}</li>
                      )
                    )}
                  </ul>
                </div>
              )}

              </div>

              <div className="mt-3 flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
                >
                  Simpan Jadwal Pelatihan
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}

