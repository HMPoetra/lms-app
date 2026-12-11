"use client";

import React from "react";
import { X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";

export type FormModalSize = "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<FormModalSize, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
};

interface FormModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: FormModalSize;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  children: React.ReactNode;
  footer: React.ReactNode;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  zIndex?: number;
}

export const FormModal: React.FC<FormModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  size = "lg",
  onSubmit,
  children,
  footer,
  closeOnBackdrop = false,
  closeOnEscape = true,
  zIndex = 50,
}) => (
  <ModalPortal
    open={open}
    onClose={onClose}
    closeOnBackdrop={closeOnBackdrop}
    closeOnEscape={closeOnEscape}
    zIndex={zIndex}
  >
    <section
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={`relative w-full ${SIZE_CLASSES[size]} max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-xl overflow-hidden`}
    >
      <header className="shrink-0 px-6 py-4 border-b flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup form"
          className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      <form onSubmit={onSubmit} className="flex-1 min-h-0 flex flex-col">
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">{children}</div>
        <footer className="shrink-0 px-6 py-4 border-t bg-gray-50 flex justify-end gap-3">
          {footer}
        </footer>
      </form>
    </section>
  </ModalPortal>
);
