"use client";

import React from "react";

interface QuizAttemptLimitFieldProps {
  value: number;
  onChange: (nextValue: number) => void;
  compact?: boolean;
}

export const QuizAttemptLimitField: React.FC<QuizAttemptLimitFieldProps> = ({
  value,
  onChange,
  compact = false,
}) => {
  const safeVal = Number.isFinite(Number(value))
    ? Math.max(0, Math.min(20, Math.floor(Number(value))))
    : 0;

  return (
    <div className="space-y-1.5">
      <label
        className={`block font-bold text-slate-700 ${
          compact ? "text-[11px]" : "text-xs"
        }`}
      >
        Batas Percobaan Pengerjaan
      </label>

      <input
        type="number"
        min={0}
        max={20}
        value={safeVal}
        onChange={(e) =>
          onChange(Math.max(0, Math.min(20, Math.floor(Number(e.target.value) || 0))))
        }
        placeholder="0"
        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
      />

      <div
        className={`rounded-lg border px-2.5 py-2 text-[10px] leading-relaxed space-y-0.5 ${
          safeVal === 1
            ? "bg-rose-50/70 border-rose-200 text-rose-800"
            : "bg-slate-50 border-slate-200 text-slate-600"
        }`}
      >
        <p className="font-semibold">
          {safeVal === 1
            ? "Aktif: Mode 1x Saja — 1 kali salah/selesai bersifat final, tidak bisa mencoba lagi."
            : safeVal > 1
              ? `Aktif: Maksimal ${safeVal} kali kesempatan pengerjaan per peserta.`
              : "Aktif: Bebas mengulang tanpa batas jumlah percobaan."}
        </p>
        <p className={safeVal === 1 ? "text-rose-700/90" : "text-slate-500"}>
          Catatan: <span className="font-semibold">0</span> = Bebas,{" "}
          <span className="font-semibold">1</span> = 1x saja (1x salah = final),{" "}
          <span className="font-semibold">2</span> = 2x,{" "}
          <span className="font-semibold">3</span> = 3x, dst. (maks. 20x).
        </p>
      </div>
    </div>
  );
};
