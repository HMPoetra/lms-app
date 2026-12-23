"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { AlertCircle, RefreshCw, RotateCcw, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import {
  loadingManager,
  runManagedTask,
  type LoadingManagerSnapshot,
  type LoadingMode,
  type LoadingStatus,
  type StartTaskOptions,
  type ManagedTaskControl,
} from "@/lib/loading-manager";
import {
  getNavSyncSnapshot,
  getWindowRouteKey,
  normalizeRouteKey,
  registerActivePageLoader,
  subscribeNavSync,
  updateNavSyncState,
} from "@/lib/nav-progress-sync";
import { OpenBookAnimation, type OpenBookSize } from "./OpenBookAnimation";

export type LoadingSkeletonVariant = "workspace" | "module" | "quiz" | "print";

const SERVER_LOADING_SNAPSHOT: LoadingManagerSnapshot = {
  tasks: [],
  activeCount: 0,
  blockingTask: null,
  errorTask: null,
  primaryTask: null,
  aggregateMode: "indeterminate",
  aggregateProgress: 0,
};

export function useLoadingManager(): LoadingManagerSnapshot {
  return useSyncExternalStore(
    loadingManager.subscribe,
    loadingManager.getSnapshot,
    () => SERVER_LOADING_SNAPSHOT
  );
}

export function useLoadingAction() {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [statusText, setStatusText] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const run = useCallback(
    async <T,>(
      options: Omit<StartTaskOptions, "kind"> & {
        timeoutMs?: number;
        completeText?: string;
      },
      executor: (ctl: ManagedTaskControl) => Promise<T>
    ): Promise<T> => {
      setBusy(true);
      setErrorMessage(null);
      setStatusText(options.statusText || options.title);
      setProgress(options.mode === "determinate" ? (options.progress ?? 0) : null);

      try {
        const res = await runManagedTask(
          {
            ...options,
            kind: "action",
          },
          (ctl) =>
            executor({
              ...ctl,
              advance: (pct: number, txt?: string) => {
                setProgress(pct);
                if (txt) setStatusText(txt);
                ctl.advance(pct, txt);
              },
              setStatusText: (txt: string) => {
                setStatusText(txt);
                ctl.setStatusText(txt);
              },
            })
        );
        setProgress(100);
        if (options.completeText) setStatusText(options.completeText);
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Proses gagal dijalankan.";
        setErrorMessage(msg);
        throw err;
      } finally {
        setBusy(false);
      }
    },
    []
  );

  return { run, busy, progress, statusText, errorMessage, clearError: () => setErrorMessage(null) };
}

/* ============================================================================
 * SHARED UNIFIED PROGRESS BAR (Determinate 0-100% OR Authentic Indeterminate)
 * ========================================================================== */
