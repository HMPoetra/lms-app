import fs from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { generateQrMatrix } from "./qr-code";
import type { TrainerCertificationRecord } from "./lms-types";
import {
  CERT_BG_POLYGONS,
  CERT_CANVAS_WIDTH,
  CERT_PDF_HEIGHT,
  CERT_PDF_WIDTH,
  resolveTrainerCertDisplay,
} from "./certificate-format";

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
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxCharsPerLine) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generateTrainerCertificationPdfBytes(params: {
  cert: TrainerCertificationRecord;
  verifyUrl: string;
}): Promise<Uint8Array> {
  const { cert, verifyUrl } = params;
  const d = resolveTrainerCertDisplay(cert);
  const isRevoked = cert.status === "revoked";

  const pdfDoc = await PDFDocument.create();
  // Exact 16:9 widescreen dimensions (960 x 540 points) matching the certificate background
  const pageWidth = CERT_PDF_WIDTH;
  const pageHeight = CERT_PDF_HEIGHT;
  const page = pdfDoc.addPage([pageWidth, pageHeight]);

  const fontSans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontSansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSansOblique = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontMono = await pdfDoc.embedFont(StandardFonts.CourierBold);

  const black = rgb(0, 0, 0);
  const slate900 = rgb(15 / 255, 23 / 255, 42 / 255);
  const slate700 = rgb(51 / 255, 65 / 255, 85 / 255);
  const slate600 = rgb(71 / 255, 85 / 255, 105 / 255);
  const slate300 = rgb(203 / 255, 213 / 255, 225 / 255);
  const rose700 = rgb(190 / 255, 18 / 255, 60 / 255);

  // Layer 0: Clean White Background + Matching 16:9 Geometric Polygons
  page.drawRectangle({
    x: 0,
    y: 0,
    width: pageWidth,
    height: pageHeight,
    color: rgb(1, 1, 1),
  });

  const bgScale = pageWidth / CERT_CANVAS_WIDTH;
  for (const poly of CERT_BG_POLYGONS) {
    page.drawSvgPath(poly.svgPath, {
      x: 0,
      y: pageHeight,
      scale: bgScale,
      color: hexToRgb(poly.colorHex),
    });
  }

  // Layer 1: Top Header Row (Left: Official MEGAVISION Logo PNG + Organization Name)
  const logoPath = path.join(process.cwd(), "public", "megavision-logo.png");
  let orgTextX = 36;
  try {
    const logoBytes = fs.readFileSync(logoPath);
    const embeddedLogo = await pdfDoc.embedPng(logoBytes);
    const targetH = 38;
    const targetW = Math.round(targetH * (embeddedLogo.width / embeddedLogo.height));
    page.drawImage(embeddedLogo, {
      x: 34,
      y: pageHeight - 56,
      width: targetW,
      height: targetH,
    });
    orgTextX = 34 + targetW + 14;
  } catch {
    page.drawText("MEGAVISION", {
      x: 36,
      y: pageHeight - 40,
      size: 13.5,
      font: fontSansBold,
      color: slate900,
    });
    orgTextX = 140;
  }

  page.drawText(toWinAnsiSafe(d.organizationName), {
    x: orgTextX,
    y: pageHeight - 40,
    size: 13.5,
    font: fontSansBold,
    color: slate900,
  });

  // Header Right: Centered Italic Subtitle + Parenthesized Serial Number
  const rightColCenterX = pageWidth - 130;
  const subtitleSafe = toWinAnsiSafe(d.certificateSubtitle);
  const subtitleW = fontSansOblique.widthOfTextAtSize(subtitleSafe, 11.5);
  page.drawText(subtitleSafe, {
    x: Math.min(pageWidth - 28 - subtitleW, rightColCenterX - subtitleW / 2),
    y: pageHeight - 34,
    size: 11.5,
    font: fontSansOblique,
    color: slate900,
  });

  const certNumSafe = toWinAnsiSafe(d.certificateNumberParenthesized);
  const certNumW = fontSansOblique.widthOfTextAtSize(certNumSafe, 11);
  page.drawText(certNumSafe, {
    x: Math.min(pageWidth - 28 - certNumW, rightColCenterX - certNumW / 2),
    y: pageHeight - 50,
    size: 11,
    font: fontSansOblique,
    color: slate900,
  });

  const drawCentered = (
    text: string,
    y: number,
    size: number,
    font: typeof fontSans,
    color = slate900
  ) => {
    const safe = toWinAnsiSafe(text);
    const w = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, {
      x: Math.max(40, (pageWidth - w) / 2),
      y,
      size,
      font,
      color,
    });
  };

  // Layer 2: Hero Title "CERTIFICATE" (bold block display)
  drawCentered("CERTIFICATE", pageHeight - 122, 42, fontSansBold, black);

  // Recipient Name
  drawCentered(d.recipientName, pageHeight - 236, 26, fontSansBold, slate900);

  // Symmetrical Ornamental Flourish Divider
  const dividerScale = 0.56;
  const dividerWidth = 640 * dividerScale;
  const divX = (pageWidth - dividerWidth) / 2;
  const divY = pageHeight - 242;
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

  // Topic Headline, Training Date (separate line so date never wraps awkwardly), & Role/Program
  const materialLines = wrapTextLines(d.materialUpper, 66).slice(0, 2);
  let cursorY = pageHeight - 266;
  for (const line of materialLines) {
    drawCentered(line, cursorY, 12.2, fontSansBold, slate900);
    cursorY -= 16;
  }

  drawCentered(`(${d.trainingDateUpper})`, cursorY, 11, fontSansBold, slate900);
  cursorY -= 17;

  const roleLines = wrapTextLines(d.roleAndProgramLine, 78).slice(0, 2);
  for (const line of roleLines) {
    drawCentered(line, cursorY, 11, fontSans, slate900);
    cursorY -= 14.5;
  }

  // Organizer & Issue Date Block
  drawCentered(d.organizerLabel, 174, 10, fontSans, slate900);
  drawCentered(d.organizerText, 159, 10.5, fontSansBold, slate900);
  drawCentered(`(${d.issuedDateFormatted})`, 144, 10, fontSans, slate900);

  // Center Signature Block
  drawCentered(d.signerName, 64, 12, fontSansBold, slate900);
  page.drawLine({
    start: { x: pageWidth / 2 - 86, y: 57 },
    end: { x: pageWidth / 2 + 86, y: 57 },
    thickness: 1.1,
    color: slate900,
  });
  drawCentered(d.signerTitle, 42, 10.5, fontSansOblique, slate700);

  // Bottom-Right Safe Zone: Vector QR Verification Frame tucked inside mirrored right chevron clearance (x < 840)
  if (d.showQrCode) {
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
          const px = qrOriginX + (c + 2) * cellSize;
          const py = qrOriginY + qrDrawSize - (r + 3) * cellSize;
          page.drawRectangle({
            x: px,
            y: py,
            width: cellSize + 0.15,
            height: cellSize + 0.15,
            color: slate900,
          });
        }
      }
    }

    const codeText = toWinAnsiSafe(cert.verificationCode);
    const codeW = fontMono.widthOfTextAtSize(codeText, 6.4);
    page.drawText(codeText, {
      x: qrOriginX + (qrDrawSize - codeW) / 2,
      y: qrOriginY - 8,
      size: 6.4,
      font: fontMono,
      color: slate900,
    });
    const scanLabel = "Scan QR Verifikasi";
    const scanW = fontSans.widthOfTextAtSize(scanLabel, 6);
    page.drawText(scanLabel, {
      x: qrOriginX + (qrDrawSize - scanW) / 2,
      y: qrOriginY - 17,
      size: 6,
      font: fontSans,
      color: slate600,
    });
  }

  // High-Contrast Revoked Watermark Overlay
  if (isRevoked) {
    page.drawRectangle({
      x: pageWidth / 2 - 220,
      y: pageHeight / 2 - 34,
      width: 440,
      height: 68,
      color: rgb(1, 241 / 255, 242 / 255),
      borderColor: rose700,
      borderWidth: 2,
    });
    drawCentered("REVOKED - SERTIFIKAT DIBATALKAN", pageHeight / 2 + 4, 17, fontSansBold, rose700);
    drawCentered(
      `Alasan: ${toWinAnsiSafe(cert.revokedReason || "Dibatalkan oleh pihak berwenang.")}`,
      pageHeight / 2 - 17,
      9,
      fontSans,
      rose700
    );
  }

  return pdfDoc.save();
}
