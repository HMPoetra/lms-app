"use client";

import React, { useEffect } from "react";

/**
 * Loads cookie-free Umami Analytics script exclusively when configured in environment variables.
 */
export const UmamiAnalytics: React.FC = () => {
  useEffect(() => {
    const src = (process.env.NEXT_PUBLIC_UMAMI_SRC || "").trim();
    const websiteId = (process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID || "").trim();
    if (!src || !websiteId || typeof document === "undefined") return;
    if (document.querySelector('script[data-umami-loader="1"]')) return;

    const script = document.createElement("script");
    script.src = src;
    script.defer = true;
    script.setAttribute("data-website-id", websiteId);
    script.setAttribute("data-umami-loader", "1");
    document.head.appendChild(script);
  }, []);

  return null;
};
