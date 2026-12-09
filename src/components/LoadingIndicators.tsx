"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

export { PageLoadingView, InlineDataLoader, ChartSkeleton, TableSkeleton } from "./PageLoadingView";
export type { LoadingSkeletonVariant } from "./PageLoadingView";

const NAV_START_EVENT = "lms:nav-start";
const SLOW_NAV_PILL_DELAY_MS = 420;
const STALLED_NAV_SAFETY_TIMEOUT_MS = 4500;

interface NavStartDetail {
  href?: string;
  key?: string;
}

function normalizeRouteKey(
  pathname: string,
  search?: string | URLSearchParams | null
): string {
  const rawPath = pathname || "/";
  const cleanPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
  let cleanQuery = "";

  if (typeof search === "string") {
    const stripped = search.replace(/^\?/, "");
    cleanQuery = stripped ? new URLSearchParams(stripped).toString() : "";
  } else if (search) {
    cleanQuery = search.toString();
  }

  return cleanQuery ? `${cleanPath}?${cleanQuery}` : cleanPath;
}

function getWindowRouteKey(): string {
  if (typeof window === "undefined") return "/";
  return normalizeRouteKey(window.location.pathname, window.location.search);
}

/**
 * Triggers the global page-transition loading indicator before programmatic router.push().
 * Automatically skips triggering if targetHref points to the current path+query or an external URL.
 */
export function dispatchNavigationStart(targetHref?: string) {
  if (typeof window === "undefined") return;

  let nextKey = "";
  if (targetHref) {
    try {
      const nextUrl = new URL(targetHref, window.location.href);
      if (nextUrl.origin !== window.location.origin) return;
      const currentKey = getWindowRouteKey();
      nextKey = normalizeRouteKey(nextUrl.pathname, nextUrl.search);
      if (currentKey === nextKey) return;
    } catch {
      return;
    }
  }

  window.dispatchEvent(
    new CustomEvent<NavStartDetail>(NAV_START_EVENT, {
      detail: { href: targetHref || "", key: nextKey },
    })
  );
}

function NavigationRouteObserver({
  onRouteKeyChange,
}: {
  onRouteKeyChange: (routeKey: string) => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = normalizeRouteKey(pathname || "/", searchParams);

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
  const { tr } = useLanguage();
  const [navProgress, setNavProgress] = useState(0);
  const [barVisible, setBarVisible] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [showNavPill, setShowNavPill] = useState(false);

  const lastRouteKeyRef = useRef<string | null>(null);
  const pendingTargetKeyRef = useRef<string | null>(null);
  const isNavigatingRef = useRef(false);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    if (fadeTimerRef.current) {
      clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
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
    pendingTargetKeyRef.current = null;
    clearNavTimers();
    setShowNavPill(false);
    setNavProgress(100);

    fadeTimerRef.current = setTimeout(() => {
      setIsFadingOut(true);
    }, 160);

    finishTimerRef.current = setTimeout(() => {
      setBarVisible(false);
      setIsFadingOut(false);
      setNavProgress(0);
    }, 360);
  }, [clearNavTimers]);

  const beginNavigation = useCallback(
    (targetKey?: string) => {
      if (isNavigatingRef.current && targetKey && pendingTargetKeyRef.current === targetKey) {
        return;
      }

      clearNavTimers();
      isNavigatingRef.current = true;
      pendingTargetKeyRef.current = targetKey || null;
      setIsFadingOut(false);
      setBarVisible(true);
      setNavProgress(22);
      setShowNavPill(false);

      // Single RAF advances CSS transform to 84% smoothly on GPU without a 120ms setInterval React re-render loop
      requestAnimationFrame(() => {
        if (isNavigatingRef.current) {
          setNavProgress(84);
        }
      });

      // Show subtle status pill only if transition takes > 420ms so normal clicks never flash
      pillTimerRef.current = setTimeout(() => {
        if (isNavigatingRef.current) {
          setShowNavPill(true);
        }
      }, SLOW_NAV_PILL_DELAY_MS);

      // Safety timeout so aborted or cancelled navigations never get stuck
      safetyTimerRef.current = setTimeout(() => {
        completeNavigation();
      }, STALLED_NAV_SAFETY_TIMEOUT_MS);
    },
    [clearNavTimers, completeNavigation]
  );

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

  // Listen in capture phase so Next.js <Link> clicks (which preventDefault in React bubble phase) trigger top progress immediately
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

      const nestedButton = targetEl?.closest("button");
      if (nestedButton && anchor.contains(nestedButton)) {
        return;
      }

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
        const currentKey = getWindowRouteKey();
        const nextKey = normalizeRouteKey(destUrl.pathname, destUrl.search);
        if (currentKey === nextKey) {
          if (isNavigatingRef.current) {
            completeNavigation();
          }
          return;
        }
        beginNavigation(nextKey);
      } catch {
        // Ignore malformed URLs
      }
    };

    const handlePopState = () => {
      const nextKey = getWindowRouteKey();
      const observedKey = lastRouteKeyRef.current ?? nextKey;
      if (nextKey !== observedKey) {
        beginNavigation(nextKey);
      }
    };

    const handleCustomNavStart = (e: Event) => {
      const customEvent = e as CustomEvent<NavStartDetail>;
      const requestedKey = customEvent.detail?.key || "";
      const currentKey = getWindowRouteKey();
      if (
        requestedKey &&
        (requestedKey === currentKey || requestedKey === lastRouteKeyRef.current)
      ) {
        return;
      }
      beginNavigation(requestedKey || undefined);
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
  }, [beginNavigation, clearNavTimers, completeNavigation]);

  return (
    <>
      <Suspense fallback={null}>
        <NavigationRouteObserver onRouteKeyChange={handleRouteKeyChange} />
      </Suspense>

      {barVisible && (
        <div
          aria-hidden="true"
          className="lms-nav-loader pointer-events-none fixed inset-x-0 top-0 z-[120] h-[2.5px] bg-transparent overflow-hidden"
        >
          <div
            className="h-full w-full origin-left bg-blue-600 transition-[transform,opacity] duration-700 ease-out will-change-transform"
            style={{
              transform: `scaleX(${Math.max(0, Math.min(100, navProgress)) / 100})`,
              opacity: isFadingOut ? 0 : 1,
            }}
          />
        </div>
      )}

      {showNavPill && (
        <div
          data-no-translate="true"
          role="status"
          aria-live="polite"
          className="lms-nav-loader pointer-events-none fixed inset-x-0 bottom-20 lg:bottom-6 z-[120] flex justify-center px-4"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 shadow-md">
            <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
            <span className="text-xs font-medium text-slate-700 whitespace-nowrap">
              {tr("Memuat halaman...", "Loading page...")}
            </span>
          </div>
        </div>
      )}
    </>
  );
}
