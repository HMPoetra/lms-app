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

  // 3. Top-Right Subtitle & Certificate Number
  ctx.textAlign = "right";
  ctx.fillStyle = "#0F172A";
  ctx.font = "italic 500 19px Inter, Arial, sans-serif";
  ctx.fillText(d.certificateSubtitle, CERT_CANVAS_WIDTH - 58, 56);
  ctx.font = "italic 600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(d.certificateNumber, CERT_CANVAS_WIDTH - 58, 84);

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

  // 7. Headline + Role + Program + Jabatan/Durasi
  ctx.fillStyle = "#020617";
  ctx.font = "700 22px 'Plus Jakarta Sans', Inter, Arial, sans-serif";
  const headlineLines = wrapCanvasLines(ctx, d.materialAndDateLine, 1140).slice(0, 2);
  let textY = 468;
  for (const line of headlineLines) {
    ctx.fillText(line, CERT_CANVAS_WIDTH / 2, textY);
    textY += 30;
  }

  ctx.fillStyle = "#0F172A";
  ctx.font = "500 20px Inter, Arial, sans-serif";
  const roleLines = wrapCanvasLines(ctx, d.roleAndProgramLine, 1160).slice(0, 2);
  for (const line of roleLines) {
    ctx.fillText(line, CERT_CANVAS_WIDTH / 2, textY);
    textY += 28;
  }

  ctx.fillStyle = "#475569";
  ctx.font = "600 15px Inter, Arial, sans-serif";
  ctx.fillText(
    `${d.positionTitle}  •  Durasi Pelatihan: ${d.durationHours} Jam`,
    CERT_CANVAS_WIDTH / 2,
    textY + 8
  );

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

  // 9. Bottom-Right QR Verification Card (clear of right chevron x >= 1446)
  const qr = generateQrMatrix(verifyUrl);
  const qrDrawSize = 110;
  const qrOriginX = 1304;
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

export function triggerPngDownload(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
