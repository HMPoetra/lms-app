"use client";

import { useEffect } from "react";
import { classifyLoadingError, loadingManager } from "@/lib/loading-manager";

declare global {
  interface Window {
    __lmsFetchBridgeInstalled?: boolean;
  }
}

const SILENT_API_PATTERNS = [
  /^\/api\/notifications(?:\/|$|\?)/i,
  /^\/api\/auth\/me(?:\/|$|\?)/i,
  /^\/api\/auth\/ping(?:\/|$|\?)/i,
  /^\/api\/lms\/state(?:\/|$|\?)/i,
  /^\/api\/lms\/actions(?:\/|$|\?)/i,
  /^\/api\/chatbot(?:\/|$|\?)/i,
  /^\/api\/health(?:\/|$|\?)/i,
  /^\/api\/(?:trainer-)?certificates\/verify(?:\/|$|\?)/i,
];

function shouldIgnoreUrl(pathnameAndSearch: string): boolean {
  if (!pathnameAndSearch.startsWith("/api/")) return true;
  if (pathnameAndSearch.includes("imageOf=")) return true;
  return SILENT_API_PATTERNS.some((rx) => rx.test(pathnameAndSearch));
}

function describeApiProcess(pathname: string, method: string): { title: string; statusText: string } {
  const m = method.toUpperCase();
  if (pathname.includes("/participant-reports")) {
    if (pathname.endsWith("/raport-pdf")) {
      return { title: "Menyiapkan PDF Rapor", statusText: "Menyusun lembar rapor hasil pelatihan..." };
    }
    if (pathname.endsWith("/certificate-pdf")) {
      return { title: "Menyiapkan PDF Sertifikat", statusText: "Menyusun sertifikat peserta 16:9..." };
    }
    return m === "GET"
      ? { title: "Memuat Rapor & Sertifikat", statusText: "Mengambil data program dan nilai peserta..." }
      : { title: "Menyimpan Rapor Peserta", statusText: "Memperbarui nilai, sesi, atau sertifikat peserta..." };
  }
  if (pathname.includes("/trainer-certificates") && pathname.endsWith("/pdf")) {
    return { title: "Mengunduh PDF Sertifikat", statusText: "Menyiapkan berkas PDF 16:9..." };
  }
  if (
    pathname.includes("/trainer-certificates/verify") ||
    pathname.includes("/certificates/verify")
  ) {
    return { title: "Memverifikasi Sertifikat", statusText: "Memeriksa keaslian nomor seri & QR..." };
  }
  if (pathname.includes("/trainer-certificates")) {
    return m === "GET"
      ? { title: "Memuat Sertifikat Pemateri", statusText: "Mengambil daftar sertifikat dari server..." }
      : { title: "Memproses Sertifikat Pemateri", statusText: "Menyimpan perubahan sertifikat..." };
  }
  if (pathname.includes("/api/auth/verify")) {
    return { title: "Memeriksa Autentikasi", statusText: "Memvalidasi kredensial login Anda..." };
  }
  if (pathname.includes("/api/auth/logout")) {
    return { title: "Mengakhiri Sesi", statusText: "Mencabut sesi login di server..." };
  }
  if (pathname.includes("/api/auth/")) {
    return { title: "Memproses Akun", statusText: "Menyinkronkan pengaturan autentikasi..." };
  }
  if (pathname.includes("/api/upload") || pathname.includes("/api/materials") || pathname.includes("/api/files")) {
    return m === "GET"
      ? { title: "Memuat Berkas", statusText: "Mengambil dokumen pembelajaran..." }
      : { title: "Mengunggah Berkas", statusText: "Mengirim berkas ke penyimpanan server..." };
  }
  if (pathname.includes("/api/profile")) {
    return { title: "Memperbarui Profil", statusText: "Menyimpan perubahan profil Anda..." };
  }
  if (pathname.includes("/api/users")) {
    return m === "GET"
      ? { title: "Memuat Data Pengguna", statusText: "Mengambil daftar akun dari server..." }
      : { title: "Menyimpan Data Pengguna", statusText: "Memproses perubahan akun pengguna..." };
  }
  if (pathname.includes("/api/approvals") || pathname.includes("/api/approval")) {
    return { title: "Memproses Persetujuan", statusText: "Memperbarui status approval..." };
  }
  if (m === "DELETE") {
    return { title: "Menghapus Data", statusText: "Memproses penghapusan di server..." };
  }
  if (m === "POST" || m === "PUT" || m === "PATCH") {
    return { title: "Menyimpan Perubahan", statusText: "Mengirim permintaan ke server LMS..." };
  }
  return { title: "Memuat Data LMS", statusText: "Mengambil informasi terbaru dari server..." };
}

