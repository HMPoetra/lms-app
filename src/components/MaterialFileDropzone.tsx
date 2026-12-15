"use client";

import React, { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Presentation,
  UploadCloud,
  Video,
} from "lucide-react";
import type { ModuleMaterial } from "@/lib/lms-types";

export interface UploadedMaterialFileInfo {
  url: string;
  originalName: string;
  size: number;
  mimeType: string;
  kind: "image" | "pdf" | "word" | "pptx";
  inferredContentType: "PDF" | "Slide" | "Text" | "Praktik";
}

export interface MaterialFileDropzoneProps {
  /** Content type of the material when editing Modul/Silabus; disables upload when "Video". */
  contentType?: ModuleMaterial["contentType"];
  /** "material" disables upload on Video; "quiz_attachment" allows docs & <=5MB images on assignments. */
  mode?: "material" | "quiz_attachment";
  currentUrl?: string;
  onUploaded: (info: UploadedMaterialFileInfo) => void;
  compact?: boolean;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DOC_BYTES = 20 * 1024 * 1024;
const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".avi", ".mkv", ".m4v", ".wmv", ".flv"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const DOC_EXTS = new Set([".pdf", ".doc", ".docx", ".pptx"]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function inferContentType(
  ext: string,
  fallback?: ModuleMaterial["contentType"]
): "PDF" | "Slide" | "Text" | "Praktik" {
  if (ext === ".pdf") return "PDF";
  if (ext === ".pptx") return "Slide";
  if (ext === ".doc" || ext === ".docx") return "Text";
  if (IMAGE_EXTS.has(ext)) return fallback === "Praktik" ? "Praktik" : "PDF";
  return fallback === "Slide" || fallback === "Text" || fallback === "Praktik" ? fallback : "PDF";
}

export const MaterialFileDropzone: React.FC<MaterialFileDropzoneProps> = ({
  contentType,
  mode = "material",
  currentUrl,
  onUploaded,
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastUploaded, setLastUploaded] = useState<UploadedMaterialFileInfo | null>(null);

  const isVideoMode = mode === "material" && contentType === "Video";
  const isMeetingMode = mode === "material" && (contentType === "Kelas Online" || contentType === "Virtual Meeting");

  if (isMeetingMode) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 flex items-start gap-2.5 text-[11px] text-emerald-900">
        <Video className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">Mode Sesi Kelas Online Aktif</div>
          <p className="text-emerald-800/90 mt-0.5 leading-relaxed">
            Pilih ruang dari daftar <strong>Kelas Online</strong> atau masukkan tautan/kode room (contoh: <code className="bg-white/80 px-1 rounded">/meetings/MV-XXXX-XXXX</code>). Peserta dapat langsung bergabung ke sesi live dari halaman materi.
          </p>
        </div>
      </div>
    );
  }

  if (isVideoMode) {
    return (
      <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 flex items-start gap-2.5 text-[11px] text-blue-900">
        <Video className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">Mode URL Video Aktif (Drag &amp; Drop Dinonaktifkan)</div>
          <p className="text-blue-800/90 mt-0.5 leading-relaxed">
            Upload file dikecualikan untuk tipe <strong>Video</strong>. Tempelkan URL YouTube, Google Drive, atau link langsung <code className="bg-white/80 px-1 rounded">.mp4</code> pada kolom URL di bawah — pemutar akan berjalan di dalam halaman beserta cache progres tontonan.
          </p>
        </div>
      </div>
    );
  }

