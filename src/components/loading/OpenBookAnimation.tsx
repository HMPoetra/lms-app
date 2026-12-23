"use client";

import React from "react";
import type { LoadingStatus } from "@/lib/loading-manager";

export type OpenBookSize = "xs" | "sm" | "md" | "lg" | "xl";

export interface OpenBookAnimationProps {
  size?: OpenBookSize;
  status?: LoadingStatus;
  tone?: "light" | "dark";
  label?: string;
  className?: string;
}

const SIZE_CLASSES: Record<OpenBookSize, string> = {
  xs: "w-5 h-4",
  sm: "w-9 h-7",
  md: "w-16 h-12",
  lg: "w-24 h-[72px]",
  xl: "w-28 h-[84px]",
};

/**
 * Primary visual identity for all LMS loading states:
 * Minimalist architectural open-book illustration with cover opening,
 * natural page-turning rhythm, settled completion state, and reduced-motion safety.
 */
export const OpenBookAnimation: React.FC<OpenBookAnimationProps> = ({
  size = "lg",
  status = "loading",
  tone = "light",
  label,
  className = "",
}) => {
  const isCompleting = status === "completing" || status === "success";
  const isError = status === "error" || status === "cancelled";
  const isActive = status === "loading" || status === "retrying";

  const coverOuter = tone === "dark" ? "#1D4ED8" : "#1E3A8A";
  const coverInner = tone === "dark" ? "#2563EB" : "#2563EB";
  const spineStroke = tone === "dark" ? "#93C5FD" : "#1E40AF";
  const pageFill = "#FAF8F5";
  const pageInnerFill = "#FFFFFF";
  const pageBorder = tone === "dark" ? "#CBD5E1" : "#94A3B8";
  const pageRule = "#CBD5E1";
  const ribbonFill = "#D97706";
  const deskShadow = tone === "dark" ? "rgba(15, 23, 42, 0.55)" : "#E2E8F0";

  return (
    <div
      className={`lms-book-root inline-flex items-center justify-center relative select-none shrink-0 ${SIZE_CLASSES[size]} ${className}`}
      data-status={status}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg
        viewBox="0 0 120 88"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full overflow-visible"
      >
        {/* Subtle desk shadow beneath book */}
        <ellipse
          cx="60"
          cy="79"
          rx="46"
          ry="4.5"
          fill={deskShadow}
          className={isActive ? "lms-book-shadow-pulse" : ""}
        />

        {/* Open Hardcover Base + Spine */}
        <g className={isActive ? "lms-book-container-open" : ""}>
          {/* Left back cover */}
          <path
            d="M11 21C11 18.7909 12.7909 17 15 17H56C58.2091 17 60 18.7909 60 21V72C60 72 44 68.5 15 71C12.7909 71.19 11 69.2091 11 67V21Z"
            fill={coverOuter}
          />
          {/* Right back cover */}
          <path
            d="M109 21C109 18.7909 107.209 17 105 17H64C61.7909 17 60 18.7909 60 21V72C60 72 76 68.5 105 71C107.209 71.19 109 69.2091 109 67V21Z"
            fill={coverOuter}
          />
          {/* Center binding spine */}
          <rect x="57.5" y="17" width="5" height="55.5" rx="2.5" fill={coverInner} stroke={spineStroke} strokeWidth="0.8" />

          {/* Stacked page depth underneath */}
          <path
            d="M15 20.5H57.5V69C42 66.8 25 68 15 69V20.5Z"
            fill="#EDE9E0"
            stroke={pageBorder}
            strokeWidth="0.8"
          />
          <path
            d="M62.5 20.5H105V69C95 68 78 66.8 62.5 69V20.5Z"
            fill="#EDE9E0"
            stroke={pageBorder}
            strokeWidth="0.8"
          />

          {/* Left settled open page */}
          <g className={isActive ? "lms-book-left-page" : ""}>
            <path
              d="M16 18.5C28 16.5 47 17.5 59 22V68.5C47 64.5 29 64.2 16 66.2V18.5Z"
              fill={pageFill}
              stroke={pageBorder}
              strokeWidth="1"
              strokeLinejoin="round"
            />
            {size !== "xs" && (
              <g stroke={pageRule} strokeWidth="1.5" strokeLinecap="round">
                <line x1="23" y1="27" x2="50" y2="28" />
                <line x1="23" y1="34" x2="51" y2="35" />
                <line x1="23" y1="41" x2="47" y2="42" />
                <line x1="23" y1="48" x2="50" y2="49" />
                <line x1="23" y1="55" x2="43" y2="55.8" />
              </g>
            )}
          </g>

          {/* Right open page */}
          <g className={isActive ? "lms-book-right-page" : ""}>
            <path
              d="M104 18.5C92 16.5 73 17.5 61 22V68.5C73 64.5 91 64.2 104 66.2V18.5Z"
              fill={pageInnerFill}
              stroke={pageBorder}
              strokeWidth="1"
              strokeLinejoin="round"
            />
            {size !== "xs" && (
              <g stroke={pageRule} strokeWidth="1.5" strokeLinecap="round">
                <line x1="69" y1="28" x2="96" y2="27" />
                <line x1="69" y1="35" x2="96" y2="34" />
                <line x1="69" y1="42" x2="92" y2="41" />
                <line x1="69" y1="49" x2="95" y2="48" />
                <line x1="69" y1="56" x2="88" y2="55.2" />
              </g>
            )}
          </g>

          {/* Warm ribbon bookmark gently tucked at spine */}
          <path
            d="M58.5 66.5L58.5 76.5L60.25 74.5L62 76.5L62 66.5H58.5Z"
            fill={ribbonFill}
          />

          {/* Primary flipping leaf A (smooth continuous page-turning during load) */}
          {isActive && (
            <>
              <g className="lms-book-flip-leaf-a">
                <path
                  d="M60.5 22C72.5 17.5 91 16.5 103 18.5V66.2C90 64.2 72.5 64.5 60.5 68.5V22Z"
                  fill={pageInnerFill}
                  stroke={pageBorder}
                  strokeWidth="1"
                  strokeLinejoin="round"
                />
                {size !== "xs" && (
                  <g stroke={pageRule} strokeWidth="1.35" strokeLinecap="round">
                    <line x1="69" y1="29" x2="94" y2="28" />
                    <line x1="69" y1="36" x2="93" y2="35" />
                    <line x1="69" y1="43" x2="89" y2="42" />
                    <line x1="69" y1="50" x2="93" y2="49" />
                  </g>
                )}
              </g>

              {/* Secondary offset leaf B for natural overlapping page rhythm */}
              {size !== "xs" && (
                <g className="lms-book-flip-leaf-b">
                  <path
                    d="M60.5 22C72.5 17.5 90.5 16.8 102 18.7V65.8C89.5 64 72.5 64.5 60.5 68.5V22Z"
                    fill={pageFill}
                    stroke={pageBorder}
                    strokeWidth="0.9"
                    strokeLinejoin="round"
                  />
                  <g stroke={pageRule} strokeWidth="1.25" strokeLinecap="round" opacity="0.75">
                    <line x1="69" y1="30" x2="91" y2="29" />
                    <line x1="69" y1="37" x2="90" y2="36" />
                    <line x1="69" y1="44" x2="85" y2="43" />
                  </g>
                </g>
              )}

              {/* Cover opening entrance hinge */}
              <g className="lms-book-cover-intro">
                <path
                  d="M60 21C60 18.7909 61.7909 17 64 17H105C107.209 17 109 18.7909 109 21V67C109 69.2091 107.209 71.19 105 71C76 68.5 60 72 60 72V21Z"
                  fill={coverInner}
                  opacity="0.96"
                />
              </g>
            </>
          )}

          {/* Settled completion crest */}
          {isCompleting && size !== "xs" && (
            <g className="lms-book-status-crest">
              <circle cx="60" cy="43" r="13" fill="#059669" />
              <circle cx="60" cy="43" r="13" stroke="#FFFFFF" strokeWidth="2.5" />
              <path
                d="M54.5 43.3L58.2 47L66 39.2"
                stroke="#FFFFFF"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          )}

          {/* Error / cancelled status crest */}
          {isError && size !== "xs" && (
            <g className="lms-book-status-crest">
              <circle cx="60" cy="43" r="13" fill="#E11D48" />
              <circle cx="60" cy="43" r="13" stroke="#FFFFFF" strokeWidth="2.5" />
              <path
                d="M60 36.8V44.2M60 48.2V48.5"
                stroke="#FFFFFF"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};
