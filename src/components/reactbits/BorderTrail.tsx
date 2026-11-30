"use client";

import React from "react";

interface BorderTrailProps {
  className?: string;
  size?: number;
}

export const BorderTrail: React.FC<BorderTrailProps> = ({
  className = "",
  size = 60,
}) => {
  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] ${className}`}
    >
      <div
        className="absolute -top-[50%] -left-[50%] aspect-square w-[200%] animate-border-trail"
        style={{
          background:
            "conic-gradient(from 0deg at 50% 50%, transparent 0deg, transparent 320deg, rgba(0, 84, 180, 0.4) 360deg)",
        }}
      />
    </div>
  );
};

