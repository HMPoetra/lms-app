"use client";

import React, { useEffect, useState } from "react";
import { ArrowDownUp, RotateCcw, Search } from "lucide-react";

export interface FilterOption {
  value: string;
  label: string;
}

export interface SortOption {
  value: string;
  label: string;
}

interface RepositoryToolbarProps {
  search: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  statusFilter?: string;
  onStatusFilterChange?: (val: string) => void;
  statusOptions?: FilterOption[];
  relationFilter?: string;
  onRelationFilterChange?: (val: string) => void;
  relationLabel?: string;
  relationOptions?: FilterOption[];
  dateFrom?: string;
  dateTo?: string;
  onDateFromChange?: (val: string) => void;
  onDateToChange?: (val: string) => void;
  sortBy?: string;
  onSortByChange?: (val: string) => void;
  sortOptions?: SortOption[];
  sortDir?: "asc" | "desc";
  onSortDirToggle?: () => void;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
  onResetFilters: () => void;
  hasActiveFilters?: boolean;
  extraControls?: React.ReactNode;
}

export const RepositoryToolbar: React.FC<RepositoryToolbarProps> = ({
  search,
  onSearchChange,
  searchPlaceholder = "Cari nama, ID, kode, atau relasi...",
  statusFilter,
  onStatusFilterChange,
  statusOptions,
  relationFilter,
  onRelationFilterChange,
  relationLabel = "Relasi",
  relationOptions,
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  sortBy,
  onSortByChange,
  sortOptions,
  sortDir = "desc",
  onSortDirToggle,
  pageSize,
  onPageSizeChange,
  onResetFilters,
  hasActiveFilters,
  extraControls,
}) => {
  // Local input mirrors controlled prop while debouncing parent callback by 250ms
  const [draftSearch, setDraftSearch] = useState(search);

  useEffect(() => {
    setDraftSearch(search);
  }, [search]);

  useEffect(() => {
    if (draftSearch === search) return;
    const handle = setTimeout(() => {
      onSearchChange(draftSearch);
    }, 250);
    return () => clearTimeout(handle);
  }, [draftSearch, search, onSearchChange]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-3.5 sm:p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Debounced Search */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={draftSearch}
            onChange={(e) => setDraftSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 outline-none focus:border-blue-500 transition"
          />
        </div>

        {/* Status Filter */}
        {statusOptions && onStatusFilterChange && (
          <select
            aria-label="Filter Status"
            value={statusFilter ?? "ALL"}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 outline-none focus:border-blue-500"
          >
            {statusOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Relation / Category Filter */}
        {relationOptions && onRelationFilterChange && (
          <select
            aria-label={`Filter ${relationLabel}`}
            value={relationFilter ?? "ALL"}
            onChange={(e) => onRelationFilterChange(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 max-w-[230px] outline-none focus:border-blue-500"
          >
            {relationOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Date Range Filters */}
        {onDateFromChange && onDateToChange && (
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
            <span className="text-[11px] font-medium text-slate-500">Tanggal:</span>
            <input
              type="date"
              aria-label="Dari Tanggal"
              value={dateFrom || ""}
              onChange={(e) => onDateFromChange(e.target.value)}
              className="bg-transparent text-[11px] font-medium text-slate-700 outline-none"
            />
            <span className="text-slate-400">–</span>
            <input
              type="date"
              aria-label="Sampai Tanggal"
              value={dateTo || ""}
              onChange={(e) => onDateToChange(e.target.value)}
              className="bg-transparent text-[11px] font-medium text-slate-700 outline-none"
            />
          </div>
        )}

        {/* Sorting */}
        {sortOptions && onSortByChange && (
          <div className="flex items-center gap-1">
            <select
              aria-label="Urutkan Kolom"
              value={sortBy || sortOptions[0]?.value}
              onChange={(e) => onSortByChange(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-medium text-slate-700 outline-none focus:border-blue-500"
            >
              {sortOptions.map((s) => (
                <option key={s.value} value={s.value}>
                  Urut: {s.label}
                </option>
              ))}
            </select>
            {onSortDirToggle && (
              <button
                type="button"
                onClick={onSortDirToggle}
                className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1 transition"
                title={sortDir === "asc" ? "Urutan Naik (Ascending)" : "Urutan Turun (Descending)"}
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                <span className="uppercase text-[10px]">{sortDir}</span>
              </button>
            )}
          </div>
        )}

        {/* Page Size */}
        <select
          aria-label="Jumlah Data Per Halaman"
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-medium text-slate-700 outline-none focus:border-blue-500 tabular-nums"
        >
          {[10, 25, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n} / hal
            </option>
          ))}
        </select>

        {extraControls}

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setDraftSearch("");
              onResetFilters();
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </div>
  );
};
