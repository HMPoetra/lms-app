"use client";

import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";

interface TrainingSlide {
  id: string;
  src: string;
  badge: string;
  title: string;
  caption: string;
  accentHex: string;
}

const TRAINING_SLIDES: TrainingSlide[] = [
  {
    id: "workshop-trainer",
    src: "/hero-training-1.jpg",
    badge: "Sesi Workshop",
    title: "Pendampingan Instruktur & Arsitektur FTTH",
    caption: "Pembelajaran dipandu trainer bersertifikat dengan materi visual terstruktur.",
    accentHex: "#08697B",
  },
  {
    id: "interactive-study",
    src: "/hero-training-2.jpg",
    badge: "Materi Digital",
    title: "Modul Terarah & Simulasi Topologi Jaringan",
    caption: "Peserta mempelajari skema, kuis evaluasi, dan tugas secara bertahap.",
    accentHex: "#1F429F",
  },
  {
    id: "field-splicing",
    src: "/hero-training-3.jpg",
    badge: "Praktikum Lapangan",
    title: "Latihan Fusion Splicing & Uji OTDR",
    caption: "Praktik langsung instalasi kabel fiber optic hingga siap uji sertifikasi.",
    accentHex: "#D97706",
  },
];

/**
 * Hero right-column interactive organic circular collage:
 * layered solid geometric shapes, crisp training & practice photographs,
 * smooth floating motion, interactive spotlight switching, and zero CSS gradients.
 */