  const handleFile = async (file: File) => {
    setErrorMsg(null);
    const dotIdx = file.name.lastIndexOf(".");
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : "";
    const mime = (file.type || "").toLowerCase();

    if (VIDEO_EXTS.has(ext) || mime.startsWith("video/")) {
      setErrorMsg(
        "File video tidak dapat di-drag & drop. Pilih tipe 'Video' lalu tempelkan URL video pada kolom tautan."
      );
      return;
    }

    const isImg = IMAGE_EXTS.has(ext) || mime.startsWith("image/");
    const isDoc = DOC_EXTS.has(ext);
    if (!isImg && !isDoc) {
      setErrorMsg(
        "Format file tidak didukung. Gunakan PDF, Word (DOC / DOCX), PPTX, atau Gambar (JPG, PNG, WEBP, GIF)."
      );
      return;
    }

    if (isImg && file.size > MAX_IMAGE_BYTES) {
      setErrorMsg(
        `Ukuran gambar (${formatBytes(file.size)}) melebihi batas maksimum 5 MB. Kompres gambar lalu coba lagi.`
      );
      return;
    }

    if (!isImg && file.size > MAX_DOC_BYTES) {
      setErrorMsg(
        `Ukuran dokumen (${formatBytes(file.size)}) melebihi batas maksimum 20 MB.`
      );
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("purpose", mode);

      const res = await fetch("/api/materials/upload", {
        method: "POST",
        body: formData,
        credentials: "include",
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        url?: string;
        originalName?: string;
        size?: number;
        mimeType?: string;
        kind?: UploadedMaterialFileInfo["kind"];
      };

      if (!res.ok || !json.ok || !json.url) {
        setErrorMsg(json.error || "Gagal mengunggah berkas ke server.");
        return;
      }

      const info: UploadedMaterialFileInfo = {
        url: json.url,
        originalName: json.originalName || file.name,
        size: json.size || file.size,
        mimeType: json.mimeType || file.type,
        kind: json.kind || (isImg ? "image" : ext === ".pptx" ? "pptx" : ext === ".pdf" ? "pdf" : "word"),
        inferredContentType: inferContentType(ext, contentType),
      };
      setLastUploaded(info);
      onUploaded(info);
    } catch {
      setErrorMsg("Koneksi gagal saat mengunggah berkas.");
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (uploading) return;
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      void handleFile(dropped);
    }
  };

  const renderKindIcon = (kind?: UploadedMaterialFileInfo["kind"]) => {
    if (kind === "image") return <FileImage className="w-4 h-4 text-emerald-600" />;
    if (kind === "pptx") return <Presentation className="w-4 h-4 text-amber-600" />;
    if (kind === "word") return <FileSpreadsheet className="w-4 h-4 text-blue-600" />;
    return <FileText className="w-4 h-4 text-rose-600" />;
  };

  const isLocalImagePreview =
    lastUploaded?.kind === "image" ||
    (currentUrl &&
      currentUrl.startsWith("/api/materials/file/") &&
      /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(currentUrl));

  return (
    <div className="space-y-2">
      <div
        role="button"
        tabIndex={0}
        onClick={() => !uploading && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !uploading) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed transition-all text-center cursor-pointer select-none ${
          compact ? "p-3" : "p-4"
        } ${
          isDragging
            ? "border-blue-600 bg-blue-50/90 scale-[0.99]"
            : uploading
              ? "border-indigo-300 bg-indigo-50/50 cursor-wait"
              : "border-slate-300 bg-white hover:border-blue-500 hover:bg-blue-50/30"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept=".pdf,.doc,.docx,.pptx,image/jpeg,image/png,image/webp,image/gif"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) void handleFile(picked);
            e.target.value = "";
          }}
        />
        <div className="flex flex-col items-center gap-1.5">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              isDragging ? "bg-blue-600 text-white" : "bg-blue-50 text-blue-600 border border-blue-200"
            }`}
          >
            <UploadCloud className={`w-4 h-4 ${uploading ? "animate-bounce" : ""}`} />
          </div>
          <div className="text-xs font-bold text-slate-800">
            {uploading
              ? "Mengunggah berkas ke server..."
              : isDragging
                ? "Lepaskan file di sini untuk mengunggah"
                : "Drag & Drop File atau Klik untuk Memilih"}
          </div>
          <div className="text-[10.5px] text-slate-500 leading-snug">
            Mendukung <strong>PDF, Word (DOC/DOCX), PPTX</strong> (maks. 20 MB) &amp;{" "}
            <strong>Gambar JPG/PNG/WEBP/GIF</strong> (<span className="text-rose-600 font-semibold">maks. 5 MB</span>) — kecuali Video.
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700 font-medium flex items-start gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {lastUploaded && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] text-emerald-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            {renderKindIcon(lastUploaded.kind)}
            <span className="font-semibold truncate">{lastUploaded.originalName}</span>
            <span className="text-emerald-700/80 shrink-0">({formatBytes(lastUploaded.size)})</span>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
            Siap In-App
          </span>
        </div>
      )}

      {isLocalImagePreview && currentUrl && (
        <div className="rounded-xl border border-slate-200 bg-white p-2 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={currentUrl}
            alt="Pratinjau gambar terunggah"
            className="w-16 h-12 object-cover rounded-lg border border-slate-200 shrink-0 bg-slate-50"
            onError={(e) => {
              const el = e.currentTarget as HTMLImageElement;
              if (el.dataset.fallbackTried === '1') { el.style.display = 'none'; return; }
              el.dataset.fallbackTried = '1';
              if (currentUrl.startsWith('/api/materials/file/')) {
                const sep = currentUrl.includes('?') ? '&' : '?';
                el.src = currentUrl + sep + 'retry=' + Date.now();
              } else {
                el.style.display = 'none';
              }
            }}
          />
          <div className="text-[11px] text-slate-600 min-w-0">
            <div className="font-semibold text-slate-800">Pratinjau Gambar Tersemat</div>
            <div className="truncate font-mono text-[10px] text-slate-500">{currentUrl}</div>
          </div>
        </div>
      )}
    </div>
  );
};
