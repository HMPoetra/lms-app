"use client";

import React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";

/* ---------------- BUTTON ---------------- */
export interface AppButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
}

export const AppButton: React.FC<AppButtonProps> = ({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  ...rest
}) => {
  const vCls =
    variant === "primary"
      ? "bg-blue-600 hover:bg-blue-700 text-white border border-blue-600"
      : variant === "secondary"
        ? "bg-slate-900 hover:bg-slate-800 text-white border border-slate-900"
        : variant === "danger"
          ? "bg-rose-600 hover:bg-rose-700 text-white border border-rose-600"
          : variant === "ghost"
            ? "bg-transparent hover:bg-slate-100 text-slate-700 border border-transparent"
            : "bg-white hover:bg-slate-50 text-slate-700 border border-slate-200";
  const sCls =
    size === "sm"
      ? "px-3 py-1.5 text-xs rounded-lg"
      : size === "lg"
        ? "px-5 py-2.5 text-sm rounded-xl"
        : "px-4 py-2 text-xs rounded-xl";
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:opacity-50 disabled:cursor-not-allowed ${vCls} ${sCls} ${className}`}
      {...rest}
    />
  );
};

/* ---------------- INPUT / SELECT / CHECKBOX / RADIO ---------------- */
export interface AppInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const AppInput: React.FC<AppInputProps> = ({
  label,
  error,
  className = "",
  ...rest
}) => (
  <div className="space-y-1">
    {label && <label className="block text-xs font-semibold text-slate-700">{label}</label>}
    <input
      className={`w-full px-3.5 py-2 text-xs sm:text-sm rounded-xl border ${
        error ? "border-rose-300" : "border-slate-200"
      } bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition ${className}`}
      {...rest}
    />
    {error && <p className="text-[11px] text-rose-600 font-medium">{error}</p>}
  </div>
);

export interface AppSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

export const AppSelect: React.FC<AppSelectProps> = ({
  label,
  error,
  className = "",
  children,
  ...rest
}) => (
  <div className="space-y-1">
    {label && <label className="block text-xs font-semibold text-slate-700">{label}</label>}
    <select
      className={`w-full px-3.5 py-2 text-xs sm:text-sm rounded-xl border ${
        error ? "border-rose-300" : "border-slate-200"
      } bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition ${className}`}
      {...rest}
    >
      {children}
    </select>
    {error && <p className="text-[11px] text-rose-600 font-medium">{error}</p>}
  </div>
);

export interface AppTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const AppTextarea: React.FC<AppTextareaProps> = ({
  label,
  error,
  className = "",
  ...rest
}) => (
  <div className="space-y-1">
    {label && <label className="block text-xs font-semibold text-slate-700">{label}</label>}
    <textarea
      className={`w-full px-3.5 py-2 text-xs sm:text-sm rounded-xl border ${
        error ? "border-rose-300" : "border-slate-200"
      } bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition ${className}`}
      {...rest}
    />
    {error && <p className="text-[11px] text-rose-600 font-medium">{error}</p>}
  </div>
);

export const AppCheckbox: React.FC<
  React.InputHTMLAttributes<HTMLInputElement> & { label: string }
> = ({ label, className = "", ...rest }) => (
  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
    <input
      type="checkbox"
      className={`w-4 h-4 rounded border-slate-300 text-blue-600 accent-blue-600 focus:ring-blue-500/30 ${className}`}
      {...rest}
    />
    <span>{label}</span>
  </label>
);

export const AppRadio: React.FC<
  React.InputHTMLAttributes<HTMLInputElement> & { label: string }
> = ({ label, className = "", ...rest }) => (
  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
    <input
      type="radio"
      className={`w-4 h-4 border-slate-300 text-blue-600 accent-blue-600 focus:ring-blue-500/30 ${className}`}
      {...rest}
    />
    <span>{label}</span>
  </label>
);

/* ---------------- CARD & BADGE ---------------- */
export const AppCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  padding?: "none" | "sm" | "md" | "lg";
}> = ({ children, className = "", padding = "md" }) => {
  const padCls =
    padding === "none" ? "" : padding === "sm" ? "p-4" : padding === "lg" ? "p-6" : "p-5";
  return (
    <div className={`bg-white rounded-2xl border border-slate-200 ${padCls} ${className}`}>
      {children}
    </div>
  );
};

export const AppBadge: React.FC<{
  children: React.ReactNode;
  tone?: "neutral" | "primary" | "success" | "warning" | "danger";
  className?: string;
}> = ({ children, tone = "neutral", className = "" }) => {
  const cls =
    tone === "primary"
      ? "bg-blue-50 text-blue-700 border-blue-200"
      : tone === "success"
        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
        : tone === "warning"
          ? "bg-amber-50 text-amber-800 border-amber-200"
          : tone === "danger"
            ? "bg-rose-50 text-rose-700 border-rose-200"
            : "bg-slate-100 text-slate-700 border-slate-200";
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${cls} ${className}`}
    >
      {children}
    </span>
  );
};

