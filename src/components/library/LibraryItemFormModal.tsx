"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Layers,
  Loader2,
  Lock,
  Pin,
  X,
} from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import {
  LIBRARY_ALL_DIVISIONS_LABEL,
  LibraryCategory,
  LibraryItemRecord,
} from "@/lib/library-types";

const CUSTOM_DIVISION_SENTINEL = "__custom_division__";

export interface LibraryItemFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialItem?: LibraryItemRecord | null;
  defaultCategory?: LibraryCategory;
  divisions: string[];
  canPin: boolean;
  onClose: () => void;
  onSaved: (saved: LibraryItemRecord) => void;
}

export const LibraryItemFormModal: React.FC<LibraryItemFormModalProps> = ({
  open,
  mode,
  initialItem,
  defaultCategory = "modul_kerja",
  divisions,
  canPin,
  onClose,
  onSaved,
}) => {
  const { tr } = useLanguage();
  const { notify } = useFeedback();

  const normalizedDivisions = useMemo(() => {
    const unique = new Map<string, string>();
    unique.set(LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase(), LIBRARY_ALL_DIVISIONS_LABEL);
    for (const d of divisions) {
      const clean = (d || "").trim();
      if (!clean) continue;
      if (!unique.has(clean.toLowerCase())) {
        unique.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(unique.values());
  }, [divisions]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [divisionSelect, setDivisionSelect] = useState<string>(LIBRARY_ALL_DIVISIONS_LABEL);
  const [customDivision, setCustomDivision] = useState("");
  const [restrictedToDivision, setRestrictedToDivision] = useState(false);
  const [tagsText, setTagsText] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSaving(false);

    if (mode === "edit" && initialItem) {
      setTitle(initialItem.title);
      setDescription(initialItem.description || "");
      const existingDiv = (initialItem.division || LIBRARY_ALL_DIVISIONS_LABEL).trim();
      const matched = normalizedDivisions.find(
        (d) => d.toLowerCase() === existingDiv.toLowerCase()
      );
      if (matched) {
        setDivisionSelect(matched);
        setCustomDivision("");
      } else {
        setDivisionSelect(CUSTOM_DIVISION_SENTINEL);
        setCustomDivision(existingDiv);
      }
      setRestrictedToDivision(Boolean(initialItem.restrictedToDivision));
      setTagsText((initialItem.tags || []).join(", "));
      setIsPinned(Boolean(initialItem.isPinned));
    } else {
      setTitle("");
      setDescription("");
      setDivisionSelect(LIBRARY_ALL_DIVISIONS_LABEL);
      setCustomDivision("");
      setRestrictedToDivision(false);
      setTagsText("");
      setIsPinned(false);
    }
  }, [open, mode, initialItem, normalizedDivisions]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const effectiveDivision =
    divisionSelect === CUSTOM_DIVISION_SENTINEL
      ? customDivision.trim()
      : divisionSelect;
  const isAllDivisionsSelected =
    !effectiveDivision ||
    effectiveDivision.toLowerCase() === LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3) {
      setErrorMsg(
        tr("Judul materi pustaka minimal 3 karakter.", "Title must be at least 3 characters.")
      );
      return;
    }

    if (divisionSelect === CUSTOM_DIVISION_SENTINEL && !customDivision.trim()) {
      setErrorMsg(
        tr("Masukkan nama divisi tujuan.", "Please enter a target division name.")
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: trimmedTitle,
        description: description.trim(),
        division: isAllDivisionsSelected
          ? LIBRARY_ALL_DIVISIONS_LABEL
          : effectiveDivision,
        restrictedToDivision: isAllDivisionsSelected ? false : restrictedToDivision,
        ...(mode === "create"
          ? { category: defaultCategory, resources: [] }
          : {}),
        tags: tagsText
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        ...(canPin ? { isPinned } : {}),
      };

      const endpoint =
        mode === "edit" && initialItem
          ? `/api/library/${initialItem.id}`
          : "/api/library";
      const method = mode === "edit" ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        item?: LibraryItemRecord;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.item) {
        setErrorMsg(
          data.error ||
            tr("Gagal menyimpan materi pustaka.", "Failed to save library resource.")
        );
        return;
      }

      notify({
        type: "success",
        title:
          mode === "edit"
            ? tr("Info Pustaka Diperbarui", "Library Info Updated")
            : tr("Topik Pustaka Dibuat", "Library Entry Created"),
        message: data.item.title,
        category: "Library",
      });
      onSaved(data.item);
    } catch {
      setErrorMsg(
        tr(
          "Terjadi gangguan jaringan. Silakan coba lagi.",
          "Network error. Please try again."
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/20 backdrop-blur-[2px] flex items-start justify-center p-3 sm:p-5 pt-16 sm:pt-10 overflow-y-auto"
      onClick={() => {
        if (!saving) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="library-modal-title"
    >
      <div
        className="w-full max-w-none bg-white/95 backdrop-blur-sm rounded-3xl border border-slate-200/80 shadow-[0_24px_80px_-28px_rgba(15,23,42,0.45)] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2
              id="library-modal-title"
              className="text-lg font-bold text-slate-900 leading-tight"
            >
              {mode === "edit"
                ? tr("Edit Info Pustaka", "Edit Library Info")
                : tr("Tambah Materi Pustaka", "Add Library Entry")}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {mode === "edit"
                ? tr(
                    "Perbarui judul, ringkasan, divisi tujuan, atau kata kunci topik pustaka ini.",
                    "Update title, summary, target division, or tags for this library entry."
                  )
                : tr(
                    "Isi informasi topik pustaka terlebih dahulu, lalu kelola bahan ajar di halaman berikutnya.",
                    "Fill in the topic information first, then manage teaching materials on the next page."
                  )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label={tr("Tutup formulir", "Close form")}
            className="w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center shrink-0 transition disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Title */}
          <div className="space-y-1.5">
            <label
              htmlFor="lib-title"
              className="block text-sm font-semibold text-slate-800"
            >
              {tr("Judul Materi Pustaka", "Library Entry Title")} *
            </label>
            <input
              id="lib-title"
              type="text"
              required
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr(
                "Contoh: Paket Panduan Terminasi Fast Connector SC-UPC",
                "Example: Complete SC-UPC Fast Connector Termination Kit"
              )}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {/* Short Description */}
          <div className="space-y-1.5">
            <label
              htmlFor="lib-desc"
              className="block text-sm font-semibold text-slate-800"
            >
              {tr("Ringkasan Singkat", "Short Summary")}
            </label>
            <textarea
              id="lib-desc"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tr(
                "Jelaskan secara singkat isi dan manfaat materi pustaka ini.",
                "Briefly explain what this library entry covers."
              )}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none resize-y"
            />
          </div>

          {/* Target Division */}
          <div className="space-y-1.5">
            <label
              htmlFor="lib-division"
              className="block text-sm font-semibold text-slate-800"
            >
              {tr("Divisi Tujuan", "Target Division")} *
            </label>
            <select
              id="lib-division"
              value={divisionSelect}
              onChange={(e) => setDivisionSelect(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {normalizedDivisions.map((div) => (
                <option key={div} value={div}>
                  {div === LIBRARY_ALL_DIVISIONS_LABEL
                    ? tr("Semua Divisi (Umum)", "All Divisions (General)")
                    : div}
                </option>
              ))}
              <option value={CUSTOM_DIVISION_SENTINEL}>
                {tr("+ Tulis nama divisi lain...", "+ Enter another division...")}
              </option>
            </select>

            {divisionSelect === CUSTOM_DIVISION_SENTINEL && (
              <input
                type="text"
                maxLength={100}
                autoComplete="off"
                value={customDivision}
                onChange={(e) => setCustomDivision(e.target.value)}
                placeholder={tr("Ketik nama divisi...", "Type division name...")}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-blue-300 bg-blue-50/40 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none mt-2"
              />
            )}
          </div>

          {/* Division Access & Pin Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label
              className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
                isAllDivisionsSelected
                  ? "border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed"
                  : restrictedToDivision
                    ? "border-blue-300 bg-blue-50/70"
                    : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <input
                type="checkbox"
                disabled={isAllDivisionsSelected}
                checked={isAllDivisionsSelected ? false : restrictedToDivision}
                onChange={(e) => setRestrictedToDivision(e.target.checked)}
                className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>{tr("Khusus divisi terpilih", "Restrict to division")}</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                  {isAllDivisionsSelected
                    ? tr(
                        "Pilih divisi tertentu dulu untuk mengaktifkan batasan.",
                        "Select a specific division first to enable restriction."
                      )
                    : tr(
                        "Peserta dari divisi lain tidak akan melihat materi ini.",
                        "Learners from other divisions will not see this item."
                      )}
                </p>
              </div>
            </label>

            {canPin && (
              <label
                className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
                  isPinned
                    ? "border-amber-300 bg-amber-50/70"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                    <Pin className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{tr("Sematkan di atas", "Pin to top")}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                    {tr(
                      "Tampilkan lebih dulu agar mudah ditemukan semua tim.",
                      "Show first so teams can spot it immediately."
                    )}
                  </p>
                </div>
              </label>
            )}
          </div>

          {/* Tags */}
          <div className="space-y-1.5">
            <label
              htmlFor="lib-tags"
              className="block text-sm font-semibold text-slate-800"
            >
              {tr("Kata Kunci (Opsional)", "Tags (Optional)")}
            </label>
            <input
              id="lib-tags"
              type="text"
              maxLength={240}
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder={tr(
                "Pisahkan dengan koma, contoh: FTTH, SOP, K3, OPM",
                "Separate with commas, e.g.: FTTH, SOP, Safety, OPM"
              )}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {mode === "create" && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-3 flex items-start gap-2.5 text-xs text-blue-900">
              <Layers className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {tr(
                  "Setelah menyimpan topik ini, Anda akan langsung masuk ke halaman Daftar Bahan Ajar untuk menambahkan Video Tutorial, Dokumen PDF, Modul Kerja, maupun Tutorial per bagian.",
                  "After saving this entry, you will proceed to the Teaching Materials Manager page to add Videos, PDFs, Work Modules, or Tutorials per section."
                )}
              </p>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="pt-3 border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition disabled:opacity-50"
            >
              {tr("Batal", "Cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-xs flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {saving
                  ? tr("Menyimpan...", "Saving...")
                  : mode === "edit"
                    ? tr("Simpan Perubahan", "Save Changes")
                    : tr("Simpan & Kelola Bahan Ajar", "Save & Manage Materials")}
              </span>
              {!saving && mode === "create" && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
