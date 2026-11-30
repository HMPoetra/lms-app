"use client";

import React from "react";
import Link from "next/link";
import { ChevronRight, Database, Plus } from "lucide-react";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface RepositorySubTab {
  key: string;
  label: string;
  count?: number;
  href?: string;
  badgeVariant?: "default" | "warning";
}

interface RepositoryShellHeaderProps {
  breadcrumbs: BreadcrumbItem[];
  title: string;
  description: string;
  totalCount: number;
  countLabel?: string;
  icon?: React.ReactNode;
  primaryAction?: {
    label: string;
    onClick?: () => void;
    href?: string;
    icon?: React.ReactNode;
  };
  secondaryActions?: React.ReactNode;
  tabs?: RepositorySubTab[];
  activeTabKey?: string;
  onSelectTab?: (key: string) => void;
}

export const RepositoryShellHeader: React.FC<RepositoryShellHeaderProps> = ({
  breadcrumbs,
  title,
  description,
  totalCount,
  countLabel = "record",
  icon,
  primaryAction,
  secondaryActions,
  tabs,
  activeTabKey,
  onSelectTab,
}) => {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-6 space-y-4">
      {/* Breadcrumbs */}
      <nav aria-label="Breadcrumb Repository" className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500">
        <Link
          href="/repository"
          onClick={() => dispatchNavigationStart("/repository")}
          className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-600 transition"
        >
          <Database className="w-3 h-3" />
          <span>Repository Data</span>
        </Link>
        {breadcrumbs.map((bc, idx) => (
          <React.Fragment key={`${bc.label}-${idx}`}>
            <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
            {bc.href ? (
              <Link
                href={bc.href}
                onClick={() => dispatchNavigationStart(bc.href!)}
                className="hover:text-blue-600 transition"
              >
                {bc.label}
              </Link>
            ) : (
              <span className="text-slate-900 font-semibold">{bc.label}</span>
            )}
          </React.Fragment>
        ))}
      </nav>

      {/* Main Title & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            {icon && (
              <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
                {icon}
              </div>
            )}
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight">
              {title}
            </h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 tabular-nums">
              {totalCount.toLocaleString("id-ID")} {countLabel}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 leading-relaxed max-w-3xl">
            {description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {secondaryActions}
          {primaryAction &&
            (primaryAction.href ? (
              <Link
                href={primaryAction.href}
                onClick={() => dispatchNavigationStart(primaryAction.href!)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
              >
                {primaryAction.icon || <Plus className="w-3.5 h-3.5" />}
                <span>{primaryAction.label}</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
              >
                {primaryAction.icon || <Plus className="w-3.5 h-3.5" />}
                <span>{primaryAction.label}</span>
              </button>
            ))}
        </div>
      </div>

      {/* Category / Sub-Category Navigation Tabs */}
      {tabs && tabs.length > 0 && (
        <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
          {tabs.map((tab) => {
            const active = activeTabKey === tab.key;
            const tabClass = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition border ${
              active
                ? "bg-slate-900 border-slate-900 text-white shadow-2xs"
                : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900"
            }`;

            const inner = (
              <>
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-1.5 py-0 rounded-full text-[10px] font-bold tabular-nums ${
                      active
                        ? "bg-white/20 text-white"
                        : tab.badgeVariant === "warning" && tab.count > 0
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-200/80 text-slate-700"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </>
            );

            if (tab.href) {
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  onClick={() => dispatchNavigationStart(tab.href!)}
                  className={tabClass}
                >
                  {inner}
                </Link>
              );
            }

            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectTab?.(tab.key)}
                className={tabClass}
              >
                {inner}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