/* ---------------- TABS & BREADCRUMB ---------------- */
export function AppTabs<T extends string>({
  tabs,
  activeId,
  onChange,
}: {
  tabs: ReadonlyArray<{ id: T; label: string; count?: number }>;
  activeId: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap items-center gap-1 bg-slate-100 border border-slate-200 p-1 rounded-xl">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              active
                ? "bg-white text-slate-900 shadow-sm border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 tabular-nums">
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const AppBreadcrumb: React.FC<{
  items: ReadonlyArray<{ label: string; href?: string }>;
}> = ({ items }) => (
  <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
    {items.map((item, idx) => (
      <React.Fragment key={idx}>
        {idx > 0 && <span className="text-slate-300">/</span>}
        {item.href ? (
          <Link href={item.href} className="hover:text-slate-900 font-medium">
            {item.label}
          </Link>
        ) : (
          <span className="font-semibold text-slate-900">{item.label}</span>
        )}
      </React.Fragment>
    ))}
  </nav>
);

/* ---------------- TABLE & PAGINATION ---------------- */
export const AppTableContainer: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => (
  <div className={`bg-white rounded-2xl border border-slate-200 overflow-hidden ${className}`}>
    <div className="overflow-x-auto">{children}</div>
  </div>
);

export const AppPagination: React.FC<{
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
}> = ({ page, totalPages, onPageChange }) => {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
      <span>
        Halaman <strong>{page}</strong> dari <strong>{totalPages}</strong>
      </span>
      <div className="flex items-center gap-1.5">
        <AppButton
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Sebelumnya
        </AppButton>
        <AppButton
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Berikutnya
        </AppButton>
      </div>
    </div>
  );
};

/* ---------------- ALERT, EMPTY STATE, SKELETON ---------------- */
export const AppAlert: React.FC<{
  tone?: "info" | "success" | "warning" | "danger";
  title?: string;
  onClose?: () => void;
  children: React.ReactNode;
}> = ({ tone = "info", title, onClose, children }) => {
  const styles =
    tone === "success"
      ? { wrap: "bg-emerald-50 border-emerald-200 text-emerald-900", Icon: CheckCircle2 }
      : tone === "warning"
        ? { wrap: "bg-amber-50 border-amber-200 text-amber-900", Icon: TriangleAlert }
        : tone === "danger"
          ? { wrap: "bg-rose-50 border-rose-200 text-rose-900", Icon: AlertCircle }
          : { wrap: "bg-blue-50 border-blue-200 text-blue-900", Icon: Info };
  const Icon = styles.Icon;
  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      className={`rounded-xl border p-3.5 text-xs flex items-start justify-between gap-2.5 ${styles.wrap}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          {title && <p className="font-bold">{title}</p>}
          <div className="leading-relaxed">{children}</div>
        </div>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup peringatan"
          className="px-1.5 py-0.5 rounded-lg hover:bg-black/5 text-current shrink-0 font-bold"
        >
          ✕
        </button>
      )}
    </div>
  );
};

export const AppEmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-2.5">
    {icon && (
      <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
        {icon}
      </div>
    )}
    <h3 className="text-sm font-bold text-slate-900">{title}</h3>
    <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">{description}</p>
    {action && <div className="pt-2">{action}</div>}
  </div>
);

export const AppSkeleton: React.FC<{ className?: string }> = ({ className = "h-24 w-full" }) => (
  <div className={`rounded-2xl lms-skeleton ${className}`} />
);
