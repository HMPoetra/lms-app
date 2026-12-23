"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CameraOff,
  Gamepad2,
  Hash,
  ImagePlus,
  Lock,
  LogIn,
  QrCode,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import { normalizeQuizShareCode } from "@/lib/lms-engine";
import { ActionLoading } from "@/components/loading";

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

function extractQuizCodeFromQrText(rawText: string): string {
  const trimmed = (rawText || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const match = parsed.pathname.match(/\/quiz\/play\/([^/?#]+)/i);
    if (match?.[1]) {
      return decodeURIComponent(match[1]).trim();
    }
  } catch {
    // Plain code text rather than URL
  }
  const normalized = normalizeQuizShareCode(trimmed);
  return normalized && normalized !== "QZ-" ? normalized : trimmed;
}

export default function PublicQuizHubPage() {
  const router = useRouter();
  const { isAuthenticated, isStoreHydrated, currentUser } = useLMS();
  const [codeInput, setCodeInput] = useState("");
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [scannerSupported, setScannerSupported] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.BarcodeDetector === "function") {
      setScannerSupported(true);
    }
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const navigateWithCode = useCallback(
    async (rawCode: string) => {
      const cleaned = extractQuizCodeFromQrText(rawCode);
      if (!cleaned) {
        setErrorMsg("Masukkan Kode Unik terlebih dahulu.");
        return;
      }
      if (isStoreHydrated && !isAuthenticated) {
        stopCamera();
        const nextUrl = `/quiz/play/${encodeURIComponent(cleaned)}`;
        router.push(`/login?next=${encodeURIComponent(nextUrl)}`);
        return;
      }
      setChecking(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/quiz/public/${encodeURIComponent(cleaned)}`,
          { cache: "no-store" }
        );
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || data?.requiresLogin) {
          stopCamera();
          const nextUrl = `/quiz/play/${encodeURIComponent(cleaned)}`;
          router.push(`/login?next=${encodeURIComponent(nextUrl)}`);
          return;
        }
        if (!res.ok || !data.ok) {
          setErrorMsg(
            data.error ||
            "Kode Quiz / Games / TTS tidak ditemukan. Periksa kembali kode Anda."
          );
          return;
        }
        stopCamera();
        const resolvedCode = data.quiz?.shareCode || cleaned;
        router.push(`/quiz/play/${encodeURIComponent(resolvedCode)}`);
      } catch {
        setErrorMsg("Gagal memeriksa kode ke server. Periksa koneksi internet Anda.");
      } finally {
        setChecking(false);
      }
    },
    [isAuthenticated, isStoreHydrated, router, stopCamera]
  );

  const startQrScanner = async () => {
    setCameraError(null);
    setErrorMsg(null);
    if (!window.BarcodeDetector) {
      setCameraError(
        "Browser ini tidak mendukung pemindaian QR langsung via API kamera. Silakan gunakan aplikasi Kamera bawaan HP Anda untuk scan barcode QR, atau ketik Kode Unik di atas."
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Kamera tidak didukung di browser/konteks ini (pastikan HTTPS/localhost).");
      return;
    }

    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }

      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      let handling = false;
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        if (!handling && videoRef.current.readyState >= 2) {
          try {
            const barcodes = await detector.detect(videoRef.current);
            const raw = barcodes.find((b) => Boolean(b.rawValue))?.rawValue;
            if (raw) {
              handling = true;
              await navigateWithCode(raw);
              return;
            }
          } catch {
            // keep scanning next frame
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      stopCamera();
      setCameraError(
        "Tidak dapat membuka kamera. Pastikan izin kamera diizinkan pada browser."
      );
    }
  };

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCameraError(null);
    setErrorMsg(null);
    if (!window.BarcodeDetector) {
      setCameraError(
        "Scan gambar QR hanya didukung di browser modern (Chrome/Edge/Android). Anda tetap dapat memasukkan Kode Unik di atas."
      );
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      const barcodes = await detector.detect(bitmap);
      bitmap.close?.();
      const raw = barcodes.find((b) => Boolean(b.rawValue))?.rawValue;
      if (!raw) {
        setCameraError("QR Barcode tidak terdeteksi pada gambar yang dipilih.");
        return;
      }
      await navigateWithCode(raw);
    } catch {
      setCameraError("Gagal membaca gambar QR Barcode.");
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void navigateWithCode(codeInput);
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-900 flex flex-col justify-between p-4 sm:p-6">
      <header className="max-w-2xl w-full mx-auto flex items-center justify-between gap-3 py-1">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Beranda LMS</span>
        </Link>

        {isAuthenticated ? (
          <Link
            href={currentUser.role === "trainee" ? "/trainee-portal" : "/dashboard"}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 transition"
          >
            <span>{currentUser.fullName}</span>
          </Link>
        ) : (
          <Link
            href="/login?next=%2Fquiz%2Fplay"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition"
          >
            <LogIn className="w-3.5 h-3.5 text-blue-600" />
            <span>Login Akun</span>
          </Link>
        )}
      </header>

      <main className="max-w-2xl w-full mx-auto my-6 space-y-5">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center mx-auto">
              <Gamepad2 className="w-6 h-6" />
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" />
              <span>
                {isAuthenticated
                  ? `Login aktif: ${currentUser.fullName}`
                  : "Wajib Login Akun LMS Setelah Input Kode"}
              </span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Masuk Quiz, Games SOP, &amp; Teka-Teki Silang
            </h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              Masukkan <strong>Kode Unik</strong> dari trainer Anda atau pindai{" "}
              <strong>QR Barcode</strong>. Jika belum masuk, Anda akan diarahkan ke halaman login terlebih dahulu sebelum mengerjakan.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Method 1: Enter Unique Code */}
          <form onSubmit={handleFormSubmit} className="space-y-3">
            <label
              htmlFor="quiz-unique-code"
              className="block text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              Masukkan Kode Unik Quiz / Games / TTS
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Hash className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="quiz-unique-code"
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="Contoh: QZ-ABC123"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-white font-mono text-base font-bold tracking-wider text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-purple-600 focus:ring-2 focus:ring-purple-600/15 outline-none transition"
                />
              </div>
              <button
                type="submit"
                disabled={checking}
                className="px-6 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition shrink-0"
              >
                {checking ? (
                  <ActionLoading inline tone="dark" label="Memeriksa..." />
                ) : (
                  <>
                    <ArrowRight className="w-4 h-4" />
                    <span>Mulai Kerjakan</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Divider */}
          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink mx-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Atau Scan Barcode QR
            </span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          {/* Method 2: Camera / Image QR Scanner */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <QrCode className="w-4 h-4 text-purple-600" />
                <span>Pemindai QR Barcode</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {cameraActive ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    <CameraOff className="w-3.5 h-3.5" />
                    <span>Matikan Kamera</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startQrScanner}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    <Camera className="w-3.5 h-3.5 text-purple-600" />
                    <span>Buka Kamera QR</span>
                  </button>
                )}

                <label className="cursor-pointer px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition">
                  <ImagePlus className="w-3.5 h-3.5 text-blue-600" />
                  <span>Upload Gambar QR</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleScanImageFile}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {cameraActive && (
              <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 aspect-video max-h-64 mx-auto">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-40 h-40 rounded-2xl border-2 border-blue-500 shadow-sm" />
                </div>
              </div>
            )}

            {cameraError && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                {cameraError}
              </p>
            )}

            {!cameraActive && !cameraError && (
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {scannerSupported
                  ? "Klik 'Buka Kamera QR' atau unggah screenshot gambar QR Barcode untuk langsung masuk ke soal tanpa mengetik kode."
                  : "Di HP Android/iPhone, Anda juga dapat mengarahkan Kamera bawaan HP langsung ke gambar QR Barcode untuk membuka link Quiz/Games/TTS secara otomatis."}
              </p>
            )}
          </div>
        </div>
      </main>

      <footer className="max-w-2xl w-full mx-auto py-2 text-center text-xs text-slate-500">
        @{new Date().getFullYear()} Training Center Megavision
      </footer>
    </div>
  );
}
