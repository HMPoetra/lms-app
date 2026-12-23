"use client";

import React, { useEffect, useRef } from "react";
import { Clock } from "lucide-react";

type AccentTone = "blue" | "emerald" | "indigo" | "amber" | "slate";

const ACCENT_RING: Record<AccentTone, { border: string; focus: string; accent: string; pill: string }> = {
  blue: {
    border: "border-blue-200",
    focus: "focus:border-blue-500",
    accent: "accent-blue-600",
    pill: "text-blue-700 bg-blue-50 border-blue-200",
  },
  emerald: {
    border: "border-emerald-200",
    focus: "focus:border-emerald-600",
    accent: "accent-emerald-600",
    pill: "text-emerald-700 bg-emerald-50 border-emerald-200",
  },
  indigo: {
    border: "border-indigo-200",
    focus: "focus:border-indigo-600",
    accent: "accent-indigo-600",
    pill: "text-indigo-700 bg-indigo-50 border-indigo-200",
  },
  amber: {
    border: "border-amber-200",
    focus: "focus:border-amber-600",
    accent: "accent-amber-600",
    pill: "text-amber-700 bg-amber-50 border-amber-200",
  },
  slate: {
    border: "border-slate-300",
    focus: "focus:border-blue-500",
    accent: "accent-blue-600",
    pill: "text-slate-700 bg-slate-100 border-slate-300",
  },
};

export interface OptionalDurationFieldProps {
  label: string;
  value: string | number;
  onChange: (nextVal: string) => void;
  defaultEnabledValue?: number;
  minWhenEnabled?: number;
  max?: number;
  placeholder?: string;
  accentColor?: AccentTone;
  labelClassName?: string;
  inputClassName?: string;
  compact?: boolean;
  helperWhenDisabled?: string;
}

/**
 * Reusable duration-in-minutes input with a built-in opt-out toggle ("Tanpa durasi").
 * Encodes disabled duration as "0" to remain backward-compatible with NOT NULL numeric columns.
 */
export const OptionalDurationField: React.FC<OptionalDurationFieldProps> = ({
  label,
  value,
  onChange,
  defaultEnabledValue = 30,
  minWhenEnabled = 1,
  max = 600,
  placeholder,
  accentColor = "slate",
  labelClassName,
  inputClassName,
  compact = false,
  helperWhenDisabled = "Tanpa keterangan durasi",
}) => {
  const strVal = String(value ?? "");
  const numericVal = Number(value);
  const isDisabled = strVal.trim() === "0" || numericVal === 0;
  const lastPositiveRef = useRef<number>(
    Number.isFinite(numericVal) && numericVal > 0 ? numericVal : defaultEnabledValue
  );

  useEffect(() => {
    if (Number.isFinite(numericVal) && numericVal > 0) {
      lastPositiveRef.current = numericVal;
    }
  }, [numericVal]);

  const tone = ACCENT_RING[accentColor];

  const handleToggle = (enable: boolean) => {
    if (enable) {
      const restored = Math.max(minWhenEnabled, Math.min(max, lastPositiveRef.current || defaultEnabledValue));
      onChange(String(restored));
    } else {
      onChange("0");
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className={labelClassName || "block text-[11px] font-semibold text-slate-700"}>
          {label}
        </label>
        <label className="inline-flex items-center gap-1 cursor-pointer select-none text-[10px] font-semibold text-slate-600 hover:text-slate-900">
          <input
            type="checkbox"
            checked={!isDisabled}
            onChange={(e) => handleToggle(e.target.checked)}
            className={`w-3.5 h-3.5 rounded ${tone.accent}`}
          />
          <span>{isDisabled ? "Aktifkan" : "Sertakan"}</span>
        </label>
      </div>

      {isDisabled ? (
        <div
          className={`w-full rounded-xl border border-dashed border-slate-300 bg-slate-50/90 text-slate-500 flex items-center justify-between gap-2 ${
            compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2 text-xs"
          }`}
        >
          <span className="inline-flex items-center gap-1.5 truncate italic">
            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">{helperWhenDisabled}</span>
          </span>
          <button
            type="button"
            onClick={() => handleToggle(true)}
            className={`shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-bold transition hover:brightness-95 ${tone.pill}`}
          >
            Atur
          </button>
        </div>
      ) : (
        <input
          type="number"
          min={minWhenEnabled}
          max={max}
          value={strVal}
          placeholder={placeholder || String(defaultEnabledValue)}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            if (strVal.trim() === "") {
              onChange(String(Math.max(minWhenEnabled, lastPositiveRef.current || defaultEnabledValue)));
            }
          }}
          className={
            inputClassName ||
            `w-full rounded-xl border ${tone.border} bg-white ${
              compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-xs"
            } focus:outline-none ${tone.focus}`
          }
        />
      )}
    </div>
  );
};
