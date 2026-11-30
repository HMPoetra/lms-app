"use client";

import React, { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { FeedbackSeverity, useFeedback } from "@/context/FeedbackContext";
import { useLMS } from "@/context/LMSContext";

const SEVERITY_META: Record<
  FeedbackSeverity,
  {
    accent: string;
    badge: string;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  success: {
    accent: "bg-emerald-500",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    label: "Sukses",
    Icon: CheckCircle2,
  },
  error: {
    accent: "bg-rose-500",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    label: "Error",
    Icon: AlertOctagon,
  },
  warning: {
    accent: "bg-amber-500",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    label: "Peringatan",
    Icon: AlertTriangle,
  },
  info: {
    accent: "bg-blue-600",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
    label: "Info",
    Icon: Info,
  },
  system: {
    accent: "bg-slate-700",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    label: "Sistem",
    Icon: Terminal,
  },
};

export function LMSFeedbackBridge() {
  const { actionNotice, clearActionNotice, storageError, clearStorageError } = useLMS();
  const { notify } = useFeedback();
  const seenNoticeIdRef = useRef<number | null>(null);
  const seenStorageErrRef = useRef<string | null>(null);

  useEffect(() => {
    if (!actionNotice || actionNotice.id === seenNoticeIdRef.current) return;
    seenNoticeIdRef.current = actionNotice.id;
    notify({
      type: actionNotice.type,
      message: actionNotice.message,
      category: "LMS Action",
    });
    clearActionNotice();
  }, [actionNotice, clearActionNotice, notify]);

  useEffect(() => {
    if (!storageError) {
      seenStorageErrRef.current = null;
      return;
    }
    if (storageError === seenStorageErrRef.current) return;
    seenStorageErrRef.current = storageError;
    notify({
      type: "error",
      title: "Sinkronisasi Penyimpanan",
      message: storageError,
      category: "Storage",
      durationMs: 7000,
    });
    clearStorageError();
  }, [storageError, clearStorageError, notify]);

  return null;
}

export function GlobalFeedbackHost() {
  const {
    toasts,
    notifications,
    unreadCount,
    isDrawerOpen,
    activeConfirm,
    dismissToast,
    resolveConfirm,
    setDrawerOpen,
    markNotificationRead,
    markAllNotificationsRead,
    clearNotifications,
  } = useFeedback();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (activeConfirm) {
          resolveConfirm(false);
        } else if (isDrawerOpen) {
          setDrawerOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeConfirm, isDrawerOpen, resolveConfirm, setDrawerOpen]);

  return (
    <>
      {/* 1. Centralized Minimalist Toast Stack */}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="lms-feedback-toasts fixed top-4 right-4 z-[140] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const meta = SEVERITY_META[toast.type];
            const Icon = meta.Icon;
            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, x: 24, scale: 0.98 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 24, scale: 0.98 }}
                transition={{ duration: 0.18 }}
                className="pointer-events-auto relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-lg"
                role="status"
              >
                <div className={`h-1 w-full ${meta.accent}`} />
                <div className="p-3.5 flex items-start gap-3">
                  <div className={`mt-0.5 p-1.5 rounded-xl border shrink-0 ${meta.badge}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {toast.title || meta.label}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                        {toast.createdAt}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed break-words">
                      {toast.message}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissToast(toast.id)}
                    aria-label="Tutup notifikasi"
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* 2. Accessible Minimalist Confirmation Dialog */}
      <AnimatePresence>
        {activeConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[150] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => resolveConfirm(false)}
          >
            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="lms-confirm-title"
              aria-describedby="lms-confirm-desc"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            >
              <div className="p-6">
                <div className="flex items-start gap-3.5">
                  <div
                    className={`p-2.5 rounded-xl border shrink-0 ${
                      activeConfirm.options.variant === "danger"
                        ? "bg-rose-50 text-rose-600 border-rose-200"
                        : activeConfirm.options.variant === "warning"
                        ? "bg-amber-50 text-amber-600 border-amber-200"
                        : "bg-blue-50 text-blue-600 border-blue-200"
                    }`}
                  >
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      Konfirmasi Tindakan
                    </p>
                    <h3
                      id="lms-confirm-title"
                      className="mt-0.5 text-base font-bold text-slate-900 leading-snug"
                    >
                      {activeConfirm.options.title}
                    </h3>
                  </div>
                </div>

                <p
                  id="lms-confirm-desc"
                  className="mt-4 text-sm text-slate-600 leading-relaxed"
                >
                  {activeConfirm.options.message}
                </p>

                {activeConfirm.options.detailLines &&
                  activeConfirm.options.detailLines.length > 0 && (
                    <ul className="mt-3 p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1 text-xs text-slate-700">
                      {activeConfirm.options.detailLines.map((line, idx) => (
                        <li key={idx}>• {line}</li>
                      ))}
                    </ul>
                  )}

                <div className="mt-6 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => resolveConfirm(false)}
                    className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    {activeConfirm.options.cancelLabel || "Batal"}
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => resolveConfirm(true)}
                    className={`px-4 py-2 text-xs font-semibold rounded-xl text-white shadow-xs transition-all active:scale-[0.98] ${
                      activeConfirm.options.variant === "danger"
                        ? "bg-rose-600 hover:bg-rose-700"
                        : activeConfirm.options.variant === "warning"
                        ? "bg-amber-600 hover:bg-amber-700"
                        : "bg-blue-600 hover:bg-blue-700"
                    }`}
                  >
                    {activeConfirm.options.confirmLabel || "Konfirmasi"}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3. Minimalist Slide-Over Notification Drawer */}
      <AnimatePresence>
        {isDrawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[145] bg-slate-900/35 backdrop-blur-xs flex justify-end"
            onClick={() => setDrawerOpen(false)}
          >
            <motion.aside
              aria-label="Pusat Notifikasi LMS"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md h-full bg-slate-50 border-l border-slate-200 flex flex-col shadow-2xl"
            >
              <div className="p-4 sm:p-5 bg-white border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200/70 text-blue-600 flex items-center justify-center">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Notifikasi &amp; Aktivitas
                    </h2>
                    <p className="text-xs text-slate-500">
                      {unreadCount} belum dibaca · {notifications.length} log sesi
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Tutup panel notifikasi"
                  className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={markAllNotificationsRead}
                  disabled={unreadCount === 0}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-40"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Tandai Semua Dibaca
                </button>
                <button
                  type="button"
                  onClick={clearNotifications}
                  disabled={notifications.length === 0}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600 hover:text-rose-700 disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Bersihkan Log
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {notifications.length === 0 ? (
                  <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-white text-center">
                    <Bell className="w-6 h-6 mx-auto text-slate-400 mb-2" />
                    <p className="text-xs font-semibold text-slate-900">
                      Belum ada aktivitas tercatat
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Semua status perubahan data dan log sistem akan tampil di sini.
                    </p>
                  </div>
                ) : (
                  notifications.map((item) => {
                    const meta = SEVERITY_META[item.type];
                    const Icon = meta.Icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => markNotificationRead(item.id)}
                        className={`w-full text-left rounded-xl border p-3.5 transition-all ${
                          item.read
                            ? "bg-white/75 border-slate-200/70 opacity-75"
                            : "bg-white border-slate-200 shadow-xs hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span className={`p-1.5 rounded-lg border ${meta.badge} shrink-0 mt-0.5`}>
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 truncate">
                                {item.title}
                              </span>
                              <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                                {item.createdAt}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-600 leading-snug">
                              {item.message}
                            </p>
                            <div className="mt-2 flex items-center gap-2">
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                {item.category}
                              </span>
                              {!item.read && (
                                <span className="text-[10px] font-semibold text-blue-600">
                                  • Baru
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
