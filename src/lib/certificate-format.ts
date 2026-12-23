import type { TrainerCertificationRecord } from "./lms-types";

export const CERT_CANVAS_WIDTH = 1600;
export const CERT_CANVAS_HEIGHT = 900;

export const CERT_PDF_WIDTH = 960;
export const CERT_PDF_HEIGHT = 540;

export const CERT_DEFAULT_ORGANIZATION = "PT. Cemerlang Multimedia";
export const CERT_DEFAULT_SUBTITLE = "Certificate of Completion";
export const CERT_DEFAULT_ROLE_STATEMENT = "AS THE KEYNOTE SPEAKER IN";
export const CERT_DEFAULT_ORGANIZER = "Training Center Department – PT Cemerlang Multimedia";
export const CERT_DEFAULT_SIGNER_NAME = "DEMAZ HADI";
export const CERT_DEFAULT_SIGNER_TITLE = "Training Center Manager";
export const CERT_SERIAL_BASE_SEQ = 63;
export const CERT_SERIAL_SERIES_SUFFIX = "SER-TCD/11/2026";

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
 * dengan basis 063/SER-TCD/11/2026 sehingga dimulai dari 064/SER-TCD/11/2026.
 */
export function computeNextTrainerCertSerial(
  existingCerts: ReadonlyArray<Pick<TrainerCertificationRecord, "certificateNumber">>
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
  return `${String(maxSeq + 1).padStart(3, "0")}/${CERT_SERIAL_SERIES_SUFFIX}`;
}

/**
 * 1600x900 widescreen background corner polygon layers calibrated
 * to match the official Megavision / PT. Cemerlang Multimedia design.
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
        [196, 805],
        [142, 900],
        [0, 900],
      ],
      svgPath: "M 0 570 L 90 570 L 196 805 L 142 900 L 0 900 Z",
      colorHex: "#073E4B",
    },
    {
      id: "left-teal",
      points: [
        [0, 405],
        [46, 405],
        [148, 582],
        [0, 835],
      ],
      svgPath: "M 0 405 L 46 405 L 148 582 L 0 835 Z",
      colorHex: "#009975",
    },
    {
      id: "left-lime",
      points: [
        [0, 662],
        [84, 662],
        [162, 818],
        [114, 900],
        [0, 900],
      ],
      svgPath: "M 0 662 L 84 662 L 162 818 L 114 900 L 0 900 Z",
      colorHex: "#A2D45E",
    },
    // Right side (back-to-front order)
    {
      id: "right-navy",
      points: [
        [1600, 635],
        [1525, 635],
        [1460, 805],
        [1515, 900],
        [1600, 900],
      ],
      svgPath: "M 1600 635 L 1525 635 L 1460 805 L 1515 900 L 1600 900 Z",
      colorHex: "#073E4B",
    },
    {
      id: "right-teal",
      points: [
        [1600, 405],
        [1554, 405],
        [1446, 582],
        [1562, 778],
        [1600, 762],
      ],
      svgPath: "M 1600 405 L 1554 405 L 1446 582 L 1562 778 L 1600 762 Z",
      colorHex: "#009975",
    },
    {
      id: "right-lime",
      points: [
        [1600, 680],
        [1492, 872],
        [1508, 900],
        [1600, 900],
      ],
      svgPath: "M 1600 680 L 1492 872 L 1508 900 L 1600 900 Z",
      colorHex: "#A2D45E",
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

  return {
    organizationName,
    certificateSubtitle,
    certificateNumber: cert.certificateNumber,
    recipientName: cert.trainerName,
    positionTitle: cert.positionTitle || "Trainer / Pemateri",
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
    durationHours: Math.max(1, Number(cert.durationHours || 1)),
    programUrl: cert.programUrl,
  };
}