function readSilentHeader(headers?: HeadersInit): boolean {
  if (!headers) return false;
  if (headers instanceof Headers) return headers.get("x-lms-silent") === "1";
  if (Array.isArray(headers)) {
    return headers.some(([k, v]) => k.toLowerCase() === "x-lms-silent" && v === "1");
  }
  const rec = headers as Record<string, string>;
  return Object.entries(rec).some(([k, v]) => k.toLowerCase() === "x-lms-silent" && v === "1");
}

/**
 * Installs a lightweight non-blocking fetch observer tied to the centralized
 * Open Book `loadingManager` so every user-initiated API call across the app
 * displays consistent loading progress without interfering with polls or quiz timers.
 */
export const GlobalApiLoadingBridge: React.FC = () => {
  useEffect(() => {
    if (typeof window === "undefined" || window.__lmsFetchBridgeInstalled) return;
    window.__lmsFetchBridgeInstalled = true;

    const originalFetch = window.fetch.bind(window);
    let bridgeSeq = 0;

    const wrappedFetch: typeof window.fetch = async (input, init) => {
      try {
        const rawUrl =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const resolved = new URL(rawUrl, window.location.href);
        if (resolved.origin !== window.location.origin) {
          return originalFetch(input, init);
        }

        const pathWithSearch = `${resolved.pathname}${resolved.search}`;
        if (shouldIgnoreUrl(pathWithSearch)) {
          return originalFetch(input, init);
        }

        const inputHeaders = input instanceof Request ? input.headers : undefined;
        if (readSilentHeader(init?.headers) || readSilentHeader(inputHeaders)) {
          return originalFetch(input, init);
        }

        // Do not stack a second pill on top of an explicit blocking modal task
        const snap = loadingManager.getSnapshot();
        if (snap.blockingTask) {
          return originalFetch(input, init);
        }

        const method =
          init?.method ||
          (input instanceof Request ? input.method : "GET") ||
          "GET";
        const { title, statusText } = describeApiProcess(resolved.pathname, method);
        const taskId = `api_bridge_${Date.now()}_${++bridgeSeq}`;

        // Slight delay (120ms) prevents jarring flicker on ultra-fast cached responses
        let started = false;
        let finished = false;
        const showTimer = window.setTimeout(() => {
          if (finished) return;
          if (loadingManager.getSnapshot().blockingTask) return;
          started = true;
          loadingManager.startTask({
            id: taskId,
            kind: "action",
            scope: `api:${resolved.pathname}`,
            title,
            statusText,
            mode: "indeterminate",
            blocking: false,
          });
        }, 120);

        try {
          const response = await originalFetch(input, init);
          finished = true;
          window.clearTimeout(showTimer);
          if (started) {
            if (response.ok) {
              loadingManager.completeTask(taskId, "Selesai", 260);
            } else {
              // Callers inspect `!response.ok` and handle domain errors/fallbacks (e.g. 404 lookup miss or form validation) directly
              loadingManager.dismissTask(taskId);
            }
          }
          return response;
        } catch (err) {
          finished = true;
          window.clearTimeout(showTimer);
          if (started) {
            const classified = classifyLoadingError(err);
            if (classified.kind === "cancelled") {
              loadingManager.dismissTask(taskId);
            } else {
              loadingManager.failTask(taskId, {
                message: classified.message,
                kind: classified.kind,
                allowRetry: false,
              });
              window.setTimeout(() => loadingManager.dismissTask(taskId), 2400);
            }
          }
          throw err;
        }
      } catch (err) {
        if (err instanceof TypeError && err.message.includes("Invalid URL")) {
          return originalFetch(input, init);
        }
        throw err;
      }
    };

    window.fetch = wrappedFetch;

    return () => {
      window.fetch = originalFetch;
      window.__lmsFetchBridgeInstalled = false;
    };
  }, []);

  return null;
};
