"use client";

import React from "react";
import { Languages } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

interface LanguageSwitcherProps {
  compact?: boolean;
  dark?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  compact = false,
  dark = false,
}) => {
  const { language, setLanguage } = useLanguage();

  return (
    <div
      data-no-translate="true"
      role="group"
      aria-label="Language switcher Indonesia / English"
      className={`inline-flex items-center rounded-xl border p-0.5 text-xs font-bold shrink-0 ${
        dark
          ? "bg-slate-900 border-slate-700 text-slate-300"
          : "bg-slate-100/90 border-slate-200 text-slate-600"
      }`}
    >
      {!compact && (
        <span
          className={`px-1.5 hidden sm:inline-flex items-center ${
            dark ? "text-slate-400" : "text-slate-500"
          }`}
          title="Bahasa / Language"
        >
          <Languages className="w-3.5 h-3.5" />
        </span>
      )}
      <button
        type="button"
        onClick={() => setLanguage("id")}
        aria-pressed={language === "id"}
        title="Bahasa Indonesia"
        className={`px-2.5 py-1.5 rounded-lg transition-all leading-none ${
          language === "id"
            ? dark
              ? "bg-blue-600 text-white shadow-xs"
              : "bg-white text-blue-700 shadow-xs border border-slate-200/80"
            : dark
              ? "hover:text-white"
              : "hover:text-slate-900"
        }`}
      >
        ID
      </button>
      <button
        type="button"
        onClick={() => setLanguage("en")}
        aria-pressed={language === "en"}
        title="English"
        className={`px-2.5 py-1.5 rounded-lg transition-all leading-none ${
          language === "en"
            ? dark
              ? "bg-blue-600 text-white shadow-xs"
              : "bg-white text-blue-700 shadow-xs border border-slate-200/80"
            : dark
              ? "hover:text-white"
              : "hover:text-slate-900"
        }`}
      >
        EN
      </button>
    </div>
  );
};
