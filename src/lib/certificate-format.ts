import type { TrainerCertificationRecord } from "./lms-types";

export const CERT_CANVAS_WIDTH = 1600;
export const CERT_CANVAS_HEIGHT = 900;

export const CERT_PDF_WIDTH = 960;
export const CERT_PDF_HEIGHT = 540;

export const CERT_DEFAULT_ORGANIZATION = "PT. Cemerlang Multimedia";
export const CERT_DEFAULT_SUBTITLE = "Certificate of Completion";
export const CERT_DEFAULT_CATEGORY = "Umum";
export const CERT_DEFAULT_ROLE_STATEMENT = "AS THE KEYNOTE SPEAKER IN";
export const CERT_DEFAULT_ORGANIZER = "Training Center Department – PT Cemerlang Multimedia";
export const CERT_DEFAULT_SIGNER_NAME = "DEMAZ HADI";
export const CERT_DEFAULT_SIGNER_TITLE = "Training Center Manager";
export const CERT_SERIAL_BASE_SEQ = 63;
export const CERT_SERIAL_SERIES_CODE = "SER-TCD";

export const ROMAN_MONTHS = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
] as const;

const MONTH_NAME_LOOKUP: Readonly<Record<string, number>> = {
  januari: 1,
  january: 1,
  jan: 1,
  februari: 2,
  february: 2,
  feb: 2,
  maret: 3,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  june: 6,
  jun: 6,
  juli: 7,
  july: 7,
  jul: 7,
  agustus: 8,
  august: 8,
  agu: 8,
  ags: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  october: 10,
  okt: 10,
  oct: 10,
  november: 11,
  nov: 11,
  desember: 12,
  december: 12,
  des: 12,
  dec: 12,
};

export function monthNumberToRoman(month1to12: number): string {
  const idx = Math.max(0, Math.min(11, Math.trunc(month1to12) - 1));
  return ROMAN_MONTHS[idx];
}

export function resolveTrainerCertPeriod(
  rawDate?: string | Date | null
): { month: number; romanMonth: string; year: number } {
  const now = new Date();
  let month = now.getMonth() + 1;
  let year = now.getFullYear();

  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    month = rawDate.getMonth() + 1;
    year = rawDate.getFullYear();
  } else if (typeof rawDate === "string" && rawDate.trim()) {
    const clean = rawDate.trim();
    const isoMatch = clean.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/);
    const dmyNumericMatch = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
    const namedMonthMatch = clean.match(
      /\b([A-Za-z]+)\b[\s,/-]*(\d{4})\b/
    );

    if (isoMatch) {
      const y = Number(isoMatch[1]);
      const m = Number(isoMatch[2]);
      if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12) {
        year = y;
        month = m;
      }
    } else if (dmyNumericMatch) {
      const m = Number(dmyNumericMatch[2]);
      const y = Number(dmyNumericMatch[3]);
      if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12) {
        year = y;
        month = m;
      }
    } else if (namedMonthMatch) {
      const m = MONTH_NAME_LOOKUP[namedMonthMatch[1].toLowerCase()];
      const y = Number(namedMonthMatch[2]);
      if (m && y >= 1990 && y <= 2100) {
        month = m;
        year = y;
      }
    }
  }

  return {
    month,
    romanMonth: monthNumberToRoman(month),
    year,
  };
}

export function formatTrainerCertSeriesSuffix(
  rawDate?: string | Date | null
): string {
  const { romanMonth, year } = resolveTrainerCertPeriod(rawDate);
  return `${CERT_SERIAL_SERIES_CODE}/${romanMonth}/${year}`;
}

export function formatTrainerCertSerial(
  seq: number,
  rawDate?: string | Date | null
): string {
  const cleanSeq = Number.isFinite(seq) && seq > 0 ? Math.trunc(seq) : CERT_SERIAL_BASE_SEQ + 1;
  return `${String(cleanSeq).padStart(3, "0")}/${formatTrainerCertSeriesSuffix(rawDate)}`;
}

export const TRAINER_CERT_CATEGORY_PRESETS = [
  "Umum",
  "Keynote Speaker",
  "Training Reguler",
  "Workshop / Praktik",
  "Megavision Future Leader",
  "Onboarding / New Employee",
  "Sharing Session / Refreshment",
] as const;

export function normalizeTrainerCertCategory(raw?: string | null): string {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim().slice(0, 100);
  return cleaned || CERT_DEFAULT_CATEGORY;
}

