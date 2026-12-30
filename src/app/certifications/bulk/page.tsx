"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FolderArchive,
  Image as ImageIcon,
  Layers,
  Plus,
  Printer,
  QrCode,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { withCsrfHeaders } from "@/lib/client-csrf";
import type { TrainerCertificationRecord } from "@/lib/lms-types";
import type { TrainerCertGroupSummaryDTO } from "@/lib/server-trainer-cert-groups-store";
import {
  BULK_TRAINER_CERT_TEMPLATE_HEADERS,
  CERT_DEFAULT_CATEGORY,
  CERT_DEFAULT_ORGANIZATION,
  CERT_DEFAULT_ORGANIZER,
  CERT_DEFAULT_ROLE_STATEMENT,
  CERT_DEFAULT_SIGNER_NAME,
  CERT_DEFAULT_SIGNER_TITLE,
  CERT_DEFAULT_SUBTITLE,
  CERT_SERIAL_BASE_SEQ,
  buildBulkTrainerCertTemplateRows,
  computeNextTrainerCertSerial,
  formatCertDateId,
  formatTrainerCertSerial,
  getTrainerCertCategoryBadgeClass,
  mergeTrainerCertCategories,
  normalizeTrainerCertCategory,
  normalizeTrainerCertSignerName,
  parseBulkTrainerCertSheetRows,
} from "@/lib/certificate-format";
import { TrainerCertificateCardPreview } from "@/components/certifications/TrainerCertificateCardPreview";
import { PageLoadingView } from "@/components/PageLoadingView";
import { ActionLoading, dispatchNavigationStart } from "@/components/loading";
import { runManagedTask } from "@/lib/loading-manager";
import {
  buildTrainerCertFilename,
  downloadBinaryEntriesAsZip,
  downloadTrainerCertificatePdf,
  fetchTrainerCertificatePdfBytes,
  renderTrainerCertificateToPngDataUrl,
  triggerPdfDownload,
  triggerPngDownload,
} from "@/lib/trainer-cert-png";
import { buildXlsxWorkbookFromRows, parseSpreadsheetFile } from "@/lib/spreadsheet-io";
import { sanitizeCsvCell } from "@/lib/lms-validation";

interface BulkCertRow {
  rowKey: string;
  trainerName: string;
  category: string;
  programTitle: string;
  materialTitle: string;
  trainingDate: string;
  issuedAt: string;
  showQrCode: boolean;
}

