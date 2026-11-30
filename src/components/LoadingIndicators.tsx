"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

export { PageLoadingView, InlineDataLoader, ChartSkeleton, TableSkeleton } from "./PageLoadingView";
export type { LoadingSkeletonVariant } from "./PageLoadingView";

const NAV_START_EVENT = "lms:nav-start";

/**
 * Triggers the global page-transition loading indicator before programmatic router.push().
 * Automatically skips triggering if targetHref points to the current path+query or an external URL.
 */
export function dispatchNavigationStart(targetHref?: string) {
  if (typeof window === "undefined") return;

  if (targetHref) {
    try {
      const nextUrl = new URL(targetHref, window.location.href);
      if (nextUrl.origin !== window.location.origin) return;
      const currentKey = `${window.location.pathname}${window.location.search}`;
      const nextKey = `${nextUrl.pathname}${nextUrl.search}`;
      if (currentKey === nextKey) return;
    } catch {
      return;
    }
  }

  window.dispatchEvent(
    new CustomEvent(NAV_START_EVENT, { detail: { href: targetHref || "" } })
  );
}

function NavigationRouteObserver({
  onRouteKeyChange,
}: {
  onRouteKeyChange: (routeKey: string) => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname || ""}?${searchParams?.toString() || ""}`;

  useEffect(() => {
    onRouteKeyChange(routeKey);
  }, [routeKey, onRouteKeyChange]);

  return null;
}

/**
 * Global navigation progress bar & non-blocking data-loading status indicator.
 * Driven exclusively by real route transitions and real LMSContext data fetch/sync states.
 */
export function NavigationProgressOverlay() {
  const [isNavigating, setIsNavigating] = useState(false);
  const [navProgress, setNavProgress] = useState(0);
  const [barVisible, setBarVisible] = useState(false);
  const [showNavPill, setShowNavPill] = useState(false);

  const lastRouteKeyRef = useRef<string | null>(null);
  const isNavigatingRef = useRef(false);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearNavTimers = useCallback(() => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
    if (pillTimerRef.current) {
      clearTimeout(pillTimerRef.current);
      pillTimerRef.current = null;
    }
    if (finishTimerRef.current) {
      clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const completeNavigation = useCallback(() => {
    if (!isNavigatingRef.current) return;
    isNavigatingRef.current = false;
    clearNavTimers();
    setShowNavPill(false);
    setNavProgress(100);

    finishTimerRef.current = setTimeout(() => {
      setIsNavigating(false);
      setBarVisible(false);
      setNavProgress(0);
    }, 240);
  }, [clearNavTimers]);

  const beginNavigation = useCallback(() => {
    clearNavTimers();
    isNavigatingRef.current = true;
    setIsNavigating(true);
    setBarVisible(true);
    setNavProgress((prev) => (prev > 20 && prev < 85 ? prev : 24));
    setShowNavPill(false);

    // Show floating status pill if transition takes > 90ms so fast clicks don't flash
    pillTimerRef.current = setTimeout(() => {
      if (isNavigatingRef.current) {
        setShowNavPill(true);
      }
    }, 90);

    progressIntervalRef.current = setInterval(() => {
      setNavProgress((prev) => {
        if (prev >= 88) return prev;
        const step = prev < 50 ? 11 : prev < 75 ? 5 : 2;
        return Math.min(88, prev + step);
      });
    }, 120);

    // Safety timeout so aborted or cancelled navigations never get stuck
    safetyTimerRef.current = setTimeout(() => {
      completeNavigation();
    }, 8000);
  }, [clearNavTimers, completeNavigation]);

  const handleRouteKeyChange = useCallback(
    (nextRouteKey: string) => {
      if (lastRouteKeyRef.current === null) {
        lastRouteKeyRef.current = nextRouteKey;
        return;
      }
      if (lastRouteKeyRef.current !== nextRouteKey) {
        lastRouteKeyRef.current = nextRouteKey;
        completeNavigation();
      }
    },
    [completeNavigation]
  );

  // Listen to real <a> clicks, browser back/forward (popstate), and custom router.push dispatches
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const anchor = targetEl?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.dataset.noNavLoader !== undefined) return;
      if (anchor.hasAttribute("download")) return;

      const targetAttr = anchor.getAttribute("target");
      if (targetAttr && targetAttr !== "_self") return;

      const rawHref = anchor.getAttribute("href") || "";
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        rawHref.startsWith("javascript:")
      ) {
        return;
      }

      try {
        const destUrl = new URL(anchor.href, window.location.href);
        if (destUrl.origin !== window.location.origin) return;
        const currentKey = `${window.location.pathname}${window.location.search}`;
        const nextKey = `${destUrl.pathname}${destUrl.search}`;
        if (currentKey === nextKey) return;
        beginNavigation();
      } catch {
        // Ignore malformed URLs
      }
    };

    const handlePopState = () => {
      const nextKey = `${window.location.pathname}${window.location.search}`;
      if (lastRouteKeyRef.current !== null && `${nextKey}` !== lastRouteKeyRef.current) {
        beginNavigation();
      }
    };

    const handleCustomNavStart = () => {
      beginNavigation();
    };

    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener("popstate", handlePopState);
    window.addEventListener(NAV_START_EVENT, handleCustomNavStart);

    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener(NAV_START_EVENT, handleCustomNavStart);
      clearNavTimers();
    };
  }, [beginNavigation, clearNavTimers]);

  return (
    <>
      <Suspense fallback={null}>
        <NavigationRouteObserver onRouteKeyChange={handleRouteKeyChange} />
      </Suspense>

      <div className="lms-nav-loader pointer-events-none fixed inset-x-0 top-0 z-[120]">
        {barVisible && (
          <div className="h-[2px] w-full bg-slate-200/70 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-[width,opacity] duration-200 ease-out"
              style={{
                width: `${navProgress}%`,
                opacity: navProgress === 100 && !isNavigating ? 0 : 1,
              }}
            />
          </div>
        )}

        {showNavPill && (
          <div className="mt-3 flex justify-center px-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 backdrop-blur-md px-3.5 py-1.5 shadow-md animate-[lmsFadeSlideUp_0.16s_ease-out]">
              <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin" />
              <span className="text-xs font-medium text-slate-700">
                Memuat halaman...
              </span>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
