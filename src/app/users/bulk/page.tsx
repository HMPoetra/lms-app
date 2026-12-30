"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  ShieldAlert,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { UserRole, useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  buildAutoEmailFromName,
  normalizeUsername,
  parseUserStatusInput,
  sanitizeCsvCell,
  sanitizePlainText,
} from "@/lib/lms-validation";
import {
  buildSimpleUsersTemplateXlsx,
  buildXlsxWorkbookFromRows,
  parseSpreadsheetFile,
  SIMPLE_BULK_USERS_TEMPLATE_CSV,
} from "@/lib/spreadsheet-io";
import { ActionLoading, dispatchNavigationStart } from "@/components/loading";
import { UserPageBreadcrumb } from "@/components/users/UserStatusBadges";

interface ManualRow {
  key: string;
  fullName: string;
  status: "Aktif" | "Nonaktif";
}

interface ParsedPreviewRow {
  rowNumber: number;
  fullName: string;
  statusRaw: string;
  isActive: boolean;
  validationState: "valid" | "duplicate" | "error";
  reason?: string;
}

interface GeneratedCredentialRow {
  userId: string;
  fullName: string;
  username: string;
  email: string;
  temporaryPassword: string;
  role: UserRole;
  isActive: boolean;
}

const MAX_ROWS_PER_BATCH = 200;

