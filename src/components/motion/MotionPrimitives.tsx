"use client";

import React, { useEffect, useRef } from "react";

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

/**
 * Lightweight passive scroll progress bar using direct DOM transform (0 React re-renders, 0 kB animation runtime).
 * Automatically pauses updates when Lite Mode (`html.lms-lite`) or `prefers-reduced-motion` is active.
 */
export function ScrollProgressRule({ className = "" }: { className?: string }) {
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof window === "undefined") return;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced) {
      el.style.transform = "scaleX(0)";
      return;
    }

    let rafId: number | null = null;
    const update = () => {
      rafId = null;
      if (document.documentElement.classList.contains("lms-lite")) {
        el.style.transform = "scaleX(0)";
        return;
      }
      const doc = document.documentElement;
      const maxScroll = doc.scrollHeight - doc.clientHeight;
      const ratio = maxScroll > 20 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
      el.style.transform = `scaleX(${ratio.toFixed(4)})`;
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      style={{ transform: "scaleX(0)", transformOrigin: "0% 50%" }}
      className={`lms-scroll-rule fixed top-0 left-0 right-0 h-[2px] bg-blue-600 z-[115] pointer-events-none will-change-transform ${className}`}
    />
  );
}

export function PageTransitionFrame({
  children,
  routeKey,
  className = "",
}: {
  children: React.ReactNode;
  routeKey?: string;
  className?: string;
}) {
  return (
    <div key={routeKey} className={`lms-page-enter ${className}`.trim()}>
      {children}
    </div>
  );
}

export function RevealSection({
  children,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return <section className={`lms-page-enter ${className}`.trim()}>{children}</section>;
}

export function StaggerContainer({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
  stagger?: number;
}) {
  return <div className={className}>{children}</div>;
}

export function StaggerItem({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={className}>{children}</div>;
}

export function TactileButton({
  children,
  className = "",
  disabled,
  type = "button",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`transition-transform duration-100 active:scale-[0.99] ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}
