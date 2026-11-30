"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, History, Info, Link2, X } from "lucide-react";
import { AuditLogItem } from "@/lib/lms-types";
import { formatSafeAuditJson } from "@/lib/lms-repository";
import { RepositoryStatusBadge } from "./RepositoryDataTable";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";

export interface DetailFieldItem {
  label: string;
  value: React.ReactNode;
  fullWidth?: boolean;
}

export interface DetailRelationLink {
  label: string;
  count?: number;
  description?: string;
  href?: string;
  onClick?: () => void;
}

interface RepositoryDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  recordId: string;
  status?: string;
  generalFields: DetailFieldItem[];
  extraSection?: React.ReactNode;
  relations: DetailRelationLink[];
  auditLogs?: AuditLogItem[];
  footerActions?: React.ReactNode;
}

export const RepositoryDetailDrawer: React.FC<RepositoryDetailDrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  recordId,
  status,
  generalFields,
  extraSection,
  relations,
  auditLogs = [],
  footerActions,
}) => {
  const [activeTab, setActiveTab] = useState<"info" | "relations" | "audit">("info");

  useEffect(() => {
    if (!open) return;
    setActiveTab("info");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex justify-end"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Detail ${title}`}
        className="w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/60">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-900 text-white">
                ID: {recordId}
              </span>
              {status && <RepositoryStatusBadge status={status} />}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Detail"
            className="p-2 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-900 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Standard Detail Tabs */}
        <div className="px-5 py-2.5 border-b border-slate-100 flex items-center gap-1.5 bg-white text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("info")}
            className={`px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 transition ${
              activeTab === "info"
                ? "bg-blue-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Info className="w-3.5 h-3.5" />
            <span>Informasi Umum</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("relations")}
            className={`px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 transition ${
              activeTab === "relations"
                ? "bg-blue-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Relasi Data ({relations.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("audit")}
            className={`px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 transition ${
              activeTab === "audit"
                ? "bg-blue-600 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Riwayat Aktivitas ({auditLogs.length})</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {activeTab === "info" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {generalFields.map((field, idx) => (
                  <div
                    key={`${field.label}-${idx}`}
                    className={`p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1 ${
                      field.fullWidth ? "sm:col-span-2" : ""
                    }`}
                  >
                    <div className="text-[11px] font-medium text-slate-500">
                      {field.label}
                    </div>
                    <div className="text-slate-900 font-semibold break-words">
                      {field.value ?? "-"}
                    </div>
                  </div>
                ))}
              </div>
              {extraSection}
            </>
          )}

          {activeTab === "relations" && (
            <div className="space-y-2.5">
              {relations.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-slate-300 text-center text-slate-500">
                  Belum ada data berelasi langsung pada record ini.
                </div>
              ) : (
                relations.map((rel, idx) => {
                  const content = (
                    <div className="p-3.5 rounded-xl bg-slate-50/80 hover:bg-blue-50/60 border border-slate-200 hover:border-blue-300 flex items-center justify-between gap-3 transition">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">{rel.label}</div>
                        {rel.description && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {rel.description}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {rel.count !== undefined && (
                          <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-800 font-bold tabular-nums">
                            {rel.count}
                          </span>
                        )}
                        {(rel.href || rel.onClick) && (
                          <ArrowRight className="w-3.5 h-3.5 text-blue-600" />
                        )}
                      </div>
                    </div>
                  );

                  if (rel.href) {
                    return (
                      <Link
                        key={`${rel.label}-${idx}`}
                        href={rel.href}
                        onClick={() => {
                          dispatchNavigationStart(rel.href!);
                          onClose();
                        }}
                        className="block"
                      >
                        {content}
                      </Link>
                    );
                  }

                  if (rel.onClick) {
                    return (
                      <button
                        key={`${rel.label}-${idx}`}
                        type="button"
                        onClick={rel.onClick}
                        className="w-full text-left"
                      >
                        {content}
                      </button>
                    );
                  }

                  return <div key={`${rel.label}-${idx}`}>{content}</div>;
                })
              )}
            </div>
          )}

          {activeTab === "audit" && (
            <div className="space-y-3">
              {auditLogs.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-slate-300 text-center text-slate-500">
                  Belum ada riwayat perubahan terbaru yang tercatat untuk ID {recordId}.
                </div>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">
                        {log.actionType}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {log.createdAt}
                      </span>
                    </div>
                    <div className="text-slate-700">
                      Oleh: <strong className="text-slate-900">{log.userName}</strong> ({log.userRole})
                      {log.reason && (
                        <span className="text-slate-500"> • Alasan: {log.reason}</span>
                      )}
                    </div>
                    <details className="text-[11px]">
                      <summary className="cursor-pointer font-semibold text-blue-600 hover:underline">
                        Lihat Payload Perubahan
                      </summary>
                      <div className="grid grid-cols-1 gap-2 mt-2">
                        <pre className="p-2.5 rounded-lg bg-slate-900 text-slate-200 font-mono overflow-x-auto">
                          Before: {formatSafeAuditJson(log.oldValues)}
                        </pre>
                        <pre className="p-2.5 rounded-lg bg-slate-900 text-emerald-300 font-mono overflow-x-auto">
                          After: {formatSafeAuditJson(log.newValues)}
                        </pre>
                      </div>
                    </details>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {footerActions && (
          <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-end gap-2">
            {footerActions}
          </div>
        )}
      </div>
    </div>
  );
};
