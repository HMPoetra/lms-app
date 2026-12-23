"use client";

import {
  Award,
  Lock,
  Printer,
  ShieldCheck,
  X,
} from "lucide-react";

import React, { Suspense, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useLMS,
  QUIZ_CATEGORIES,
  DEFAULT_ZERO_WEIGHTS,
  buildTranscriptEvaluationRows,
  getGradeLetterAndPredicate,
} from "@/context/LMSContext";
import { PageLoadingView } from "@/components/PageLoadingView";

function RaportPrintContent() {
  const searchParams = useSearchParams();
  const enrollmentIdParam = Number(searchParams.get("enrollmentId") || 0);
  const userIdParam = searchParams.get("userId") || "";
  const serialParam = (searchParams.get("serial") || "").trim();
  const nameParam = (searchParams.get("name") || "").trim();

  const {
    isStoreHydrated,
    isAuthenticated,
    currentUser,
    users,
    enrollments,
    modules,
    moduleWeights,
    moduleEnabledCategories,
    quizPackages,
    assessmentSubmissions,
    getCompanyName,
    getPlacementName,
    getPositionName,
    getUserName,
  } = useLMS();

  const enrollment = useMemo(() => {
    if (enrollmentIdParam > 0) {
      return enrollments.find((e) => e.id === enrollmentIdParam) || null;
    }
    if (serialParam) {
      const bySerial = enrollments.find(
        (e) =>
          e.certificateNumber &&
          e.certificateNumber.toUpperCase() === serialParam.toUpperCase()
      );
      if (bySerial) return bySerial;
    }
    if (userIdParam) {
      return enrollments.find((e) => e.traineeId === userIdParam) || null;
    }
    if (nameParam && currentUser.role !== "trainee") {
      const byName = enrollments.find(
        (e) => e.fullName.toLowerCase() === nameParam.toLowerCase()
      );
      if (byName) return byName;
    }
    return (
      enrollments.find((e) => e.traineeId === currentUser.id) ||
      (currentUser.role !== "trainee" ? enrollments[0] : null) ||
      null
    );
  }, [enrollmentIdParam, serialParam, userIdParam, nameParam, enrollments, currentUser]);

  if (!isStoreHydrated) {
    return (
      <PageLoadingView
        variant="print"
        fullScreen
        title="Menyiapkan Lembar Raport Nilai Resmi..."
        subtitle="Mengambil rincian nilai kategori evaluasi dan status kelulusan peserta..."
      />
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full text-center border border-slate-200 shadow-lg space-y-4">
          <Lock className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Sesi Login Diperlukan</h1>
          <p className="text-xs text-slate-600">
            Silakan masuk terlebih dahulu ke Portal LMS untuk mencetak atau mengunduh raport nilai peserta.
          </p>
          <Link
            href="/login"
            className="inline-block px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
          >
            Masuk ke Portal LMS
          </Link>
        </div>
      </div>
    );
  }

  if (!enrollment) {
    return (
      <div className="p-8 text-center text-rose-600 font-bold">
        Data enrollment peserta tidak ditemukan. Silakan tutup dan coba kembali.
      </div>
    );
  }

  if (currentUser.role === "trainee" && enrollment.traineeId !== currentUser.id) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full text-center border border-rose-200 shadow-lg space-y-4">
          <Lock className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Akses Ditolak (403)</h1>
          <p className="text-xs text-slate-600">
            Akun Trainee hanya berwenang melihat dan mencetak raport nilai miliknya sendiri.
          </p>
          <Link
            href="/trainee-portal"
            className="inline-block px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            Kembali ke Portal Trainee
          </Link>
        </div>
      </div>
    );
  }

  const mod = modules.find((m) => m.id === enrollment.moduleId);
  const weights = moduleWeights[enrollment.moduleId] || DEFAULT_ZERO_WEIGHTS;
  const kkm = mod?.passingGrade ?? 75;
  const summaryGrade = getGradeLetterAndPredicate(enrollment.finalGrade);
  const trainerName = getUserName(enrollment.trainerId);
  const kepalaAdminSigner =
    users.find((u) => u.role === "kepala_admin" && u.isActive)?.fullName ||
    "Kepala Admin TC";
  const activeItems =
    moduleEnabledCategories[enrollment.moduleId] ||
    QUIZ_CATEGORIES.filter((cat) => (weights[cat] || 0) > 0);
  const evaluationRows = buildTranscriptEvaluationRows({
    enrollment,
    module: mod,
    quizPackages,
    weights,
    activeCategories: activeItems,
    submissions: assessmentSubmissions.filter(
      (s) => s.enrollmentId === enrollment.id && s.moduleId === enrollment.moduleId
    ),
  });
  const scorableRows = evaluationRows.filter(
    (r) => r.rawWeight > 0 || r.kind === "manual"
  );
  const passedEvalCount = scorableRows.filter(
    (r) => !r.isPendingReview && r.score >= kkm
  ).length;

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-4 print:bg-white print:p-0 print:m-0">
      {/* ACTION BAR ATAS (PRINT: HIDDEN) */}
      <div className="no-print max-w-4xl mx-auto mb-6 bg-slate-900 text-white rounded-2xl p-4 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm shadow-sm">
            <Award />
          </div>
          <div>
            <div className="text-sm font-black tracking-wide text-white">
              Pratinjau Raport Nilai Resmi (Print Mode)
            </div>
            <div className="text-xs text-slate-300">
              Data diambil langsung dari transkrip evaluasi peserta di sistem LMS.
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => window.print()}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs shadow-md transition cursor-pointer"
          >
            <Printer />
            <span>Cetak Raport / Simpan PDF</span>
          </button>
          <button
            onClick={() => window.close()}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs border border-slate-700 transition cursor-pointer"
          >
            <X />
            <span>Tutup Jendela</span>
          </button>
        </div>
      </div>

      {/* DOKUMEN UTAMA RAPORT BELAJAR */}
      <div className="max-w-4xl mx-auto bg-white rounded-2xl p-8 sm:p-12 border border-slate-200 shadow-xl print:rounded-2xl print:shadow-none print:border-none print:p-0 print:m-0 space-y-6 text-slate-800">
        <div className="border-b-4 border-double border-megavision-blue-700 pb-5">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 flex items-center justify-center shrink-0">
                <img
                  src="/logo.png"
                  alt="MEGAVISION Logo"
                  className="w-full h-full object-contain filter drop-shadow-sm"
                />
              </div>
              <div>
                <div className="font-black text-xl tracking-tight text-slate-900 leading-tight">
                  PT MEGAVISION NUSANTARA
                </div>
                <div className="text-xs font-black text-blue-700 tracking-wider uppercase">
                  MEGAVISION TRAINING CENTER (TC) INDONESIA
                </div>
                <div className="text-[11px] text-slate-500 font-medium">
                  Jl. Batununggal Indah Raya No.396, Batununggal, Kec. Bandung Kidul, Kota Bandung, Jawa Barat 40266 • training@megavision.net.id
                </div>
              </div>
            </div>

            <div className="text-center sm:text-right sm:border-l sm:border-slate-200 sm:pl-5 space-y-1">
              <span className="inline-block px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black uppercase tracking-widest">
                TRANSKRIP RESMI LMS
              </span>
              <div className="font-mono text-xs font-bold text-slate-700">
                No. Reg: REG/TC-MV/2026/{String(enrollment.id).padStart(4, "0")}
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 text-center space-y-1">
            <h1 className="text-base sm:text-lg font-black uppercase text-slate-900 tracking-wider">
              LAPORAN HASIL EVALUASI KOMPETENSI TEKNISI (RAPORT BELAJAR)
            </h1>
            <p className="text-xs sm:text-sm font-extrabold text-blue-700 tracking-wide">
              MODUL: {(mod?.moduleTitle || "Pelatihan Operasional").toUpperCase()}
            </p>
          </div>
        </div>

        {/* Identitas Peserta */}
        <div className="bg-slate-50 rounded-xl p-4 sm:p-5 border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <div className="flex justify-between border-b border-slate-200 pb-1">
              <span className="text-slate-500">Nama Lengkap Trainee:</span>
              <strong className="text-slate-900">{enrollment.fullName}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200 pb-1">
              <span className="text-slate-500">Jabatan / Posisi:</span>
              <strong className="text-slate-900">{getPositionName(enrollment.jobPositionId)}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200 pb-1">
              <span className="text-slate-500">System Operasi:</span>
              <strong className="text-slate-900">{getPlacementName(enrollment.placementId)}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Perusahaan:</span>
              <strong className="text-slate-900">{getCompanyName(enrollment.companyId)}</strong>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between border-b border-slate-200 pb-1">
              <span className="text-slate-500">Kode Modul:</span>
              <strong className="font-mono text-blue-700">{mod?.moduleCode || "-"}</strong>
            </div>
            <div className="flex justify-between border-b border-slate-200 pb-1">
              <span className="text-slate-500">Metode &amp; Durasi:</span>
              <strong className="text-slate-900">
                {enrollment.method} • {enrollment.hours} Jam
              </strong>
            </div>
            <div className="flex justify-between border-b border-slate-200 pb-1">
              <span className="text-slate-500">Standar Kelulusan (KKM):</span>
              <strong className="text-emerald-700 font-bold">Passing Grade &ge; {kkm}.00</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Tanggal Terdaftar:</span>
              <strong className="text-slate-900">{enrollment.enrolledAt}</strong>
            </div>
          </div>
        </div>

        {/* Scorecard KPI */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-center">
          <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-0.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-blue-700">
              Nilai Akhir Tertimbang
            </div>
            <div className="text-2xl font-black text-blue-900 font-mono">
              {enrollment.finalGrade.toFixed(2)}
            </div>
            <div className="text-[10px] text-slate-500 font-semibold">Skala 0 - 100</div>
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-0.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-amber-800">
              Huruf Mutu &amp; Predikat
            </div>
            <div className="text-2xl font-black text-amber-900 font-mono">
              {summaryGrade.letter}
            </div>
            <div className="text-[10px] text-amber-700 font-extrabold truncate">
              {summaryGrade.predicate}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-0.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
              Status Yudisium
            </div>
            <div className="text-lg font-black text-emerald-800 tracking-tight mt-1">
              {enrollment.isPassed ? "LULUS KOMPETEN" : "BELUM KOMPETEN"}
            </div>
            <div className="text-[10px] text-emerald-600 font-bold">
              {passedEvalCount} dari {scorableRows.length} Komponen Lulus
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200 space-y-0.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-purple-800">
              Status Pembelajaran
            </div>
            <div className="text-base font-black text-purple-900 tracking-tight mt-1">
              {enrollment.status}
            </div>
            <div className="text-[10px] text-purple-700 font-bold">
              {enrollment.hours} Jam Pelatihan
            </div>
          </div>
        </div>

        {/* Tabel Rincian Nilai */}
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-xs">
                <th className="py-2.5 px-3 text-center w-10">No</th>
                <th className="py-2.5 px-3">Komponen &amp; Judul Quiz / Tugas</th>
                <th className="py-2.5 px-3 text-center">Bobot</th>
                <th className="py-2.5 px-3 text-center">KKM</th>
                <th className="py-2.5 px-3 text-center">Nilai</th>
                <th className="py-2.5 px-3 text-center">Huruf</th>
                <th className="py-2.5 px-3 text-center">Kontribusi</th>
                <th className="py-2.5 px-3 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {evaluationRows.map((row, idx) => {
                const { letter } = getGradeLetterAndPredicate(row.score);
                const passed =
                  (row.rawWeight === 0 && row.kind !== "manual") ||
                  (!row.isPendingReview && row.score >= kkm);
                return (
                  <tr key={row.rowKey}>
                    <td className="py-2.5 px-3 text-center font-bold text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900">{row.displayTitle}</div>
                      {row.displayTitle !== row.categoryLabel && (
                        <div className="text-[10px] text-slate-500">
                          {row.kind === "manual" ? `Manual • ${row.categoryLabel}` : `Kategori: ${row.categoryLabel}`}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-bold">
                      {row.effectiveWeightPct}%
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-600">{kkm}</td>
                    <td className="py-2.5 px-3 text-center font-mono font-black text-slate-900">
                      {row.isPendingReview ? "Review" : row.score}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-bold">
                      {row.isPendingReview ? "-" : letter}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-blue-700 font-bold">
                      {row.contribution.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                          row.isPendingReview
                            ? "bg-amber-100 text-amber-800"
                            : row.rawWeight === 0 && row.kind !== "manual"
                              ? "bg-slate-100 text-slate-500"
                              : passed
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {row.isPendingReview
                          ? "MENUNGGU KOREKSI"
                          : row.rawWeight === 0 && row.kind !== "manual"
                            ? "TIDAK AKTIF"
                            : passed
                              ? "LULUS"
                              : "REMEDIAL"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Catatan Evaluasi Instruktur */}
        <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
          <div className="text-[11px] font-black uppercase text-blue-800 flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
            CATATAN EVALUASI INSTRUKTUR:
          </div>
          <p className="text-xs text-slate-700 leading-relaxed italic bg-white p-3 rounded-lg border border-blue-100">
            &ldquo;
            {enrollment.trainerFeedback ||
              "Peserta mengikuti evaluasi sesuai standar kompetensi Megavision Training Center."}
            &rdquo;
          </p>
          <div className="text-[11px] font-bold text-blue-900 text-right">
            — {trainerName} (Instruktur Pelatihan)
          </div>
        </div>

        {/* Pengesahan */}
        <div className="pt-4 border-t border-slate-200 grid grid-cols-2 gap-6 text-center text-xs">
          <div className="space-y-1">
            <div className="text-slate-500 text-[11px]">Mengetahui &amp; Memeriksa,</div>
            <div className="font-bold text-slate-800">Instruktur Utama Pelatihan</div>
            <div className="h-14 flex items-center justify-center my-1">
              <div className="font-serif italic text-base text-blue-800 font-bold border-b border-slate-400 px-6 pb-1">
                {trainerName}
              </div>
            </div>
            <div className="font-black text-slate-900">{trainerName}</div>
          </div>

          <div className="space-y-1">
            <div className="text-slate-500 text-[11px]">Bandung, 2026</div>
            <div className="font-bold text-slate-800">Mengesahkan: Kepala Megavision TC</div>
            <div className="h-14 flex items-center justify-center my-1">
              <div className="font-serif italic text-base text-blue-900 font-bold border-b border-slate-400 px-6 pb-1">
                {kepalaAdminSigner}
              </div>
            </div>
            <div className="font-black text-slate-900">{kepalaAdminSigner}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PrintRaportPage() {
  return (
    <Suspense
      fallback={
        <PageLoadingView
          variant="print"
          fullScreen
          title="Memuat Dokumen Raport Nilai..."
          subtitle="Menyiapkan lembar transkrip evaluasi MEGAVISION TC..."
        />
      }
    >
      <RaportPrintContent />
    </Suspense>
  );
}
