import fs from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { generateQrMatrix } from "./qr-code";
import {
  CERT_BG_POLYGONS,
  CERT_CANVAS_WIDTH,
  CERT_PDF_HEIGHT,
  CERT_PDF_WIDTH,
  formatCertDateId,
} from "./certificate-format";
import {
  computeEntryMetrics,
  formatShortSessionDateId,
  normalizeScoringConfig,
  type ParticipantComputedMetrics,
  type ParticipantReportEntry,
  type ParticipantReportProgram,
  type ParticipantReportSession,
} from "./participant-reports-types";

function hexToRgb(hex: string) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function toWinAnsiSafe(input: string | undefined | null, fallback = "-"): string {
  const raw = String(input || "").trim();
  if (!raw) return fallback;
  return (
    raw
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2022/g, "*")
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
      .replace(/\s+/g, " ")
      .trim() || fallback
  );
}

function wrapTextLines(text: string, maxCharsPerLine: number): string[] {
  const clean = toWinAnsiSafe(text, "");
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) current = w;
    else if (current.length + 1 + w.length <= maxCharsPerLine) current += ` ${w}`;
    else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function truncateTextToWidth(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string {
  const clean = toWinAnsiSafe(text, "-");
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let trimmed = clean;
  while (trimmed.length > 3 && font.widthOfTextAtSize(`${trimmed}...`, size) > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

function drawCenteredText(
  page: PDFPage,
  pageWidth: number,
  text: string,
  y: number,
  size: number,
  font: PDFFont,
  color: ReturnType<typeof rgb>
) {
  const safe = toWinAnsiSafe(text, "");
  if (!safe) return;
  const w = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, { x: (pageWidth - w) / 2, y, size, font, color });
}

function loadLogoBytes(): Uint8Array | null {
  try {
    const logoPath = path.join(process.cwd(), "public", "megavision-logo.png");
    if (fs.existsSync(logoPath)) return fs.readFileSync(logoPath);
  } catch {
    // ignore
  }
  return null;
}

/* ============================================================================
 * 1. PARTICIPANT CERTIFICATE PDF (16:9 Widescreen — 960 x 540 pt)
 * ========================================================================== */
export async function generateParticipantCertificatePdfBytes(params: {
  program: ParticipantReportProgram;
  entry: ParticipantReportEntry;
  metrics: ParticipantComputedMetrics;
  verifyUrl: string;
}): Promise<Uint8Array> {
  const { program, entry, metrics, verifyUrl } = params;
  const cfg = normalizeScoringConfig(program.scoringConfig);
  const isRevoked = entry.certificateStatus === "revoked";

  const pdfDoc = await PDFDocument.create();
  const pageWidth = CERT_PDF_WIDTH;
  const pageHeight = CERT_PDF_HEIGHT;
  const page = pdfDoc.addPage([pageWidth, pageHeight]);

  const fontSans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontSansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSansOblique = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontMono = await pdfDoc.embedFont(StandardFonts.CourierBold);

  const slate900 = rgb(15 / 255, 23 / 255, 42 / 255);
  const slate700 = rgb(51 / 255, 65 / 255, 85 / 255);
  const slate600 = rgb(71 / 255, 85 / 255, 105 / 255);
  const slate300 = rgb(203 / 255, 213 / 255, 225 / 255);
  const emerald800 = rgb(6 / 255, 95 / 255, 70 / 255);
  const emerald50 = rgb(236 / 255, 253 / 255, 245 / 255);
  const emerald200 = rgb(167 / 255, 243 / 255, 208 / 255);
  const rose700 = rgb(190 / 255, 18 / 255, 60 / 255);

  // Layer 0: Clean White + Official Symmetrical 16:9 Corner Polygons
  page.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(1, 1, 1) });
  const bgScale = pageWidth / CERT_CANVAS_WIDTH;
  for (const poly of CERT_BG_POLYGONS) {
    page.drawSvgPath(poly.svgPath, {
      x: 0,
      y: pageHeight,
      scale: bgScale,
      color: hexToRgb(poly.colorHex),
    });
  }

  // Layer 1: Header (Logo + Org left, Subtitle + Serial right)
  let orgTextX = 36;
  const logoBytes = loadLogoBytes();
  if (logoBytes) {
    try {
      const embeddedLogo = await pdfDoc.embedPng(logoBytes);
      const targetH = 38;
      const targetW = Math.round(targetH * (embeddedLogo.width / embeddedLogo.height));
      page.drawImage(embeddedLogo, { x: 34, y: pageHeight - 56, width: targetW, height: targetH });
      orgTextX = 34 + targetW + 14;
    } catch {
      page.drawText("MEGAVISION", { x: 36, y: pageHeight - 40, size: 15, font: fontSansBold, color: slate900 });
      orgTextX = 148;
    }
  }
  page.drawText(toWinAnsiSafe(cfg.organizationName), {
    x: orgTextX,
    y: pageHeight - 41,
    size: 13.5,
    font: fontSansBold,
    color: slate900,
  });

  const rightCenterX = pageWidth - 132;
  const subText = toWinAnsiSafe(cfg.certificateSubtitle);
  page.drawText(subText, {
    x: rightCenterX - fontSansOblique.widthOfTextAtSize(subText, 12.5) / 2,
    y: pageHeight - 36,
    size: 12.5,
    font: fontSansOblique,
    color: slate900,
  });
  const certNumLabel = entry.certificateNumber ? `(${entry.certificateNumber})` : "(DRAFT PREVIEW)";
  const certNumSafe = toWinAnsiSafe(certNumLabel);
  page.drawText(certNumSafe, {
    x: rightCenterX - fontSansOblique.widthOfTextAtSize(certNumSafe, 11.5) / 2,
    y: pageHeight - 52,
    size: 11.5,
    font: fontSansOblique,
    color: slate700,
  });

  // Title
  drawCenteredText(page, pageWidth, "CERTIFICATE", pageHeight - 122, 46, fontSansBold, rgb(0, 0, 0));

  // Recipient Name (dynamically scaled so long names fit comfortably)
  const recipientSafe = toWinAnsiSafe(entry.fullName, "Nama Peserta");
  let nameSize = 31;
  while (nameSize > 17 && fontSansBold.widthOfTextAtSize(recipientSafe, nameSize) > 650) {
    nameSize -= 1;
  }
  drawCenteredText(page, pageWidth, recipientSafe, pageHeight - 208, nameSize, fontSansBold, slate900);

  // Ornamental Divider
  const dividerWidth = 440;
  const dividerScale = dividerWidth / 640;
  const divX = (pageWidth - dividerWidth) / 2;
  const divY = pageHeight - 224;
  page.drawLine({
    start: { x: divX + 65 * dividerScale, y: divY - 12 * dividerScale },
    end: { x: divX + 575 * dividerScale, y: divY - 12 * dividerScale },
    thickness: 1.1,
    color: slate900,
  });
  page.drawSvgPath(
    "M 18 12 Q 30 7 42 12 Q 52 16 64 12 Q 52 8 42 12 Q 30 17 18 12 Z M 56 12 L 63 8 L 70 12 L 63 16 Z",
    { x: divX, y: divY, scale: dividerScale, color: slate900 }
  );
  page.drawSvgPath("M 315 12 L 320 8 L 325 12 L 320 16 Z", {
    x: divX,
    y: divY,
    scale: dividerScale,
    color: slate900,
  });
  page.drawSvgPath(
    "M 570 12 L 577 8 L 584 12 L 577 16 Z M 622 12 Q 610 7 598 12 Q 588 16 576 12 Q 588 8 598 12 Q 610 17 622 12 Z",
    { x: divX, y: divY, scale: dividerScale, color: slate900 }
  );

  // Job Level / SO sub-line
  const subIdentityParts = [entry.jobLevel, entry.soName ? `SO ${entry.soName}` : ""].filter(Boolean);
  let cursorY = pageHeight - 246;
  if (subIdentityParts.length > 0) {
    drawCenteredText(page, pageWidth, subIdentityParts.join("  •  "), cursorY, 10.5, fontSans, slate600);
    cursorY -= 19;
  }

  // Role Statement + Program Title
  drawCenteredText(page, pageWidth, cfg.roleStatement.toUpperCase(), cursorY, 10.5, fontSansBold, slate700);
  cursorY -= 18;
  const programLines = wrapTextLines((program.subtitle || program.title).toUpperCase(), 62).slice(0, 2);
  for (const line of programLines) {
    drawCenteredText(page, pageWidth, line, cursorY, 12.5, fontSansBold, slate900);
    cursorY -= 16;
  }

  // Clean Score Pill (Final Score + Category + Status)
  const pillText = toWinAnsiSafe(
    `FINAL SCORE: ${metrics.finalScore.toFixed(1)} / 100   |   ${metrics.category.toUpperCase()}   |   STATUS: ${metrics.status.toUpperCase()}`
  );
  const pillW = Math.max(290, fontSansBold.widthOfTextAtSize(pillText, 9.5) + 32);
  const pillX = (pageWidth - pillW) / 2;
  const pillY = cursorY - 12;
  page.drawRectangle({
    x: pillX,
    y: pillY,
    width: pillW,
    height: 22,
    color: emerald50,
    borderColor: emerald200,
    borderWidth: 0.9,
  });
  drawCenteredText(page, pageWidth, pillText, pillY + 7.5, 9.5, fontSansBold, emerald800);

  // Organizer & Issue Date
  drawCenteredText(page, pageWidth, "Organized by:", 172, 9.8, fontSans, slate700);
  drawCenteredText(page, pageWidth, cfg.organizerText, 157, 10.5, fontSansBold, slate900);
  const issuedStr = entry.certificateIssuedAt
    ? formatCertDateId(entry.certificateIssuedAt)
    : formatCertDateId(new Date().toISOString().slice(0, 10));
  drawCenteredText(page, pageWidth, `(${issuedStr})`, 142, 9.8, fontSans, slate600);

  // Center Signature Block
  drawCenteredText(page, pageWidth, cfg.signerName, 64, 12, fontSansBold, slate900);
  page.drawLine({
    start: { x: pageWidth / 2 - 86, y: 57 },
    end: { x: pageWidth / 2 + 86, y: 57 },
    thickness: 1.1,
    color: slate900,
  });
  drawCenteredText(page, pageWidth, cfg.signerTitle, 42, 10.5, fontSansOblique, slate700);

  // Vector QR Code (bottom-right safe clearance inside chevron)
  if (entry.certificateShowQr && entry.certificateStatus !== "not_issued") {
    const qr = generateQrMatrix(verifyUrl);
    const qrDrawSize = 66;
    const qrOriginX = 760;
    const qrOriginY = 38;
    const totalCells = qr.size + 4;
    const cellSize = qrDrawSize / totalCells;

    page.drawRectangle({
      x: qrOriginX - 5,
      y: qrOriginY - 22,
      width: qrDrawSize + 10,
      height: qrDrawSize + 27,
      color: rgb(1, 1, 1),
      borderColor: slate300,
      borderWidth: 0.75,
    });
    for (let r = 0; r < qr.size; r += 1) {
      for (let c = 0; c < qr.size; c += 1) {
        if (qr.modules[r][c]) {
          page.drawRectangle({
            x: qrOriginX + (c + 2) * cellSize,
            y: qrOriginY + (qr.size - 1 - r + 2) * cellSize,
            width: cellSize + 0.08,
            height: cellSize + 0.08,
            color: slate900,
          });
        }
      }
    }
    const vText = toWinAnsiSafe(entry.verificationCode || "VERIFY");
    page.drawText(vText, {
      x: qrOriginX + (qrDrawSize - fontMono.widthOfTextAtSize(vText, 5.6)) / 2,
      y: qrOriginY - 12,
      size: 5.6,
      font: fontMono,
      color: slate700,
    });
    const scanText = "Scan Verifikasi";
    page.drawText(scanText, {
      x: qrOriginX + (qrDrawSize - fontSans.widthOfTextAtSize(scanText, 5.3)) / 2,
      y: qrOriginY - 19,
      size: 5.3,
      font: fontSans,
      color: slate600,
    });
  }

  if (isRevoked) {
    page.drawRectangle({
      x: pageWidth / 2 - 140,
      y: pageHeight / 2 - 22,
      width: 280,
      height: 44,
      color: rgb(1, 1, 1),
      borderColor: rose700,
      borderWidth: 2,
      opacity: 0.9,
    });
    drawCenteredText(page, pageWidth, "REVOKED / DIBATALKAN", pageHeight / 2 - 6, 18, fontSansBold, rose700);
  }

  return await pdfDoc.save();
}