function createEmptyBulkRow(
  defaultQr = true,
  defaultIssuedAt = "",
  defaultCategory = CERT_DEFAULT_CATEGORY
): BulkCertRow {
  return {
    rowKey: `bulk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    trainerName: "",
    category: normalizeTrainerCertCategory(defaultCategory),
    programTitle: "",
    materialTitle: "",
    trainingDate: "",
    issuedAt: defaultIssuedAt,
    showQrCode: defaultQr,
  };
}

interface IssuedBulkEntry {
  cert: TrainerCertificationRecord;
  pngDataUrl: string;
  pngFilename: string;
  pdfFilename: string;
  pdfBytes?: Uint8Array;
}

export default function BulkTrainerCertificatesPage() {
  const router = useRouter();
  void router;
  const { currentUser, can, refreshStateFromServer } = useLMS();
  const { notify } = useFeedback();

  const canIssue = can("issue_trainer_certificate");
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [certificates, setCertificates] = useState<TrainerCertificationRecord[]>([]);
  const [certGroups, setCertGroups] = useState<TrainerCertGroupSummaryDTO[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [serverNextAutoSerial, setServerNextAutoSerial] = useState<string>("");
  const [categoryOptions, setCategoryOptions] = useState<string[]>(() =>
    mergeTrainerCertCategories([])
  );
  const [issuedBatch, setIssuedBatch] = useState<{
    entries: IssuedBulkEntry[];
    autoDownloadMode: "pdf" | "zip" | "none";
    zipFilename?: string;
  } | null>(null);
  const [bulkZipBusy, setBulkZipBusy] = useState(false);
  const [bulkSeqBusy, setBulkSeqBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [rowPdfBusyId, setRowPdfBusyId] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState(false);

  const [defaultQrOn, setDefaultQrOn] = useState(true);
  const [rows, setRows] = useState<BulkCertRow[]>(() => [
    createEmptyBulkRow(true, new Date().toISOString().slice(0, 10)),
    createEmptyBulkRow(true, new Date().toISOString().slice(0, 10)),
  ]);
  const [focusedIndex, setFocusedIndex] = useState(0);

  // Optional shared signatory/org overrides
  const [showSharedConfig, setShowSharedConfig] = useState(false);
  const [sharedCategory, setSharedCategory] = useState("");
  const [sharedSubtitle, setSharedSubtitle] = useState("");
  const [sharedOrgName, setSharedOrgName] = useState("");
  const [sharedOrganizerText, setSharedOrganizerText] = useState("");
  const [sharedRoleStatement, setSharedRoleStatement] = useState("");
  const [sharedSignerName, setSharedSignerName] = useState("");
  const [sharedSignerTitle, setSharedSignerTitle] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadExistingCertificates = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const urlGroupId =
        typeof window !== "undefined"
          ? (new URLSearchParams(window.location.search).get("groupId") || "").trim()
          : "";
      const [res, grpRes] = await Promise.all([
        fetch("/api/trainer-certificates?mode=bulk", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }),
        fetch("/api/trainer-certificates/groups", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }).catch(() => null),
      ]);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        certificates?: TrainerCertificationRecord[];
        nextAutoSerial?: string;
        categories?: string[];
      };
      const grpJson = grpRes
        ? ((await grpRes.json().catch(() => ({}))) as {
            ok?: boolean;
            groups?: TrainerCertGroupSummaryDTO[];
          })
        : { ok: false, groups: [] as TrainerCertGroupSummaryDTO[] };
      if (!res.ok || !json.ok) {
        setLoadError(json.error || "Gagal memuat data penomoran sertifikat.");
        return;
      }
      const loadedGroups = grpJson.ok && grpJson.groups ? grpJson.groups : [];
      setCertificates(json.certificates || []);
      setCertGroups(loadedGroups);
      if (urlGroupId) {
        const match = loadedGroups.find((g) => g.id === urlGroupId);
        if (match) {
          setSelectedGroupId(match.id);
          setSharedCategory(normalizeTrainerCertCategory(match.category));
          setDefaultQrOn(match.defaultShowQr !== false);
          setRows((prev) =>
            prev.map((r) => ({
              ...r,
              category: normalizeTrainerCertCategory(match.category),
              programTitle: r.programTitle || match.defaultProgramTitle || "",
              showQrCode: match.defaultShowQr !== false,
            }))
          );
        }
      }
      setServerNextAutoSerial(json.nextAutoSerial || "");
      setCategoryOptions(
        json.categories && json.categories.length > 0
          ? mergeTrainerCertCategories(json.categories)
          : mergeTrainerCertCategories((json.certificates || []).map((c) => c.category))
      );
    } catch {
      setLoadError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadExistingCertificates();
  }, [loadExistingCertificates]);

  const baseNextSeqNum = useMemo(() => {
    const nextStr = serverNextAutoSerial || computeNextTrainerCertSerial(certificates);
    const parsed = Number(nextStr.split("/")[0] || CERT_SERIAL_BASE_SEQ + 1);
    return Number.isInteger(parsed) && parsed > CERT_SERIAL_BASE_SEQ
      ? parsed
      : CERT_SERIAL_BASE_SEQ + 1;
  }, [serverNextAutoSerial, certificates]);

  const serialForIndex = useCallback(
    (idx: number, rowIssuedAt?: string) =>
      formatTrainerCertSerial(
        baseNextSeqNum + idx,
        rowIssuedAt || rows[idx]?.issuedAt || todayIso
      ),
    [baseNextSeqNum, rows, todayIso]
  );

  const updateRow = (idx: number, patch: Partial<BulkCertRow>) => {
    setRows((prev) =>
      prev.map((row, rIdx) => (rIdx === idx ? { ...row, ...patch } : row))
    );
  };

  const handleAddRows = (count: number) => {
    setRows((prev) => [
      ...prev,
      ...Array.from({ length: count }, () => createEmptyBulkRow(defaultQrOn, todayIso)),
    ]);
  };

  const handleRemoveRow = (idx: number) => {
    setRows((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, i) => i !== idx);
      if (focusedIndex >= next.length) {
        setFocusedIndex(Math.max(0, next.length - 1));
      }
      return next;
    });
  };

  const handleMoveRow = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= rows.length) return;
    setRows((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
    if (focusedIndex === idx) setFocusedIndex(target);
    else if (focusedIndex === target) setFocusedIndex(idx);
  };

  const handleToggleAllQr = (nextVal: boolean) => {
    setDefaultQrOn(nextVal);
    setRows((prev) => prev.map((r) => ({ ...r, showQrCode: nextVal })));
  };

  const handleDownloadTemplateXlsx = () => {
    const headers = [...BULK_TRAINER_CERT_TEMPLATE_HEADERS];
    const sampleRows = buildBulkTrainerCertTemplateRows(
      defaultQrOn,
      sharedCategory.trim() || CERT_DEFAULT_CATEGORY
    );
    const bytes = buildXlsxWorkbookFromRows(
      "Bulk Sertifikat Pemateri",
      headers,
      sampleRows
    );
    const blob = new Blob([new Uint8Array(bytes)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-bulk-sertifikat-pemateri.xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadTemplateCsv = () => {
    const headers = [...BULK_TRAINER_CERT_TEMPLATE_HEADERS];
    const sampleRows = buildBulkTrainerCertTemplateRows(
      defaultQrOn,
      sharedCategory.trim() || CERT_DEFAULT_CATEGORY
    );
    const lines = [
      headers.map((h) => `"${sanitizeCsvCell(h).replace(/"/g, '""')}"`).join(","),
      ...sampleRows.map((row) =>
        row.map((c) => `"${sanitizeCsvCell(c).replace(/"/g, '""')}"`).join(",")
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-bulk-sertifikat-pemateri.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImportingFile(true);
    try {
      await runManagedTask(
        {
          kind: "action",
          scope: "trainer-cert-bulk-import",
          title: "Membaca File Template Sertifikat",
          statusText: `Memparsing ${file.name}...`,
          mode: "indeterminate",
          blocking: false,
          completeText: "File berhasil dibaca",
        },
        async () => {
          const parsed = await parseSpreadsheetFile(file);
          const parsedItems = parseBulkTrainerCertSheetRows(parsed.rows, {
            defaultQrOn,
            defaultIssuedAt: todayIso,
            defaultCategory: sharedCategory.trim() || CERT_DEFAULT_CATEGORY,
          });

          if (parsedItems.length === 0) {
            notify({
              type: "warning",
              message:
                "Tidak ditemukan baris valid pada file yang diunggah. Pastikan minimal Nama Pemateri, Nama Program, atau Judul telah diisi.",
            });
            return;
          }

          const imported: BulkCertRow[] = parsedItems.map((item, idx) => ({
            rowKey: `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            trainerName: item.trainerName,
            category: item.category || sharedCategory.trim() || CERT_DEFAULT_CATEGORY,
            programTitle: item.programTitle,
            materialTitle: item.materialTitle,
            trainingDate: item.trainingDate,
            issuedAt: item.issuedAt,
            showQrCode: item.showQrCode,
          }));

          setRows(imported);
          setFocusedIndex(0);
          notify({
            type: "success",
            title: `Impor ${parsed.format.toUpperCase()} Berhasil`,
            message: `${imported.length} baris berhasil dimuat berurutan mulai nomor seri ${serialForIndex(0)}.`,
          });
        }
      );
    } catch {
      notify({
        type: "error",
        title: "Gagal Membaca File",
        message: "Pastikan file berformat .xlsx atau .csv yang valid.",
      });
    } finally {
      setImportingFile(false);
    }
  };

  const focusedRow = rows[focusedIndex] || rows[0];
  const focusedPreviewCert: TrainerCertificationRecord = useMemo(() => {
    const r = focusedRow || createEmptyBulkRow(defaultQrOn, todayIso);
    return {
      id: "BULK-PREVIEW",
      certificateNumber: serialForIndex(focusedIndex),
      verificationCode: "TC-PREVIEW01",
      trainerId: "PREVIEW-BULK",
      trainerName: r.trainerName.trim() || "Nama Pemateri",
      positionTitle: "",
      isCustomSpeaker: true,
      programTitle: r.programTitle.trim() || "(NAMA PROGRAM)",
      materialTitle: r.materialTitle.trim() || "JUDUL MATERI",
      trainingDate: r.trainingDate || todayIso,
      durationHours: 0,
      issuerId: currentUser?.id || "U-ISSUER",
      issuerName: currentUser?.fullName || CERT_DEFAULT_SIGNER_NAME,
      issuedAt: r.issuedAt || todayIso,
      certificateSubtitle: sharedSubtitle.trim() || CERT_DEFAULT_SUBTITLE,
      organizationName: sharedOrgName.trim() || CERT_DEFAULT_ORGANIZATION,
      organizerText: sharedOrganizerText.trim() || CERT_DEFAULT_ORGANIZER,
      roleStatement: sharedRoleStatement.trim() || CERT_DEFAULT_ROLE_STATEMENT,
      signerName: normalizeTrainerCertSignerName(sharedSignerName.trim()),
      signerTitle: sharedSignerTitle.trim() || CERT_DEFAULT_SIGNER_TITLE,
      showQrCode: r.showQrCode,
      status: "valid",
      createdAt: todayIso,
    };
  }, [
    currentUser?.fullName,
    currentUser?.id,
    defaultQrOn,
    focusedIndex,
    focusedRow,
    serialForIndex,
    sharedOrgName,
    sharedOrganizerText,
    sharedRoleStatement,
    sharedSignerName,
    sharedSignerTitle,
    sharedSubtitle,
    todayIso,
  ]);

  const cleanRowsCount = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.trainerName.trim() ||
          r.programTitle.trim() ||
          r.materialTitle.trim() ||
          r.trainingDate.trim()
      ).length,
    [rows]
  );

  const handleSubmitBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canIssue || submitting) return;

    const cleanRows = rows.filter(
      (r) =>
        r.trainerName.trim() ||
        r.programTitle.trim() ||
        r.materialTitle.trim() ||
        r.trainingDate.trim()
    );

    if (cleanRows.length === 0) {
      notify({
        type: "warning",
        message: "Isi minimal 1 baris sertifikat sebelum menerbitkan mode bulk.",
      });
      return;
    }

    const invalidIdx = cleanRows.findIndex(
      (r) =>
        r.trainerName.trim().length < 2 ||
        r.programTitle.trim().length < 2 ||
        r.materialTitle.trim().length < 2 ||
        !r.trainingDate.trim()
    );
    if (invalidIdx >= 0) {
      const originalIdx = rows.findIndex(
        (item) => item.rowKey === cleanRows[invalidIdx].rowKey
      );
      if (originalIdx >= 0) setFocusedIndex(originalIdx);
      notify({
        type: "warning",
        title: "Data Baris Belum Lengkap",
        message: `Baris #${originalIdx >= 0 ? originalIdx + 1 : invalidIdx + 1} wajib mengisi Nama Pemateri, Nama Program, Judul, dan Tanggal Pematerian.`,
      });
      return;
    }

    setSubmitting(true);
    try {
      await runManagedTask(
        {
          kind: "action",
          scope: "trainer-cert-bulk-issue",
          title: `Menerbitkan ${cleanRows.length} Sertifikat Bulk`,
          statusText: "Mengirim daftar pemateri ke server...",
          mode: "determinate",
          progress: 10,
          blocking: true,
          timeoutMs: Math.max(60_000, cleanRows.length * 8_000),
          completeText: `${cleanRows.length} sertifikat terbit & otomatis terunduh`,
        },
        async (ctl) => {
          const res = await fetch("/api/trainer-certificates", {
            method: "POST",
            credentials: "same-origin",
            signal: ctl.signal,
            headers: withCsrfHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({
              operation: "issue_bulk",
              groupId: selectedGroupId || undefined,
              items: cleanRows.map((r) => ({
                trainerName: r.trainerName.trim(),
                category: r.category.trim() || sharedCategory.trim() || CERT_DEFAULT_CATEGORY,
                programTitle: r.programTitle.trim(),
                materialTitle: r.materialTitle.trim(),
                trainingDate: r.trainingDate,
                issuedAt: r.issuedAt || todayIso,
                showQrCode: r.showQrCode,
              })),
              sharedDefaults: {
                category: sharedCategory.trim() || undefined,
                showQrCode: defaultQrOn,
                certificateSubtitle: sharedSubtitle.trim() || undefined,
                organizationName: sharedOrgName.trim() || undefined,
                organizerText: sharedOrganizerText.trim() || undefined,
                roleStatement: sharedRoleStatement.trim() || undefined,
                signerName: sharedSignerName.trim() || undefined,
                signerTitle: sharedSignerTitle.trim() || undefined,
              },
            }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
            issuedCount?: number;
            certificates?: TrainerCertificationRecord[];
          };

          if (!res.ok || !json.ok || !json.certificates) {
            throw new Error(json.error || "Periksa kembali data baris sertifikat.");
          }

          const issuedCerts = json.certificates;
          const total = issuedCerts.length;
          ctl.advance(
            24,
            `Menyiapkan PDF & mengarsipkan ${total} sertifikat (0/${total})...`
          );

          // Render PNG archive (non-blocking save_image) & fetch PDF bytes in parallel batches of 3
          const entries: IssuedBulkEntry[] = new Array(total);
          const CONCURRENCY = 3;
          let completedRender = 0;

          for (let start = 0; start < total; start += CONCURRENCY) {
            const slice = issuedCerts.slice(start, start + CONCURRENCY);
            await Promise.all(
              slice.map(async (issued, offset) => {
                const idx = start + offset;
                const pngFilename = buildTrainerCertFilename(issued, "png");
                const pdfFilename = buildTrainerCertFilename(issued, "pdf");

                const pngArchivePromise = (async (): Promise<string> => {
                  try {
                    const rendered = await renderTrainerCertificateToPngDataUrl(issued);
                    await fetch("/api/trainer-certificates", {
                      method: "POST",
                      credentials: "same-origin",
                      headers: withCsrfHeaders({ "Content-Type": "application/json" }),
                      body: JSON.stringify({
                        operation: "save_image",
                        certId: issued.id,
                        imageDataUrl: rendered.dataUrl,
                        width: rendered.width,
                        height: rendered.height,
                      }),
                    }).catch(() => undefined);
                    return rendered.dataUrl;
                  } catch {
                    return "";
                  }
                })();

                const pdfFetchPromise = fetchTrainerCertificatePdfBytes(issued.id);
                const [pngDataUrl, pdfRes] = await Promise.all([
                  pngArchivePromise,
                  pdfFetchPromise,
                ]);
                const pdfBytes = pdfRes.ok ? pdfRes.bytes : undefined;

                entries[idx] = {
                  cert: issued,
                  pngDataUrl,
                  pngFilename,
                  pdfFilename,
                  pdfBytes,
                };
                completedRender += 1;
                const pct = 24 + Math.round((completedRender / total) * 58);
                ctl.advance(
                  pct,
                  `Menyiapkan PDF & arsip sertifikat (${completedRender}/${total})...`
                );
              })
            );
          }

          // Automatic download: 1 cert -> direct PDF, >1 cert -> single ZIP archive containing PDFs (avoids browser multi-download block)
          let autoDownloadMode: "pdf" | "zip" | "none" = "none";
          let zipFilename: string | undefined;
          const validPdfs = entries.filter(
            (item): item is IssuedBulkEntry & { pdfBytes: Uint8Array } =>
              Boolean(item && item.pdfBytes)
          );
          const pdfFailCount = entries.length - validPdfs.length;
          if (validPdfs.length === 1) {
            ctl.advance(90, `Mengunduh otomatis ${validPdfs[0].pdfFilename}...`);
            triggerPdfDownload(validPdfs[0].pdfBytes, validPdfs[0].pdfFilename);
            autoDownloadMode = "pdf";
          } else if (validPdfs.length > 1) {
            const firstNo = (validPdfs[0].cert.certificateNumber || "").replace(/[^a-zA-Z0-9]+/g, "-");
            const lastNo = (validPdfs[validPdfs.length - 1].cert.certificateNumber || "").replace(/[^a-zA-Z0-9]+/g, "-");
            zipFilename = `Sertifikat-Bulk-PDF-${firstNo}-sd-${lastNo}.zip`;
            ctl.advance(90, `Mengemas & mengunduh otomatis ${zipFilename}...`);
            downloadBinaryEntriesAsZip(
              validPdfs.map((x) => ({ bytes: x.pdfBytes, filename: x.pdfFilename })),
              zipFilename
            );
            autoDownloadMode = "zip";
          }

          ctl.advance(96, "Menyinkronkan data LMS...");
          await refreshStateFromServer({ silent: true });

          const firstSerial = issuedCerts[0]?.certificateNumber || "";
          const lastSerial = issuedCerts[total - 1]?.certificateNumber || "";
          setIssuedBatch({ entries, autoDownloadMode, zipFilename });
          setCertificates((prev) => [...issuedCerts, ...prev]);

          notify({
            type: pdfFailCount > 0 ? "warning" : "success",
            title: `${json.issuedCount || total} Sertifikat Bulk Terbit`,
            message:
              pdfFailCount > 0
                ? `${validPdfs.length}/${total} PDF berhasil diunduh (${pdfFailCount} PDF perlu diunduh ulang dari panel hasil).`
                : autoDownloadMode === "zip"
                  ? `Seri ${firstSerial} s.d. ${lastSerial} terbit dan otomatis diunduh sebagai PDF dalam ${zipFilename}.`
                  : autoDownloadMode === "pdf"
                    ? `Seri ${firstSerial} terbit dan otomatis diunduh sebagai PDF.`
                    : `Nomor seri berurutan mulai ${firstSerial}${
                        lastSerial && lastSerial !== firstSerial ? ` s.d. ${lastSerial}` : ""
                      }.`,
          });
        }
      );
    } catch (err) {
      notify({
        type: "error",
        title: "Penerbitan Bulk Gagal",
        message:
          err instanceof Error
            ? err.message
            : "Periksa kembali data baris sertifikat atau coba beberapa saat lagi.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (!issuedBatch || bulkZipBusy) return;
    setBulkZipBusy(true);
    try {
      await runManagedTask(
        {
          kind: "action",
          scope: "trainer-cert-bulk-zip",
          title: "Mengemas Semua Sertifikat PDF (ZIP)",
          statusText: "Menyiapkan arsip PDF...",
          mode: "determinate",
          progress: 25,
          blocking: false,
          completeText: "ZIP PDF berhasil diunduh",
        },
        async (ctl) => {
          const items: Array<{ bytes: Uint8Array; filename: string }> = [];
          const missing: string[] = [];
          for (let i = 0; i < issuedBatch.entries.length; i += 1) {
            const entry = issuedBatch.entries[i];
            let pdfBytes = entry.pdfBytes;
            if (!pdfBytes) {
              const res = await fetchTrainerCertificatePdfBytes(entry.cert.id);
              if (res.ok) {
                pdfBytes = res.bytes;
                entry.pdfBytes = res.bytes;
              }
            }
            if (pdfBytes) {
              items.push({ bytes: pdfBytes, filename: entry.pdfFilename });
            } else {
              missing.push(entry.cert.certificateNumber);
            }
            ctl.advance(
              25 + Math.round(((i + 1) / issuedBatch.entries.length) * 65),
              `Mengemas PDF (${i + 1}/${issuedBatch.entries.length})...`
            );
          }
          if (!items.length) {
            throw new Error("Tidak ada file PDF yang berhasil disiapkan untuk ZIP.");
          }
          const zipName =
            issuedBatch.zipFilename ||
            `Sertifikat-Bulk-PDF-${items.length}-File.zip`;
          downloadBinaryEntriesAsZip(items, zipName);
          if (missing.length > 0) {
            notify({
              type: "warning",
              title: "Sebagian PDF Tidak Masuk ZIP",
              message: `Gagal menyiapkan PDF untuk: ${missing.join(", ")}.`,
            });
          }
        }
      );
    } catch (err) {
      notify({
        type: "error",
        title: "Gagal Mengunduh ZIP PDF",
        message:
          err instanceof Error
            ? err.message
            : "Tidak dapat membuat arsip ZIP PDF sertifikat.",
      });
    } finally {
      setBulkZipBusy(false);
    }
  };

  const handleDownloadAllSequential = async () => {
    if (!issuedBatch || bulkSeqBusy) return;
    setBulkSeqBusy(true);
    try {
      let sentCount = 0;
      const missing: string[] = [];
      await runManagedTask(
        {
          kind: "action",
          scope: "trainer-cert-bulk-seq-dl",
          title: "Mengunduh Sertifikat PDF Satu-per-Satu",
          statusText: "Memulai unduhan PDF...",
          mode: "determinate",
          progress: 10,
          blocking: false,
          completeText: "Semua unduhan PDF dikirim ke browser",
        },
        async (ctl) => {
          for (let i = 0; i < issuedBatch.entries.length; i += 1) {
            const entry = issuedBatch.entries[i];
            let pdfBytes = entry.pdfBytes;
            if (!pdfBytes) {
              const res = await fetchTrainerCertificatePdfBytes(entry.cert.id);
              if (res.ok) {
                pdfBytes = res.bytes;
                entry.pdfBytes = res.bytes;
              }
            }
            if (pdfBytes) {
              triggerPdfDownload(pdfBytes, entry.pdfFilename);
              sentCount += 1;
            } else {
              missing.push(entry.cert.certificateNumber);
            }
            ctl.advance(
              10 + Math.round(((i + 1) / issuedBatch.entries.length) * 85),
              `Mengunduh ${i + 1}/${issuedBatch.entries.length}: ${entry.pdfFilename}`
            );
            if (i < issuedBatch.entries.length - 1) {
              await new Promise((resolve) => setTimeout(resolve, 420));
            }
          }
        }
      );
      notify({
        type: missing.length > 0 ? "warning" : "info",
        title: "Unduhan PDF Dimulai",
        message:
          missing.length > 0
            ? `${sentCount} file PDF dikirim (${missing.join(", ")} gagal disiapkan).`
            : `${sentCount} file PDF dikirim ke browser. Jika diminta izin "Multiple downloads", klik Allow.`,
      });
    } finally {
      setBulkSeqBusy(false);
    }
  };

  const handleDownloadSinglePng = async (entry: IssuedBulkEntry) => {
    setRowBusyId(entry.cert.id);
    try {
      await runManagedTask(
        {
          kind: "action",
          scope: `cert-png-${entry.cert.id}`,
          title: `Mengunduh PNG ${entry.cert.certificateNumber}`,
          statusText: "Menyiapkan file PNG...",
          mode: "indeterminate",
          blocking: false,
          completeText: "PNG berhasil diunduh",
        },
        async () => {
          let dataUrl = entry.pngDataUrl;
          if (!dataUrl) {
            const rendered = await renderTrainerCertificateToPngDataUrl(entry.cert);
            dataUrl = rendered.dataUrl;
          }
          triggerPngDownload(dataUrl, entry.pngFilename);
        }
      );
    } finally {
      setRowBusyId(null);
    }
  };

  const handleDownloadSinglePdf = async (entry: IssuedBulkEntry) => {
    setRowPdfBusyId(entry.cert.id);
    try {
      const pdfName = entry.pdfFilename;
      await runManagedTask(
        {
          kind: "action",
          scope: `cert-pdf-${entry.cert.id}`,
          title: `Mengunduh PDF ${entry.cert.certificateNumber}`,
          statusText: `Menyiapkan ${pdfName}...`,
          mode: "indeterminate",
          blocking: false,
          completeText: "PDF berhasil diunduh",
        },
        async () => {
          if (entry.pdfBytes) {
            triggerPdfDownload(entry.pdfBytes, pdfName);
            return;
          }
          const out = await downloadTrainerCertificatePdf(entry.cert.id, pdfName);
          if (!out.ok) throw new Error(out.error || "Gagal mengunduh PDF.");
        }
      );
    } catch (err) {
      notify({
        type: "error",
        title: "Gagal Mengunduh PDF",
        message: err instanceof Error ? err.message : "Gagal mengunduh file PDF.",
      });
    } finally {
      setRowPdfBusyId(null);
    }
  };

  const handleResetBulkBatch = () => {
    setIssuedBatch(null);
    setRows([
      createEmptyBulkRow(defaultQrOn, todayIso),
      createEmptyBulkRow(defaultQrOn, todayIso),
    ]);
    setFocusedIndex(0);
    void loadExistingCertificates();
  };

  if (loading) {
    return (
      <PageLoadingView
        variant="workspace"
        title="Menyiapkan Mode Bulk Sertifikat Pemateri..."
      />
    );
  }

  if (!canIssue) {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">
          Akses Penerbitan Sertifikat Dibatasi
        </h1>
        <p className="text-xs text-slate-600">
          Hanya Admin / Head Admin yang diizinkan menerbitkan sertifikat pemateri secara bulk.
        </p>
        <Link
          href="/certifications"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Daftar Sertifikat
        </Link>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Gagal Memuat Mode Bulk</h1>
        <p className="text-xs text-slate-600">{loadError}</p>
        <div className="flex justify-center gap-2">
          <button
            type="button"
            onClick={() => void loadExistingCertificates()}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
          >
            Muat Ulang
          </button>
          <Link
            href="/certifications"
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold"
          >
            Kembali
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Link href="/certifications?tab=pemateri" className="hover:text-blue-600 font-medium">
              Sertifikat &amp; Rapor
            </Link>
            <span>/</span>
            {selectedGroupId && certGroups.find((g) => g.id === selectedGroupId) && (
              <>
                <Link
                  href={`/certifications/groups/${encodeURIComponent(selectedGroupId)}`}
                  className="hover:text-blue-600 font-medium truncate max-w-[200px]"
                >
                  {certGroups.find((g) => g.id === selectedGroupId)?.title}
                </Link>
                <span>/</span>
              </>
            )}
            <span className="text-slate-900 font-semibold">Mode Bulk</span>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                Penerbitan Sertifikat Pemateri — Mode Bulk
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Masukkan daftar pemateri sekaligus. Nomor seri mengikuti urutan sistem mulai{" "}
                <strong className="font-mono text-slate-800">{serialForIndex(0)}</strong> (Baris #1),{" "}
                <strong className="font-mono text-slate-800">{serialForIndex(1)}</strong> (Baris #2), dst.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/certifications/create"
            onClick={() => dispatchNavigationStart("/certifications/create")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition"
          >
            Mode Tunggal
          </Link>
          <Link
            href={
              selectedGroupId
                ? `/certifications/groups/${encodeURIComponent(selectedGroupId)}`
                : "/certifications?tab=pemateri"
            }
            onClick={() =>
              dispatchNavigationStart(
                selectedGroupId
                  ? `/certifications/groups/${encodeURIComponent(selectedGroupId)}`
                  : "/certifications?tab=pemateri"
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {selectedGroupId ? "Kembali ke Judul" : "Kembali ke Daftar Judul"}
          </Link>
        </div>
      </div>

      {/* Post-Issue Bulk Result Panel with Automatic & Manual Download Buttons */}
      {issuedBatch && (
        <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 bg-emerald-50/70 border-b border-emerald-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-emerald-950">
                  {issuedBatch.entries.length} Sertifikat Bulk Berhasil Diterbitkan
                  {issuedBatch.autoDownloadMode !== "none" ? " & Otomatis Diunduh" : ""}
                </h2>
                <p className="text-xs text-emerald-800 mt-0.5">
                  Seri{" "}
                  <strong className="font-mono">
                    {issuedBatch.entries[0]?.cert.certificateNumber}
                  </strong>
                  {issuedBatch.entries.length > 1 && (
                    <>
                      {" "}
                      s.d.{" "}
                      <strong className="font-mono">
                        {issuedBatch.entries[issuedBatch.entries.length - 1]?.cert.certificateNumber}
                      </strong>
                    </>
                  )}{" "}
                  —{" "}
                  {issuedBatch.autoDownloadMode === "zip"
                    ? `Arsip PDF ${issuedBatch.zipFilename} telah diunduh otomatis.`
                    : issuedBatch.autoDownloadMode === "pdf"
                      ? `File ${issuedBatch.entries[0]?.pdfFilename} telah diunduh otomatis.`
                      : "Gunakan tombol di bawah untuk mengunduh seluruh file PDF (atau PNG)."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleDownloadAllZip()}
                disabled={bulkZipBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition disabled:opacity-60"
              >
                {bulkZipBusy ? (
                  <ActionLoading inline label="Mengemas ZIP..." />
                ) : (
                  <>
                    <FolderArchive className="w-3.5 h-3.5" />
                    <span>Download Semua PDF (ZIP)</span>
                  </>
                )}
              </button>
              {issuedBatch.entries.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleDownloadAllSequential()}
                  disabled={bulkSeqBusy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 text-xs font-semibold transition disabled:opacity-60"
                >
                  {bulkSeqBusy ? (
                    <ActionLoading inline label="Mengunduh..." />
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Satu-per-Satu (PDF)</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleResetBulkBatch}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Batch Baru</span>
              </button>
              <Link
                href="/certifications"
                onClick={() => dispatchNavigationStart("/certifications")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Daftar Sertifikat</span>
              </Link>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[860px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="px-4 py-2.5">Nomor Seri</th>
                  <th className="px-4 py-2.5">Nama Pemateri</th>
                  <th className="px-4 py-2.5">Kategori</th>
                  <th className="px-4 py-2.5">Program &amp; Judul</th>
                  <th className="px-4 py-2.5 text-center">QR</th>
                  <th className="px-4 py-2.5 text-right">Download &amp; Cetak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {issuedBatch.entries.map((entry) => (
                  <tr key={entry.cert.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {entry.cert.certificateNumber}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {entry.cert.trainerName}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getTrainerCertCategoryBadgeClass(entry.cert.category)}`}
                      >
                        {normalizeTrainerCertCategory(entry.cert.category)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div className="font-medium text-slate-800">
                        {entry.cert.programTitle}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {entry.cert.materialTitle}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          entry.cert.showQrCode !== false
                            ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                            : "bg-slate-100 border-slate-200 text-slate-600"
                        }`}
                      >
                        {entry.cert.showQrCode !== false ? "ON" : "OFF"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDownloadSinglePdf(entry)}
                          disabled={rowPdfBusyId === entry.cert.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold disabled:opacity-60"
                        >
                          {rowPdfBusyId === entry.cert.id ? (
                            <ActionLoading inline label="..." />
                          ) : (
                            <>
                              <Download className="w-3 h-3" />
                              <span>PDF</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadSinglePng(entry)}
                          disabled={rowBusyId === entry.cert.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold disabled:opacity-60"
                        >
                          {rowBusyId === entry.cert.id ? (
                            <ActionLoading inline label="..." />
                          ) : (
                            <>
                              <ImageIcon className="w-3 h-3" />
                              <span>PNG</span>
                            </>
                          )}
                        </button>
                        <Link
                          href={`/print/trainer-certificate?id=${encodeURIComponent(entry.cert.id)}`}
                          target="_blank"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Cetak</span>
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Target Judul Sertifikat Selector */}
      {!issuedBatch && certGroups.length > 0 && (
        <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <span className="font-bold text-slate-900 block">
              Judul Sertifikat Tujuan
            </span>
            <span className="text-slate-600 text-[11px]">
              Seluruh sertifikat dalam batch bulk ini akan tersimpan ke dalam Judul Sertifikat yang dipilih.
            </span>
          </div>
          <select
            value={selectedGroupId}
            onChange={(e) => {
              const nextId = e.target.value;
              setSelectedGroupId(nextId);
              const g = certGroups.find((item) => item.id === nextId);
              if (g) {
                setSharedCategory(normalizeTrainerCertCategory(g.category));
                setDefaultQrOn(g.defaultShowQr !== false);
                setRows((prev) =>
                  prev.map((r) => ({
                    ...r,
                    category: normalizeTrainerCertCategory(g.category),
                    showQrCode: g.defaultShowQr !== false,
                  }))
                );
              }
            }}
            className="px-3 py-2 rounded-xl border border-blue-200 bg-white font-semibold text-slate-800 min-w-[260px]"
          >
            <option value="">Otomatis berdasarkan Kategori Baris</option>
            {certGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title} ({g.category}) — {g.totalCount} sertifikat
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Action & Import Toolbar */}
      {!issuedBatch && (
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleAddRows(1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Baris
          </button>
          <button
            type="button"
            onClick={() => handleAddRows(5)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition"
          >
            + 5 Baris
          </button>

          <button
            type="button"
            onClick={() => handleToggleAllQr(!defaultQrOn)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition ${
              defaultQrOn
                ? "border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                : "border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700"
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            {defaultQrOn ? "QR Semua Baris: ON" : "QR Semua Baris: OFF"}
          </button>

          <button
            type="button"
            onClick={() => setShowSharedConfig((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
          >
            {showSharedConfig ? "Sembunyikan Pengaturan Bersama" : "Atur Penandatangan / Org"}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadTemplateXlsx}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            Template XLSX
          </button>
          <button
            type="button"
            onClick={handleDownloadTemplateCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            Template CSV
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={importingFile}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold disabled:opacity-60"
          >
            {importingFile ? (
              <ActionLoading inline label="Membaca..." />
            ) : (
              <>
                <Upload className="w-3.5 h-3.5" />
                Impor XLSX / CSV
              </>
            )}
          </button>
        </div>
      </div>
      )}

      {/* Optional Shared Signatory Config */}
      {!issuedBatch && showSharedConfig && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3 text-xs">
          <p className="font-bold text-slate-800">
            Pengaturan Standar Bersama (Opsional — berlaku untuk seluruh baris bulk ini)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Kategori Default (Opsional)
              </label>
              <input
                type="text"
                list="bulk-cert-category-list"
                value={sharedCategory}
                onChange={(e) => setSharedCategory(e.target.value)}
                placeholder={`Kosongkan untuk standar ${CERT_DEFAULT_CATEGORY}`}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Subjudul Kanan Atas
              </label>
              <input
                type="text"
                value={sharedSubtitle}
                onChange={(e) => setSharedSubtitle(e.target.value)}
                placeholder="Kosongkan untuk standar Certificate of Completion"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Nama Organisasi (Header)
              </label>
              <input
                type="text"
                value={sharedOrgName}
                onChange={(e) => setSharedOrgName(e.target.value)}
                placeholder="Kosongkan untuk PT. Cemerlang Multimedia"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Kalimat Peran
              </label>
              <input
                type="text"
                value={sharedRoleStatement}
                onChange={(e) => setSharedRoleStatement(e.target.value)}
                placeholder="Kosongkan untuk AS THE KEYNOTE SPEAKER IN"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Penyelenggara (Organized by)
              </label>
              <input
                type="text"
                value={sharedOrganizerText}
                onChange={(e) => setSharedOrganizerText(e.target.value)}
                placeholder="Kosongkan untuk Training Center Department"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Nama Penandatangan
              </label>
              <input
                type="text"
                value={sharedSignerName}
                onChange={(e) => setSharedSignerName(e.target.value)}
                placeholder="Kosongkan untuk DEMAZ HADI"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Jabatan Penandatangan
              </label>
              <input
                type="text"
                value={sharedSignerTitle}
                onChange={(e) => setSharedSignerTitle(e.target.value)}
                placeholder="Kosongkan untuk Training Center Manager"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>
        </div>
      )}
      {/* Main Bulk Table Form */}
      <form
        noValidate
        onSubmit={handleSubmitBulk}
        className={`bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden ${
          issuedBatch ? "hidden" : ""
        }`}
      >
        <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
          <span>
            Kolom Template XLSX / CSV sesuai Tabel Bulk:{" "}
            <strong className="text-slate-800">
              {BULK_TRAINER_CERT_TEMPLATE_HEADERS.join(" | ")}
            </strong>
          </span>
          <span className="text-slate-500">
            Tanggal mendukung <code className="font-mono">YYYY-MM-DD</code>,{" "}
            <code className="font-mono">DD/MM/YYYY</code>, atau format tanggal Excel · QR:{" "}
            <code className="font-mono">ON</code> / <code className="font-mono">OFF</code>
          </span>
        </div>

        <datalist id="bulk-cert-category-list">
          {categoryOptions.map((cat) => (
            <option key={cat} value={cat} />
          ))}
        </datalist>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1140px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <th className="px-3.5 py-3 w-[170px]">Urutan</th>
                <th className="px-3 py-3">Nama Pemateri *</th>
                <th className="px-3 py-3 w-[165px]">Kategori</th>
                <th className="px-3 py-3">Nama Program *</th>
                <th className="px-3 py-3">Judul *</th>
                <th className="px-3 py-3 w-[148px]">Tanggal Pematerian *</th>
                <th className="px-3 py-3 w-[148px]">Tanggal Terbit</th>
                <th className="px-3 py-3 w-[108px] text-center">QR Code</th>
                <th className="px-3.5 py-3 w-[112px] text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {rows.map((row, idx) => {
                const isFocused = focusedIndex === idx;
                const assignedSerial = serialForIndex(idx);
                return (
                  <tr
                    key={row.rowKey}
                    onClick={() => setFocusedIndex(idx)}
                    className={
                      isFocused ? "bg-blue-50/40" : "hover:bg-slate-50/70 transition"
                    }
                  >
                    <td className="px-3.5 py-2.5 align-middle">
                      <div className="flex items-center gap-1.5">
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveRow(idx, -1);
                            }}
                            aria-label={`Naikkan baris ${idx + 1}`}
                            className="p-0.5 rounded border border-slate-200 bg-white text-slate-500 hover:text-slate-900 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === rows.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveRow(idx, 1);
                            }}
                            aria-label={`Turunkan baris ${idx + 1}`}
                            className="p-0.5 rounded border border-slate-200 bg-white text-slate-500 hover:text-slate-900 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[10px] font-bold text-slate-500">
                            Baris #{idx + 1}
                          </span>
                          <span className="font-mono text-[11px] font-bold text-slate-900">
                            {assignedSerial}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-2.5 align-middle">
                      <input
                        type="text"
                        value={row.trainerName}
                        onChange={(e) =>
                          updateRow(idx, { trainerName: e.target.value })
                        }
                        placeholder="Nama lengkap pemateri"
                        className={`w-full px-2.5 py-2 rounded-lg border bg-white text-xs placeholder:text-slate-400 ${
                          (row.programTitle.trim() || row.materialTitle.trim() || row.trainingDate.trim()) &&
                          row.trainerName.trim().length < 2
                            ? "border-rose-400 ring-1 ring-rose-200"
                            : "border-slate-200"
                        }`}
                      />
                    </td>

                    <td className="px-3 py-2.5 align-middle">
                      <input
                        type="text"
                        list="bulk-cert-category-list"
                        value={row.category}
                        onChange={(e) =>
                          updateRow(idx, { category: e.target.value })
                        }
                        placeholder={sharedCategory.trim() || CERT_DEFAULT_CATEGORY}
                        maxLength={100}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs placeholder:text-slate-400"
                      />
                    </td>

                    <td className="px-3 py-2.5 align-middle">
                      <input
                        type="text"
                        value={row.programTitle}
                        onChange={(e) =>
                          updateRow(idx, { programTitle: e.target.value })
                        }
                        placeholder="Nama program / acara"
                        className={`w-full px-2.5 py-2 rounded-lg border bg-white text-xs placeholder:text-slate-400 ${
                          (row.trainerName.trim() || row.materialTitle.trim() || row.trainingDate.trim()) &&
                          row.programTitle.trim().length < 2
                            ? "border-rose-400 ring-1 ring-rose-200"
                            : "border-slate-200"
                        }`}
                      />
                    </td>

                    <td className="px-3 py-2.5 align-middle">
                      <input
                        type="text"
                        value={row.materialTitle}
                        onChange={(e) =>
                          updateRow(idx, { materialTitle: e.target.value })
                        }
                        placeholder="Judul materi yang disampaikan"
                        className={`w-full px-2.5 py-2 rounded-lg border bg-white text-xs placeholder:text-slate-400 ${
                          (row.trainerName.trim() || row.programTitle.trim() || row.trainingDate.trim()) &&
                          row.materialTitle.trim().length < 2
                            ? "border-rose-400 ring-1 ring-rose-200"
                            : "border-slate-200"
                        }`}
                      />
                    </td>

                    <td className="px-3 py-2.5 align-middle">
                      <input
                        type="date"
                        value={row.trainingDate}
                        onChange={(e) =>
                          updateRow(idx, { trainingDate: e.target.value })
                        }
                        className={`w-full px-2.5 py-2 rounded-lg border bg-white text-xs ${
                          (row.trainerName.trim() || row.programTitle.trim() || row.materialTitle.trim()) &&
                          !row.trainingDate.trim()
                            ? "border-rose-400 ring-1 ring-rose-200"
                            : "border-slate-200"
                        }`}
                      />
                    </td>

                    <td className="px-3 py-2.5 align-middle">
                      <input
                        type="date"
                        value={row.issuedAt}
                        onChange={(e) =>
                          updateRow(idx, { issuedAt: e.target.value })
                        }
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                    </td>

                    <td className="px-3 py-2.5 align-middle text-center">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={row.showQrCode}
                        onClick={(e) => {
                          e.stopPropagation();
                          updateRow(idx, { showQrCode: !row.showQrCode });
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold transition ${
                          row.showQrCode
                            ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                            : "bg-slate-100 border-slate-300 text-slate-600"
                        }`}
                      >
                        <QrCode className="w-3 h-3" />
                        <span>{row.showQrCode ? "ON" : "OFF"}</span>
                      </button>
                    </td>

                    <td className="px-3.5 py-2.5 align-middle text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFocusedIndex(idx);
                          }}
                          title="Pratinjau baris ini"
                          className={`p-1.5 rounded-lg border text-xs ${
                            isFocused
                              ? "border-blue-300 bg-blue-100 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={rows.length <= 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveRow(idx);
                          }}
                          title="Hapus baris"
                          className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-35"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-600">
            Baris terisi:{" "}
            <strong className="text-slate-900">{cleanRowsCount}</strong> dari{" "}
            <strong className="text-slate-900">{rows.length}</strong> baris (baris kosong otomatis dilewati) · Nomor seri berurutan{" "}
            <strong className="font-mono text-slate-900">{serialForIndex(0)}</strong> s.d.{" "}
            <strong className="font-mono text-slate-900">
              {serialForIndex(Math.max(0, cleanRowsCount - 1))}
            </strong>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/certifications"
              onClick={() => dispatchNavigationStart("/certifications")}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700"
            >
              Batal
            </Link>
            <button
              type="submit"
              disabled={submitting || importingFile}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50 transition"
            >
              {submitting ? (
                <ActionLoading inline label="Menerbitkan & Mengunduh..." />
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    Terbitkan &amp; Download {cleanRowsCount || rows.length} Sertifikat (PDF)
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Focused Row Live Preview */}
      {!issuedBatch && (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Live Preview Baris #{focusedIndex + 1} —{" "}
              <span className="font-mono">{focusedPreviewCert.certificateNumber}</span>
            </h2>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" />
            {focusedPreviewCert.showQrCode ? "QR Verifikasi ON" : "QR Verifikasi OFF"} ·{" "}
            Terbit {formatCertDateId(focusedPreviewCert.issuedAt)}
          </span>
        </div>

        <div className="p-4 sm:p-6 bg-slate-100/80 max-w-4xl mx-auto">
          <TrainerCertificateCardPreview cert={focusedPreviewCert} compact />
        </div>
      </div>
      )}
    </div>
  );
}