export const LandingHeroCollage: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);

  useEffect(() => {
    if (!isAutoPlaying) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % TRAINING_SLIDES.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [isAutoPlaying]);

  const total = TRAINING_SLIDES.length;
  const primarySlide = TRAINING_SLIDES[activeIndex % total];
  const secondarySlide = TRAINING_SLIDES[(activeIndex + 1) % total];
  const tertiarySlide = TRAINING_SLIDES[(activeIndex + 2) % total];

  const handleSelectSlide = (index: number) => {
    setActiveIndex(index);
  };

  const handleStep = (delta: number) => {
    setActiveIndex((prev) => (prev + delta + total) % total);
  };

  return (
    <div className="w-full max-w-[680px] mx-auto select-none space-y-3">
      {/* Main Organic Circular Collage */}
      <div className="relative w-full aspect-[680/450]">
        {/* 1. Background Organic Geometric Shapes & Dot Patterns (SVG 680x450, zero gradients) */}
        <svg
          viewBox="0 0 680 450"
          className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <pattern
              id="hero-faint-dots"
              x="0"
              y="0"
              width="14"
              height="14"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="3" cy="3" r="1.4" fill="#CBD5E1" />
            </pattern>

            <pattern
              id="hero-teal-polka"
              x="0"
              y="0"
              width="15"
              height="15"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="4" cy="4" r="2.7" fill="#FFFFFF" />
            </pattern>
          </defs>

          <rect
            x="355"
            y="36"
            width="315"
            height="190"
            fill="url(#hero-faint-dots)"
            opacity="0.7"
          />
          <rect
            x="490"
            y="270"
            width="180"
            height="150"
            fill="url(#hero-faint-dots)"
            opacity="0.7"
          />

          <path
            d="M 432 326 C 504 286 626 302 618 382 C 612 438 538 450 446 448 C 374 446 366 372 432 326 Z"
            fill="#BDE5F5"
          />

          <path
            d="M 485 96 C 538 62 634 70 678 118 L 678 226 C 646 270 544 266 496 228 C 454 194 446 122 485 96 Z"
            fill="#2296B9"
          />
          <path
            d="M 485 96 C 538 62 634 70 678 118 L 678 226 C 646 270 544 266 496 228 C 454 194 446 122 485 96 Z"
            fill="url(#hero-teal-polka)"
            opacity="0.92"
          />

          <path
            d="M 436 16 C 514 8 574 74 550 170 C 526 270 382 376 268 366 C 194 360 182 288 222 202 C 266 106 356 24 436 16 Z"
            fill="#F5931E"
          />

          <circle cx="242" cy="332" r="66" fill="#1F429F" />

          <path
            d="M 465 240 C 518 232 564 266 558 316 C 552 364 492 382 446 360 C 402 338 412 248 465 240 Z"
            fill="#FBC02D"
          />
        </svg>

        {/* 2. Primary Focal Training Circle (Interactive, smoothly animated) */}
        <button
          type="button"
          onClick={() => handleStep(1)}
          aria-label={`Foto utama: ${primarySlide.title}. Klik untuk ganti foto pelatihan berikutnya.`}
          className="lms-hero-float group absolute z-10 overflow-hidden rounded-full bg-slate-900 shadow-md border-[4px] border-white cursor-pointer transition-transform duration-500 hover:scale-[1.03] focus-visible:ring-4 focus-visible:ring-blue-500"
          style={{
            left: "34.5%",
            top: "7.5%",
            width: "47.5%",
            aspectRatio: "1.04 / 1",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={primarySlide.id}
            src={primarySlide.src}
            alt={primarySlide.title}
            className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
          />
          <span
            className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-[#0F172A]/85 text-white text-[11px] font-semibold whitespace-nowrap border border-white/25"
          >
            {primarySlide.badge}
          </span>
        </button>

        {/* 3. Secondary Overlapping Left Circle (Clickable to promote to Spotlight) */}
        <button
          type="button"
          onClick={() => handleSelectSlide((activeIndex + 1) % total)}
          aria-label={`Pilih foto pelatihan: ${secondarySlide.title}`}
          className="lms-hero-float-alt group absolute z-20 overflow-hidden rounded-full bg-slate-900 shadow-md border-[3px] border-white cursor-pointer transition-transform duration-500 hover:scale-105 focus-visible:ring-4 focus-visible:ring-blue-500"
          style={{
            left: "29.5%",
            top: "38.5%",
            width: "39%",
            aspectRatio: "1 / 1",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={secondarySlide.id}
            src={secondarySlide.src}
            alt={secondarySlide.title}
            className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
          />
        </button>

        {/* 4. Accent Geometric Circles */}
        <div
          className="absolute z-20 rounded-full pointer-events-none"
          style={{
            left: "16.5%",
            top: "61.5%",
            width: "14.5%",
            aspectRatio: "1 / 1",
            backgroundColor: "#2695B8",
          }}
        />
        <div
          className="absolute z-20 rounded-full pointer-events-none"
          style={{
            left: "9.5%",
            top: "76%",
            width: "6.4%",
            aspectRatio: "1 / 1",
            backgroundColor: "#1F429F",
          }}
        />

        {/* 5. Third Overlapping Right Circle (Clickable Training Photo) */}
        <button
          type="button"
          onClick={() => handleSelectSlide((activeIndex + 2) % total)}
          aria-label={`Pilih foto praktikum: ${tertiarySlide.title}`}
          className="lms-hero-float group absolute z-30 overflow-hidden rounded-full bg-slate-900 shadow-md border-[3px] border-white cursor-pointer transition-transform duration-500 hover:scale-105 focus-visible:ring-4 focus-visible:ring-blue-500"
          style={{
            left: "70.5%",
            top: "43%",
            width: "26.2%",
            aspectRatio: "1 / 1",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={tertiarySlide.id}
            src={tertiarySlide.src}
            alt={tertiarySlide.title}
            className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
          />
        </button>

        {/* 6. Bottom-Center Periwinkle Dot */}
        <div
          className="absolute z-30 rounded-full pointer-events-none"
          style={{
            left: "63.8%",
            top: "76.5%",
            width: "4.6%",
            aspectRatio: "1 / 1",
            backgroundColor: "#5E7DE2",
          }}
        />
      </div>

      {/* Interactive Training Photo Switcher & Status Card */}
      <div className="bg-white/95 rounded-2xl border border-slate-200 px-4 py-3 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: primarySlide.accentHex }}
            />
            <span className="text-xs font-bold text-slate-900 truncate">
              {primarySlide.title}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">
            {primarySlide.caption}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="inline-flex items-center gap-1 mr-1">
            {TRAINING_SLIDES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => handleSelectSlide(idx)}
                aria-label={`Tampilkan slide ${idx + 1}: ${slide.badge}`}
                aria-pressed={activeIndex === idx}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  activeIndex === idx
                    ? "w-6 bg-[#1E3F9E]"
                    : "w-2 bg-slate-300 hover:bg-slate-400"
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => handleStep(-1)}
            aria-label="Foto pelatihan sebelumnya"
            className="w-7 h-7 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsAutoPlaying((prev) => !prev)}
            aria-label={isAutoPlaying ? "Jeda animasi slide" : "Putar animasi slide"}
            className="w-7 h-7 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center transition"
          >
            {isAutoPlaying ? (
              <Pause className="w-3 h-3" />
            ) : (
              <Play className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={() => handleStep(1)}
            aria-label="Foto pelatihan berikutnya"
            className="w-7 h-7 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center transition"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
