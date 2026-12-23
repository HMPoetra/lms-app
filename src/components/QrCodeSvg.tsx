"use client";

import React, { useMemo } from "react";
import { generateQrMatrix } from "@/lib/qr-code";

interface QrCodeSvgProps {
  value: string;
  size?: number;
  className?: string;
  title?: string;
  quietZone?: number;
}

export const QrCodeSvg: React.FC<QrCodeSvgProps> = ({
  value,
  size = 64,
  className = "",
  title = "QR Code Verifikasi Sertifikat",
  quietZone = 2,
}) => {
  const matrix = useMemo(() => generateQrMatrix(value || "MEGAVISION-LMS"), [value]);
  const total = matrix.size + quietZone * 2;

  const rects: React.ReactNode[] = [];
  for (let r = 0; r < matrix.size; r += 1) {
    for (let c = 0; c < matrix.size; c += 1) {
      if (matrix.modules[r][c]) {
        rects.push(
          <rect
            key={`${r}-${c}`}
            x={c + quietZone}
            y={r + quietZone}
            width={1}
            height={1}
            fill="#0f172a"
          />
        );
      }
    }
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${total} ${total}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      role="img"
      aria-label={title}
      className={className}
    >
      <title>{title}</title>
      <rect x={0} y={0} width={total} height={total} fill="#ffffff" />
      {rects}
    </svg>
  );
};
