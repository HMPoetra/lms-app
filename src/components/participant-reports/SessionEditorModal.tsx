"use client";

import React, { useEffect, useState } from "react";
import { CalendarDays, Save, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { ActionLoading } from "@/components/loading";
import type { ParticipantReportSession } from "@/lib/participant-reports-types";

interface SessionEditorModalProps {
  open: boolean;
  session?: ParticipantReportSession | null;
  defaultOrder: number;
  saving?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    sessionId?: string;
    sessionOrder: number;
    phaseName: string;
    sessionLabel: string;
    sessionDate: string;
    timeRange: string;
    durationMinutes: number;
    topicTitle: string;
    speakerName: string;
    taskTitle: string;
    taskDurationMinutes: string;
    learningMethod: string;
    mediaTools: string;
    evaluationType: string;
    detailActivity: string;
  }) => Promise<void>;
}

export const SessionEditorModal: React.FC<SessionEditorModalProps> = ({
  open,
  session,
  defaultOrder,
  saving = false,
  onClose,
  onSubmit,
}) => {
  const [sessionOrder, setSessionOrder] = useState(defaultOrder);
  const [phaseName, setPhaseName] = useState("FASE 1");
  const [sessionLabel, setSessionLabel] = useState(`Session ${defaultOrder}`);
  const [sessionDate, setSessionDate] = useState("");
  const [timeRange, setTimeRange] = useState("13.30 - 15.00");
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [topicTitle, setTopicTitle] = useState("");
  const [speakerName, setSpeakerName] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDurationMinutes, setTaskDurationMinutes] = useState("30");
  const [learningMethod, setLearningMethod] = useState("");
  const [mediaTools, setMediaTools] = useState("");
  const [evaluationType, setEvaluationType] = useState("");
  const [detailActivity, setDetailActivity] = useState("");

  useEffect(() => {
    if (!open) return;
    if (session) {
      setSessionOrder(session.sessionOrder);
      setPhaseName(session.phaseName || "");
      setSessionLabel(session.sessionLabel || `Session ${session.sessionOrder}`);
      setSessionDate(session.sessionDate || "");
      setTimeRange(session.timeRange || "");
      setDurationMinutes(session.durationMinutes ?? 90);
      setTopicTitle(session.topicTitle || "");
      setSpeakerName(session.speakerName || "");
      setTaskTitle(session.taskTitle || "");
      setTaskDurationMinutes(
        session.taskDurationMinutes !== undefined ? String(session.taskDurationMinutes) : ""
      );
      setLearningMethod(session.learningMethod || "");
      setMediaTools(session.mediaTools || "");
      setEvaluationType(session.evaluationType || "");
      setDetailActivity(session.detailActivity || "");
    } else {
      setSessionOrder(defaultOrder);
      setPhaseName("FASE 1");
      setSessionLabel(`Session ${defaultOrder}`);
      setSessionDate("");
      setTimeRange("13.30 - 15.00");
      setDurationMinutes(90);
      setTopicTitle("");
      setSpeakerName("");
      setTaskTitle("");
      setTaskDurationMinutes("30");
      setLearningMethod("Ceramah (Presentasi), Tanya Jawab, Diskusi Interaktif");
      setMediaTools("Laptop, Slide Powerpoint, SOP");
      setEvaluationType("Post-test dan Survey");
      setDetailActivity("");
    }
  }, [open, session, defaultOrder]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicTitle.trim()) return;
    await onSubmit({
      sessionId: session?.id,
      sessionOrder: Number(sessionOrder) || defaultOrder,
      phaseName: phaseName.trim(),
      sessionLabel: sessionLabel.trim() || `Session ${sessionOrder}`,
      sessionDate: sessionDate.trim(),
      timeRange: timeRange.trim(),
      durationMinutes: Number(durationMinutes) || 0,
      topicTitle: topicTitle.trim(),
      speakerName: speakerName.trim(),
      taskTitle: taskTitle.trim(),
      taskDurationMinutes: taskDurationMinutes.trim(),
      learningMethod: learningMethod.trim(),
      mediaTools: mediaTools.trim(),
      evaluationType: evaluationType.trim(),
      detailActivity: detailActivity.trim(),
    });
  };

  return (
    <ModalPortal onClick={onClose} role="dialog" aria-modal="true" zIndex={115}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
              <CalendarDays className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {session ? "Edit Sesi & Lesson Plan" : "Tambah Sesi Baru"}
              </h2>
              <p className="text-[11px] text-slate-500">
                Kolom penilaian pada matriks nilai akan otomatis menyesuaikan jumlah sesi program.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-slate-200/70 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Urutan Sesi *</label>
              <input
                type="number"
                min={1}
                value={sessionOrder}
                onChange={(e) => setSessionOrder(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Label Kolom *</label>
              <input
                type="text"
                required
                value={sessionLabel}
                onChange={(e) => setSessionLabel(e.target.value)}
                placeholder="Session 1"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tanggal Pelaksanaan</label>
              <input
                type="date"
                value={sessionDate}
                onChange={(e) => setSessionDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Fase / Kelompok Modul</label>
              <input
                type="text"
                value={phaseName}
                onChange={(e) => setPhaseName(e.target.value)}
                placeholder="FASE 1: FONDASI TEKNIS DAN OPERASIONAL"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Waktu / Jam</label>
              <input
                type="text"
                value={timeRange}
                onChange={(e) => setTimeRange(e.target.value)}
                placeholder="13.30 - 15.00"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Topik / Sub-Materi *</label>
            <input
              type="text"
              required
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              placeholder="Contoh: Standar Operasional & Prosedur (SOP) System Operator SO"
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Pemateri / Trainer</label>
              <input
                type="text"
                value={speakerName}
                onChange={(e) => setSpeakerName(e.target.value)}
                placeholder="Contoh: Bpk. Ari Rahman"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Durasi Materi (Menit)</label>
              <input
                type="number"
                min={0}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Tugas / Studi Kasus</label>
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Contoh: Tugas 1: Studi Kasus & Analisis Kesesuaian Prosedur"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Durasi Tugas (Menit)</label>
              <input
                type="number"
                min={0}
                value={taskDurationMinutes}
                onChange={(e) => setTaskDurationMinutes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Metode Pembelajaran</label>
              <input
                type="text"
                value={learningMethod}
                onChange={(e) => setLearningMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Media / Alat Bantuan</label>
              <input
                type="text"
                value={mediaTools}
                onChange={(e) => setMediaTools(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Evaluasi</label>
            <input
              type="text"
              value={evaluationType}
              onChange={(e) => setEvaluationType(e.target.value)}
              placeholder="Contoh: Pengerjaan 10 soal Post-test & Lembar Kerja Tugas"
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Detail Aktivitas</label>
            <textarea
              rows={3}
              value={detailActivity}
              onChange={(e) => setDetailActivity(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700">
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !topicTitle.trim()}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            {saving ? (
              <ActionLoading inline tone="dark" label="Menyimpan..." />
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>Simpan Sesi</span>
              </>
            )}
          </button>
        </div>
      </form>
    </ModalPortal>
  );
};
