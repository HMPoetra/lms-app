"use client";

import React, { useEffect, useState } from "react";
import { Layers, Loader2 } from "lucide-react";
import {
  getNavSyncSnapshot,
  registerActivePageLoader,
  subscribeNavSync,
} from "@/lib/nav-progress-sync";

export type LoadingSkeletonVariant = "workspace" | "module" | "quiz" | "print";

export function ChartSkeleton({
  heightClass = "h-72",
  label = "Menyiapkan visualisasi analitik...",
}: {
  heightClass?: string;
  label?: string;
}) {
  return (
    <div
      className={`${heightClass} w-full rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between`}
    >
      <div className="flex items-center justify-between">
        <div className="h-4 w-44 lms-skeleton" />
        <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-500">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
          <span>{label}</span>
        </div>
      </div>
      <div className="grid grid-cols-6 gap-3 items-end flex-1 pt-6 pb-2">
        <div className="h-1/2 lms-skeleton" />
        <div className="h-4/5 lms-skeleton" />
        <div className="h-2/3 lms-skeleton" />
        <div className="h-full lms-skeleton" />
        <div className="h-3/4 lms-skeleton" />
        <div className="h-3/5 lms-skeleton" />
      </div>
      <div className="h-3 w-full lms-skeleton" />
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-slate-700 flex items-center justify-between">
        <span className="text-xs font-semibold">Memuat Daftar Data...</span>
        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
      </div>
      <div className="divide-y divide-slate-100 p-4 space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="grid grid-cols-12 gap-3 pt-2 first:pt-0">
            <div className="col-span-3 h-5 lms-skeleton" />
            <div className="col-span-4 h-5 lms-skeleton" />
            <div className="col-span-3 h-5 lms-skeleton" />
            <div className="col-span-2 h-5 lms-skeleton" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageLoadingView({
  title = "Memuat Data LMS",
  subtitle = "Menghubungkan sinkronisasi modul, jadwal, evaluasi, dan sertifikasi...",
  variant = "workspace",
  fullScreen = false,
}: {
  title?: string;
  subtitle?: string;
  variant?: LoadingSkeletonVariant;
  fullScreen?: boolean;
}) {
  const [syncedProgress, setSyncedProgress] = useState<number>(() => {
    const snap = getNavSyncSnapshot();
    return snap.progress > 0 ? snap.progress : 16;
  });

  useEffect(() => {
    const unregister = registerActivePageLoader();
    setSyncedProgress(Math.max(12, getNavSyncSnapshot().progress));
    const unsubscribe = subscribeNavSync((snap) => {
      if (snap.active || snap.progress > 0) {
        setSyncedProgress(Math.max(12, snap.progress));
      }
    });
    return () => {
      unsubscribe();
      unregister();
    };
  }, []);

  const displayPercent = Math.min(100, Math.max(12, Math.round(syncedProgress)));

  return (
    <div
      className={`${fullScreen ? "min-h-screen" : "min-h-[60vh]"} bg-slate-50 px-4 py-8 sm:px-6 lg:px-8`}
      aria-busy="true"
      aria-live="polite"
    >
      <div className="w-full space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-blue-600 flex items-center gap-1.5">
                <Layers className="w-3 h-3" />
                MEGAVISION LMS
              </p>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                {title}
              </h2>
              <p className="text-xs text-slate-500">{subtitle}</p>
            </div>
          </div>
          <div className="w-full sm:w-56 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 tabular-nums">
              <span>Sinkronisasi halaman</span>
              <span className="text-blue-600">{displayPercent}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-600 transition-[width] duration-200 ease-out"
                style={{ width: `${displayPercent}%` }}
              />
            </div>
          </div>
        </div>

        {variant === "print" ? (
          <div className="w-full rounded-2xl bg-white border border-slate-200 p-8 space-y-5">
            <div className="h-6 w-48 lms-skeleton" />
            <div className="h-10 w-3/4 lms-skeleton" />
            <div className="h-44 w-full lms-skeleton" />
            <div className="grid grid-cols-3 gap-4">
              <div className="h-20 lms-skeleton" />
              <div className="h-20 lms-skeleton" />
              <div className="h-20 lms-skeleton" />
            </div>
          </div>
        ) : variant === "quiz" ? (
          <div className="space-y-5">
            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <div className="h-6 w-56 lms-skeleton" />
              <div className="flex flex-wrap gap-2">
                <div className="h-9 w-28 lms-skeleton" />
                <div className="h-9 w-28 lms-skeleton" />
                <div className="h-9 w-28 lms-skeleton" />
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="h-5 w-48 lms-skeleton" />
                <div className="h-20 w-full lms-skeleton" />
                <div className="h-20 w-full lms-skeleton" />
                <div className="h-12 w-40 lms-skeleton" />
              </div>
              <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="h-5 w-44 lms-skeleton" />
                <div className="h-14 w-full lms-skeleton" />
                <div className="h-14 w-full lms-skeleton" />
                <div className="h-14 w-full lms-skeleton" />
              </div>
            </div>
          </div>
        ) : variant === "module" ? (
          <div className="space-y-5">
            <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap justify-between gap-3">
                <div className="h-8 w-48 lms-skeleton" />
                <div className="h-8 w-56 lms-skeleton" />
              </div>
              <div className="h-7 w-1/2 lms-skeleton" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div className="h-16 lms-skeleton" />
                <div className="h-16 lms-skeleton" />
                <div className="h-16 lms-skeleton" />
                <div className="h-16 lms-skeleton" />
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="h-16 w-full lms-skeleton" />
                <div className="h-16 w-full lms-skeleton" />
                <div className="h-16 w-full lms-skeleton" />
              </div>
              <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
                <div className="h-10 w-full lms-skeleton" />
                <div className="h-32 w-full lms-skeleton" />
                <div className="h-10 w-full lms-skeleton" />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
                  <div className="h-3 w-24 lms-skeleton" />
                  <div className="h-8 w-16 lms-skeleton" />
                  <div className="h-3 w-32 lms-skeleton" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <ChartSkeleton />
              <ChartSkeleton />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function InlineDataLoader({
  label = "Memuat data...",
  rows = 3,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3 animate-[lmsFadeSlideUp_0.2s_ease-out]">
      <div className="flex items-center justify-center gap-2 text-xs font-medium text-slate-600">
        <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
        <span>{label}</span>
      </div>
      {rows > 0 && (
        <div className="space-y-2">
          {Array.from({ length: rows }).map((_, idx) => (
            <div
              key={idx}
              className="h-9 w-full lms-skeleton"
              style={{ opacity: Math.max(0.45, 1 - idx * 0.16) }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
