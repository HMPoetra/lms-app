"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Briefcase,
  FileText,
  Link2,
  Loader2,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { MaterialFileDropzone } from "@/components/MaterialFileDropzone";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import {
  ALLOWED_LIBRARY_CATEGORIES,
  LIBRARY_CATEGORY_META,
  LibraryCategory,
  LibraryItemRecord,
  LibraryResourceItem,
} from "@/lib/library-types";

export interface LibraryResourceFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  parentItem: LibraryItemRecord;
  initialCategory?: LibraryCategory;
  editIndex?: number | null;
  onClose: () => void;
  onSaved: (updated: LibraryItemRecord) => void;
}

const CATEGORY_ICONS: Record<
  LibraryCategory,
  React.ComponentType<{ className?: string }>
> = {
  video: Video,
  pdf: FileText,
  modul_kerja: Briefcase,
  tutorial: BookOpen,
};

export const LibraryResourceFormModal: React.FC<LibraryResourceFormModalProps> = ({
  open,
  mode,
  parentItem,
  initialCategory = "video",
  editIndex = null,
  onClose,
  onSaved,
}) => {
  const { tr } = useLanguage();
  const { notify } = useFeedback();

  const [category, setCategory] = useState<LibraryCategory>(initialCategory);
  const [title, setTitle] = useState("");
  const [contentUrl, setContentUrl] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [contentBody, setContentBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSaving(false);

    if (
      mode === "edit" &&
      typeof editIndex === "number" &&
      parentItem.resources[editIndex]
    ) {
      const target = parentItem.resources[editIndex];
      setCategory(target.category);
      setTitle(target.title || "");
      setContentUrl(target.contentUrl || "");
      setFileName(target.fileName || null);
      setContentBody(target.contentBody || "");
    } else {
      setCategory(initialCategory);
      setTitle("");
      setContentUrl("");
      setFileName(null);
      setContentBody("");
    }
  }, [open, mode, editIndex, parentItem, initialCategory]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const urlTrimmed = contentUrl.trim();
    const bodyTrimmed = contentBody.trim();
    if (!urlTrimmed && !bodyTrimmed) {
      setErrorMsg(
        tr(
          "Isi minimal tautan/berkas atau isi panduan teks.",
          "Provide at least a file/video link or written guide steps."
        )
      );
      return;
    }

    const currentList = Array.isArray(parentItem.resources)
      ? [...parentItem.resources]
      : [];
    const existingEntry =
      mode === "edit" && typeof editIndex === "number"
        ? currentList[editIndex]
        : null;

    const cleanTitle =
      title.trim() ||
      (urlTrimmed ? fileName : null) ||
      LIBRARY_CATEGORY_META[category].labelId;

    const nextEntry: LibraryResourceItem = {
      id: existingEntry?.id || `res-${Date.now()}-${currentList.length + 1}`,
      category,
      title: cleanTitle,
      contentUrl: urlTrimmed,
      fileName: urlTrimmed ? fileName : null,
      contentBody: bodyTrimmed,
    };

    const nextResources =
      mode === "edit" && typeof editIndex === "number" && currentList[editIndex]
        ? currentList.map((item, idx) => (idx === editIndex ? nextEntry : item))
        : [...currentList, nextEntry];

    if (nextResources.length > 25) {
      setErrorMsg(
        tr(
          "Maksimal 25 bahan ajar dalam satu materi pustaka.",
          "Maximum 25 materials per library entry."
        )
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/library/${parentItem.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resources: nextResources }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        item?: LibraryItemRecord;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.item) {
        setErrorMsg(
          data.error ||
            tr("Gagal menyimpan bahan ajar.", "Failed to save teaching material.")
        );
        return;
      }

      notify({
        type: "success",
        title:
          mode === "edit"
            ? tr("Bahan Ajar Diperbarui", "Material Updated")
            : tr("Bahan Ajar Ditambahkan", "Material Added"),
        message: cleanTitle,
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
      aria-labelledby="lib-resource-modal-title"
    >
      <div
        className="w-full max-w-none bg-white/95 backdrop-blur-sm rounded-3xl border border-slate-200/80 shadow-[0_24px_80px_-28px_rgba(15,23,42,0.45)] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="lib-resource-modal-title"
              className="text-lg font-bold text-slate-900 leading-tight"
            >
              {mode === "edit"
                ? tr("Edit Bahan Ajar", "Edit Teaching Material")
                : tr("Tambah Bahan Ajar", "Add Teaching Material")}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 truncate">
              {parentItem.title}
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Category Selector */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-800">
              {tr("Bagian / Jenis Bahan Ajar", "Material Section / Type")} *
            </legend>
            <div className="grid grid-cols-2 gap-2.5">
              {ALLOWED_LIBRARY_CATEGORIES.map((catId) => {
                const meta = LIBRARY_CATEGORY_META[catId];
                const Icon = CATEGORY_ICONS[catId];
                const active = category === catId;
                return (
                  <button
                    key={catId}
                    type="button"
                    onClick={() => setCategory(catId)}
                    className={`min-h-[48px] p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition ${
                      active
                        ? "border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600/20"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${meta.iconBgClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold leading-tight truncate">
                        {tr(meta.labelId, meta.labelEn)}
                      </div>
                      <div className="text-[11px] text-slate-500 leading-tight mt-0.5 line-clamp-1">
                        {tr(meta.shortDescId, meta.shortDescEn)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Resource Title */}
          <div className="space-y-1.5">
            <label
              htmlFor="res-single-title"
              className="block text-sm font-semibold text-slate-800"
            >
              {tr("Judul Bahan Ajar", "Material Title")} *
            </label>
            <input
              id="res-single-title"
              type="text"
              required
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                category === "video"
                  ? tr(
                      "Contoh: Video Demo Langkah Terminasi",
                      "Example: Termination Demo Video"
                    )
                  : category === "pdf"
                    ? tr(
                        "Contoh: Dokumen SOP Standar Teknis PDF",
                        "Example: Official Technical SOP PDF"
                      )
                    : category === "modul_kerja"
                      ? tr(
                          "Contoh: Slide & Template Checklist Kerja",
                          "Example: Slide & Work Checklist Template"
                        )
                      : tr(
                          "Contoh: Panduan Troubleshooting Cepat",
                          "Example: Quick Troubleshooting Guide"
                        )
              }
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {/* Media Upload / Link */}
          <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-sm font-semibold text-slate-800 flex items-center gap-2">
              {category === "video" ? (
                <Video className="w-4 h-4 text-blue-600" />
              ) : (
                <Link2 className="w-4 h-4 text-blue-600" />
              )}
              <span>
                {category === "video"
                  ? tr("Tautan Video Tutorial", "Tutorial Video Link")
                  : tr("Unggah Berkas atau Tempel Tautan", "Upload File or Paste Link")}
              </span>
            </div>

            {category === "video" ? (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900 leading-relaxed">
                {tr(
                  "Upload file video langsung dinonaktifkan agar server tetap ringan. Tempelkan tautan YouTube, Google Drive, Vimeo, atau link langsung .mp4 di bawah ini.",
                  "Direct video uploads are disabled to keep storage fast. Paste a YouTube, Google Drive, Vimeo, or direct .mp4 URL below."
                )}
              </div>
            ) : (
              <MaterialFileDropzone
                contentType={category === "pdf" ? "PDF" : "Text"}
                currentUrl={contentUrl}
                compact
                onUploaded={(info) => {
                  setContentUrl(info.url);
                  setFileName(info.originalName);
                  if (!title.trim()) setTitle(info.originalName);
                }}
              />
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="res-single-url"
                className="block text-xs font-semibold text-slate-700"
              >
                {category === "video"
                  ? tr(
                      "URL Video (YouTube / Google Drive / .mp4)",
                      "Video URL (YouTube / Google Drive / .mp4)"
                    )
                  : tr("URL Berkas / Dokumen (Opsional)", "File / Document URL (Optional)")}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="res-single-url"
                  type="text"
                  maxLength={2048}
                  value={contentUrl}
                  onChange={(e) => {
                    setContentUrl(e.target.value);
                    if (!e.target.value.trim()) setFileName(null);
                  }}
                  placeholder={
                    category === "video"
                      ? "https://www.youtube.com/watch?v=..."
                      : "https://... atau unggah file di atas"
                  }
                  className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
                {contentUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setContentUrl("");
                      setFileName(null);
                    }}
                    title={tr("Hapus tautan", "Clear link")}
                    aria-label={tr("Hapus tautan", "Clear link")}
                    className="w-11 h-11 rounded-xl border border-slate-300 bg-white hover:bg-rose-50 hover:border-rose-300 text-slate-500 hover:text-rose-600 flex items-center justify-center shrink-0 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              {fileName && (
                <div className="text-xs text-emerald-700 font-medium truncate">
                  {tr("Berkas terpasang:", "Attached file:")} {fileName}
                </div>
              )}
            </div>
          </div>

          {/* Steps / Content Body */}
          <div className="space-y-1.5">
            <label
              htmlFor="res-single-body"
              className="block text-sm font-semibold text-slate-800"
            >
              {tr("Isi Panduan / Langkah Kerja", "Guide Content / Steps")}
            </label>
            <textarea
              id="res-single-body"
              rows={5}
              maxLength={15000}
              value={contentBody}
              onChange={(e) => setContentBody(e.target.value)}
              placeholder={tr(
                "Tulis langkah kerja, ringkasan video/dokumen, atau checklist di sini...",
                "Write work steps, video/document summary, or checklist items here..."
              )}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none resize-y leading-relaxed"
            />
          </div>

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
                    ? tr("Simpan Bahan Ajar", "Save Material")
                    : tr("Tambahkan Bahan Ajar", "Add Material")}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
