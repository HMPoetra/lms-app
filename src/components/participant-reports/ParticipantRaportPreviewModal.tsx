"use client";

import React from "react";
import { Download, FileText, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { formatCertDateId } from "@/lib/certificate-format";
import {
  formatShortSessionDateId,
  getCategoryBadgeClass,
  getPassStatusBadgeClass,
  type ParticipantComputedMetrics,
  type ParticipantReportEntry,
  type ParticipantReportProgram,
  type ParticipantReportSession,
} from "@/lib/participant-reports-types";

interface ParticipantRaportPreviewModalProps {
  open: boolean;
  program: ParticipantReportProgram;
  sessions: ParticipantReportSession[];
  entry: ParticipantReportEntry;
  metrics: ParticipantComputedMetrics;
  totalParticipants: number;
  onClose: () => void;
}

export const ParticipantRaportPreviewModal: React.FC<ParticipantRaportPreviewModalProps> = ({
  open,
  program,
  sessions,
  entry,
  metrics,
  totalParticipants,
  onClose,
}) => {
  if (!open) return null;

  const cfg = program.scoringConfig;
  const sortedSessions = [...sessions].sort((a, b) => a.sessionOrder - b.sessionOrder);
  const pdfHref = `/api/participant-reports/${encodeURIComponent(program.id)}/entries/${encodeURIComponent(entry.id)}/raport-pdf`;

  return (
    <ModalPortal onClick={onClose} role="dialog" aria-modal="true" zIndex={120}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        {/* Top bar */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                Rapor Peserta — {entry.fullName}
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                {program.programCode ? `${program.programCode} • ` : ""}
                {program.subtitle || program.title}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={pdfHref}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Rapor PDF</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="p-5 sm:p-6 overflow-y-auto bg-slate-50/70 space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <img
                  src="/megavision-logo.png"
                  alt="MEGAVISION"
                  className="h-9 w-auto object-contain"
                />
                <div>
                  <div className="font-bold text-slate-900 text-sm sm:text-base">
                    RAPOR HASIL PELATIHAN PESERTA
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {cfg.organizationName} • {cfg.organizerText}
                  </div>
                </div>
              </div>
              {program.programCode && (
                <span className="px-3 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 font-mono text-xs font-bold">
                  {program.programCode}
                </span>
              )}
            </div>

            {/* Identity */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 rounded-xl border border-slate-200 p-4">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400">Nama Peserta</span>
                <div className="font-bold text-slate-900 mt-0.5">{entry.fullName}</div>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400">Job Level / Posisi</span>
                <div className="font-semibold text-slate-800 mt-0.5">{entry.jobLevel || "-"}</div>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400">System Operasi (SO)</span>
                <div className="font-semibold text-slate-800 mt-0.5">{entry.soName || "-"}</div>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[10px] font-bold uppercase text-slate-400">Program Pelatihan</span>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {program.subtitle || program.title}
                </div>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400">Nomor Sertifikat</span>
                <div className="font-mono font-semibold text-slate-800 mt-0.5">
                  {entry.certificateNumber || "Belum diterbitkan"}
                </div>
              </div>
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="text-[10px] font-bold text-emerald-800">
                  {cfg.attendance.label} ({cfg.attendance.weight}%)
                </div>
                <div className="text-xl font-bold text-emerald-900 tabular-nums mt-1">
                  {metrics.attendance.averageScore.toFixed(1)}
                </div>
                <div className="text-[10px] text-emerald-700 mt-0.5">
                  Avg Real: {metrics.attendance.averageReality.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="text-[10px] font-bold text-amber-800">
                  {cfg.participation.label} ({cfg.participation.weight}%)
                </div>
                <div className="text-xl font-bold text-amber-900 tabular-nums mt-1">
                  {metrics.participation.averageScore.toFixed(1)}
                </div>
                <div className="text-[10px] text-amber-700 mt-0.5">
                  Avg Real: {metrics.participation.averageReality.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
                <div className="text-[10px] font-bold text-blue-800">
                  {cfg.knowledge.label} ({cfg.knowledge.weight}%)
                </div>
                <div className="text-xl font-bold text-blue-900 tabular-nums mt-1">
                  {metrics.knowledge.averageScore.toFixed(1)}
                </div>
                <div className="text-[10px] text-blue-700 mt-0.5">
                  Avg Real: {metrics.knowledge.averageReality.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-100 p-3">
                <div className="text-[10px] font-bold text-slate-600">FINAL SCORE</div>
                <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">
                  {metrics.finalScore.toFixed(1)}
                </div>
                <div className="text-[10px] text-slate-600 mt-0.5">
                  Rank {metrics.rank} / {totalParticipants}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col justify-between">
                <div className="text-[10px] font-bold text-slate-500">KATEGORI &amp; STATUS</div>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getCategoryBadgeClass(metrics.category)}`}>
                    {metrics.category}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getPassStatusBadgeClass(metrics.status)}`}>
                    {metrics.status}
                  </span>
                </div>
              </div>
            </div>

            {/* Session Table (Real Values Only) */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr>
                    <th className="px-3 py-2 text-left bg-slate-100 border-b border-r border-slate-200 font-bold text-slate-700">Sesi</th>
                    <th className="px-3 py-2 text-left bg-slate-100 border-b border-r border-slate-200 font-bold text-slate-700">Tanggal</th>
                    <th className="px-3 py-2 text-left bg-slate-100 border-b border-r border-slate-200 font-bold text-slate-700 min-w-[240px]">Topik / Sub-Materi</th>
                    <th className="px-3 py-2 text-center bg-emerald-100 border-b border-r border-emerald-200 font-bold text-emerald-900 whitespace-nowrap">
                      {cfg.attendance.label} (Real)
                    </th>
                    <th className="px-3 py-2 text-center bg-amber-100 border-b border-r border-amber-200 font-bold text-amber-900 whitespace-nowrap">
                      {cfg.participation.label} (Real)
                    </th>
                    <th className="px-3 py-2 text-center bg-blue-100 border-b border-blue-200 font-bold text-blue-900 whitespace-nowrap">
                      {cfg.knowledge.label} (Real)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedSessions.map((s, idx) => {
                    const a = metrics.attendance.cells[idx];
                    const b = metrics.participation.cells[idx];
                    const c = metrics.knowledge.cells[idx];
                    return (
                      <tr key={s.id} className={idx % 2 === 1 ? "bg-slate-50/70" : "bg-white"}>
                        <td className="px-3 py-2 border-b border-r border-slate-200 font-semibold whitespace-nowrap">{s.sessionLabel}</td>
                        <td className="px-3 py-2 border-b border-r border-slate-200 whitespace-nowrap text-slate-600">
                          {formatShortSessionDateId(s.sessionDate) || "-"}
                        </td>
                        <td className="px-3 py-2 border-b border-r border-slate-200 text-slate-800">
                          {s.topicTitle}
                        </td>
                        <td className={`px-3 py-2 border-b border-r border-slate-200 text-center tabular-nums ${(a?.reality ?? 0) === 0 ? "bg-rose-50 text-rose-700 font-semibold" : ""}`}>
                          {a?.reality ?? 0}
                        </td>
                        <td className={`px-3 py-2 border-b border-r border-slate-200 text-center tabular-nums ${(b?.reality ?? 0) === 0 ? "bg-rose-50 text-rose-700 font-semibold" : ""}`}>
                          {b?.reality ?? 0}
                        </td>
                        <td className={`px-3 py-2 border-b border-slate-200 text-center tabular-nums ${(c?.reality ?? 0) === 0 ? "bg-rose-50 text-rose-700 font-semibold" : ""}`}>
                          {c?.reality ?? 0}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={3} className="px-3 py-2.5 border-r border-slate-300 text-slate-900">
                      AVERAGE ({sortedSessions.length} sesi — {cfg.avgDenominator === "filled_sessions" ? "sesi terisi" : "semua sesi"})
                    </td>
                    <td className="px-3 py-2.5 border-r border-slate-300 text-center tabular-nums text-emerald-900">{metrics.attendance.averageReality.toFixed(1)}</td>
                    <td className="px-3 py-2.5 border-r border-slate-300 text-center tabular-nums text-amber-900">{metrics.participation.averageReality.toFixed(1)}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-blue-900">{metrics.knowledge.averageReality.toFixed(1)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Catatan Trainer / Evaluasi
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {entry.trainerNotes ||
                    "Tidak ada catatan khusus. Nilai akhir merupakan penjumlahan rata-rata berbobot Attendance, Participation, dan Knowledge Test."}
                </p>
              </div>
              <div className="text-center text-xs space-y-1 flex flex-col items-center justify-end p-2">
                <div className="text-slate-600">
                  Bandung, {formatCertDateId(entry.certificateIssuedAt || new Date().toISOString().slice(0, 10))}
                </div>
                <div className="h-8" />
                <div className="font-bold text-slate-900 border-b border-slate-900 px-6 pb-0.5">
                  {cfg.signerName}
                </div>
                <div className="text-[11px] italic text-slate-500">{cfg.signerTitle}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
