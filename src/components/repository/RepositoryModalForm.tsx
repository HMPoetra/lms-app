"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, Search, X } from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";

interface RepositoryModalFormProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  onSubmit: (e: React.FormEvent) => void;
  submitLabel?: string;
  submitDisabled?: boolean;
  submitVariant?: "primary" | "danger";
  maxWidthClass?: string;
  isDirty?: boolean;
  usageWarning?: string;
  validationError?: string | null;
  children: React.ReactNode;
}

export const RepositoryModalForm: React.FC<RepositoryModalFormProps> = ({
  open,
  onClose,
  title,
  subtitle,
  onSubmit,
  submitLabel = "Simpan Data",
  submitDisabled = false,
  submitVariant = "primary",
  maxWidthClass = "max-w-none",
  isDirty = false,
  usageWarning,
  validationError,
  children,
}) => {
  const { confirm } = useFeedback();

  if (!open) return null;

  const requestClose = async () => {
    if (isDirty) {
      const discard = await confirm({
        title: "Batalkan Perubahan yang Belum Disimpan?",
        message:
          "Perubahan pada formulir ini belum disimpan. Yakin ingin menutup formulir dan membatalkan isian?",
        confirmLabel: "Ya, Batalkan",
        cancelLabel: "Lanjutkan Mengisi",
        variant: "warning",
      });
      if (!discard) return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/20 backdrop-blur-[2px] flex items-start justify-center p-3 sm:p-5 pt-16 sm:pt-10 overflow-y-auto"
      onClick={requestClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-[min(96vw,1100px)] ${maxWidthClass} bg-white/95 backdrop-blur-sm rounded-3xl border border-slate-200/80 shadow-[0_24px_80px_-28px_rgba(15,23,42,0.45)] overflow-hidden flex flex-col max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] my-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            {subtitle && (
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Tutup Form"
            className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {usageWarning && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{usageWarning}</span>
            </div>
          )}

          {validationError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}

          {children}

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={requestClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold transition"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitDisabled}
              className={`px-5 py-2 rounded-xl text-white font-semibold shadow-xs transition disabled:opacity-50 disabled:cursor-not-allowed ${
                submitVariant === "danger"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-blue-600 hover:bg-blue-700"
              }`}
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface SearchableSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface SearchableSelectProps {
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
}

/**
 * Search-enabled dropdown for relational fields with many choices.
 */
export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  label,
  required,
  value,
  onChange,
  options,
  placeholder = "Cari pilihan...",
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selected = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.hint && o.hint.toLowerCase().includes(q))
    );
  }, [options, query]);

  return (
    <div className="relative space-y-1">
      <label className="block text-xs font-semibold text-slate-700">
        {label} {required && <span className="text-rose-600">*</span>}
      </label>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-left flex items-center justify-between gap-2 text-xs text-slate-900 hover:border-blue-400 transition"
      >
        <span className="truncate font-medium">
          {selected ? selected.label : "Pilih..."}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute z-20 mt-1 w-full bg-white rounded-xl border border-slate-200 shadow-lg p-2 space-y-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs outline-none focus:border-blue-500"
            />
          </div>
          <div className="max-h-44 overflow-y-auto space-y-0.5">
            {filtered.length === 0 ? (
              <div className="px-2.5 py-2 text-[11px] text-slate-500">
                Tidak ada kecocokan.
              </div>
            ) : (
              filtered.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition flex items-center justify-between gap-2 ${
                    opt.value === value
                      ? "bg-blue-50 text-blue-700 font-semibold"
                      : "hover:bg-slate-50 text-slate-800"
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {opt.hint && (
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {opt.hint}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
