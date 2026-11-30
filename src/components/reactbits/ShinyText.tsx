"use client";

import React from "react";

interface ShinyTextProps {
  text: string;
  className?: string;
  shimmerWidth?: number;
}

export const ShinyText: React.FC<ShinyTextProps> = ({
  text,
  className = "",
}) => {
  return (
    <span
      className={`inline-block bg-[linear-gradient(110deg,#0054b4,45%,#fbbf24,55%,#0054b4)] bg-[length:250%_100%] bg-clip-text text-transparent animate-shimmer font-bold ${className}`}
    >
      {text}
    </span>
  );
};

