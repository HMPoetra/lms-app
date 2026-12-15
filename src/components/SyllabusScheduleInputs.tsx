"use client";

import React from "react";
import { CalendarDays, Clock } from "lucide-react";
import type { TrainingMethod } from "@/context/LMSContext";
import { computeEndTimeFromStart } from "@/lib/lms-audience";

interface SyllabusScheduleInputsProps {
  enabled: boolean;
  onEnabledChange: (val: boolean) => void;
  startDate: string;
  onStartDateChange: (val: string) => void;
  startTime: string;
  onStartTimeChange: (val: string) => void;
  endTime: string;
  onEndTimeChange: (val: string) => void;
  method: TrainingMethod;
  onMethodChange: (val: TrainingMethod) => void;
  roomOrLink: string;
  onRoomOrLinkChange: (val: string) => void;
  durationMinutes: number;
  accent?: "indigo" | "emerald" | "purple" | "amber" | "blue";
}

const ACCENT_MAP = {
  indigo: "bg-indigo-50/70 border-indigo-200",
  emerald: "bg-emerald-50/70 border-emerald-200",
  purple: "bg-purple-50/70 border-purple-200",
  amber: "bg-amber-50/70 border-amber-200",
  blue: "bg-blue-50/70 border-blue-200",
};

export const SyllabusScheduleInputs: React.FC<SyllabusScheduleInputsProps> = ({
  enabled,
  onEnabledChange,
  startDate,
  onStartDateChange,
  startTime,
  onStartTimeChange,
  endTime,
  onEndTimeChange,
  method,
  onMethodChange,
  roomOrLink,
  onRoomOrLinkChange,
  durationMinutes,
  accent = "blue",
}) => {
  return (
    <div className={`p-3 rounded-xl border space-y-2.5 ${ACCENT_MAP[accent]}`}>
      <label className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-800 cursor-pointer">
        <span className="flex items-center gap-1.5">
          <CalendarDays className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span>Otomatis Tambahkan ke Jadwal Pelaksanaan</span>
        </span>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onEnabledChange(e.target.checked)}
          className="accent-blue-600"
        />
      </label>

      {enabled && (
        <div className="space-y-2.5 pt-1 border-t border-slate-200/70">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-1 whitespace-nowrap">
                Tanggal Pelaksanaan <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required={enabled}
                value={startDate}
                onChange={(e) => onStartDateChange(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-1 whitespace-nowrap">
                Jam Mulai <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Clock className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="time"
                  required={enabled}
                  value={startTime}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    onStartTimeChange(nextStart);
                    if (nextStart) {
                      onEndTimeChange(computeEndTimeFromStart(nextStart, durationMinutes));
                    }
                  }}
                  className="w-full h-8 rounded-lg border border-slate-200 bg-white pl-6 pr-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-1 whitespace-nowrap">
                Jam Selesai <span className="text-rose-500">*</span>
              </label>
              <input
                type="time"
                required={enabled}
                value={endTime}
                onChange={(e) => onEndTimeChange(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                Metode Pelaksanaan
              </label>
              <select
                value={method}
                onChange={(e) => onMethodChange(e.target.value as TrainingMethod)}
                className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
              >
                <option value="Online">Online</option>
                <option value="Offline">Offline</option>
                <option value="Hybrid">Hybrid</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                Lokasi / Ruangan (Opsional)
              </label>
              <input
                type="text"
                value={roomOrLink}
                onChange={(e) => onRoomOrLinkChange(e.target.value)}
                placeholder="Otomatis dari judul komponen"
                className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