/* ============================================================================
 * 2. PARTICIPANT RAPOR PDF (A4 Landscape — 841.89 x 595.28 pt)
 * ========================================================================== */
export async function generateParticipantRaportPdfBytes(params: {
  program: ParticipantReportProgram;
  sessions: ParticipantReportSession[];
  entry: ParticipantReportEntry;
  metrics?: ParticipantComputedMetrics;
  totalParticipants: number;
}): Promise<Uint8Array> {
  const { program, entry, totalParticipants } = params;
  const sortedSessions = [...params.sessions].sort((a, b) => a.sessionOrder - b.sessionOrder);
  const cfg = normalizeScoringConfig(program.scoringConfig);
  const computed = params.metrics || {
    ...computeEntryMetrics(entry, sortedSessions, cfg),
    rank: 1,
  };

  const pdfDoc = await PDFDocument.create();
  const pageWidth = 841.89; // A4 Landscape
  const pageHeight = 595.28;
  const marginX = 32;
  const contentW = pageWidth - marginX * 2;

  const fontSans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontSansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSansOblique = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const slate900 = rgb(15 / 255, 23 / 255, 42 / 255);
  const slate700 = rgb(51 / 255, 65 / 255, 85 / 255);
  const slate500 = rgb(100 / 255, 116 / 255, 139 / 255);
  const slate200 = rgb(226 / 255, 232 / 255, 240 / 255);
  const slate100 = rgb(241 / 255, 245 / 255, 249 / 255);
  const slate50 = rgb(248 / 255, 250 / 255, 252 / 255);
  const blue700 = rgb(29 / 255, 78 / 255, 216 / 255);
  const greenBg = rgb(220 / 255, 252 / 255, 231 / 255);
  const greenTxt = rgb(22 / 255, 101 / 255, 52 / 255);
  const amberBg = rgb(254 / 255, 243 / 255, 199 / 255);
  const amberTxt = rgb(146 / 255, 64 / 255, 14 / 255);
  const blueBg = rgb(219 / 255, 234 / 255, 254 / 255);
  const blueTxt = rgb(30 / 255, 64 / 255, 175 / 255);
  const roseBg = rgb(255 / 255, 241 / 255, 242 / 255);
  const roseTxt = rgb(190 / 255, 18 / 255, 60 / 255);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 30;

  // Header Banner
  const logoBytes = loadLogoBytes();
  let headerTextX = marginX;
  if (logoBytes) {
    try {
      const embeddedLogo = await pdfDoc.embedPng(logoBytes);
      const targetH = 30;
      const targetW = Math.round(targetH * (embeddedLogo.width / embeddedLogo.height));
      page.drawImage(embeddedLogo, { x: marginX, y: y - 26, width: targetW, height: targetH });
      headerTextX = marginX + targetW + 12;
    } catch {
      headerTextX = marginX;
    }
  }

  page.drawText("RAPOR HASIL PELATIHAN PESERTA", {
    x: headerTextX,
    y: y - 9,
    size: 14,
    font: fontSansBold,
    color: slate900,
  });
  page.drawText(
    toWinAnsiSafe(`${cfg.organizationName}  |  ${cfg.organizerText}`),
    { x: headerTextX, y: y - 23, size: 8.5, font: fontSans, color: slate500 }
  );

  // Right Program Code Badge
  const codeText = toWinAnsiSafe(program.programCode || "LMS-REPORT");
  const badgeW = Math.max(90, fontSansBold.widthOfTextAtSize(codeText, 8.5) + 18);
  page.drawRectangle({
    x: pageWidth - marginX - badgeW,
    y: y - 22,
    width: badgeW,
    height: 19,
    color: blueBg,
    borderColor: rgb(147 / 255, 197 / 255, 253 / 255),
    borderWidth: 0.7,
  });
  page.drawText(codeText, {
    x: pageWidth - marginX - badgeW + (badgeW - fontSansBold.widthOfTextAtSize(codeText, 8.5)) / 2,
    y: y - 15,
    size: 8.5,
    font: fontSansBold,
    color: blue700,
  });

  y -= 36;
  page.drawLine({ start: { x: marginX, y }, end: { x: pageWidth - marginX, y }, thickness: 1, color: slate200 });
  y -= 14;

  // Identity + Summary Box
  const infoBoxH = 68;
  page.drawRectangle({
    x: marginX,
    y: y - infoBoxH,
    width: contentW,
    height: infoBoxH,
    color: slate50,
    borderColor: slate200,
    borderWidth: 0.8,
  });

  const col1X = marginX + 12;
  const col2X = marginX + 275;
  const col3X = marginX + 545;

  const drawField = (x: number, fy: number, lbl: string, val: string, maxW = 240) => {
    page.drawText(lbl, { x, y: fy, size: 7.2, font: fontSansBold, color: slate500 });
    page.drawText(truncateTextToWidth(val, fontSansBold, 9.2, maxW), {
      x,
      y: fy - 11.5,
      size: 9.2,
      font: fontSansBold,
      color: slate900,
    });
  };

  drawField(col1X, y - 14, "NAMA PESERTA", entry.fullName);
  drawField(col1X, y - 41, "JOB LEVEL / POSISI", entry.jobLevel || "-");
  drawField(col2X, y - 14, "SYSTEM OPERASI (SO)", entry.soName || "-");
  drawField(col2X, y - 41, "PROGRAM PELATIHAN", program.subtitle || program.title);
  drawField(col3X, y - 14, "DEPARTEMEN TARGET", program.targetDepartment || "-");
  drawField(
    col3X,
    y - 41,
    "NO. SERTIFIKAT",
    entry.certificateNumber
      ? `${entry.certificateNumber} (${entry.certificateStatus})`
      : "Belum Diterbitkan"
  );

  y -= infoBoxH + 12;

  // KPI Strip (5 cards)
  const cards = [
    {
      label: `A. ${cfg.attendance.label.replace(/^A\.\s*/i, "")} (${cfg.attendance.weight}%)`,
      value: `${computed.attendance.averageScore.toFixed(1)}`,
      sub: `Avg Reality: ${computed.attendance.averageReality.toFixed(1)}%  |  Target ${cfg.attendance.target}`,
      bg: greenBg,
      fg: greenTxt,
    },
    {
      label: `B. ${cfg.participation.label.replace(/^B\.\s*/i, "")} (${cfg.participation.weight}%)`,
      value: `${computed.participation.averageScore.toFixed(1)}`,
      sub: `Avg Reality: ${computed.participation.averageReality.toFixed(1)}%  |  Target ${cfg.participation.target}`,
      bg: amberBg,
      fg: amberTxt,
    },
    {
      label: `C. ${cfg.knowledge.label.replace(/^C\.\s*/i, "")} (${cfg.knowledge.weight}%)`,
      value: `${computed.knowledge.averageScore.toFixed(1)}`,
      sub: `Avg Reality: ${computed.knowledge.averageReality.toFixed(1)}%  |  Target ${cfg.knowledge.target}`,
      bg: blueBg,
      fg: blueTxt,
    },
    {
      label: "FINAL SCORE (A+B+C)",
      value: `${computed.finalScore.toFixed(1)}`,
      sub: `Peringkat ${computed.rank} dari ${totalParticipants} peserta`,
      bg: slate100,
      fg: slate900,
    },
    {
      label: "KATEGORI & STATUS",
      value: `${computed.category}`,
      sub: `Status: ${computed.status} (KKM ${cfg.passingGrade})`,
      bg: computed.passed ? greenBg : roseBg,
      fg: computed.passed ? greenTxt : roseTxt,
    },
  ];

  const gap = 8;
  const cardW = (contentW - gap * (cards.length - 1)) / cards.length;
  const cardH = 50;
  cards.forEach((c, idx) => {
    const cx = marginX + idx * (cardW + gap);
    page.drawRectangle({
      x: cx,
      y: y - cardH,
      width: cardW,
      height: cardH,
      color: c.bg,
      borderColor: slate200,
      borderWidth: 0.6,
    });
    page.drawText(truncateTextToWidth(c.label, fontSansBold, 6.8, cardW - 14), {
      x: cx + 8,
      y: y - 13,
      size: 6.8,
      font: fontSansBold,
      color: c.fg,
    });
    page.drawText(truncateTextToWidth(c.value, fontSansBold, 14, cardW - 14), {
      x: cx + 8,
      y: y - 31,
      size: 14,
      font: fontSansBold,
      color: c.fg,
    });
    page.drawText(truncateTextToWidth(c.sub, fontSans, 6.5, cardW - 14), {
      x: cx + 8,
      y: y - 43,
      size: 6.5,
      font: fontSans,
      color: slate700,
    });
  });

  y -= cardH + 14;

  // Per-Session Detailed Real Score Table (Real only — no weighted Score / Total Sesi columns)
  page.drawText(
    `RINCIAN PENILAIAN REAL PER SESI (${sortedSessions.length} SESI) — ${cfg.avgDenominator === "filled_sessions" ? "Rata-rata sesi terisi" : "Rata-rata seluruh sesi"}`,
    { x: marginX, y, size: 8.5, font: fontSansBold, color: slate900 }
  );
  y -= 10;

  // Columns: Sesi | Tanggal | Topik Materi | A. Real | B. Real | C. Real (total = 777.89 pt)
  const colDefs = [
    { key: "label", label: "Sesi", w: 68, bg: slate100, fg: slate900 },
    { key: "date", label: "Tanggal", w: 72, bg: slate100, fg: slate900 },
    { key: "topic", label: "Topik / Sub-Materi", w: 385.89, bg: slate100, fg: slate900 },
    { key: "aReal", label: `${truncateTextToWidth(cfg.attendance.label, fontSansBold, 7.2, 62)} (Real)`, w: 84, bg: greenBg, fg: greenTxt },
    { key: "bReal", label: `${truncateTextToWidth(cfg.participation.label, fontSansBold, 7.2, 62)} (Real)`, w: 84, bg: amberBg, fg: amberTxt },
    { key: "cReal", label: `${truncateTextToWidth(cfg.knowledge.label, fontSansBold, 7.2, 62)} (Real)`, w: 84, bg: blueBg, fg: blueTxt },
  ];

  const drawTableHeader = (targetPage: PDFPage, ty: number) => {
    let cx = marginX;
    for (const col of colDefs) {
      targetPage.drawRectangle({
        x: cx,
        y: ty - 20,
        width: col.w,
        height: 20,
        color: col.bg,
        borderColor: slate200,
        borderWidth: 0.6,
      });
      targetPage.drawText(col.label, {
        x: cx + (col.w - fontSansBold.widthOfTextAtSize(col.label, 7.2)) / 2,
        y: ty - 12.5,
        size: 7.2,
        font: fontSansBold,
        color: col.fg,
      });
      cx += col.w;
    }
    return ty - 20;
  };

  y = drawTableHeader(page, y);

  const rowH = 21;
  for (let i = 0; i < sortedSessions.length; i += 1) {
    if (y - rowH < 95) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - 36;
      page.drawText(
        `LANJUTAN RAPOR — ${toWinAnsiSafe(entry.fullName)} (${toWinAnsiSafe(program.programCode || program.title)})`,
        { x: marginX, y, size: 9, font: fontSansBold, color: slate900 }
      );
      y -= 14;
      y = drawTableHeader(page, y);
    }

    const s = sortedSessions[i];
    const aCell = computed.attendance.cells[i];
    const bCell = computed.participation.cells[i];
    const cCell = computed.knowledge.cells[i];

    const values = [
      s.sessionLabel,
      formatShortSessionDateId(s.sessionDate) || "-",
      s.topicTitle,
      aCell?.reality !== null && aCell?.reality !== undefined ? String(aCell.reality) : "0",
      bCell?.reality !== null && bCell?.reality !== undefined ? String(bCell.reality) : "0",
      cCell?.reality !== null && cCell?.reality !== undefined ? String(cCell.reality) : "0",
    ];

    let cx = marginX;
    values.forEach((val, ci) => {
      const col = colDefs[ci];
      const isZeroReality = (ci === 3 || ci === 4 || ci === 5) && Number(val) === 0;
      const cellBg = isZeroReality ? roseBg : i % 2 === 1 ? slate50 : rgb(1, 1, 1);
      page.drawRectangle({
        x: cx,
        y: y - rowH,
        width: col.w,
        height: rowH,
        color: cellBg,
        borderColor: slate200,
        borderWidth: 0.5,
      });
      const font = ci === 0 || isZeroReality ? fontSansBold : fontSans;
      const color = isZeroReality ? roseTxt : slate900;
      const maxTw = col.w - 8;
      const txt = truncateTextToWidth(val, font, 7.2, maxTw);
      const tx =
        ci === 2
          ? cx + 5
          : cx + (col.w - font.widthOfTextAtSize(txt, 7.2)) / 2;
      page.drawText(txt, { x: tx, y: y - 13.5, size: 7.2, font, color });
      cx += col.w;
    });
    y -= rowH;
  }

  // Average / Summary Row (Real Averages Only)
  const avgRowValues = [
    "AVERAGE",
    `${sortedSessions.length} sesi`,
    "Rata-rata Nilai Real per Komponen",
    `${computed.attendance.averageReality.toFixed(1)}`,
    `${computed.participation.averageReality.toFixed(1)}`,
    `${computed.knowledge.averageReality.toFixed(1)}`,
  ];
  let cx = marginX;
  avgRowValues.forEach((val, ci) => {
    const col = colDefs[ci];
    page.drawRectangle({
      x: cx,
      y: y - 22,
      width: col.w,
      height: 22,
      color: slate100,
      borderColor: slate500,
      borderWidth: 0.6,
    });
    const txt = truncateTextToWidth(val, fontSansBold, 7.5, col.w - 8);
    const tx = ci === 2 ? cx + 5 : cx + (col.w - fontSansBold.widthOfTextAtSize(txt, 7.5)) / 2;
    page.drawText(txt, { x: tx, y: y - 14, size: 7.5, font: fontSansBold, color: slate900 });
    cx += col.w;
  });
  y -= 34;

  // Notes & Signature Footer
  if (y < 95) {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    y = pageHeight - 40;
  }

  // Left: Trainer Notes
  page.drawText("CATATAN TRAINER / EVALUASI", { x: marginX, y, size: 8, font: fontSansBold, color: slate900 });
  const notesBoxH = 54;
  page.drawRectangle({
    x: marginX,
    y: y - 8 - notesBoxH,
    width: 470,
    height: notesBoxH,
    color: slate50,
    borderColor: slate200,
    borderWidth: 0.7,
  });
  const noteLines = wrapTextLines(
    entry.trainerNotes || "Tidak ada catatan khusus. Evaluasi mengacu pada pencapaian kehadiran, partisipasi aktif, dan knowledge test.",
    82
  ).slice(0, 3);
  noteLines.forEach((line, idx) => {
    page.drawText(line, { x: marginX + 10, y: y - 24 - idx * 12, size: 8, font: fontSans, color: slate700 });
  });

  // Right: Signer Block
  const sigCenterX = pageWidth - marginX - 115;
  const dateLabel = `Bandung, ${formatCertDateId(entry.certificateIssuedAt || new Date().toISOString().slice(0, 10))}`;
  page.drawText(dateLabel, {
    x: sigCenterX - fontSans.widthOfTextAtSize(dateLabel, 8.2) / 2,
    y,
    size: 8.2,
    font: fontSans,
    color: slate700,
  });
  page.drawText(cfg.signerName, {
    x: sigCenterX - fontSansBold.widthOfTextAtSize(cfg.signerName, 9.5) / 2,
    y: y - 44,
    size: 9.5,
    font: fontSansBold,
    color: slate900,
  });
  page.drawLine({
    start: { x: sigCenterX - 78, y: y - 49 },
    end: { x: sigCenterX + 78, y: y - 49 },
    thickness: 0.9,
    color: slate900,
  });
  page.drawText(cfg.signerTitle, {
    x: sigCenterX - fontSansOblique.widthOfTextAtSize(cfg.signerTitle, 8.2) / 2,
    y: y - 61,
    size: 8.2,
    font: fontSansOblique,
    color: slate500,
  });

  return await pdfDoc.save();
}
