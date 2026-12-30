"use client";

import type { TrainerCertificationRecord } from "./lms-types";
import {
  CERT_BG_POLYGONS,
  CERT_CANVAS_HEIGHT,
  CERT_CANVAS_WIDTH,
  resolveTrainerCertDisplay,
} from "./certificate-format";
import { generateQrMatrix } from "./qr-code";

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !cur) {
      cur = test;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export async function renderTrainerCertificateToPngDataUrl(
  cert: TrainerCertificationRecord,
  originUrl?: string
): Promise<{ dataUrl: string; width: number; height: number }> {
  const canvas = document.createElement("canvas");
  canvas.width = CERT_CANVAS_WIDTH;
  canvas.height = CERT_CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context tidak tersedia.");
  }

  const d = resolveTrainerCertDisplay(cert);
  const origin =
    originUrl || (typeof window !== "undefined" ? window.location.origin : "");
  const verifyUrl = origin
    ? `${origin}/certifications/verify?code=${encodeURIComponent(cert.verificationCode)}`
    : `/certifications/verify?code=${encodeURIComponent(cert.verificationCode)}`;

  // 1. Clean White Base + Geometric Chevron Polygons
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, CERT_CANVAS_WIDTH, CERT_CANVAS_HEIGHT);

  for (const poly of CERT_BG_POLYGONS) {
    if (!poly.points.length) continue;
    ctx.beginPath();
    ctx.moveTo(poly.points[0][0], poly.points[0][1]);
    for (let i = 1; i < poly.points.length; i += 1) {
      ctx.lineTo(poly.points[i][0], poly.points[i][1]);
    }
    ctx.closePath();
    ctx.fillStyle = poly.colorHex;
    ctx.fill();
  }

  // 2. Top-Left Official MEGAVISION Logo + Organization Name
  const logoImg = await loadImageSafe("/megavision-logo.png");
  let orgTextX = 56;
  if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
    const logoH = 64;
    const logoW = Math.round(logoH * (logoImg.naturalWidth / logoImg.naturalHeight));
    ctx.drawImage(logoImg, 54, 42, logoW, logoH);
    orgTextX = 54 + logoW + 22;
  } else {
    ctx.fillStyle = "#0F172A";
    ctx.font = "800 22px Inter, Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("MEGAVISION", 54, 72);
    orgTextX = 220;
  }

  ctx.fillStyle = "#0F172A";
  ctx.font = "700 22px Inter, Arial, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(d.organizationName, orgTextX, 70);

  // 3. Top-Right Subtitle & Certificate Number (centered italic)
  const rightCenterX = CERT_CANVAS_WIDTH - 220;
  ctx.textAlign = "center";
  ctx.fillStyle = "#0F172A";
  ctx.font = "italic 500 20px Inter, Arial, sans-serif";
  ctx.fillText(d.certificateSubtitle, rightCenterX, 54);
  ctx.font = "italic 500 18px Inter, Arial, sans-serif";
  ctx.fillText(d.certificateNumberParenthesized, rightCenterX, 82);

  // 4. Center Hero: CERTIFICATE
  ctx.textAlign = "center";
  ctx.fillStyle = "#000000";
  ctx.font = "900 72px 'Plus Jakarta Sans', Inter, Arial, sans-serif";
  ctx.fillText("CERTIFICATE", CERT_CANVAS_WIDTH / 2, 184);

  // 5. Recipient Name
  ctx.fillStyle = "#020617";
  ctx.font = "700 44px 'Plus Jakarta Sans', Inter, Arial, sans-serif";
  ctx.fillText(d.recipientName, CERT_CANVAS_WIDTH / 2, 392);

  // 6. Symmetrical Ornamental Flourish Rule
  const ruleCenter = CERT_CANVAS_WIDTH / 2;
  const ruleY = 428;
  ctx.strokeStyle = "#0F172A";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(ruleCenter - 275, ruleY);
  ctx.lineTo(ruleCenter + 275, ruleY);
  ctx.stroke();

  const drawDiamond = (cx: number, cy: number, rx: number, ry: number) => {
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy);
    ctx.lineTo(cx, cy - ry);
    ctx.lineTo(cx + rx, cy);
    ctx.lineTo(cx, cy + ry);
    ctx.closePath();
    ctx.fillStyle = "#0F172A";
    ctx.fill();
  };
  drawDiamond(ruleCenter, ruleY, 7, 5);
  drawDiamond(ruleCenter - 280, ruleY, 8, 5.5);
  drawDiamond(ruleCenter + 280, ruleY, 8, 5.5);
  drawDiamond(ruleCenter - 315, ruleY, 18, 4.5);
  drawDiamond(ruleCenter + 315, ruleY, 18, 4.5);

  // 7. Topic Headline, Training Date (separate line so date never wraps awkwardly), & Role/Program
  ctx.fillStyle = "#020617";
  ctx.font = "700 22px 'Plus Jakarta Sans', Inter, Arial, sans-serif";
  const materialLines = wrapCanvasLines(ctx, d.materialUpper, 1140).slice(0, 2);
  let textY = 462;
  for (const line of materialLines) {
    ctx.fillText(line, CERT_CANVAS_WIDTH / 2, textY);
    textY += 29;
  }

  ctx.fillStyle = "#0F172A";
  ctx.font = "700 19.5px 'Plus Jakarta Sans', Inter, Arial, sans-serif";
  ctx.fillText(`(${d.trainingDateUpper})`, CERT_CANVAS_WIDTH / 2, textY);
  textY += 30;

  ctx.fillStyle = "#0F172A";
  ctx.font = "500 20px Inter, Arial, sans-serif";
  const roleLines = wrapCanvasLines(ctx, d.roleAndProgramLine, 1160).slice(0, 2);
  for (const line of roleLines) {
    ctx.fillText(line, CERT_CANVAS_WIDTH / 2, textY);
    textY += 26;
  }

  // 8. Organizer + Issued Date + Signer Signature Block
  ctx.fillStyle = "#0F172A";
  ctx.font = "500 17px Inter, Arial, sans-serif";
  ctx.fillText(d.organizerLabel, CERT_CANVAS_WIDTH / 2, 608);
  ctx.font = "600 18px Inter, Arial, sans-serif";
  ctx.fillText(d.organizerText, CERT_CANVAS_WIDTH / 2, 634);
  ctx.font = "500 17px Inter, Arial, sans-serif";
  ctx.fillText(`(${d.issuedDateFormatted})`, CERT_CANVAS_WIDTH / 2, 660);

  ctx.fillStyle = "#020617";
  ctx.font = "700 21px 'Plus Jakarta Sans', Inter, Arial, sans-serif";
  ctx.fillText(d.signerName, CERT_CANVAS_WIDTH / 2, 796);
  ctx.strokeStyle = "#0F172A";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(CERT_CANVAS_WIDTH / 2 - 145, 814);
  ctx.lineTo(CERT_CANVAS_WIDTH / 2 + 145, 814);
  ctx.stroke();
  ctx.fillStyle = "#1E293B";
  ctx.font = "italic 500 18px Inter, Arial, sans-serif";
  ctx.fillText(d.signerTitle, CERT_CANVAS_WIDTH / 2, 836);

  // 9. Bottom-Right QR Verification Card (clear of mirrored right chevron x >= 1405)
  if (d.showQrCode) {
    const qr = generateQrMatrix(verifyUrl);
    const qrDrawSize = 110;
    const qrOriginX = 1258;
    const qrOriginY = 708;
    const boxPadX = 10;
    const boxX = qrOriginX - boxPadX;
    const boxY = qrOriginY - 8;
    const boxW = qrDrawSize + boxPadX * 2;
    const boxH = qrDrawSize + 44;

    ctx.fillStyle = "rgba(255,255,255,0.96)";
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 10);
    ctx.fill();
    ctx.stroke();

    const totalCells = qr.size + 4;
    const cellSize = qrDrawSize / totalCells;
    ctx.fillStyle = "#0F172A";
    for (let r = 0; r < qr.size; r += 1) {
      for (let c = 0; c < qr.size; c += 1) {
        if (qr.modules[r][c]) {
          ctx.fillRect(
            qrOriginX + (c + 2) * cellSize,
            qrOriginY + (r + 2) * cellSize,
            Math.ceil(cellSize),
            Math.ceil(cellSize)
          );
        }
      }
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#0F172A";
    ctx.font = "700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(cert.verificationCode, qrOriginX + qrDrawSize / 2, qrOriginY + qrDrawSize + 13);
    ctx.fillStyle = "#64748B";
    ctx.font = "500 9.5px Inter, Arial, sans-serif";
    ctx.fillText("Scan QR Verifikasi", qrOriginX + qrDrawSize / 2, qrOriginY + qrDrawSize + 27);
  }

  // 10. Revoked Watermark if applicable
  if (cert.status === "revoked") {
    ctx.fillStyle = "rgba(255, 241, 242, 0.92)";
    ctx.strokeStyle = "#BE123C";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(CERT_CANVAS_WIDTH / 2 - 360, CERT_CANVAS_HEIGHT / 2 - 58, 720, 116, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#9F1239";
    ctx.font = "800 28px Inter, Arial, sans-serif";
    ctx.fillText("REVOKED • SERTIFIKAT DIBATALKAN", CERT_CANVAS_WIDTH / 2, CERT_CANVAS_HEIGHT / 2 - 12);
    ctx.font = "500 15px Inter, Arial, sans-serif";
    ctx.fillText(
      `Alasan: ${cert.revokedReason || "-"} (${cert.revokedAt?.slice(0, 10) || "-"})`,
      CERT_CANVAS_WIDTH / 2,
      CERT_CANVAS_HEIGHT / 2 + 24
    );
  }

  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: CERT_CANVAS_WIDTH,
    height: CERT_CANVAS_HEIGHT,
  };
}