export function mergeTrainerCertCategories(
  existing: ReadonlyArray<string | undefined | null>
): string[] {
  const seen = new Map<string, string>();
  for (const preset of TRAINER_CERT_CATEGORY_PRESETS) {
    seen.set(preset.toLowerCase(), preset);
  }
  for (const item of existing) {
    const val = normalizeTrainerCertCategory(item);
    if (!seen.has(val.toLowerCase())) {
      seen.set(val.toLowerCase(), val);
    }
  }
  return Array.from(seen.values());
}

export function getTrainerCertCategoryBadgeClass(raw?: string | null): string {
  const key = normalizeTrainerCertCategory(raw).toLowerCase();
  if (key.includes("keynote")) return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (key.includes("future leader") || key.includes("leader")) {
    return "bg-violet-50 text-violet-700 border-violet-200";
  }
  if (key.includes("workshop") || key.includes("praktik")) {
    return "bg-amber-50 text-amber-800 border-amber-200";
  }
  if (key.includes("onboarding") || key.includes("new employee")) {
    return "bg-teal-50 text-teal-700 border-teal-200";
  }
  if (key.includes("sharing") || key.includes("refresh")) {
    return "bg-sky-50 text-sky-700 border-sky-200";
  }
  if (key.includes("training")) {
    return "bg-blue-50 text-blue-700 border-blue-200";
  }
  return "bg-slate-100 text-slate-700 border-slate-200";
}

/**
 * Menormalkan nama penandatangan sertifikat pemateri agar selalu valid
 * dan tidak menampilkan nama akun admin/issuer lama ("Hapsoro") sebagai fallback.
 */
export function normalizeTrainerCertSignerName(rawSigner?: string | null): string {
  const trimmed = String(rawSigner || "").trim();
  if (!trimmed || /\bhapsoro\b/i.test(trimmed)) {
    return CERT_DEFAULT_SIGNER_NAME;
  }
  return trimmed.toUpperCase();
}

/**
 * Menghitung nomor seri sertifikat pemateri berikutnya secara otomatis
 * dengan format NOMOR/SER-TCD/BULAN_ROMAWI/TAHUN (melanjutkan urutan tertinggi yang ada).
 */