export default function BulkUsersImportPage() {
  const { can, users, importUsersBatch } = useLMS();
  const { notify } = useFeedback();

  const canManageUsers = can("manage_users");
  const [activeMode, setActiveMode] = useState<"manual" | "file">("manual");

  // Mode A: Manual dynamic multi-row input (ONLY Nama Lengkap & Status Peserta)
  const [manualRows, setManualRows] = useState<ManualRow[]>([
    { key: "row-1", fullName: "", status: "Aktif" },
    { key: "row-2", fullName: "", status: "Aktif" },
    { key: "row-3", fullName: "", status: "Aktif" },
  ]);

  // Mode B: File Import (.csv / .xlsx)
  const [uploadedFileName, setUploadedFileName] = useState<string>("");
  const [parsedRows, setParsedRows] = useState<ParsedPreviewRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Post-import credential summary
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    skippedCount: number;
    credentials: GeneratedCredentialRow[];
  } | null>(null);

  const existingIdentityKeys = useMemo(() => {
    const emailSet = new Set(users.map((u) => u.email.toLowerCase()));
    const usernameSet = new Set(
      users.map((u) => (u.username || "").toLowerCase()).filter(Boolean)
    );
    return { emailSet, usernameSet };
  }, [users]);

  // Live validation for manual rows
  const manualAnalysis = useMemo(() => {
    const seenBatchUsernames = new Set<string>();
    const results = manualRows.map((row, idx) => {
      const cleanName = sanitizePlainText(row.fullName, 160);
      if (!cleanName) {
        return { ...row, idx: idx + 1, state: "empty" as const, reason: "Baris kosong" };
      }
      if (cleanName.length < 2) {
        return {
          ...row,
          idx: idx + 1,
          state: "error" as const,
          reason: "Nama lengkap minimal 2 karakter",
        };
      }
      const normalizedKey = `${cleanName.toLowerCase()}::${row.status}`;
      if (seenBatchUsernames.has(normalizedKey)) {
        return {
          ...row,
          idx: idx + 1,
          state: "duplicate" as const,
          reason: "Duplikat baris yang sama dalam input manual",
        };
      }
      seenBatchUsernames.add(normalizedKey);
      return { ...row, idx: idx + 1, state: "valid" as const };
    });

    return {
      rows: results,
      validCount: results.filter((r) => r.state === "valid").length,
      invalidCount: results.filter((r) => r.state === "error").length,
      duplicateCount: results.filter((r) => r.state === "duplicate").length,
    };
  }, [manualRows]);

  const fileAnalysis = useMemo(() => {
    const valid = parsedRows.filter((r) => r.validationState === "valid");
    const invalid = parsedRows.filter((r) => r.validationState === "error");
    const duplicate = parsedRows.filter((r) => r.validationState === "duplicate");
    return { valid, invalid, duplicate };
  }, [parsedRows]);

  const addManualRow = () => {
    setManualRows((prev) => [
      ...prev,
      {
        key: `row-${Date.now()}-${prev.length + 1}`,
        fullName: "",
        status: "Aktif",
      },
    ]);
  };

  const removeManualRow = (key: string) => {
    setManualRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  };

  const handleDownloadCsvTemplate = () => {
    const blob = new Blob([`\uFEFF${SIMPLE_BULK_USERS_TEMPLATE_CSV}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-import-user-lms.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadXlsxTemplate = () => {
    const bytes = buildSimpleUsersTemplateXlsx();
    const blob = new Blob([new Uint8Array(bytes)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-import-user-lms.xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSpreadsheetUpload = async (file: File) => {
    setParseError(null);
    setImportResult(null);
    setUploadedFileName(file.name);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".xlsx") && !lower.endsWith(".tsv")) {
      setParseError("Format file tidak didukung. Gunakan file .CSV atau .XLSX.");
      setParsedRows([]);
      return;
    }

    try {
      const { rows } = await parseSpreadsheetFile(file);
      if (rows.length === 0) {
        setParseError("File kosong atau tidak memiliki baris data.");
        setParsedRows([]);
        return;
      }

      // Detect header columns strictly supporting 2-column schema (name, status)
      let startIdx = 0;
      let nameColIdx = 0;
      let statusColIdx = 1;
      const firstRowNorm = rows[0].map((c) => c.trim().toLowerCase());
      const foundNameCol = firstRowNorm.findIndex((h) =>
        ["name", "nama", "nama lengkap", "full_name", "fullname"].includes(h)
      );
      const foundStatusCol = firstRowNorm.findIndex((h) =>
        ["status", "status peserta", "status pengguna", "is_active"].includes(h)
      );
      if (foundNameCol >= 0 || foundStatusCol >= 0) {
        startIdx = 1;
        if (foundNameCol >= 0) nameColIdx = foundNameCol;
        if (foundStatusCol >= 0) statusColIdx = foundStatusCol;
      }

      const dataRows = rows.slice(startIdx);
      if (dataRows.length === 0) {
        setParseError("File hanya berisi baris header tanpa data pengguna.");
        setParsedRows([]);
        return;
      }

      const preview: ParsedPreviewRow[] = [];
      const tempEmails = new Set(existingIdentityKeys.emailSet);
      const tempUsernames = new Set(existingIdentityKeys.usernameSet);
      const batchSignatures = new Set<string>();

      for (let i = 0; i < dataRows.length; i++) {
        const raw = dataRows[i];
        const rowNum = startIdx + i + 1;
        const rawNameCell = raw[nameColIdx] ?? "";
        const rawStatusCell = raw[statusColIdx] ?? "";
        const cleanName = sanitizePlainText(rawNameCell, 160);
        const cleanStatusRaw = String(rawStatusCell ?? "").trim();

        // Detect completely empty row cleanly
        if (!cleanName && !cleanStatusRaw) {
          preview.push({
            rowNumber: rowNum,
            fullName: "",
            statusRaw: "",
            isActive: false,
            validationState: "error",
            reason: "Baris kosong — wajib diisi Nama Lengkap & Status",
          });
          continue;
        }

        if (cleanName.length < 2) {
          preview.push({
            rowNumber: rowNum,
            fullName: cleanName,
            statusRaw: cleanStatusRaw,
            isActive: false,
            validationState: "error",
            reason: "Nama Lengkap minimal 2 karakter",
          });
          continue;
        }

        const statusRes = parseUserStatusInput(cleanStatusRaw);
        if (!statusRes.ok || statusRes.data === undefined) {
          preview.push({
            rowNumber: rowNum,
            fullName: cleanName,
            statusRaw: cleanStatusRaw || "(Kosong)",
            isActive: false,
            validationState: "error",
            reason: statusRes.error || "Status wajib 'Aktif' atau 'Nonaktif'",
          });
          continue;
        }

        // Duplicate check using available unique identifier candidates within uploaded file
        const candidateUn = normalizeUsername(cleanName);
        const rowSig = `${cleanName.toLowerCase()}::${statusRes.data}`;
        if (batchSignatures.has(rowSig)) {
          preview.push({
            rowNumber: rowNum,
            fullName: cleanName,
            statusRaw: statusRes.data ? "Aktif" : "Nonaktif",
            isActive: statusRes.data,
            validationState: "duplicate",
            reason: "Baris duplikat terdeteksi dalam file yang sama",
          });
          continue;
        }

        batchSignatures.add(rowSig);
        const nextEmail = buildAutoEmailFromName(cleanName, tempEmails);
        if (nextEmail) tempEmails.add(nextEmail);
        if (candidateUn && !tempUsernames.has(candidateUn)) {
          tempUsernames.add(candidateUn);
        }

        preview.push({
          rowNumber: rowNum,
          fullName: cleanName,
          statusRaw: statusRes.data ? "Aktif" : "Nonaktif",
          isActive: statusRes.data,
          validationState: "valid",
        });
      }

      setParsedRows(preview);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : "Gagal membaca berkas CSV/XLSX."
      );
      setParsedRows([]);
    }
  };

  const executeBatchSave = async (
    validPayloadRows: Array<{ fullName: string; isActive: boolean; status: string }>
  ) => {
    if (validPayloadRows.length === 0) {
      notify({
        type: "warning",
        title: "Tidak Ada Data Valid",
        message: "Pastikan minimal ada 1 baris valid sebelum menyimpan.",
        category: "Import Pengguna",
      });
      return;
    }

    setSubmitting(true);
    setImportResult(null);
    let totalImported = 0;
    let totalSkipped = 0;
    const allCreds: GeneratedCredentialRow[] = [];

    try {
      for (let i = 0; i < validPayloadRows.length; i += MAX_ROWS_PER_BATCH) {
        const chunk = validPayloadRows.slice(i, i + MAX_ROWS_PER_BATCH);
        const res = await importUsersBatch(chunk);
        if (!res.ok) {
          notify({
            type: "error",
            title: "Import Batch Gagal",
            message: res.error || "Terjadi kegagalan validasi di backend.",
            category: "Import Pengguna",
          });
          return;
        }
        totalImported += res.data?.importedCount || 0;
        totalSkipped += res.data?.skippedCount || 0;
        if (Array.isArray(res.data?.generatedCredentials)) {
          allCreds.push(...res.data.generatedCredentials);
        }
      }

      setImportResult({
        importedCount: totalImported,
        skippedCount: totalSkipped,
        credentials: allCreds,
      });

      notify({
        type: "success",
        title: "Import Pengguna Berhasil",
        message: `${totalImported} akun berhasil dibuat${totalSkipped > 0 ? `, ${totalSkipped} dilewati` : ""}.`,
        category: "Import Pengguna",
      });

      if (activeMode === "manual") {
        setManualRows([{ key: `row-${Date.now()}`, fullName: "", status: "Aktif" }]);
      } else {
        setParsedRows([]);
        setUploadedFileName("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveManualBulk = async () => {
    if (manualAnalysis.invalidCount > 0) {
      notify({
        type: "error",
        title: "Perbaiki Baris Invalid",
        message: `Masih terdapat ${manualAnalysis.invalidCount} baris tidak valid. Perbaiki atau hapus sebelum menyimpan.`,
        category: "Import Pengguna",
      });
      return;
    }
    const valid = manualAnalysis.rows
      .filter((r) => r.state === "valid")
      .map((r) => ({
        fullName: r.fullName.trim(),
        status: r.status,
        isActive: r.status === "Aktif",
      }));
    await executeBatchSave(valid);
  };

  const handleSaveFileBulk = async () => {
    if (fileAnalysis.invalid.length > 0) {
      notify({
        type: "error",
        title: "Terdapat Baris Tidak Valid",
        message:
          "Import diblokir sementara terdapat baris invalid/kosong di file. Perbaiki file atau unggah ulang file bersih.",
        category: "Import Pengguna",
      });
      return;
    }
    const valid = fileAnalysis.valid.map((r) => ({
      fullName: r.fullName,
      status: r.statusRaw,
      isActive: r.isActive,
    }));
    await executeBatchSave(valid);
  };

  const downloadGeneratedCredentialsXlsx = () => {
    if (!importResult || importResult.credentials.length === 0) return;
    const headers = [
      "Nama Lengkap",
      "Username",
      "Email",
      "Kata Sandi Sementara",
      "Role",
      "Status Akun",
    ];
    const rows = importResult.credentials.map((c) => [
      c.fullName,
      c.username,
      c.email,
      c.temporaryPassword,
      c.role,
      c.isActive ? "Aktif" : "Nonaktif",
    ]);
    const bytes = buildXlsxWorkbookFromRows("Kredensial Awal", headers, rows);
    const blob = new Blob([new Uint8Array(bytes)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kredensial-awal-user-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadGeneratedCredentialsCsv = () => {
    if (!importResult || importResult.credentials.length === 0) return;
    const headers = ["Nama Lengkap", "Username", "Email", "Kata Sandi Sementara", "Role", "Status Akun"];
    const lines = [
      headers.map(sanitizeCsvCell).join(","),
      ...importResult.credentials.map((c) =>
        [
          c.fullName,
          c.username,
          c.email,
          c.temporaryPassword,
          c.role,
          c.isActive ? "Aktif" : "Nonaktif",
        ]
          .map(sanitizeCsvCell)
          .join(",")
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kredensial-awal-user-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!canManageUsers) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Akses Ditolak</h1>
        <p className="text-xs text-slate-600">
          Hanya Admin Operasional atau Kepala Admin yang diizinkan melakukan input massal pengguna.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-3">
        <UserPageBreadcrumb
          items={[
            { label: "Beranda", href: "/dashboard" },
            { label: "Manajemen Pengguna", href: "/users" },
            { label: "Input & Import Massal" },
          ]}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Bulk Mode — Tambah &amp; Import Banyak Pengguna
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Hanya memerlukan <strong>Nama Lengkap</strong> dan <strong>Status Peserta (Aktif / Nonaktif)</strong>. Seluruh kelengkapan profil kepegawaian (Gender, NIK, Jabatan, Level, Penempatan, Perusahaan) dilengkapi saat login pertama.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/users/create"
              onClick={() => dispatchNavigationStart("/users/create")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-700 shrink-0"
            >
              <span>Mode Manual (1 Pengguna)</span>
            </Link>
            <Link
              href="/users"
              onClick={() => dispatchNavigationStart("/users")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Daftar Pengguna</span>
            </Link>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="pt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveMode("manual")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition ${
              activeMode === "manual"
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            A. Input Manual Massal
          </button>
          <button
            type="button"
            onClick={() => setActiveMode("file")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition ${
              activeMode === "file"
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            B. Bulk File Import (CSV / XLSX)
          </button>
        </div>
      </div>

      {/* Post-import Result Summary */}
      {importResult && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-emerald-950">
                  Ringkasan Import: {importResult.importedCount} Akun Berhasil Dibuat
                </h2>
                <p className="text-xs text-emerald-800">
                  {importResult.skippedCount > 0
                    ? `${importResult.skippedCount} baris dilewati karena duplikat.`
                    : "Seluruh akun siap login pertama kali untuk melengkapi profil."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={downloadGeneratedCredentialsCsv}
                className="px-3 py-1.5 rounded-xl bg-white border border-emerald-300 hover:bg-emerald-100 text-xs font-semibold text-emerald-900 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Kredensial (CSV)</span>
              </button>
              <button
                type="button"
                onClick={downloadGeneratedCredentialsXlsx}
                className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Unduh Kredensial (XLSX)</span>
              </button>
            </div>
          </div>

          <div className="max-h-56 overflow-auto bg-white rounded-xl border border-emerald-200">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-emerald-50/70 border-b border-emerald-200 text-emerald-900 font-semibold">
                  <th className="py-2 px-3">Nama Lengkap</th>
                  <th className="py-2 px-3">Username</th>
                  <th className="py-2 px-3">Email</th>
                  <th className="py-2 px-3">Sandi Sementara</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {importResult.credentials.map((c) => (
                  <tr key={c.userId}>
                    <td className="py-2 px-3 font-medium text-slate-900">{c.fullName}</td>
                    <td className="py-2 px-3 font-mono text-slate-700">{c.username}</td>
                    <td className="py-2 px-3 font-mono text-slate-600">{c.email}</td>
                    <td className="py-2 px-3 font-mono font-bold text-blue-700">{c.temporaryPassword}</td>
                    <td className="py-2 px-3">{c.isActive ? "Aktif" : "Nonaktif"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODE A: MANUAL DYNAMIC TABLE */}
      {activeMode === "manual" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Input Baris Dinamis Pengguna</h2>
              <p className="text-xs text-slate-500">
                Valid: <strong className="text-emerald-700">{manualAnalysis.validCount}</strong> • Error:{" "}
                <strong className="text-rose-700">{manualAnalysis.invalidCount}</strong> • Duplikat:{" "}
                <strong className="text-amber-700">{manualAnalysis.duplicateCount}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={addManualRow}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 self-start"
            >
              <Plus className="w-3.5 h-3.5 text-blue-600" />
              <span>Tambah Baris</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-3 w-12">No</th>
                  <th className="py-2.5 px-3">Nama Lengkap *</th>
                  <th className="py-2.5 px-3 w-44">Status Peserta *</th>
                  <th className="py-2.5 px-3 w-56">Validasi</th>
                  <th className="py-2.5 px-3 w-20 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {manualAnalysis.rows.map((r) => (
                  <tr key={r.key}>
                    <td className="py-2.5 px-3 text-slate-500 tabular-nums">{r.idx}</td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={r.fullName}
                        onChange={(e) =>
                          setManualRows((prev) =>
                            prev.map((item) =>
                              item.key === r.key ? { ...item, fullName: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Masukkan Nama Lengkap..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm outline-none focus:border-blue-600"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={r.status}
                        onChange={(e) =>
                          setManualRows((prev) =>
                            prev.map((item) =>
                              item.key === r.key
                                ? { ...item, status: e.target.value as "Aktif" | "Nonaktif" }
                                : item
                            )
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm outline-none focus:border-blue-600"
                      >
                        <option value="Aktif">Aktif</option>
                        <option value="Nonaktif">Nonaktif</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      {r.state === "valid" ? (
                        <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Siap disimpan
                        </span>
                      ) : r.state === "empty" ? (
                        <span className="text-slate-400 italic">Kosong (diabaikan)</span>
                      ) : r.state === "duplicate" ? (
                        <span className="text-amber-700 font-medium">{r.reason}</span>
                      ) : (
                        <span className="text-rose-600 font-medium">{r.reason}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        disabled={manualRows.length <= 1}
                        onClick={() => removeManualRow(r.key)}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-slate-600 hover:text-rose-700 disabled:opacity-40"
                        title="Hapus Baris"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={submitting || manualAnalysis.validCount === 0}
              onClick={() => void handleSaveManualBulk()}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm disabled:opacity-60 inline-flex items-center gap-2"
            >
              {submitting ? (
                <ActionLoading inline tone="dark" label="Menyimpan Semua..." />
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Simpan Semua ({manualAnalysis.validCount} Valid)</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* MODE B: BULK FILE IMPORT (CSV / XLSX) */}
      {activeMode === "file" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Import Berkas CSV / XLSX (2 Kolom)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Template hanya membutuhkan 2 kolom: <code className="font-mono text-slate-800">name</code> dan{" "}
                <code className="font-mono text-slate-800">status</code> (<code className="font-mono">Aktif</code> /{" "}
                <code className="font-mono">Nonaktif</code>).
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadCsvTemplate}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Template CSV</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadXlsxTemplate}
                className="px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Download Template XLSX</span>
              </button>
            </div>
          </div>

          {/* File Upload Zone */}
          <label className="block rounded-2xl border-2 border-dashed border-slate-300 hover:border-blue-400 bg-slate-50/70 p-6 text-center cursor-pointer transition">
            <input
              type="file"
              accept=".csv,.xlsx,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = "";
                if (file) void handleSpreadsheetUpload(file);
              }}
            />
            <Upload className="w-7 h-7 text-blue-600 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              {uploadedFileName ? `File dipilih: ${uploadedFileName}` : "Klik untuk memilih file CSV atau XLSX"}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Validasi dilakukan otomatis sebelum data disimpan ke database.
            </p>
          </label>

          {parseError && (
            <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700 font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {parsedRows.length > 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <div className="text-emerald-700 font-medium">Data Valid</div>
                  <div className="text-lg font-bold text-emerald-900 tabular-nums">{fileAnalysis.valid.length}</div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
                  <div className="text-rose-700 font-medium">Data Tidak Valid (Diblokir)</div>
                  <div className="text-lg font-bold text-rose-900 tabular-nums">{fileAnalysis.invalid.length}</div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                  <div className="text-amber-800 font-medium">Duplikat (Dilewati)</div>
                  <div className="text-lg font-bold text-amber-900 tabular-nums">{fileAnalysis.duplicate.length}</div>
                </div>
              </div>

              <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2.5 px-3 w-16">Baris</th>
                      <th className="py-2.5 px-3">Nama Lengkap</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Status Validasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.map((row) => (
                      <tr key={row.rowNumber}>
                        <td className="py-2 px-3 text-slate-500 tabular-nums">#{row.rowNumber}</td>
                        <td className="py-2 px-3 font-medium text-slate-900">
                          {row.fullName || <span className="text-slate-400 italic">(Kosong)</span>}
                        </td>
                        <td className="py-2 px-3">{row.statusRaw || "-"}</td>
                        <td className="py-2 px-3">
                          {row.validationState === "valid" ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                            </span>
                          ) : row.validationState === "duplicate" ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" /> {row.reason}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-600 font-semibold">
                              <XCircle className="w-3.5 h-3.5" /> {row.reason}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                {fileAnalysis.invalid.length > 0 ? (
                  <p className="text-xs text-rose-700 font-medium">
                    Perbaiki {fileAnalysis.invalid.length} baris invalid di file Anda sebelum mengimpor. Data invalid tidak akan disimpan.
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">
                    Siap mengimpor {fileAnalysis.valid.length} akun valid dalam transaksi batch aman.
                  </p>
                )}

                <button
                  type="button"
                  disabled={submitting || fileAnalysis.valid.length === 0 || fileAnalysis.invalid.length > 0}
                  onClick={() => void handleSaveFileBulk()}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <ActionLoading inline tone="dark" label="Mengimpor..." />
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Import {fileAnalysis.valid.length} Akun Valid</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
