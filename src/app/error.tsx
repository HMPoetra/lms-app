"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("LMS Application Error:", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
      <div className="max-w-none w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-8 text-left space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 bg-rose-50 px-3 py-1 rounded-full border border-rose-200">
            Pemulihan Sistem
          </span>
          <AlertTriangle className="w-5 h-5 text-amber-500" />
        </div>

        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Terjadi Kesalahan Sementara
          </h2>
          <p className="text-xs text-slate-500 mt-2 leading-relaxed">
            {error?.message || "Sistem sedang menyinkronkan status sesi atau data terkini."}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            onClick={() => reset()}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Muat Ulang Halaman
          </button>

          <Link
            href="/"
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs transition"
          >
            <Home className="w-3.5 h-3.5" />
            Dashboard Publik
          </Link>
        </div>
      </div>
    </div>
  );
}