export function computeNextTrainerCertSerial(
  existingCerts: ReadonlyArray<Pick<TrainerCertificationRecord, "certificateNumber">>,
  rawDate?: string | Date | null
): string {
  let maxSeq = CERT_SERIAL_BASE_SEQ;
  for (const item of existingCerts) {
    const m = String(item.certificateNumber || "")
      .trim()
      .match(/^(\d+)\/SER-TCD\//i);
    if (m) {
      const seq = Number(m[1]);
      if (Number.isInteger(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  return formatTrainerCertSerial(maxSeq + 1, rawDate);
}

function extractTrainerCertSerialSeq(certNumber?: string | null): number {
  const m = String(certNumber || "")
    .trim()
    .match(/^(\d+)\b/);
  if (!m) return -1;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) ? parsed : -1;
}

/**
 * Mengurutkan sertifikat berdasarkan No. Seri (angka depan) & Kode QR dari tertinggi ke terendah.
 */
export function compareTrainerCertSerialDesc(
  a: Pick<TrainerCertificationRecord, "certificateNumber" | "verificationCode" | "issuedAt" | "createdAt">,
  b: Pick<TrainerCertificationRecord, "certificateNumber" | "verificationCode" | "issuedAt" | "createdAt">
): number {
  const seqDiff =
    extractTrainerCertSerialSeq(b.certificateNumber) -
    extractTrainerCertSerialSeq(a.certificateNumber);
  if (seqDiff !== 0) return seqDiff;

  const numCmp = String(b.certificateNumber || "").localeCompare(
    String(a.certificateNumber || ""),
    undefined,
    { numeric: true, sensitivity: "base" }
  );
  if (numCmp !== 0) return numCmp;

  const qrCmp = String(b.verificationCode || "").localeCompare(
    String(a.verificationCode || ""),
    undefined,
    { numeric: true, sensitivity: "base" }
  );
  if (qrCmp !== 0) return qrCmp;

  return (
    String(b.issuedAt || "").localeCompare(String(a.issuedAt || "")) ||
    String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
  );
}

/**
 * 1600x900 widescreen background corner polygon layers calibrated
 * symmetrically to match the official Megavision / PT. Cemerlang Multimedia design.
 */
export const CERT_BG_POLYGONS: ReadonlyArray<{
  id: string;
  points: ReadonlyArray<[number, number]>;
  svgPath: string;
  colorHex: string;
}> = [
    // Left side (back-to-front order)
    {
      id: "left-navy",
      points: [
        [0, 570],
        [90, 570],
        [195, 802],
        [140, 900],
        [0, 900],
      ],
      svgPath: "M 0 570 L 90 570 L 195 802 L 140 900 L 0 900 Z",
      colorHex: "#004650",
    },
    {
      id: "left-teal",
      points: [
        [0, 405],
        [47, 405],
        [149, 583],
        [0, 835],
      ],
      svgPath: "M 0 405 L 47 405 L 149 583 L 0 835 Z",
      colorHex: "#00A282",
    },
    {
      id: "left-lime",
      points: [
        [0, 663],
        [74, 663],
        [160, 815],
        [113, 900],
        [0, 900],
      ],
      svgPath: "M 0 663 L 74 663 L 160 815 L 113 900 L 0 900 Z",
      colorHex: "#A4E473",
    },
    // Right side (mirrored symmetrically in back-to-front order)
    {
      id: "right-navy",
      points: [
        [1600, 570],
        [1510, 570],
        [1405, 802],
        [1460, 900],
        [1600, 900],
      ],
      svgPath: "M 1600 570 L 1510 570 L 1405 802 L 1460 900 L 1600 900 Z",
      colorHex: "#004650",
    },
    {
      id: "right-teal",
      points: [
        [1600, 405],
        [1553, 405],
        [1451, 583],
        [1600, 835],
      ],
      svgPath: "M 1600 405 L 1553 405 L 1451 583 L 1600 835 Z",
      colorHex: "#00A282",
    },
    {
      id: "right-lime",
      points: [
        [1600, 663],
        [1526, 663],
        [1440, 815],
        [1487, 900],
        [1600, 900],
      ],
      svgPath: "M 1600 663 L 1526 663 L 1440 815 L 1487 900 L 1600 900 Z",
      colorHex: "#A4E473",
    },
  ];

const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

/**
 * Formats ISO date (`YYYY-MM-DD`) cleanly into Indonesian calendar notation
 * such as `18 Desember 2026` or `18 DESEMBER 2026`.
 */
export function formatCertDateId(
  rawDate: string | undefined | null,
  options?: { uppercase?: boolean }
): string {
  const clean = String(rawDate || "").trim();
  if (!clean) return "-";
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let formatted = clean;
  if (isoMatch) {
    const year = isoMatch[1];
    const monthIdx = Math.max(0, Math.min(11, Number(isoMatch[2]) - 1));
    const day = Number(isoMatch[3]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) {
      formatted = `${day} ${MONTHS_ID[monthIdx]} ${year}`;
    }
  }
  return options?.uppercase ? formatted.toUpperCase() : formatted;
}

export interface ResolvedTrainerCertDisplay {
  organizationName: string;
  certificateSubtitle: string;
  certificateNumber: string;
  certificateNumberParenthesized: string;
  recipientName: string;
  positionTitle: string;
  materialUpper: string;
  trainingDateUpper: string;
  trainingDateFormatted: string;
  issuedDateFormatted: string;
  materialAndDateLine: string;
  roleStatement: string;
  programUpper: string;
  roleAndProgramLine: string;
  organizerLabel: string;
  organizerText: string;
  signerName: string;
  signerTitle: string;
  durationHours: number;
  programUrl?: string;
  showQrCode: boolean;
}

export function resolveTrainerCertDisplay(
  cert: TrainerCertificationRecord
): ResolvedTrainerCertDisplay {
  const organizationName =
    cert.organizationName?.trim() || CERT_DEFAULT_ORGANIZATION;
  const certificateSubtitle =
    cert.certificateSubtitle?.trim() || CERT_DEFAULT_SUBTITLE;
  const roleStatement =
    (cert.roleStatement?.trim() || CERT_DEFAULT_ROLE_STATEMENT).toUpperCase();
  const programUpper = (cert.programTitle || "TRAINING CENTER PROGRAM")
    .trim()
    .toUpperCase();
  const materialUpper = (cert.materialTitle || "SESI PELATIHAN TEKNIS")
    .trim()
    .toUpperCase();
  const trainingDateFormatted = formatCertDateId(cert.trainingDate);
  const trainingDateUpper = formatCertDateId(cert.trainingDate, { uppercase: true });
  const issuedDateFormatted = formatCertDateId(cert.issuedAt);
  const organizerText =
    cert.organizerText?.trim() || CERT_DEFAULT_ORGANIZER;
  const signerName = normalizeTrainerCertSignerName(cert.signerName);
  const signerTitle = cert.signerTitle?.trim() || CERT_DEFAULT_SIGNER_TITLE;
  const rawNumber = String(cert.certificateNumber || "").trim();
  const certificateNumberParenthesized =
    rawNumber.startsWith("(") && rawNumber.endsWith(")")
      ? rawNumber
      : rawNumber
        ? `(${rawNumber})`
        : "";

  return {
    organizationName,
    certificateSubtitle,
    certificateNumber: cert.certificateNumber,
    certificateNumberParenthesized,
    recipientName: cert.trainerName,
    positionTitle: cert.positionTitle || "",
    materialUpper,
    trainingDateUpper,
    trainingDateFormatted,
    issuedDateFormatted,
    materialAndDateLine: `${materialUpper}  —  (${trainingDateUpper})`,
    roleStatement,
    programUpper,
    roleAndProgramLine: `${roleStatement} ${programUpper}`,
    organizerLabel: "Organized by:",
    organizerText,
    signerName,
    signerTitle,
    durationHours: Math.max(0, Number(cert.durationHours || 0)),
    programUrl: cert.programUrl,
    showQrCode: cert.showQrCode !== false,
  };
}

/**
 * Header kolom resmi Template Bulk Sertifikat Pemateri (1-to-1 dengan Tabel Bulk pada `/certifications/bulk`).
 */
export const BULK_TRAINER_CERT_TEMPLATE_HEADERS = [
  "Urutan",
  "Nama Pemateri",
  "Kategori",
  "Nama Program",
  "Judul",
  "Tanggal Pematerian",
  "Tanggal Terbit",
  "QR Code",
] as const;

export function buildBulkTrainerCertTemplateRows(
  defaultQrOn = true,
  defaultCategory = CERT_DEFAULT_CATEGORY
): string[][] {
  const qrLabel = defaultQrOn ? "ON" : "OFF";
  const cat = normalizeTrainerCertCategory(defaultCategory);
  return [
    ["1", "", cat, "", "", "", "", qrLabel],
    ["2", "", cat, "", "", "", "", qrLabel],
  ];
}

export function normalizeBulkCertSpreadsheetDate(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";

  const ymd = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s].*)?$/);
  if (ymd) {
    const [, yyyy, mm, dd] = ymd;
    return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  // Excel serial date number (epoch 1899-12-30, e.g. 46385 -> 2026-12-29)
  if (/^\d{4,6}(?:\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 90000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000;
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().slice(0, 10);
      }
    }
  }

  // Indonesian text month (e.g. "29 Desember 2026")
  const idMatch = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (idMatch) {
    const [, dd, monthWord, yyyy] = idMatch;
    const monthIdx = MONTHS_ID.findIndex(
      (m) => m.toLowerCase() === monthWord.trim().toLowerCase()
    );
    if (monthIdx >= 0) {
      return `${yyyy}-${String(monthIdx + 1).padStart(2, "0")}-${dd.padStart(2, "0")}`;
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const yr = parsed.getUTCFullYear();
    if (yr >= 1970 && yr <= 2100) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return "";
}

export function parseBulkCertQrCell(
  raw: string | undefined,
  fallback: boolean
): boolean {
  const clean = String(raw || "").trim().toLowerCase();
  if (!clean) return fallback;
  if (["0", "false", "no", "off", "nonaktif", "tidak"].includes(clean)) return false;
  if (["1", "true", "yes", "on", "aktif", "ya"].includes(clean)) return true;
  return fallback;
}

export interface ParsedBulkTrainerCertRow {
  orderIndex: number | null;
  trainerName: string;
  category: string;
  programTitle: string;
  materialTitle: string;
  trainingDate: string;
  issuedAt: string;
  showQrCode: boolean;
}

export function parseBulkTrainerCertSheetRows(
  rawRowsInput: string[][],
  options: { defaultQrOn: boolean; defaultIssuedAt: string; defaultCategory?: string }
): ParsedBulkTrainerCertRow[] {
  const nonEmptyRows = rawRowsInput.filter((r) =>
    r.some((cell) => String(cell || "").trim() !== "")
  );
  if (nonEmptyRows.length === 0) return [];

  const firstHeader = nonEmptyRows[0].map((c) => String(c || "").trim().toLowerCase());
  const hasHeader =
    firstHeader.some((h) => h.includes("pemateri") || h.includes("urutan")) &&
    firstHeader.some(
      (h) => h.includes("program") || h.includes("judul") || h.includes("materi")
    );

  let orderIdx = -1;
  let trainerIdx = 0;
  let categoryIdx = -1;
  let programIdx = 1;
  let titleIdx = 2;
  let trainingDateIdx = 3;
  let issuedAtIdx = 4;
  let qrIdx = 5;

  if (hasHeader) {
    orderIdx = firstHeader.findIndex(
      (h) =>
        h.includes("urutan") ||
        h === "no" ||
        h === "no." ||
        (h.includes("nomor") && !h.includes("seri"))
    );
    firstHeader.forEach((h, i) => {
      if (i === orderIdx) return;
      if (h.includes("pematerian") || h.includes("pelaksanaan")) {
        trainingDateIdx = i;
      } else if (h.includes("terbit")) {
        issuedAtIdx = i;
      } else if (h.includes("kategori") || h.includes("category")) {
        categoryIdx = i;
      } else if (h.includes("pemateri") || h === "nama") {
        trainerIdx = i;
      } else if (h.includes("program")) {
        programIdx = i;
      } else if (h.includes("judul") || h.includes("materi")) {
        titleIdx = i;
      } else if (h.includes("qr")) {
        qrIdx = i;
      }
    });
  } else {
    // Auto-detect headerless 8-column (`Urutan`, `Nama Pemateri`, `Kategori`, ...),
    // legacy 7-column (`Urutan`, `Nama Pemateri`, ...), or legacy 6-column layout.
    const firstCol = String(nonEmptyRows[0][0] || "").trim();
    if (/^\d{1,4}$/.test(firstCol) && nonEmptyRows[0].length >= 8) {
      orderIdx = 0;
      trainerIdx = 1;
      categoryIdx = 2;
      programIdx = 3;
      titleIdx = 4;
      trainingDateIdx = 5;
      issuedAtIdx = 6;
      qrIdx = 7;
    } else if (/^\d{1,4}$/.test(firstCol) && nonEmptyRows[0].length >= 5) {
      orderIdx = 0;
      trainerIdx = 1;
      programIdx = 2;
      titleIdx = 3;
      trainingDateIdx = 4;
      issuedAtIdx = 5;
      qrIdx = 6;
    }
  }

  const dataRows = hasHeader ? nonEmptyRows.slice(1) : nonEmptyRows;
  const fallbackCategory = normalizeTrainerCertCategory(options.defaultCategory);
  const parsed: Array<ParsedBulkTrainerCertRow & { originalIdx: number }> = [];

  dataRows.forEach((r, idx) => {
    const trainerName = String(r[trainerIdx] || "").trim();
    const category =
      categoryIdx >= 0 && String(r[categoryIdx] || "").trim()
        ? normalizeTrainerCertCategory(String(r[categoryIdx]))
        : fallbackCategory;
    const programTitle = String(r[programIdx] || "").trim();
    const materialTitle = String(r[titleIdx] || "").trim();
    const trainingDate = normalizeBulkCertSpreadsheetDate(
      String(r[trainingDateIdx] || "")
    );
    const issuedAt =
      normalizeBulkCertSpreadsheetDate(String(r[issuedAtIdx] || "")) ||
      options.defaultIssuedAt;
    const showQrCode = parseBulkCertQrCell(
      qrIdx >= 0 ? r[qrIdx] : undefined,
      options.defaultQrOn
    );

    if (!trainerName && !programTitle && !materialTitle && !trainingDate) {
      return;
    }

    const rawOrder = orderIdx >= 0 ? String(r[orderIdx] || "").trim() : "";
    const parsedOrderNum = /^\d+$/.test(rawOrder) ? Number(rawOrder) : null;

    parsed.push({
      orderIndex:
        parsedOrderNum !== null && Number.isFinite(parsedOrderNum)
          ? parsedOrderNum
          : null,
      trainerName,
      category,
      programTitle,
      materialTitle,
      trainingDate,
      issuedAt,
      showQrCode,
      originalIdx: idx,
    });
  });

  if (parsed.some((row) => row.orderIndex !== null)) {
    parsed.sort((a, b) => {
      const aOrd = a.orderIndex ?? Number.MAX_SAFE_INTEGER;
      const bOrd = b.orderIndex ?? Number.MAX_SAFE_INTEGER;
      if (aOrd !== bOrd) return aOrd - bOrd;
      return a.originalIdx - b.originalIdx;
    });
  }

  return parsed.map(({ originalIdx: _ignore, ...rest }) => rest);
}