export function buildTrainerCertFilename(
  cert: Pick<TrainerCertificationRecord, "certificateNumber" | "trainerName">,
  ext: "png" | "pdf" = "png"
): string {
  const safeNum = String(cert.certificateNumber || "sertifikat")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const safeName = String(cert.trainerName || "pemateri")
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `Sertifikat-${safeNum}${safeName ? `-${safeName}` : ""}.${ext}`;
}

export function triggerPngDownload(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(",");
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

const ZIP_CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function zipCrc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = ZIP_CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function zipU16(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff];
}

function zipU32(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

/**
 * Pure zero-dependency binary ZIP (STORE method) for bundling multiple PNG certificates
 * into one browser download so Chrome never blocks automatic downloads 2..N.
 */
export function buildBinaryZipStore(
  entries: Array<{ name: string; bytes: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  const usedNames = new Set<string>();

  for (const entry of entries) {
    let safeName = entry.name.replace(/[\\/:*?"<>|]+/g, "-");
    if (usedNames.has(safeName.toLowerCase())) {
      const dot = safeName.lastIndexOf(".");
      const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
      const ext = dot > 0 ? safeName.slice(dot) : "";
      let k = 2;
      while (usedNames.has(`${stem}-${k}${ext}`.toLowerCase())) k += 1;
      safeName = `${stem}-${k}${ext}`;
    }
    usedNames.add(safeName.toLowerCase());

    const nameBytes = encoder.encode(safeName);
    const dataBytes = entry.bytes;
    const crc = zipCrc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04,
      ...zipU16(20),
      ...zipU16(0x0800),
      ...zipU16(0),
      ...zipU16(0),
      ...zipU16(0x5421),
      ...zipU32(crc),
      ...zipU32(size),
      ...zipU32(size),
      ...zipU16(nameBytes.length),
      ...zipU16(0),
      ...nameBytes,
    ]);
    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array([
      0x50, 0x4b, 0x01, 0x02,
      ...zipU16(20),
      ...zipU16(20),
      ...zipU16(0x0800),
      ...zipU16(0),
      ...zipU16(0),
      ...zipU16(0x5421),
      ...zipU32(crc),
      ...zipU32(size),
      ...zipU32(size),
      ...zipU16(nameBytes.length),
      ...zipU16(0),
      ...zipU16(0),
      ...zipU16(0),
      ...zipU16(0),
      ...zipU32(0),
      ...zipU32(offset),
      ...nameBytes,
    ]);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const endRecord = new Uint8Array([
    0x50, 0x4b, 0x05, 0x06,
    ...zipU16(0),
    ...zipU16(0),
    ...zipU16(entries.length),
    ...zipU16(entries.length),
    ...zipU32(centralSize),
    ...zipU32(offset),
    ...zipU16(0),
  ]);

  const out = new Uint8Array(offset + centralSize + endRecord.length);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(endRecord, pos);
  return out;
}

export function downloadBinaryEntriesAsZip(
  items: Array<{ bytes: Uint8Array; filename: string }>,
  zipFilename: string
): boolean {
  if (!items.length) return false;
  const entries = items.map((item) => ({
    name: item.filename,
    bytes: item.bytes,
  }));
  const zipBytes = buildBinaryZipStore(entries);
  const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: "application/zip" });
  triggerBlobDownload(blob, zipFilename);
  return true;
}

export function triggerPdfDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes.slice().buffer], { type: "application/pdf" });
  triggerBlobDownload(blob, filename);
}

