"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Mic,
  Presentation,
  Square,
  UploadCloud,
  Video,
  Volume2,
} from "lucide-react";
import { OpenBookAnimation, UnifiedProgressBar } from "@/components/loading";
import { uploadWithRealProgress } from "@/lib/loading-manager";
import type { ModuleMaterial } from "@/lib/lms-types";

export interface UploadedMaterialFileInfo {
  url: string;
  originalName: string;
  size: number;
  mimeType: string;
  kind: "image" | "pdf" | "word" | "pptx" | "audio";
  inferredContentType: "PDF" | "Slide" | "Text" | "Praktik" | "Audio";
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
const VIDEO_EXTS = new Set([".mp4", ".mov", ".avi", ".mkv", ".m4v", ".wmv", ".flv"]);
const AUDIO_EXTS = new Set([".mp3", ".wav", ".m4a", ".ogg", ".opus", ".aac", ".weba"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const DOC_EXTS = new Set([".pdf", ".doc", ".docx", ".pptx", ".txt", ".md"]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function inferContentType(
  ext: string,
  mime: string,
  fallback?: ModuleMaterial["contentType"]
): "PDF" | "Slide" | "Text" | "Praktik" | "Audio" {
  if (AUDIO_EXTS.has(ext) || (ext === ".webm" && mime.startsWith("audio/")) || mime.startsWith("audio/")) {
    return "Audio";
  }
  if (ext === ".pdf") return "PDF";
  if (ext === ".pptx") return "Slide";
  if (ext === ".doc" || ext === ".docx") return "Text";
  if (IMAGE_EXTS.has(ext)) return fallback === "Praktik" ? "Praktik" : "PDF";
  return fallback === "Slide" || fallback === "Text" || fallback === "Praktik" || fallback === "Audio"
    ? fallback
    : "PDF";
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
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastUploaded, setLastUploaded] = useState<UploadedMaterialFileInfo | null>(null);

  // Voice Note (VN) direct microphone recorder state
  const [vnRecording, setVnRecording] = useState(false);
  const [vnSeconds, setVnSeconds] = useState(0);
  const vnMediaRecRef = useRef<MediaRecorder | null>(null);
  const vnStreamRef = useRef<MediaStream | null>(null);
  const vnTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (vnTimerRef.current !== null) window.clearInterval(vnTimerRef.current);
      if (vnMediaRecRef.current && vnMediaRecRef.current.state !== "inactive") {
        try {
          vnMediaRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      vnStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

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

  const handleFile = async (file: File, forcePurpose?: string) => {
    setErrorMsg(null);
    const dotIdx = file.name.lastIndexOf(".");
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : "";
    const mime = (file.type || "").toLowerCase();

    const isAudio =
      AUDIO_EXTS.has(ext) ||
      (ext === ".webm" && (mime.startsWith("audio/") || contentType === "Audio" || forcePurpose === "material_audio")) ||
      mime.startsWith("audio/");

    if (!isAudio && (VIDEO_EXTS.has(ext) || mime.startsWith("video/") || ext === ".webm")) {
      setErrorMsg(
        "File video tidak dapat di-drag & drop. Pilih tipe 'Video' lalu tempelkan URL video pada kolom tautan."
      );
      return;
    }

    const isImg = IMAGE_EXTS.has(ext) || mime.startsWith("image/");
    const isDoc = DOC_EXTS.has(ext);
    if (!isImg && !isDoc && !isAudio) {
      setErrorMsg(
        "Format file tidak didukung. Gunakan PDF, Word (DOC/DOCX), PPTX, Audio/VN (MP3, WAV, M4A, OGG, WEBA), atau Gambar (JPG, PNG, WEBP, GIF)."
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
        `Ukuran berkas (${formatBytes(file.size)}) melebihi batas maksimum 20 MB.`
      );
      return;
    }

    setUploading(true);
    setUploadPercent(0);
    setUploadStatusText("Menyiapkan unggahan ke database...");
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("purpose", forcePurpose || (isAudio ? "material_audio" : mode));

      const uploadRes = await uploadWithRealProgress<{
        ok?: boolean;
        error?: string;
        url?: string;
        originalName?: string;
        size?: number;
        mimeType?: string;
        kind?: UploadedMaterialFileInfo["kind"];
      }>({
        url: "/api/materials/upload",
        formData,
        title: `Mengunggah ${file.name}`,
        scope: "upload:material",
        blocking: false,
        onProgress: (pct, txt) => {
          setUploadPercent(pct);
          setUploadStatusText(txt);
        },
      });

      const json = uploadRes.data;

      if (!uploadRes.ok || !json.ok || !json.url) {
        setErrorMsg(json.error || "Gagal mengunggah berkas ke server.");
        return;
      }

      setUploadPercent(100);
      setUploadStatusText("Tersimpan ke database");

      const info: UploadedMaterialFileInfo = {
        url: json.url,
        originalName: json.originalName || file.name,
        size: json.size || file.size,
        mimeType: json.mimeType || file.type,
        kind:
          json.kind ||
          (isAudio
            ? "audio"
            : isImg
              ? "image"
              : ext === ".pptx"
                ? "pptx"
                : ext === ".pdf"
                  ? "pdf"
                  : "word"),
        inferredContentType: inferContentType(ext, mime, contentType),
      };
      setLastUploaded(info);
      onUploaded(info);
    } catch {
      setErrorMsg("Koneksi gagal saat mengunggah berkas.");
    } finally {
      setUploading(false);
    }
  };

  const stopAndUploadVoiceNote = () => {
    if (vnTimerRef.current !== null) {
      window.clearInterval(vnTimerRef.current);
      vnTimerRef.current = null;
    }
    if (vnMediaRecRef.current && vnMediaRecRef.current.state !== "inactive") {
      vnMediaRecRef.current.stop();
    }
  };

  const startVoiceNoteRecording = async () => {
    if (vnRecording) {
      stopAndUploadVoiceNote();
      return;
    }
    setErrorMsg(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErrorMsg("Browser Anda tidak mendukung perekaman Voice Note (VN) langsung.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      vnStreamRef.current = stream;

      const mimeCandidate = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")
            ? "audio/ogg;codecs=opus"
            : "";

      const rec = mimeCandidate ? new MediaRecorder(stream, { mimeType: mimeCandidate }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        vnStreamRef.current = null;
        setVnRecording(false);
        const actualMime = rec.mimeType || mimeCandidate || "audio/webm";
        const ext = actualMime.includes("ogg") ? ".ogg" : ".weba";
        const blob = new Blob(chunks, { type: actualMime });
        if (blob.size <= 0) {
          setErrorMsg("Rekaman VN kosong, silakan coba lagi.");
          return;
        }
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const file = new File([blob], `voice-note-${stamp}${ext}`, { type: actualMime });
        void handleFile(file, "material_audio");
      };

      vnMediaRecRef.current = rec;
      setVnSeconds(0);
      setVnRecording(true);
      rec.start(500);
      const startedAt = Date.now();
      vnTimerRef.current = window.setInterval(() => {
        setVnSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);
    } catch {
      setErrorMsg("Izin mikrofon ditolak atau perangkat audio tidak tersedia.");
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
    if (kind === "audio") return <Volume2 className="w-4 h-4 text-indigo-600" />;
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
          accept=".pdf,.doc,.docx,.pptx,.mp3,.wav,.m4a,.ogg,.opus,.aac,.weba,audio/*,image/jpeg,image/png,image/webp,image/gif"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) void handleFile(picked);
            e.target.value = "";
          }}
        />
        <div className="flex flex-col items-center gap-1.5">
          {uploading ? (
            <OpenBookAnimation size="sm" status={uploadPercent >= 100 ? "completing" : "loading"} />
          ) : (
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                isDragging ? "bg-blue-600 text-white" : "bg-blue-50 text-blue-600 border border-blue-200"
              }`}
            >
              <UploadCloud className="w-4 h-4" />
            </div>
          )}
          <div className="text-xs font-bold text-slate-800">
            {uploading
              ? uploadStatusText || "Mengunggah berkas ke database..."
              : isDragging
                ? "Lepaskan file di sini untuk mengunggah"
                : "Drag & Drop File atau Klik untuk Memilih"}
          </div>
          {uploading && (
            <UnifiedProgressBar
              mode={uploadPercent > 0 ? "determinate" : "indeterminate"}
              progress={uploadPercent}
              status={uploadPercent >= 100 ? "completing" : "loading"}
              label={`${uploadPercent}%`}
              className="max-w-xs pt-1"
            />
          )}
          <div className="text-[10.5px] text-slate-500 leading-snug">
            Mendukung <strong>PDF, Word, PPTX, Audio/VN (MP3/WAV/M4A/OGG/WEBA)</strong> (maks. 20 MB) &amp;{" "}
            <strong>Gambar JPG/PNG/WEBP/GIF</strong> (<span className="text-rose-600 font-semibold">maks. 5 MB</span>) — kecuali Video.
          </div>
        </div>
      </div>

      {mode === "material" && (
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 text-indigo-900">
            <Volume2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span className="font-semibold">
              {vnRecording
                ? `Merekam Voice Note... ${String(Math.floor(vnSeconds / 60)).padStart(2, "0")}:${String(
                    vnSeconds % 60
                  ).padStart(2, "0")}`
                : "Atau rekam Voice Note (VN) langsung dari mikrofon:"}
            </span>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => void startVoiceNoteRecording()}
            className={`px-3 py-1 rounded-lg font-semibold inline-flex items-center gap-1.5 transition ${
              vnRecording
                ? "bg-rose-600 hover:bg-rose-700 text-white animate-pulse"
                : "bg-indigo-600 hover:bg-indigo-700 text-white"
            }`}
          >
            {vnRecording ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                <span>Stop &amp; Upload VN</span>
              </>
            ) : (
              <>
                <Mic className="w-3 h-3" />
                <span>Rekam VN</span>
              </>
            )}
          </button>
        </div>
      )}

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
