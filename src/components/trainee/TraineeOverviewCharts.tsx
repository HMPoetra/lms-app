"use client";

import React, { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, PieChart as PieChartIcon } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { translateIdToEn } from "@/lib/i18n-dictionary";

export interface TraineeScoreChartDatum {
  key: string;
  shortLabel: string;
  fullLabel: string;
  score: number;
  status: "passed" | "below" | "pending" | "unattempted";
  weight?: number;
}

export interface TraineeKindChartDatum {
  id: string;
  label: string;
  done: number;
  total: number;
  percent: number;
  color: string;
}

export interface TraineeModuleCompareDatum {
  code: string;
  title: string;
  progress: number;
  grade: number;
}

interface TraineeOverviewChartsProps {
  moduleCode: string;
  passingGrade: number;
  completedCount: number;
  pendingReviewCount: number;
  totalCount: number;
  progressPercent: number;
  scoreData: TraineeScoreChartDatum[];
  kindData: TraineeKindChartDatum[];
  moduleCompareData: TraineeModuleCompareDatum[];
}

type BarChartMode = "scores" | "progress" | "modules";

export function TraineeOverviewCharts({
  moduleCode,
  passingGrade,
  completedCount,
  pendingReviewCount,
  totalCount,
  progressPercent,
  scoreData,
  kindData,
  moduleCompareData,
}: TraineeOverviewChartsProps) {
  const { language, tr } = useLanguage();
  const trAuto = (text: string) => (language === "en" ? translateIdToEn(text) : text);

  const hasScores = scoreData.length > 0;
  const hasMultipleModules = moduleCompareData.length > 1;
  const [barMode, setBarMode] = useState<BarChartMode>(
    hasScores ? "scores" : "progress"
  );

  const effectiveMode: BarChartMode =
    barMode === "scores" && !hasScores
      ? "progress"
      : barMode === "modules" && !hasMultipleModules
        ? hasScores
          ? "scores"
          : "progress"
        : barMode;

  const donutData = useMemo(() => {
    const safeTotal = Math.max(0, totalCount);
    const safeCompleted = Math.min(safeTotal, Math.max(0, completedCount));
    const safePending = Math.min(
      Math.max(0, safeTotal - safeCompleted),
      Math.max(0, pendingReviewCount)
    );
    const safeRemaining = Math.max(0, safeTotal - safeCompleted - safePending);

    if (safeTotal === 0) {
      return [
        {
          name: tr("Belum ada pelajaran", "No lessons yet"),
          value: 1,
          color: "#E2E8F0",
          realValue: 0,
        },
      ];
    }

    const slices: { name: string; value: number; color: string; realValue: number }[] = [];
    if (safeCompleted > 0) {
      slices.push({
        name: tr("Selesai", "Completed"),
        value: safeCompleted,
        color: progressPercent >= 100 ? "#10B981" : "#2563EB",
        realValue: safeCompleted,
      });
    }
    if (safePending > 0) {
      slices.push({
        name: tr("Menunggu koreksi", "Awaiting review"),
        value: safePending,
        color: "#F59E0B",
        realValue: safePending,
      });
    }
    if (safeRemaining > 0) {
      slices.push({
        name: tr("Tersisa", "Remaining"),
        value: safeRemaining,
        color: "#E2E8F0",
        realValue: safeRemaining,
      });
    }
    return slices;
  }, [completedCount, pendingReviewCount, totalCount, progressPercent, language]);

  const remainingOnly = Math.max(0, totalCount - completedCount - Math.min(pendingReviewCount, Math.max(0, totalCount - completedCount)));
  const pendingSliceCount = Math.min(pendingReviewCount, Math.max(0, totalCount - completedCount));

  return (
    <section
      aria-label={tr("Grafik Ringkasan Belajar", "Learning Summary Charts")}
      className="grid grid-cols-1 lg:grid-cols-12 gap-4"
    >
      {/* Left: Progress Donut Chart */}
      <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <PieChartIcon className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-tight truncate">
                {tr("Grafik Progres Belajar", "Learning Progress Chart")}
              </h2>
              <p className="text-xs text-slate-500 truncate">{moduleCode}</p>
            </div>
          </div>
          <span
            className={`text-xs font-bold px-2.5 py-0.5 rounded-full border tabular-nums shrink-0 ${
              progressPercent >= 100
                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                : "bg-blue-50 border-blue-200 text-blue-700"
            }`}
          >
            {progressPercent}%
          </span>
        </div>

        <div className="relative h-[180px] sm:h-[195px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={donutData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={56}
                outerRadius={78}
                startAngle={90}
                endAngle={-270}
                paddingAngle={donutData.length > 1 ? 2 : 0}
                stroke="none"
                isAnimationActive={false}
              >
                {donutData.map((entry, idx) => (
                  <Cell key={`slice-${idx}`} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                formatter={(_value: unknown, name: string, item: { payload?: { realValue?: number } }) => [
                  `${item?.payload?.realValue ?? 0} ${tr("pelajaran", "lessons")}`,
                  name,
                ]}
                contentStyle={{
                  borderRadius: "12px",
                  border: "1px solid #E2E8F0",
                  fontSize: "12px",
                  boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
                }}
              />
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums leading-none">
              {progressPercent}%
            </span>
            <span className="text-xs font-medium text-slate-500 mt-1 tabular-nums">
              {completedCount}/{totalCount} {tr("selesai", "done")}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-slate-600 pt-1 border-t border-slate-100">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                progressPercent >= 100 ? "bg-emerald-500" : "bg-blue-600"
              }`}
            />
            {tr("Selesai:", "Done:")} <strong className="text-slate-900">{completedCount}</strong>
          </span>
          {pendingSliceCount > 0 && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
              {tr("Koreksi:", "Review:")} <strong className="text-slate-900">{pendingSliceCount}</strong>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-200 border border-slate-300 shrink-0" />
            {tr("Tersisa:", "Remaining:")} <strong className="text-slate-900">{remainingOnly}</strong>
          </span>
        </div>
      </div>

      {/* Right: Interactive Bar Chart (Scores / Progress / Compare Modules) */}
      <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 flex flex-col justify-between gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-tight truncate">
                {effectiveMode === "scores"
                  ? tr("Grafik Nilai Evaluasi", "Evaluation Score Chart")
                  : effectiveMode === "modules"
                    ? tr("Perbandingan Antar Modul", "Module Comparison")
                    : tr("Progres per Jenis Pelajaran", "Progress by Lesson Type")}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {effectiveMode === "scores"
                  ? tr(
                      `Garis putus-putus: minimal lulus (${passingGrade})`,
                      `Dashed line: minimum passing score (${passingGrade})`
                    )
                  : effectiveMode === "modules"
                    ? tr(
                        "Persentase selesai & nilai akhir tiap modul",
                        "Completion percentage & final score per module"
                      )
                    : tr(
                        "Persentase penyelesaian berdasarkan kategori",
                        "Completion percentage by category"
                      )}
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label={tr("Pilih tampilan grafik", "Select chart view")}
            className="inline-flex items-center rounded-xl bg-slate-100 border border-slate-200/80 p-0.5 text-xs font-semibold shrink-0"
          >
            {hasScores && (
              <button
                type="button"
                onClick={() => setBarMode("scores")}
                className={`px-2.5 py-1.5 rounded-lg transition whitespace-nowrap ${
                  effectiveMode === "scores"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tr("Nilai", "Scores")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setBarMode("progress")}
              className={`px-2.5 py-1.5 rounded-lg transition whitespace-nowrap ${
                effectiveMode === "progress"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tr("Progres", "Progress")}
            </button>
            {hasMultipleModules && (
              <button
                type="button"
                onClick={() => setBarMode("modules")}
                className={`px-2.5 py-1.5 rounded-lg transition whitespace-nowrap ${
                  effectiveMode === "modules"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tr("Modul", "Modules")}
              </button>
            )}
          </div>
        </div>

        <div className="h-[180px] sm:h-[195px] w-full">
          {effectiveMode === "scores" ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={scoreData}
                margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  tickFormatter={(val) => trAuto(String(val))}
                  tick={{ fill: "#475569", fontSize: 12 }}
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tick={{ fill: "#64748B", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReferenceLine
                  y={passingGrade}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  strokeWidth={2}
                />
                <Tooltip
                  cursor={{ fill: "#F1F5F9" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as TraineeScoreChartDatum;
                    const statusLabel =
                      row.status === "passed"
                        ? tr("Lulus", "Passed")
                        : row.status === "pending"
                          ? tr("Menunggu koreksi", "Awaiting review")
                          : row.status === "below"
                            ? tr(`Di bawah target (${passingGrade})`, `Below target (${passingGrade})`)
                            : tr("Belum dikerjakan", "Not attempted");
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-md space-y-0.5">
                        <div className="font-bold text-slate-900">{trAuto(row.fullLabel)}</div>
                        <div className="text-slate-700 tabular-nums">
                          {tr("Nilai:", "Score:")}{" "}
                          <strong>
                            {row.status === "unattempted"
                              ? "-"
                              : row.status === "pending"
                                ? tr("Menunggu", "Pending")
                                : `${row.score} / 100`}
                          </strong>
                        </div>
                        <div className="text-slate-500">{statusLabel}</div>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="score"
                  radius={[8, 8, 0, 0]}
                  maxBarSize={44}
                  isAnimationActive={false}
                >
                  {scoreData.map((entry) => (
                    <Cell
                      key={entry.key}
                      fill={
                        entry.status === "passed"
                          ? "#10B981"
                          : entry.status === "pending"
                            ? "#F59E0B"
                            : entry.status === "below"
                              ? "#2563EB"
                              : "#CBD5E1"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : effectiveMode === "modules" ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={moduleCompareData}
                margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="code"
                  tick={{ fill: "#475569", fontSize: 11 }}
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tick={{ fill: "#64748B", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "#F1F5F9" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as TraineeModuleCompareDatum;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-md space-y-0.5 max-w-[220px]">
                        <div className="font-bold text-slate-900 leading-snug">{row.title}</div>
                        <div className="text-blue-700 tabular-nums">
                          {tr("Progres:", "Progress:")} <strong>{row.progress}%</strong>
                        </div>
                        <div className="text-emerald-700 tabular-nums">
                          {tr("Nilai akhir:", "Final score:")} <strong>{row.grade.toFixed(1)}</strong>
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="progress"
                  name={tr("Progres (%)", "Progress (%)")}
                  fill="#2563EB"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="grade"
                  name={tr("Nilai Akhir", "Final Score")}
                  fill="#10B981"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={kindData}
                margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tickFormatter={(val) => trAuto(String(val))}
                  tick={{ fill: "#475569", fontSize: 12 }}
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tick={{ fill: "#64748B", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  unit="%"
                />
                <Tooltip
                  cursor={{ fill: "#F1F5F9" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as TraineeKindChartDatum;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-md space-y-0.5">
                        <div className="font-bold text-slate-900">{trAuto(row.label)}</div>
                        <div className="text-slate-700 tabular-nums">
                          {tr("Selesai:", "Completed:")}{" "}
                          <strong>
                            {row.done}/{row.total} ({row.percent}%)
                          </strong>
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="percent"
                  radius={[8, 8, 0, 0]}
                  maxBarSize={48}
                  isAnimationActive={false}
                >
                  {kindData.map((entry) => (
                    <Cell key={entry.id} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Plain readable legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-1 border-t border-slate-100">
          {effectiveMode === "scores" ? (
            <>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                {tr(`Lulus (≥ ${passingGrade})`, `Passed (≥ ${passingGrade})`)}
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                {tr("Perlu ditingkatkan", "Needs improvement")}
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3 border-t-2 border-dashed border-amber-500" />
                {tr("Target lulus", "Passing target")}
              </span>
            </>
          ) : effectiveMode === "modules" ? (
            <>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                {tr("Progres (%)", "Progress (%)")}
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                {tr("Nilai akhir", "Final score")}
              </span>
            </>
          ) : (
            <span className="text-slate-500">
              {tr(
                "Menampilkan persentase pelajaran selesai per kategori pada modul aktif.",
                "Showing percentage of lessons completed per category in the active module."
              )}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
