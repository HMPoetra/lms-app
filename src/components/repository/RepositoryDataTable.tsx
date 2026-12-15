"use client";

import React from "react";
import { ChevronLeft, ChevronRight, Database, RotateCcw } from "lucide-react";

export function RepositoryStatusBadge({ status }: { status?: string | null }) {
  const safeStatus = String(status || "-");
  const norm = safeStatus.toLowerCase();
  let cls = "bg-slate-100 text-slate-700 border-slate-200";
  if (
    norm === "aktif" ||
    norm === "approved" ||
    norm === "completed" ||
    norm === "published" ||
    norm === "valid" ||
    norm === "active" ||
    norm === "hadir" ||
    norm === "terkoreksi manual" ||
    norm === "skors otomatis" ||
    norm === "skor otomatis"
  ) {
    cls = "bg-emerald-50 text-emerald-700 border-emerald-200";
  } else if (
    norm === "pending verification" ||
    norm === "pending" ||
    norm === "menunggu koreksi" ||
    norm === "draft"
  ) {
    cls = "bg-amber-50 text-amber-800 border-amber-200";
  } else if (norm === "done") {
    cls = "bg-cyan-50 text-cyan-800 border-cyan-200";
  } else if (norm === "on progress" || norm === "digunakan" || norm === "siap pakai") {
    cls = "bg-blue-50 text-blue-700 border-blue-200";
  } else if (norm === "rejected" || norm === "revoked" || norm === "suspended" || norm === "tidak hadir") {
    cls = "bg-rose-50 text-rose-700 border-rose-200";
  } else if (norm === "diarsipkan" || norm === "archived" || norm === "cancelled" || norm === "nonaktif") {
    cls = "bg-slate-200/80 text-slate-600 border-slate-300";
  }
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${cls}`}
    >
      {safeStatus}
    </span>
  );
}

export interface RepositoryColumn<T> {
  key: string;
  header: string;
  align?: "left" | "center" | "right";
  widthClass?: string;
  render: (row: T) => React.ReactNode;
}

interface RepositoryDataTableProps<T> {
  rows: T[];
  columns: RepositoryColumn<T>[];
  keyExtractor: (row: T) => string | number;
  totalItems: number;
  currentPage: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  onRowClick?: (row: T) => void;
  renderRowActions?: (row: T) => React.ReactNode;
  isLoading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  onResetFilters?: () => void;
  selectedKeys?: Array<string | number>;
  isRowSelectable?: (row: T) => boolean;
  onToggleRowSelect?: (key: string | number) => void;
  onToggleSelectAllVisible?: (
    visibleKeys: Array<string | number>,
    allSelected: boolean
  ) => void;
}

export function RepositoryDataTable<T>({
  rows,
  columns,
  keyExtractor,
  totalItems,
  currentPage,
  totalPages,
  startIndex,
  endIndex,
  onPageChange,
  onRowClick,
  renderRowActions,
  isLoading = false,
  emptyTitle = "Tidak ada data ditemukan",
  emptyDescription = "Sesuaikan kata kunci pencarian atau filter status untuk melihat record lain.",
  onResetFilters,
  selectedKeys,
  isRowSelectable,
  onToggleRowSelect,
  onToggleSelectAllVisible,
}: RepositoryDataTableProps<T>) {
  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-3">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-11 rounded-xl bg-slate-100 animate-pulse" />
        ))}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
        <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
          <Database className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-md mx-auto">
          <h3 className="text-sm font-bold text-slate-900">{emptyTitle}</h3>
          <p className="text-xs text-slate-500">{emptyDescription}</p>
        </div>
        {onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Semua Filter</span>
          </button>
        )}
      </div>
    );
  }

  const hasSelection = Boolean(onToggleRowSelect);
  const selectedSet = new Set((selectedKeys || []).map((k) => String(k)));
  const selectableVisibleKeys = hasSelection
    ? rows
        .filter((row) => (isRowSelectable ? isRowSelectable(row) : true))
        .map((row) => keyExtractor(row))
    : [];
  const allVisibleSelected =
    hasSelection &&
    selectableVisibleKeys.length > 0 &&
    selectableVisibleKeys.every((k) => selectedSet.has(String(k)));

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50/90 border-b border-slate-200 text-slate-600 font-semibold">
            <tr>
              {hasSelection && (
                <th className="w-10 px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua baris yang dapat dipilih"
                    disabled={selectableVisibleKeys.length === 0 || !onToggleSelectAllVisible}
                    checked={allVisibleSelected}
                    onChange={() =>
                      onToggleSelectAllVisible?.(selectableVisibleKeys, allVisibleSelected)
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-40"
                  />
                </th>
              )}
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 whitespace-nowrap ${
                    col.align === "right"
                      ? "text-right"
                      : col.align === "center"
                        ? "text-center"
                        : "text-left"
                  } ${col.widthClass || ""}`}
                >
                  {col.header}
                </th>
              ))}
              {renderRowActions && (
                <th className="px-4 py-3 text-right whitespace-nowrap">Aksi</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => {
              const rowKey = keyExtractor(row);
              const rowSelectable = hasSelection && (isRowSelectable ? isRowSelectable(row) : true);
              const isRowSelected = hasSelection && selectedSet.has(String(rowKey));
              return (
              <tr
                key={rowKey}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`transition-colors ${
                  isRowSelected
                    ? "bg-blue-50/70"
                    : onRowClick
                      ? "cursor-pointer hover:bg-blue-50/40"
                      : "hover:bg-slate-50/70"
                }`}
              >
                {hasSelection && (
                  <td
                    className="w-10 px-3 py-3 text-center align-middle"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Pilih baris ${String(rowKey)}`}
                      disabled={!rowSelectable}
                      checked={isRowSelected}
                      onChange={() => onToggleRowSelect?.(rowKey)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-35 disabled:cursor-not-allowed"
                    />
                  </td>
                )}
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-4 py-3 align-middle ${
                      col.align === "right"
                        ? "text-right"
                        : col.align === "center"
                          ? "text-center"
                          : "text-left"
                    }`}
                  >
                    {col.render(row)}
                  </td>
                ))}
                {renderRowActions && (
                  <td
                    className="px-4 py-3 text-right align-middle whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {renderRowActions(row)}
                    </div>
                  </td>
                )}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="text-slate-600 tabular-nums">
          Menampilkan <strong>{startIndex + 1}</strong>–<strong>{endIndex}</strong> dari{" "}
          <strong>{totalItems.toLocaleString("id-ID")}</strong> data
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1 transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev</span>
          </button>
          <span className="px-2.5 py-1 text-slate-700 font-semibold tabular-nums">
            Hal {currentPage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1 transition"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
