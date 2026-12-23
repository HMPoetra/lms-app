"use client";

import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  History,
  MapPin,
  Plus,
  Trash2,
  Unlock,
  User,
  UserCheck,
  Users,
  Video,
} from "lucide-react";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useFeedback } from "@/context/FeedbackContext";
import { useLMS, AttendanceStatus } from "@/context/LMSContext";
import { getScheduleSyllabusComponents } from "@/lib/lms-audience";

const ATTENDANCE_OPTIONS: AttendanceStatus[] = [
  "Hadir",
  "Izin",
  "Alpha",
  "Belum Dicatat",
];

export default function ScheduleBatchAttendancePage() {
  const params = useParams();
  const scheduleIdParam = Number(params?.id);

  const {
    currentUser,
    schedules,
    materials,
    tieredPrograms,
    enrollments,
    assignEnrollmentToSchedule,
    removeEnrollmentFromSchedule,
    markBatchAttendance,
    markBulkBatchAttendance,
    getTrainingTitle,
    getModuleTitle,
    getUserName,
    getPlacementName,
    getCompanyName,
    getPositionName,
  } = useLMS();

  const schedule = useMemo(
    () => schedules.find((s) => s.id === scheduleIdParam) || null,
    [schedules, scheduleIdParam]
  );

  const linkedSyllabusComponents = useMemo(
    () =>
      schedule ? getScheduleSyllabusComponents(schedule, materials, tieredPrograms) : [],
    [schedule, materials, tieredPrograms]
  );

  const isReadOnly = currentUser.role === "trainee";

  const [selectedEnrollmentToAdd, setSelectedEnrollmentToAdd] = useState<string>("");
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [showHistory, setShowHistory] = useState<boolean>(false);

  const { notify, confirm } = useFeedback();

  const showToast = (msg: string, type: "success" | "error" = "success") => {
    notify({
      type,
      title: type === "error" ? "Presensi Batch Gagal" : "Presensi Batch",
      message: msg,
      category: "Presensi",
    });
  };

  const participantIds = schedule?.participantEnrollmentIds || [];
  const attendanceMap = schedule?.attendanceMap || {};

  const batchEnrollments = useMemo(() => {
    return participantIds
      .map((eid) => enrollments.find((e) => e.id === eid))
      .filter((e): e is NonNullable<typeof e> => Boolean(e));
  }, [participantIds, enrollments]);

  const availableEnrollments = useMemo(() => {
    if (!schedule) return [];
    const list = enrollments.filter(
      (e) => !participantIds.includes(e.id) && e.status !== "Cancelled"
    );
    return [...list].sort((a, b) => {
      const aMatch = a.moduleId === schedule.moduleId ? 0 : 1;
      const bMatch = b.moduleId === schedule.moduleId ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [enrollments, participantIds, schedule]);

  const counts = useMemo(() => {
    let hadir = 0;
    let izin = 0;
    let alpha = 0;
    let belum = 0;
    batchEnrollments.forEach((enr) => {
      const st = attendanceMap[enr.id]?.status || "Belum Dicatat";
      if (st === "Hadir") hadir++;
      else if (st === "Izin") izin++;
      else if (st === "Alpha") alpha++;
      else belum++;
    });
    const recorded = hadir + izin + alpha;
    const rate = recorded > 0 ? Math.round((hadir / recorded) * 100) : 0;
    return { hadir, izin, alpha, belum, recorded, rate };
  }, [batchEnrollments, attendanceMap]);

  if (!schedule) {
    return (
      <div className="bg-white rounded-2xl p-8 border border-slate-200 shadow-sm text-center space-y-4">
        <div className="text-base font-bold text-slate-900">
          Jadwal Batch Tidak Ditemukan
        </div>
        <Link
          href="/schedule"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Daftar Jadwal
        </Link>
      </div>
    );
  }

  const handleAssignParticipant = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    const eid = Number(selectedEnrollmentToAdd || availableEnrollments[0]?.id);
    if (!eid) return;
    const res = assignEnrollmentToSchedule(schedule.id, eid);
    if (res.ok) {
      setSelectedEnrollmentToAdd("");
      showToast("Peserta ditambahkan ke daftar hadir batch.", "success");
    } else {
      showToast(res.error || "Gagal menambahkan peserta.", "error");
    }
  };

  const handleMarkStatus = (enrollmentId: number, status: AttendanceStatus) => {
    if (isReadOnly) return;
    const noteVal =
      noteDrafts[enrollmentId] !== undefined
        ? noteDrafts[enrollmentId]
        : attendanceMap[enrollmentId]?.note;
    const res = markBatchAttendance(schedule.id, enrollmentId, status, noteVal);
    if (!res.ok) {
      showToast(res.error || "Gagal menyimpan presensi.", "error");
      return;
    }
    if ((schedule.method === "Online" || schedule.method === "Hybrid") && status === "Hadir") {
      showToast(
        "Presensi Hadir tersimpan! Akses kuis virtual_session pada modul terkait otomatis terbuka bagi peserta."
      );
    } else {
      showToast(`Status presensi diperbarui menjadi ${status}.`);
    }
  };

  const handleBulkStatus = (status: AttendanceStatus) => {
    if (isReadOnly || batchEnrollments.length === 0) return;
    const res = markBulkBatchAttendance(
      schedule.id,
      batchEnrollments.map((e) => e.id),
      status
    );
    if (!res.ok) {
      showToast(res.error || "Gagal memperbarui presensi massal.", "error");
      return;
    }
    showToast(
      `Seluruh ${batchEnrollments.length} peserta ditandai "${status}".${(schedule.method === "Online" || schedule.method === "Hybrid") &&
        status === "Hadir"
        ? " Akses kuis virtual_session otomatis terbuka."
        : ""
      }`
    );
  };

  const statusBadgeClass = (st: AttendanceStatus) => {
    switch (st) {
      case "Hadir":
        return "bg-emerald-100 text-emerald-800 border-emerald-300";
      case "Izin":
        return "bg-amber-100 text-amber-800 border-amber-300";
      case "Alpha":
        return "bg-rose-100 text-rose-800 border-rose-300";
      default:
        return "bg-slate-100 text-slate-600 border-slate-300";
    }
  };

  const historyList = schedule.attendanceHistory || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/schedule"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Jadwal 2026</span>
            </Link>
            <Link
              href={`/modules/${schedule.moduleId}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition border border-blue-200"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Buka Modul Silabus</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200/70">
              {schedule.batchCode}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${schedule.method === "Online"
                ? "bg-cyan-50 text-cyan-800 border border-cyan-200"
                : schedule.method === "Hybrid"
                  ? "bg-purple-50 text-purple-800 border border-purple-200"
                  : "bg-indigo-50 text-indigo-800 border border-indigo-200"
                }`}
            >
              {schedule.method === "Online" ? <Video className="w-3.5 h-3.5" /> : <Building2 className="w-3.5 h-3.5" />}
              {schedule.method}
            </span>
            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 text-slate-700">
              {schedule.scheduleStatus}
            </span>
          </div>
        </div>

        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Presensi &amp; Daftar Peserta Batch: {getTrainingTitle(schedule.trainingNameId)}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Modul: <strong className="text-slate-900">{getModuleTitle(schedule.moduleId)}</strong>
          </p>
          {linkedSyllabusComponents.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-indigo-700">Komponen Silabus:</span>
              {linkedSyllabusComponents.map((c, idx) => (
                <span
                  key={`det-comp-${idx}`}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-900"
                >
                  <span>{c.title}</span>
                  <span className="text-[10px] font-bold text-indigo-600">({c.contentType})</span>
                  {c.sessionTitle && (
                    <span className="text-[10px] text-slate-500">• {c.sessionTitle}</span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-slate-600 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2">
            <User className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              Trainer: <strong className="text-slate-900">{getUserName(schedule.trainerId)}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="w-3.5 h-3.5 text-rose-500" />
            <span>
              System Operasi:{" "}
              <strong className="text-slate-900">
                {getPlacementName(schedule.placementId)} ({schedule.roomOrLink})
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <CalendarDays className="w-3.5 h-3.5 text-blue-600" />
            <span>
              Tanggal:{" "}
              <strong className="text-slate-900">
                {schedule.startDate} s/d {schedule.endDate}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-indigo-600" />
            <span>
              Pukul{" "}
              <strong className="text-slate-900">
                {schedule.startTime} - {schedule.endTime} WIB ({schedule.totalHours} Jam)
              </strong>
            </span>
          </div>
        </div>

        {(schedule.method === "Online" || schedule.method === "Hybrid") && (
          <div className="p-3.5 rounded-xl bg-cyan-50/70 border border-cyan-200 text-xs text-cyan-950 flex items-center gap-2.5">
            <Unlock className="w-4 h-4 text-cyan-700 shrink-0" />
            <span>
              <strong>Integrasi Virtual Session Otomatis:</strong> Peserta yang dicatat{" "}
              <strong>Hadir</strong> pada batch {schedule.method} ini akan otomatis terbuka akses kuis{" "}
              <code>virtual_session</code> (Zoom/Meet) untuk modul{" "}
              <strong>{getModuleTitle(schedule.moduleId)}</strong> di Portal Trainee.
            </span>
          </div>
        )}
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-sm">
          <div className="text-xs font-medium text-slate-500">
            Peserta Terdaftar / Kuota
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {batchEnrollments.length} / {schedule.maxQuota}
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-emerald-200/80 shadow-sm">
          <div className="text-xs font-medium text-emerald-700">Hadir</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
            {counts.hadir}
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-amber-200/80 shadow-sm">
          <div className="text-xs font-medium text-amber-700">Izin</div>
          <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">
            {counts.izin}
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-sm">
          <div className="text-xs font-medium text-slate-500">
            Alpha / Belum Dicatat
          </div>
          <div className="text-2xl font-bold text-rose-600 mt-1 tabular-nums">
            {counts.alpha}{" "}
            <span className="text-sm font-semibold text-slate-400">/ {counts.belum}</span>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-blue-200/80 shadow-sm">
          <div className="text-xs font-medium text-blue-700">
            Tingkat Kehadiran
          </div>
          <div className="text-2xl font-bold text-blue-600 mt-1 tabular-nums">
            {counts.rate}%
          </div>
        </div>
      </div>

      {/* Add Participant & Bulk Attendance Bar */}
      {!isReadOnly && (
        <form
          onSubmit={handleAssignParticipant}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div className="flex-1 min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tambahkan Peserta ke Batch Ini (Validasi Kuota &amp; Bentrok Waktu Otomatis)
              </label>
              <select
                value={selectedEnrollmentToAdd || String(availableEnrollments[0]?.id || "")}
                onChange={(e) => setSelectedEnrollmentToAdd(e.target.value)}
                disabled={availableEnrollments.length === 0}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              >
                {availableEnrollments.length === 0 ? (
                  <option value="">Seluruh peserta aktif sudah terdaftar di batch ini</option>
                ) : (
                  availableEnrollments.map((enr) => (
                    <option key={enr.id} value={enr.id}>
                      {enr.fullName} — {getCompanyName(enr.companyId)} /{" "}
                      {getPlacementName(enr.placementId)} ({getModuleTitle(enr.moduleId)})
                    </option>
                  ))
                )}
              </select>
            </div>
            <button
              type="submit"
              disabled={availableEnrollments.length === 0}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold shadow-sm transition shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambahkan ke Batch</span>
            </button>
          </div>

          {batchEnrollments.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 text-xs">
              <span className="font-semibold text-slate-600">Aksi Presensi Massal:</span>
              <button
                type="button"
                onClick={() => handleBulkStatus("Hadir")}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1.5 transition"
              >
                <UserCheck className="w-3 h-3" />
                Semua Hadir
              </button>
              <button
                type="button"
                onClick={() => handleBulkStatus("Izin")}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-semibold transition"
              >
                Semua Izin
              </button>
              <button
                type="button"
                onClick={() => handleBulkStatus("Alpha")}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold transition"
              >
                Semua Alpha
              </button>
              <button
                type="button"
                onClick={() => handleBulkStatus("Belum Dicatat")}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition"
              >
                Reset Status
              </button>
            </div>
          )}
        </form>
      )}

      {/* Roster & Attendance Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Daftar Peserta &amp; Pencatatan Kehadiran ({batchEnrollments.length})</span>
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition"
            >
              <History className="w-3.5 h-3.5" />
              Riwayat Presensi ({historyList.length})
            </button>
            {isReadOnly && (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
                Mode Read-Only
              </span>
            )}
          </div>
        </div>

        {showHistory && (
          <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 max-h-56 overflow-y-auto space-y-1.5 text-[11px]">
            <div className="font-semibold text-slate-700">
              Riwayat Perubahan Presensi Batch:
            </div>
            {historyList.length === 0 ? (
              <div className="text-slate-500">Belum ada perubahan presensi tercatat.</div>
            ) : (
              historyList.map((h) => {
                const enr = enrollments.find((e) => e.id === h.enrollmentId);
                return (
                  <div
                    key={h.id}
                    className="p-2.5 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <strong>{enr?.fullName || `Enrollment #${h.enrollmentId}`}</strong>:{" "}
                      <span className="text-slate-500">{h.previousStatus}</span> →{" "}
                      <strong className="text-blue-700">{h.newStatus}</strong>
                      {h.note ? <span className="text-slate-500"> ({h.note})</span> : null}
                    </div>
                    <div className="text-slate-400 font-mono">
                      oleh {h.changedByName} • {h.changedAt}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {batchEnrollments.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada peserta yang ditambahkan ke batch ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold">
                  <th className="py-3 px-4">Nama Peserta</th>
                  <th className="py-3 px-4">Perusahaan &amp; Unit</th>
                  <th className="py-3 px-4 text-center">Status Kehadiran</th>
                  {!isReadOnly && <th className="py-3 px-4">Ubah Presensi</th>}
                  <th className="py-3 px-4">Catatan Kehadiran</th>
                  {!isReadOnly && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batchEnrollments.map((enr) => {
                  const att = attendanceMap[enr.id];
                  const currentStatus: AttendanceStatus = att?.status || "Belum Dicatat";
                  const noteValue =
                    noteDrafts[enr.id] !== undefined ? noteDrafts[enr.id] : att?.note || "";

                  return (
                    <tr key={enr.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <Link
                          href={`/users-data?search=${encodeURIComponent(enr.fullName)}`}
                          className="font-bold text-blue-700 hover:underline"
                        >
                          {enr.fullName}
                        </Link>
                        <div className="text-[11px] text-slate-500">
                          {getPositionName(enr.jobPositionId)} • Nilai: {enr.finalGrade.toFixed(1)} •{" "}
                          <span className="font-semibold">{enr.status}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">
                          {getCompanyName(enr.companyId)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {getPlacementName(enr.placementId)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-bold border ${statusBadgeClass(
                            currentStatus
                          )}`}
                        >
                          {currentStatus}
                        </span>
                        {att?.updatedAt && (
                          <div className="text-[10px] text-slate-400 mt-1">
                            {att.updatedAt}
                          </div>
                        )}
                      </td>
                      {!isReadOnly && (
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1">
                            {ATTENDANCE_OPTIONS.map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => handleMarkStatus(enr.id, opt)}
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${currentStatus === opt
                                  ? "bg-slate-900 text-white border-slate-900"
                                  : "bg-white hover:bg-slate-100 text-slate-700 border-slate-300"
                                  }`}
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        </td>
                      )}
                      <td className="py-3 px-4">
                        {isReadOnly ? (
                          <span className="text-slate-600">{att?.note || "-"}</span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={noteValue}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [enr.id]: e.target.value,
                                }))
                              }
                              placeholder="Catatan hadir/izin..."
                              className="w-40 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                            <button
                              type="button"
                              onClick={() => handleMarkStatus(enr.id, currentStatus)}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold border border-slate-200 transition"
                            >
                              Simpan
                            </button>
                          </div>
                        )}
                      </td>
                      {!isReadOnly && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirm({
                                title: `Keluarkan ${enr.fullName} dari Batch?`,
                                message:
                                  "Peserta akan dilepas dari jadwal batch ini dan data kehadirannya pada sesi ini akan diarsipkan.",
                                confirmLabel: "Ya, Keluarkan",
                                variant: "warning",
                              });
                              if (!ok) return;
                              removeEnrollmentFromSchedule(schedule.id, enr.id);
                              showToast(`${enr.fullName} dikeluarkan dari daftar batch.`);
                            }}
                            className="p-1.5 rounded-lg border border-slate-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                            title="Keluarkan dari Batch"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
