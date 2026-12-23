"use client";

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

export type FeedbackSeverity = "success" | "error" | "warning" | "info" | "system";

export interface FeedbackNotifyInput {
  type: FeedbackSeverity;
  title?: string;
  message: string;
  durationMs?: number;
  category?: string;
  persistent?: boolean;
  dedupeKey?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastItem {
  id: string;
  type: FeedbackSeverity;
  title: string;
  message: string;
  createdAt: string;
  durationMs: number;
  actionLabel?: string;
  onAction?: () => void;
}

export interface NotificationRecord {
  id: string;
  type: FeedbackSeverity;
  title: string;
  message: string;
  category: string;
  createdAt: string;
  read: boolean;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "warning" | "danger";
  detailLines?: string[];
}

interface ActiveConfirmState {
  options: ConfirmOptions;
  resolve: (accepted: boolean) => void;
}

interface FeedbackContextValue {
  toasts: ToastItem[];
  notifications: NotificationRecord[];
  unreadCount: number;
  isDrawerOpen: boolean;
  activeConfirm: ActiveConfirmState | null;
  notify: (input: FeedbackNotifyInput) => string;
  dismissToast: (id: string) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  resolveConfirm: (accepted: boolean) => void;
  setDrawerOpen: (open: boolean) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;
}

const DEFAULT_TITLES: Record<FeedbackSeverity, string> = {
  success: "Operasi Berhasil",
  error: "Tindakan Gagal",
  warning: "Perhatian Sistem",
  info: "Informasi",
  system: "Log Sistem LMS",
};

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

function formatClockStamp(): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(11, 19);
  }
}

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [activeConfirm, setActiveConfirm] = useState<ActiveConfirmState | null>(null);

  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const counterRef = useRef(0);
  const recentDedupeRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (input: FeedbackNotifyInput) => {
      const dedupeSignature = input.dedupeKey || `${input.type}::${input.message.trim()}`;
      const nowMs = Date.now();
      const prevTs = recentDedupeRef.current.get(dedupeSignature);
      if (prevTs && nowMs - prevTs < 1500) {
        return "";
      }
      recentDedupeRef.current.set(dedupeSignature, nowMs);
      if (recentDedupeRef.current.size > 100) {
        for (const [k, ts] of recentDedupeRef.current) {
          if (nowMs - ts >= 3000) recentDedupeRef.current.delete(k);
        }
      }

      counterRef.current += 1;
      const id = `fb-${Date.now()}-${counterRef.current}`;
      const title = input.title?.trim() || DEFAULT_TITLES[input.type];
      const durationMs =
        input.durationMs ?? (input.type === "error" ? 6000 : input.type === "warning" ? 5000 : 4000);
      const createdAt = formatClockStamp();

      setToasts((prev) => [
        {
          id,
          type: input.type,
          title,
          message: input.message,
          createdAt,
          durationMs,
          actionLabel: input.actionLabel,
          onAction: input.onAction,
        },
        ...prev.slice(0, 3),
      ]);

      setNotifications((prev) => [
        {
          id,
          type: input.type,
          title,
          message: input.message,
          category: input.category || "LMS",
          createdAt,
          read: false,
        },
        ...prev.slice(0, 49),
      ]);

      if (!input.persistent && durationMs > 0) {
        const timer = setTimeout(() => {
          dismissToast(id);
        }, durationMs);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [dismissToast]
  );

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setActiveConfirm((previous) => {
        if (previous) {
          previous.resolve(false);
        }
        return { options, resolve };
      });
    });
  }, []);

  const resolveConfirm = useCallback((accepted: boolean) => {
    setActiveConfirm((current) => {
      if (current) {
        current.resolve(accepted);
      }
      return null;
    });
  }, []);

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, read: true } : item))
    );
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const unreadCount = useMemo(
    () => notifications.reduce((acc, item) => (item.read ? acc : acc + 1), 0),
    [notifications]
  );

  const value = useMemo<FeedbackContextValue>(
    () => ({
      toasts,
      notifications,
      unreadCount,
      isDrawerOpen,
      activeConfirm,
      notify,
      dismissToast,
      confirm,
      resolveConfirm,
      setDrawerOpen: setIsDrawerOpen,
      markNotificationRead,
      markAllNotificationsRead,
      clearNotifications,
    }),
    [
      toasts,
      notifications,
      unreadCount,
      isDrawerOpen,
      activeConfirm,
      notify,
      dismissToast,
      confirm,
      resolveConfirm,
      markNotificationRead,
      markAllNotificationsRead,
      clearNotifications,
    ]
  );

  return <FeedbackContext.Provider value={value}>{children}</FeedbackContext.Provider>;
}

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) {
    throw new Error("useFeedback must be used within FeedbackProvider");
  }
  return ctx;
}