export const UnifiedProgressBar: React.FC<{
  mode?: LoadingMode;
  progress?: number;
  status?: LoadingStatus;
  tone?: "light" | "dark";
  showLabel?: boolean;
  label?: string;
  className?: string;
}> = ({
  mode = "indeterminate",
  progress = 0,
  status = "loading",
  tone = "light",
  showLabel = true,
  label,
  className = "",
}) => {
  const safePct = Math.min(100, Math.max(0, Math.round(progress)));
  const isError = status === "error" || status === "cancelled";
  const isCompleting = status === "completing" || status === "success";
  const barColor = isError
    ? "bg-rose-600"
    : isCompleting
      ? "bg-emerald-600"
      : status === "retrying"
        ? "bg-amber-600"
        : "bg-blue-600";
  const trackBg = tone === "dark" ? "bg-white/15" : "bg-slate-200";
  const textCls = tone === "dark" ? "text-slate-200" : "text-slate-600";

  return (
    <div className={`w-full space-y-1.5 ${className}`}>
      {showLabel && (
        <div className={`flex items-center justify-between gap-2 text-xs font-medium ${textCls}`}>
          <span className="truncate">{label || (isError ? "Terhenti karena kendala" : isCompleting ? "Selesai" : "Memproses...")}</span>
          {mode === "determinate" && (
            <span className="font-semibold tabular-nums shrink-0 text-blue-600">
              {safePct}%
            </span>
          )}
        </div>
      )}
      <div className={`w-full h-2 rounded-full ${trackBg} overflow-hidden`}>
        {mode === "determinate" ? (
          <div
            className={`h-full rounded-full ${barColor} transition-[width] duration-200 ease-out`}
            style={{ width: `${safePct}%` }}
          />
        ) : (
          <div className={`h-full w-1/2 rounded-full ${barColor} lms-indeterminate-bar`} />
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 1. GLOBAL LOADING (Managed Blocking Overlay + Concurrent Background Bar)
 * ========================================================================== */
export const GlobalLoading: React.FC = () => {
  const snap = useLoadingManager();
  const { blockingTask, primaryTask, activeCount, aggregateMode, aggregateProgress } = snap;
  const activeBarTask = primaryTask;
  const isNavManaged = activeBarTask?.kind === "navigation";

  return (
    <>
      {/* Subtle global hairline bar when non-nav background/managed tasks run */}
      {!blockingTask && activeBarTask && !isNavManaged && (
        <div
          aria-hidden="true"
          className="lms-nav-loader pointer-events-none fixed inset-x-0 top-0 z-[125] h-[3px] bg-slate-200/40 overflow-hidden"
        >
          {aggregateMode === "determinate" ? (
            <div
              className={`h-full origin-left transition-[transform] duration-200 ease-out ${
                activeBarTask.status === "completing" ? "bg-emerald-600" : "bg-blue-600"
              }`}
              style={{
                transform: `scaleX(${Math.max(0.03, Math.min(1, aggregateProgress / 100))})`,
              }}
            />
          ) : (
            <div className="h-full w-1/2 bg-blue-600 lms-indeterminate-bar" />
          )}
        </div>
      )}

      {/* Non-blocking subtle corner pill for active background Save / Upload when no fullscreen PageLoading or blocking modal */}
      {!blockingTask && activeBarTask && activeBarTask.kind === "action" && (
        <div
          role="status"
          aria-live="polite"
          data-no-translate="true"
          className="lms-nav-loader pointer-events-none fixed bottom-20 lg:bottom-6 right-4 z-[125]"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-3.5 py-2 shadow-sm max-w-xs">
            <OpenBookAnimation size="xs" status={activeBarTask.status} />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-800 truncate">
                {activeBarTask.statusText || activeBarTask.title}
                {activeBarTask.mode === "determinate" ? ` (${activeBarTask.progress}%)` : ""}
              </div>
              {activeCount > 1 && (
                <div className="text-[10px] text-slate-500">
                  {activeCount} proses aktif berjalan bersamaan
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Blocking Global Modal Overlay (CRUD critical saves, explicit blocking actions, or error retry recovery) */}
      {blockingTask && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="lms-global-loading-title"
          className="lms-nav-loader fixed inset-0 z-[130] bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg p-6 sm:p-7 space-y-5">
            <div className="flex flex-col items-center text-center space-y-3">
              <OpenBookAnimation
                size="lg"
                status={blockingTask.status}
                label={blockingTask.title}
              />
              <div className="space-y-1">
                <h2
                  id="lms-global-loading-title"
                  className="text-base sm:text-lg font-bold text-slate-900 tracking-tight"
                >
                  {blockingTask.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {blockingTask.status === "error"
                    ? blockingTask.errorMessage || "Proses gagal diselesaikan."
                    : blockingTask.statusText}
                </p>
              </div>
            </div>

            {blockingTask.status === "error" ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>
                    {blockingTask.errorMessage ||
                      "Terjadi kegagalan koneksi atau server saat memproses."}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => loadingManager.dismissTask(blockingTask.id)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Tutup</span>
                  </button>
                  {blockingTask.hasRetry && (
                    <button
                      type="button"
                      onClick={() => loadingManager.retryTask(blockingTask.id)}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Coba Lagi</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <UnifiedProgressBar
                  mode={blockingTask.mode}
                  progress={blockingTask.progress}
                  status={blockingTask.status}
                  label={blockingTask.statusText}
                />
                {activeCount > 1 && (
                  <p className="text-[11px] text-center text-slate-500">
                    Menyelaraskan {activeCount} proses sistem secara bersamaan
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

/* ============================================================================
 * 2. PAGE LOADING (Initial App Boot, Route Transitions & Next loading.tsx)
 * ========================================================================== */
export const PageLoading: React.FC<{
  title?: string;
  subtitle?: string;
  variant?: LoadingSkeletonVariant;
  fullScreen?: boolean;
  progress?: number;
  mode?: LoadingMode;
  statusText?: string;
  errorMessage?: string | null;
  onRetry?: () => void;
}> = ({
  title = "Sedang mempersiapkan pembelajaran Anda...",
  subtitle = "Memeriksa sesi autentikasi, hak akses, dan memuat materi LMS...",
  variant = "workspace",
  fullScreen = false,
  progress,
  mode,
  statusText,
  errorMessage,
  onRetry,
}) => {
  const managerSnap = useLoadingManager();
  const bootTask = managerSnap.tasks.find((t) => t.scope === "app:boot") || null;

  const [navSnap, setNavSnap] = useState(() => getNavSyncSnapshot());

  useEffect(() => {
    const unregister = registerActivePageLoader();
    setNavSnap(getNavSyncSnapshot());
    const unsubscribe = subscribeNavSync((next) => {
      setNavSnap(next);
    });
    return () => {
      unsubscribe();
      unregister();
    };
  }, []);

  const effectiveError = errorMessage || (bootTask?.status === "error" ? bootTask.errorMessage : null);
  const resolvedMode: LoadingMode =
    effectiveError
      ? "determinate"
      : mode
        ? mode
        : typeof progress === "number"
          ? "determinate"
          : bootTask
            ? bootTask.mode
            : navSnap.mode;

  const resolvedProgress =
    typeof progress === "number"
      ? progress
      : bootTask
        ? bootTask.progress
        : navSnap.progress;

  const resolvedStatusText =
    statusText ||
    (bootTask ? bootTask.statusText : navSnap.statusText) ||
    "Menyiapkan halaman pembelajaran...";

  const displayStatus: LoadingStatus = effectiveError
    ? "error"
    : resolvedProgress >= 100 && resolvedMode === "determinate"
      ? "completing"
      : "loading";

  return (
    <div
      className={`${fullScreen ? "min-h-[100dvh]" : "min-h-[60vh]"} bg-slate-50 px-4 py-8 sm:px-6 lg:px-10 flex flex-col justify-center`}
      aria-busy={!effectiveError}
      aria-live="polite"
    >
      <div className="w-full max-w-5xl mx-auto space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center gap-6">
            <div className="flex justify-center md:justify-start shrink-0">
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 flex items-center justify-center">
                <OpenBookAnimation
                  size="lg"
                  status={displayStatus}
                  label={title}
                />
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-blue-700 tracking-wide">
                  MEGAVISION Training Center LMS
                </p>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                  {title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {subtitle}
                </p>
              </div>

              {effectiveError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm text-rose-800">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{effectiveError}</span>
                  </div>
                  {(onRetry || bootTask?.hasRetry) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onRetry) onRetry();
                        else if (bootTask) loadingManager.retryTask(bootTask.id);
                      }}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Coba Lagi</span>
                    </button>
                  )}
                </div>
              ) : (
                <UnifiedProgressBar
                  mode={resolvedMode}
                  progress={resolvedProgress}
                  status={displayStatus}
                  label={resolvedStatusText}
                />
              )}
            </div>
          </div>
        </div>

        {/* Subtle contextual layout hint without extra spinners */}
        {variant === "print" ? (
          <div className="w-full rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
            <div className="h-5 w-44 lms-skeleton" />
            <div className="h-32 w-full lms-skeleton" />
          </div>
        ) : variant === "quiz" ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <div className="h-5 w-48 lms-skeleton" />
              <div className="h-16 w-full lms-skeleton" />
              <div className="h-16 w-full lms-skeleton" />
            </div>
            <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <div className="h-5 w-40 lms-skeleton" />
              <div className="h-12 w-full lms-skeleton" />
              <div className="h-12 w-full lms-skeleton" />
            </div>
          </div>
        ) : variant === "module" ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <div className="h-14 w-full lms-skeleton" />
              <div className="h-14 w-full lms-skeleton" />
            </div>
            <div className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <div className="h-28 w-full lms-skeleton" />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
                <div className="h-3 w-20 lms-skeleton" />
                <div className="h-7 w-14 lms-skeleton" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. CONTENT LOADING (Cards, Modals, Meeting Rooms, Viewers)
 * ========================================================================== */
export const ContentLoading: React.FC<{
  title?: string;
  subtitle?: string;
  size?: OpenBookSize;
  tone?: "light" | "dark";
  progress?: number;
  mode?: LoadingMode;
  statusText?: string;
  errorMessage?: string | null;
  onRetry?: () => void;
  fullScreen?: boolean;
  className?: string;
  footer?: React.ReactNode;
}> = ({
  title = "Memuat konten...",
  subtitle,
  size = "md",
  tone = "light",
  progress,
  mode = typeof progress === "number" ? "determinate" : "indeterminate",
  statusText,
  errorMessage,
  onRetry,
  fullScreen = false,
  className = "",
  footer,
}) => {
  const status: LoadingStatus = errorMessage
    ? "error"
    : typeof progress === "number" && progress >= 100
      ? "completing"
      : "loading";

  const surfaceCls =
    tone === "dark"
      ? "bg-[#0a1d1e] border-[#193d40] text-white"
      : "bg-white border-slate-200 text-slate-900";
  const subCls = tone === "dark" ? "text-teal-200/80" : "text-slate-600";

  const card = (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-2xl border p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-4 ${surfaceCls} ${className}`}
    >
      <OpenBookAnimation size={size} status={status} tone={tone} label={title} />
      <div className="space-y-1 max-w-md">
        <h3 className="text-sm sm:text-base font-bold tracking-tight">{title}</h3>
        {subtitle && <p className={`text-xs leading-relaxed ${subCls}`}>{subtitle}</p>}
      </div>
      {errorMessage ? (
        <div className="space-y-3 w-full max-w-sm">
          <p className="text-xs text-rose-500 font-medium">{errorMessage}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
          )}
        </div>
      ) : (
        (typeof progress === "number" || statusText) && (
          <UnifiedProgressBar
            mode={mode}
            progress={progress ?? 0}
            status={status}
            tone={tone}
            label={statusText || title}
            className="max-w-xs"
          />
        )
      )}
      {footer && <div className="pt-1">{footer}</div>}
    </div>
  );

  if (fullScreen) {
    return (
      <div
        className={`fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 ${
          tone === "dark" ? "bg-[#071314] text-white" : "bg-slate-50"
        }`}
      >
        <div className="w-full max-w-lg">{card}</div>
      </div>
    );
  }

  return card;
};

/* ============================================================================
 * 4. DATA LOADING (Tables, Charts, Fetch Datasets)
 * ========================================================================== */
export const DataLoading: React.FC<{
  label?: string;
  rows?: number;
  variant?: "list" | "table" | "chart";
  heightClass?: string;
  progress?: number;
  mode?: LoadingMode;
  errorMessage?: string | null;
  onRetry?: () => void;
}> = ({
  label = "Mengambil data dari server...",
  rows = 4,
  variant = "list",
  heightClass = "h-72",
  progress,
  mode = typeof progress === "number" ? "determinate" : "indeterminate",
  errorMessage,
  onRetry,
}) => {
  const status: LoadingStatus = errorMessage ? "error" : "loading";

  if (variant === "chart") {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`${heightClass} w-full rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <OpenBookAnimation size="sm" status={status} label={label} />
            <span className="text-xs font-semibold text-slate-700 truncate">{label}</span>
          </div>
          {typeof progress === "number" && mode === "determinate" && (
            <span className="text-xs font-bold text-blue-600 tabular-nums shrink-0">
              {Math.min(100, Math.max(0, Math.round(progress)))}%
            </span>
          )}
        </div>
        <div className="grid grid-cols-6 gap-3 items-end flex-1 pt-5 pb-3">
          <div className="h-1/2 lms-skeleton" />
          <div className="h-4/5 lms-skeleton" />
          <div className="h-2/3 lms-skeleton" />
          <div className="h-full lms-skeleton" />
          <div className="h-3/4 lms-skeleton" />
          <div className="h-3/5 lms-skeleton" />
        </div>
        <UnifiedProgressBar
          mode={mode}
          progress={progress ?? 0}
          status={status}
          showLabel={false}
        />
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm"
    >
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <OpenBookAnimation size="sm" status={status} label={label} />
          <span className="text-xs font-semibold text-slate-700 truncate">{label}</span>
        </div>
        {errorMessage && onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Coba Lagi</span>
          </button>
        ) : (
          <UnifiedProgressBar
            mode={mode}
            progress={progress ?? 0}
            status={status}
            showLabel={false}
            className="w-32"
          />
        )}
      </div>

      {errorMessage ? (
        <div className="p-5 text-xs text-rose-700 bg-rose-50/70 font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      ) : (
        rows > 0 && (
          <div className="divide-y divide-slate-100 p-4 space-y-2.5">
            {Array.from({ length: rows }).map((_, idx) =>
              variant === "table" ? (
                <div key={idx} className="grid grid-cols-12 gap-3 pt-2 first:pt-0">
                  <div className="col-span-3 h-5 lms-skeleton" />
                  <div className="col-span-4 h-5 lms-skeleton" />
                  <div className="col-span-3 h-5 lms-skeleton" />
                  <div className="col-span-2 h-5 lms-skeleton" />
                </div>
              ) : (
                <div
                  key={idx}
                  className="h-9 w-full lms-skeleton"
                  style={{ opacity: Math.max(0.45, 1 - idx * 0.14) }}
                />
              )
            )}
          </div>
        )
      )}
    </div>
  );
};

/* ============================================================================
 * 5. ACTION LOADING (CRUD Buttons, Upload, Download, Import, Export, Approvals)
 * ========================================================================== */
export const ActionLoading: React.FC<{
  inline?: boolean;
  label?: string;
  progress?: number;
  status?: LoadingStatus;
  tone?: "light" | "dark";
  size?: OpenBookSize;
  className?: string;
}> = ({
  inline = true,
  label = "Memproses...",
  progress,
  status = "loading",
  tone = "light",
  size = inline ? "xs" : "md",
  className = "",
}) => {
  if (inline) {
    return (
      <span
        role="status"
        aria-live="polite"
        className={`inline-flex items-center gap-1.5 whitespace-nowrap ${className}`}
      >
        <OpenBookAnimation size={size} status={status} tone={tone} />
        {label && (
          <span>
            {label}
            {typeof progress === "number" && Number.isFinite(progress)
              ? ` (${Math.min(100, Math.max(0, Math.round(progress)))}%)`
              : ""}
          </span>
        )}
      </span>
    );
  }

  return (
    <ContentLoading
      title={label}
      size={size}
      tone={tone}
      progress={progress}
      mode={typeof progress === "number" ? "determinate" : "indeterminate"}
      className={className}
    />
  );
};

/* ============================================================================
 * 6. NAVIGATION LOADING (Real Milestone-Synced Page Transition & Reload)
 * ========================================================================== */
const NAV_START_EVENT = "lms:nav-start";
const SLOW_NAV_PILL_DELAY_MS = 160;
const SOFT_NAV_STALL_FALLBACK_MS = 8500;
const HARD_SAFETY_RESET_MS = 30_000;

interface NavStartDetail {
  href?: string;
  key?: string;
}

function isNavigationChunkErrorText(text: string): boolean {
  return /(?:ChunkLoadError|Loading chunk .* failed|Failed to fetch dynamically imported module|Importing a module script failed|Failed to fetch RSC payload)/i.test(
    text
  );
}

export function dispatchNavigationStart(targetHref?: string) {
  if (typeof window === "undefined") return;

  let nextKey = "";
  let resolvedHref = "";
  if (targetHref) {
    try {
      const nextUrl = new URL(targetHref, window.location.href);
      if (nextUrl.origin !== window.location.origin) return;
      const currentKey = getWindowRouteKey();
      nextKey = normalizeRouteKey(nextUrl.pathname, nextUrl.search);
      resolvedHref = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
      if (currentKey === nextKey) return;
    } catch {
      return;
    }
  }

  window.dispatchEvent(
    new CustomEvent<NavStartDetail>(NAV_START_EVENT, {
      detail: { href: resolvedHref || targetHref || "", key: nextKey },
    })
  );
}

function NavigationRouteObserver({
  onRouteKeyChange,
}: {
  onRouteKeyChange: (routeKey: string) => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = normalizeRouteKey(pathname || "/", searchParams);

  useEffect(() => {
    onRouteKeyChange(routeKey);
  }, [routeKey, onRouteKeyChange]);

  return null;
}

export const NavigationLoading: React.FC = () => {
  const { tr } = useLanguage();
  const [navProgress, setNavProgress] = useState(0);
  const [navMode, setNavMode] = useState<LoadingMode>("indeterminate");
  const [statusLabel, setStatusLabel] = useState("Memuat halaman...");
  const [barVisible, setBarVisible] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [showNavPill, setShowNavPill] = useState(false);

  const lastRouteKeyRef = useRef<string | null>(null);
  const originRouteKeyRef = useRef<string | null>(null);
  const pendingTargetKeyRef = useRef<string | null>(null);
  const pendingTargetHrefRef = useRef<string | null>(null);
  const isNavigatingRef = useRef(false);
  const isInitialLoadRef = useRef(false);
  const routeCommittedRef = useRef(false);
  const navStartedAtRef = useRef<number>(0);

  const pillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paintRaf1Ref = useRef<number | null>(null);
  const paintRaf2Ref = useRef<number | null>(null);

  const clearNavTimers = useCallback(() => {
    if (pillTimerRef.current) {
      clearTimeout(pillTimerRef.current);
      pillTimerRef.current = null;
    }
    if (fadeTimerRef.current) {
      clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (finishTimerRef.current) {
      clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (stallWatchdogRef.current) {
      clearTimeout(stallWatchdogRef.current);
      stallWatchdogRef.current = null;
    }
    if (hardSafetyTimerRef.current) {
      clearTimeout(hardSafetyTimerRef.current);
      hardSafetyTimerRef.current = null;
    }
    if (paintRaf1Ref.current !== null) {
      cancelAnimationFrame(paintRaf1Ref.current);
      paintRaf1Ref.current = null;
    }
    if (paintRaf2Ref.current !== null) {
      cancelAnimationFrame(paintRaf2Ref.current);
      paintRaf2Ref.current = null;
    }
  }, []);

  const finalizeCompletionNow = useCallback(() => {
    if (!isNavigatingRef.current) return;
    isNavigatingRef.current = false;
    isInitialLoadRef.current = false;
    routeCommittedRef.current = false;
    originRouteKeyRef.current = null;
    pendingTargetKeyRef.current = null;
    pendingTargetHrefRef.current = null;
    clearNavTimers();

    setIsCompleting(true);
    setNavMode("determinate");
    setNavProgress(100);
    setStatusLabel(tr("Halaman siap digunakan", "Page ready"));
    updateNavSyncState({
      active: false,
      progress: 100,
      mode: "determinate",
      statusText: "Halaman siap digunakan",
      phase: "completing",
      pendingTargetKey: null,
      pendingTargetHref: null,
    });

    fadeTimerRef.current = setTimeout(() => {
      setIsFadingOut(true);
    }, 180);

    finishTimerRef.current = setTimeout(() => {
      setBarVisible(false);
      setShowNavPill(false);
      setIsFadingOut(false);
      setIsCompleting(false);
      setNavProgress(0);
      updateNavSyncState({
        active: false,
        progress: 0,
        mode: "indeterminate",
        statusText: "Menyiapkan halaman...",
        phase: "idle",
      });
    }, 360);
  }, [clearNavTimers, tr]);

  const tryCompleteWhenSettled = useCallback(() => {
    if (!isNavigatingRef.current) return;
    const snap = getNavSyncSnapshot();

    if (snap.activeLoaderCount > 0) {
      setNavMode("determinate");
      setNavProgress(65);
      const txt = tr("Memvalidasi akses & memuat data halaman...", "Validating access & loading page data...");
      setStatusLabel(txt);
      updateNavSyncState({ progress: 65, mode: "determinate", statusText: txt });
      return;
    }

    if (isInitialLoadRef.current) {
      if (typeof document !== "undefined" && document.readyState === "loading") {
        return;
      }
    } else if (!routeCommittedRef.current) {
      return;
    }

    setNavMode("determinate");
    setNavProgress(90);
    const finalizeTxt = tr("Menyelesaikan tampilan halaman...", "Finalizing page view...");
    setStatusLabel(finalizeTxt);
    updateNavSyncState({ progress: 90, mode: "determinate", statusText: finalizeTxt });

    if (paintRaf1Ref.current !== null || paintRaf2Ref.current !== null) {
      return;
    }

    paintRaf1Ref.current = requestAnimationFrame(() => {
      paintRaf1Ref.current = null;
      paintRaf2Ref.current = requestAnimationFrame(() => {
        paintRaf2Ref.current = null;
        if (!isNavigatingRef.current) return;
        if (getNavSyncSnapshot().activeLoaderCount > 0) return;
        finalizeCompletionNow();
      });
    });
  }, [finalizeCompletionNow, tr]);

  const fallbackHardNavigate = useCallback((href: string) => {
    if (typeof window === "undefined" || !href) return;
    try {
      const dest = new URL(href, window.location.href);
      if (dest.origin !== window.location.origin) return;
      window.location.assign(dest.href);
    } catch {
      // Ignore malformed href
    }
  }, []);

  const beginNavigation = useCallback(
    (targetKey?: string, targetHref?: string, options?: { isInitialLoad?: boolean }) => {
      const isInit = Boolean(options?.isInitialLoad);
      const now = Date.now();

      if (
        !isInit &&
        isNavigatingRef.current &&
        targetKey &&
        pendingTargetKeyRef.current === targetKey &&
        getWindowRouteKey() !== targetKey &&
        now - navStartedAtRef.current > 1200 &&
        getNavSyncSnapshot().activeLoaderCount === 0 &&
        targetHref
      ) {
        fallbackHardNavigate(targetHref);
        return;
      }

      if (!isInit && isNavigatingRef.current && targetKey && pendingTargetKeyRef.current === targetKey) {
        return;
      }

      clearNavTimers();
      isNavigatingRef.current = true;
      isInitialLoadRef.current = isInit;
      routeCommittedRef.current = isInit;
      navStartedAtRef.current = now;
      originRouteKeyRef.current = getWindowRouteKey();
      pendingTargetKeyRef.current = targetKey || null;
      pendingTargetHrefRef.current = targetHref || null;

      setIsCompleting(false);
      setIsFadingOut(false);
      setBarVisible(true);
      setShowNavPill(false);

      const startMode: LoadingMode = isInit ? "determinate" : "indeterminate";
      const startPct = isInit ? 15 : 0;
      const startTxt = isInit
        ? tr("Menginisialisasi aplikasi & konfigurasi...", "Initializing app & config...")
        : tr("Membuka halaman tujuan...", "Opening destination page...");

      setNavMode(startMode);
      setNavProgress(startPct);
      setStatusLabel(startTxt);
      updateNavSyncState({
        active: true,
        progress: startPct,
        mode: startMode,
        statusText: startTxt,
        phase: "loading",
        pendingTargetKey: targetKey || null,
        pendingTargetHref: targetHref || null,
      });

      if (!isInit) {
        pillTimerRef.current = setTimeout(() => {
          if (isNavigatingRef.current) {
            setShowNavPill(true);
          }
        }, SLOW_NAV_PILL_DELAY_MS);
      }

      if (!isInit && targetHref) {
        stallWatchdogRef.current = setTimeout(() => {
          if (!isNavigatingRef.current || isInitialLoadRef.current) return;
          const snap = getNavSyncSnapshot();
          const currentKey = getWindowRouteKey();
          if (
            snap.activeLoaderCount === 0 &&
            !routeCommittedRef.current &&
            originRouteKeyRef.current === currentKey &&
            pendingTargetHrefRef.current
          ) {
            fallbackHardNavigate(pendingTargetHrefRef.current);
          }
        }, SOFT_NAV_STALL_FALLBACK_MS);
      }

      hardSafetyTimerRef.current = setTimeout(() => {
        if (isNavigatingRef.current && getNavSyncSnapshot().activeLoaderCount === 0) {
          routeCommittedRef.current = true;
          tryCompleteWhenSettled();
        }
      }, HARD_SAFETY_RESET_MS);
    },
    [clearNavTimers, fallbackHardNavigate, tr, tryCompleteWhenSettled]
  );

  const handleRouteKeyChange = useCallback(
    (nextRouteKey: string) => {
      if (lastRouteKeyRef.current === null) {
        lastRouteKeyRef.current = nextRouteKey;
        return;
      }
      if (lastRouteKeyRef.current !== nextRouteKey) {
        lastRouteKeyRef.current = nextRouteKey;
        if (isNavigatingRef.current) {
          isInitialLoadRef.current = false;
          routeCommittedRef.current = true;
          setNavMode("determinate");
          setNavProgress(55);
          const txt = tr("Merender komponen halaman...", "Rendering page components...");
          setStatusLabel(txt);
          updateNavSyncState({ progress: 55, mode: "determinate", statusText: txt });
          tryCompleteWhenSettled();
        }
      } else if (
        isNavigatingRef.current &&
        pendingTargetKeyRef.current &&
        pendingTargetKeyRef.current === nextRouteKey
      ) {
        routeCommittedRef.current = true;
        tryCompleteWhenSettled();
      }
    },
    [tr, tryCompleteWhenSettled]
  );

  useEffect(() => {
    const initialSnap = getNavSyncSnapshot();
    if (
      initialSnap.activeLoaderCount > 0 ||
      (typeof document !== "undefined" && document.readyState !== "complete")
    ) {
      beginNavigation(undefined, undefined, { isInitialLoad: true });
    }

    const onWindowLoad = () => {
      tryCompleteWhenSettled();
    };
    window.addEventListener("load", onWindowLoad);

    const unsubscribe = subscribeNavSync((snap) => {
      if (snap.activeLoaderCount > 0 && !isNavigatingRef.current) {
        beginNavigation(undefined, undefined, { isInitialLoad: true });
        return;
      }
      if (snap.activeLoaderCount === 0 && isNavigatingRef.current) {
        tryCompleteWhenSettled();
      }
    });

    return () => {
      window.removeEventListener("load", onWindowLoad);
      unsubscribe();
    };
  }, [beginNavigation, tryCompleteWhenSettled]);

  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }

      const targetEl =
        e.target instanceof Element
          ? e.target
          : ((e.target as Node | null)?.parentElement ?? null);
      const anchor = targetEl?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.dataset.noNavLoader !== undefined) return;
      if (anchor.hasAttribute("download")) return;

      const nestedButton = targetEl?.closest("button");
      if (nestedButton && anchor.contains(nestedButton)) return;

      const targetAttr = anchor.getAttribute("target");
      if (targetAttr && targetAttr !== "_self") return;

      const rawHref = anchor.getAttribute("href") || "";
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        rawHref.startsWith("javascript:")
      ) {
        return;
      }

      try {
        const destUrl = new URL(anchor.href, window.location.href);
        if (destUrl.origin !== window.location.origin) return;
        const currentKey = getWindowRouteKey();
        const nextKey = normalizeRouteKey(destUrl.pathname, destUrl.search);
        if (currentKey === nextKey) {
          if (isNavigatingRef.current && getNavSyncSnapshot().activeLoaderCount === 0) {
            routeCommittedRef.current = true;
            tryCompleteWhenSettled();
          }
          return;
        }
        const resolvedHref = `${destUrl.pathname}${destUrl.search}${destUrl.hash}`;
        beginNavigation(nextKey, resolvedHref);
      } catch {
        // Ignore malformed URLs
      }
    };

    const handlePopState = () => {
      const nextKey = getWindowRouteKey();
      const observedKey = lastRouteKeyRef.current ?? nextKey;
      if (nextKey !== observedKey) {
        beginNavigation(nextKey, nextKey);
      }
    };

    const handleCustomNavStart = (e: Event) => {
      const customEvent = e as CustomEvent<NavStartDetail>;
      const requestedHref = customEvent.detail?.href || "";
      const requestedKey = customEvent.detail?.key || "";
      const currentKey = getWindowRouteKey();
      if (
        requestedKey &&
        (requestedKey === currentKey || requestedKey === lastRouteKeyRef.current)
      ) {
        return;
      }
      beginNavigation(requestedKey || undefined, requestedHref || undefined);
    };

    const handleBeforeUnload = () => {
      if (!isNavigatingRef.current) {
        beginNavigation(undefined, undefined, { isInitialLoad: true });
      }
    };

    const handlePageShow = (ev: PageTransitionEvent) => {
      lastRouteKeyRef.current = getWindowRouteKey();
      if (ev.persisted && isNavigatingRef.current) {
        routeCommittedRef.current = true;
        tryCompleteWhenSettled();
      }
    };

    const handleWindowError = (ev: ErrorEvent) => {
      if (!isNavigatingRef.current || !pendingTargetHrefRef.current) return;
      const errText = String(ev.message || ev.error?.message || "");
      if (isNavigationChunkErrorText(errText)) {
        fallbackHardNavigate(pendingTargetHrefRef.current);
      }
    };

    const handleUnhandledRejection = (ev: PromiseRejectionEvent) => {
      if (!isNavigatingRef.current || !pendingTargetHrefRef.current) return;
      const reasonText = String((ev.reason && (ev.reason.message || ev.reason)) || "");
      if (isNavigationChunkErrorText(reasonText)) {
        fallbackHardNavigate(pendingTargetHrefRef.current);
      }
    };

    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener("popstate", handlePopState);
    window.addEventListener(NAV_START_EVENT, handleCustomNavStart);
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("error", handleWindowError);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);

    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener(NAV_START_EVENT, handleCustomNavStart);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("error", handleWindowError);
      window.removeEventListener("unhandledrejection", handleUnhandledRejection);
      clearNavTimers();
    };
  }, [beginNavigation, clearNavTimers, fallbackHardNavigate, tryCompleteWhenSettled]);

  const roundedPercent = Math.min(100, Math.max(0, Math.round(navProgress)));
  const pillStatus: LoadingStatus = isCompleting ? "completing" : "loading";

  return (
    <>
      <Suspense fallback={null}>
        <NavigationRouteObserver onRouteKeyChange={handleRouteKeyChange} />
      </Suspense>

      {barVisible && (
        <div
          aria-hidden="true"
          className="lms-nav-loader pointer-events-none fixed inset-x-0 top-0 z-[120] h-[3px] bg-slate-200/40 overflow-hidden"
        >
          {navMode === "determinate" ? (
            <div
              className={`h-full w-full origin-left will-change-transform ${
                isCompleting
                  ? "bg-emerald-600 transition-[transform,opacity] duration-150 ease-out"
                  : "bg-blue-600 transition-[transform,opacity] duration-200 ease-out"
              }`}
              style={{
                transform: `scaleX(${Math.max(0.03, Math.min(100, navProgress)) / 100})`,
                opacity: isFadingOut ? 0 : 1,
              }}
            />
          ) : (
            <div
              className="h-full w-1/2 bg-blue-600 lms-indeterminate-bar"
              style={{ opacity: isFadingOut ? 0 : 1 }}
            />
          )}
        </div>
      )}

      {showNavPill && (
        <div
          data-no-translate="true"
          role="status"
          aria-live="polite"
          className="lms-nav-loader pointer-events-none fixed inset-x-0 bottom-20 lg:bottom-6 z-[120] flex justify-center px-4"
        >
          <div className="inline-flex items-center gap-2.5 rounded-full border border-slate-200 bg-white px-4 py-1.5 shadow-sm">
            <OpenBookAnimation size="xs" status={pillStatus} />
            <span className="text-xs font-medium text-slate-700 whitespace-nowrap tabular-nums">
              {statusLabel}
              {navMode === "determinate" ? ` (${roundedPercent}%)` : ""}
            </span>
          </div>
        </div>
      )}
    </>
  );
};

/* Compatibility wrappers backed strictly by the Unified Open Book System */
export const ChartSkeleton: React.FC<{ heightClass?: string; label?: string }> = ({
  heightClass = "h-72",
  label = "Menyiapkan visualisasi analitik...",
}) => <DataLoading variant="chart" heightClass={heightClass} label={label} />;

export const TableSkeleton: React.FC<{ rows?: number; label?: string }> = ({
  rows = 5,
  label = "Memuat daftar data...",
}) => <DataLoading variant="table" rows={rows} label={label} />;

export const InlineDataLoader: React.FC<{ label?: string; rows?: number }> = ({
  label = "Memuat data...",
  rows = 3,
}) => <DataLoading variant="list" rows={rows} label={label} />;