export function downloadTrainerCertificatesAsZip(
  items: Array<{ dataUrl: string; filename: string }>,
  zipFilename: string
): boolean {
  if (!items.length) return false;
  return downloadBinaryEntriesAsZip(
    items.map((item) => ({
      bytes: dataUrlToUint8Array(item.dataUrl),
      filename: item.filename,
    })),
    zipFilename
  );
}

export async function fetchTrainerCertificatePdfBytes(
  certId: string
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
  try {
    const res = await fetch(
      `/api/trainer-certificates/${encodeURIComponent(certId)}/pdf`,
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      }
    );
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: json.error || `Gagal mengunduh PDF (HTTP ${res.status}).` };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (
      bytes.length < 5 ||
      bytes[0] !== 0x25 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x44 ||
      bytes[3] !== 0x46 ||
      bytes[4] !== 0x2d
    ) {
      return { ok: false, error: "File PDF yang diterima dari server tidak valid." };
    }
    return { ok: true, bytes };
  } catch {
    return { ok: false, error: "Gagal terhubung ke server saat mengunduh PDF." };
  }
}

export async function downloadTrainerCertificatePdf(
  certId: string,
  filename: string
): Promise<{ ok: boolean; error?: string }> {
  const out = await fetchTrainerCertificatePdfBytes(certId);
  if (!out.ok) return out;
  triggerPdfDownload(out.bytes, filename);
  return { ok: true };
}
