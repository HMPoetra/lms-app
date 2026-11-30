"use client";

import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  AreaChart,
  Area,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { Award, Layers, PieChart as PieChartIcon, TrendingUp } from "lucide-react";

interface DashboardChartsProps {
  selectedYear: string;
  placementStatusData: Array<{
    placement: string;
    Completed: number;
    "On Progress": number;
    Pending: number;
    Cancelled: number;
  }>;
  monthlyTrendData: Array<{
    bulan: string;
    "Jam Pelatihan": number;
    "Jumlah Peserta": number;
  }>;
  quizCategoryRadarData: Array<{
    category: string;
    RataRataSkor: number;
    TargetStandar: number;
  }>;
  methodComparisonData: Array<{
    name: string;
    value: number;
  }>;
}

const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: "#FFFFFF",
  border: "1px solid #E2E8F0",
  borderRadius: "12px",
  color: "#0F172A",
  boxShadow: "0 10px 25px -5px rgba(15, 23, 42, 0.08)",
  fontSize: "12px",
  padding: "10px 14px",
  fontWeight: 500,
};

const PIE_COLORS = ["#2563EB", "#F59E0B", "#059669"];

export default function DashboardCharts({
  selectedYear,
  placementStatusData,
  monthlyTrendData,
  quizCategoryRadarData,
  methodComparisonData,
}: DashboardChartsProps) {
  const offlineCount = methodComparisonData[0]?.value ?? 0;
  const onlineCount = methodComparisonData[1]?.value ?? 0;

  return (
    <div className="space-y-6">
      {/* ROW 1: STACKED REGIONAL BAR + MONTHLY TREND AREA */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm flex flex-col justify-between min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-6 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                Distribusi Status Peserta per Regional TC
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Completed, On Progress, Pending, dan Cancelled per lokasi penempatan
              </p>
            </div>
            <span className="text-xs font-medium px-3 py-1 rounded-full bg-slate-100 text-slate-700 self-start sm:self-auto">
              {placementStatusData.length} Kota TC
            </span>
          </div>

          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={placementStatusData}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                <XAxis
                  dataKey="placement"
                  tick={{ fontSize: 11, fill: "#64748B" }}
                  axisLine={{ stroke: "#CBD5E1" }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "#64748B" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: "12px" }} />
                <Bar dataKey="Completed" stackId="a" fill="#10B981" radius={[0, 0, 0, 0]} />
                <Bar dataKey="On Progress" stackId="a" fill="#2563EB" radius={[0, 0, 0, 0]} />
                <Bar dataKey="Pending" stackId="a" fill="#F59E0B" radius={[0, 0, 0, 0]} />
                <Bar dataKey="Cancelled" stackId="a" fill="#F43F5E" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm flex flex-col justify-between min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-6 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-600" />
                Tren Jam Belajar &amp; Partisipasi {selectedYear}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Akumulasi jam pembelajaran &amp; volume peserta batch
              </p>
            </div>
            <span className="text-xs font-medium px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200/60 self-start sm:self-auto">
              Tahun {selectedYear}
            </span>
          </div>

          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={monthlyTrendData}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="minimalBlue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0.01} />
                  </linearGradient>
                  <linearGradient id="minimalAmber" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                <XAxis
                  dataKey="bulan"
                  tick={{ fontSize: 11, fill: "#64748B" }}
                  axisLine={{ stroke: "#CBD5E1" }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748B" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: "12px" }} />
                <Area
                  type="monotone"
                  dataKey="Jam Pelatihan"
                  stroke="#2563EB"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#minimalBlue)"
                />
                <Area
                  type="monotone"
                  dataKey="Jumlah Peserta"
                  stroke="#F59E0B"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#minimalAmber)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* ROW 2: RADAR & DONUT */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm flex flex-col justify-between min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Award className="w-4 h-4 text-emerald-600" />
                Rata-rata Capaian per Kategori Evaluasi
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pilihan Ganda, Esai Kasus, Tugas Lapangan, TTS Teknis, dan Games SOP
              </p>
            </div>
            <div className="text-xs font-medium text-slate-700 bg-slate-100 px-3 py-1 rounded-full">
              KKM: &ge; 75
            </div>
          </div>

          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={quizCategoryRadarData}>
                <PolarGrid stroke="#E2E8F0" />
                <PolarAngleAxis
                  dataKey="category"
                  tick={{ fontSize: 11, fontWeight: 500, fill: "#334155" }}
                />
                <PolarRadiusAxis
                  angle={30}
                  domain={[0, 100]}
                  tick={{ fontSize: 10, fill: "#64748B" }}
                />
                <Radar
                  name="Skor Capaian Peserta"
                  dataKey="RataRataSkor"
                  stroke="#2563EB"
                  fill="#2563EB"
                  fillOpacity={0.25}
                />
                <Radar
                  name="Standar Minimum (75)"
                  dataKey="TargetStandar"
                  stroke="#10B981"
                  fill="#10B981"
                  fillOpacity={0.1}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: "8px" }} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-4 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm flex flex-col justify-between min-w-0">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <PieChartIcon className="w-4 h-4 text-blue-600" />
              Metode Pembelajaran
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Proporsi pelaksanaan lab tatap muka vs daring
            </p>
          </div>

          <div className="h-56 w-full my-auto">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={methodComparisonData}
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={82}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {methodComparisonData.map((_, idx) => (
                    <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-center">
              <div className="text-[11px] font-medium text-slate-600">Offline TC</div>
              <div className="text-2xl font-bold text-blue-600 mt-0.5 tabular-nums">
                {offlineCount}
              </div>
              <div className="text-[11px] text-slate-500">Praktik Lab</div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-100 text-center">
              <div className="text-[11px] font-medium text-slate-600">Online</div>
              <div className="text-2xl font-bold text-amber-600 mt-0.5 tabular-nums">
                {onlineCount}
              </div>
              <div className="text-[11px] text-slate-500">Virtual Meet</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
