"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import {
  getNavSyncSnapshot,
  getWindowRouteKey,
  normalizeRouteKey,
  subscribeNavSync,
  updateNavSyncState,
} from "@/lib/nav-progress-sync";

export { PageLoadingView, InlineDataLoader, ChartSkeleton, TableSkeleton } from "./PageLoadingView";
export type { LoadingSkeletonVariant } from "./PageLoadingView";

const NAV_START_EVENT = "lms:nav-start";
const SLOW_NAV_PILL_DELAY_MS = 180;
const PROGRESS_TICK_MS = 100;
const SOFT_NAV_STALL_FALLBACK_MS = 8500;
const HARD_SAFETY_RESET_MS = 30_000;

interface NavStartDetail {
  href?: string;
  key?: string;
}

function isNavigationChunkErrorText(text: string): boolean {
  return /(?:ChunkLoadError|Loading chunk .* failed|Failed to fetch dynamically imported module|Importing a module script failed|Failed to fetch RSC payload)/i.test(
    text
  );
}

/**
 * Triggers the global page-transition loading indicator before programmatic router.push().
 * Automatically skips triggering if targetHref points to the current path+query or an external URL.
 */
export function dispatchNavigationStart(targetHref?: string) {
  if (typeof window === "undefined") return;

  let nextKey = "";
  let resolvedHref = "";
  if (targetHref) {
    try {
      const nextUrl = new URL(targetHref, window.location.href);
      if (nextUrl.origin !== window.location.origin) return;
      const currentKey = getWindowRouteKey();
      nextKey = normalizeRouteKey(nextUrl.pathname, nextUrl.search);
      resolvedHref = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
      if (currentKey === nextKey) return;
    } catch {
      return;
    }
  }

  window.dispatchEvent(
    new CustomEvent<NavStartDetail>(NAV_START_EVENT, {
      detail: { href: resolvedHref || targetHref || "", key: nextKey },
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
 * Global navigation progress bar & status indicator synchronized with real route transitions,
 * Suspense `PageLoadingView` lifecycle, and initial page reload hydration.
 */
export function NavigationProgressOverlay() {
  const { tr } = useLanguage();
  const [navProgress, setNavProgress] = useState(0);
  const [barVisible, setBarVisible] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [showNavPill, setShowNavPill] = useState(false);

  const lastRouteKeyRef = useRef<string | null>(null);
  const originRouteKeyRef = useRef<string | null>(null);
  const pendingTargetKeyRef = useRef<string | null>(null);
  const pendingTargetHrefRef = useRef<string | null>(null);
  const isNavigatingRef = useRef(false);
  const isInitialLoadRef = useRef(false);
  const routeCommittedRef = useRef(false);
  const navStartedAtRef = useRef<number>(0);

  const trickleIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paintRaf1Ref = useRef<number | null>(null);
  const paintRaf2Ref = useRef<number | null>(null);

  const clearNavTimers = useCallback(() => {
    if (trickleIntervalRef.current) {
      clearInterval(trickleIntervalRef.current);
      trickleIntervalRef.current = null;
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
    if (stallWatchdogRef.current) {
      clearTimeout(stallWatchdogRef.current);
      stallWatchdogRef.current = null;
    }
    if (hardSafetyTimerRef.current) {
      clearTimeout(hardSafetyTimerRef.current);
      hardSafetyTimerRef.current = null;
    }
    if (paintRaf1Ref.current !== null) {
      cancelAnimationFrame(paintRaf1Ref.current);
      paintRaf1Ref.current = null;
    }
    if (paintRaf2Ref.current !== null) {
      cancelAnimationFrame(paintRaf2Ref.current);
      paintRaf2Ref.current = null;
    }
  }, []);

  const finalizeCompletionNow = useCallback(() => {
    if (!isNavigatingRef.current) return;
    isNavigatingRef.current = false;
    isInitialLoadRef.current = false;
    routeCommittedRef.current = false;
    originRouteKeyRef.current = null;
    pendingTargetKeyRef.current = null;
    pendingTargetHrefRef.current = null;
    clearNavTimers();

    setShowNavPill(false);
    setIsCompleting(true);
    setNavProgress(100);
    updateNavSyncState({
      active: false,
      progress: 100,
      phase: "completing",
      pendingTargetKey: null,
      pendingTargetHref: null,
    });

    fadeTimerRef.current = setTimeout(() => {
      setIsFadingOut(true);
    }, 140);

    finishTimerRef.current = setTimeout(() => {
      setBarVisible(false);
      setIsFadingOut(false);
      setIsCompleting(false);
      setNavProgress(0);
      updateNavSyncState({
        active: false,
        progress: 0,
        phase: "idle",
      });
    }, 320);
  }, [clearNavTimers]);

  /**
   * Attempts completion ONLY when:
   * - Either initial load or destination route has committed
   * - Document load state (for initial load) is complete
   * - Zero blocking `PageLoadingView` Suspense loaders are currently mounted
   * - Browser has painted two animation frames of the settled page
   */
  const tryCompleteWhenSettled = useCallback(() => {
    if (!isNavigatingRef.current) return;
    const snap = getNavSyncSnapshot();
    if (snap.activeLoaderCount > 0) return;

    if (isInitialLoadRef.current) {
      if (typeof document !== "undefined" && document.readyState === "loading") {
        return;
      }
    } else if (!routeCommittedRef.current) {
      return;
    }

    if (paintRaf1Ref.current !== null || paintRaf2Ref.current !== null) {
      return;
    }

    paintRaf1Ref.current = requestAnimationFrame(() => {
      paintRaf1Ref.current = null;
      paintRaf2Ref.current = requestAnimationFrame(() => {
        paintRaf2Ref.current = null;
        if (!isNavigatingRef.current) return;
        if (getNavSyncSnapshot().activeLoaderCount > 0) return;
        finalizeCompletionNow();
      });
    });
  }, [finalizeCompletionNow]);

  const fallbackHardNavigate = useCallback((href: string) => {
    if (typeof window === "undefined" || !href) return;
    try {
      const dest = new URL(href, window.location.href);
      if (dest.origin !== window.location.origin) return;
      window.location.assign(dest.href);
    } catch {
      // Ignore malformed href
    }
  }, []);

  const beginNavigation = useCallback(
    (targetKey?: string, targetHref?: string, options?: { isInitialLoad?: boolean }) => {
      const isInit = Boolean(options?.isInitialLoad);
      const now = Date.now();

      // If user clicks the exact same stalled link again after 1.2s and the URL still hasn't changed,
      // force a real browser navigation so clicks never stay unresponsive.
      if (
        !isInit &&
        isNavigatingRef.current &&
        targetKey &&
        pendingTargetKeyRef.current === targetKey &&
        getWindowRouteKey() !== targetKey &&
        now - navStartedAtRef.current > 1200 &&
        getNavSyncSnapshot().activeLoaderCount === 0 &&
        targetHref
      ) {
        fallbackHardNavigate(targetHref);
        return;
      }

      if (!isInit && isNavigatingRef.current && targetKey && pendingTargetKeyRef.current === targetKey) {
        return;
      }

      clearNavTimers();
      isNavigatingRef.current = true;
      isInitialLoadRef.current = isInit;
      routeCommittedRef.current = isInit;
      navStartedAtRef.current = now;
      originRouteKeyRef.current = getWindowRouteKey();
      pendingTargetKeyRef.current = targetKey || null;
      pendingTargetHrefRef.current = targetHref || null;

      setIsCompleting(false);
      setIsFadingOut(false);
      setBarVisible(true);
      setShowNavPill(false);

      const initialPct = 10;
      setNavProgress(initialPct);
      updateNavSyncState({
        active: true,
        progress: initialPct,
        phase: "loading",
        pendingTargetKey: targetKey || null,
        pendingTargetHref: targetHref || null,
      });

      // Continuous real-time asymptotic curve synced to elapsed duration (never fakes instant completion)
      trickleIntervalRef.current = setInterval(() => {
        if (!isNavigatingRef.current) return;
        const elapsedMs = Date.now() - navStartedAtRef.current;
        const pct = Math.min(94, 10 + 84 * (1 - Math.exp(-elapsedMs / 1600)));
        setNavProgress(pct);
        updateNavSyncState({
          active: true,
          progress: pct,
          phase: "loading",
        });
      }, PROGRESS_TICK_MS);

      if (!isInit) {
        pillTimerRef.current = setTimeout(() => {
          if (isNavigatingRef.current) {
            setShowNavPill(true);
          }
        }, SLOW_NAV_PILL_DELAY_MS);
      }

      // If client-side soft navigation fails to move off origin URL and no Suspense loader mounted,
      // recover automatically by falling back to direct document navigation.
      if (!isInit && targetHref) {
        stallWatchdogRef.current = setTimeout(() => {
          if (!isNavigatingRef.current || isInitialLoadRef.current) return;
          const snap = getNavSyncSnapshot();
          const currentKey = getWindowRouteKey();
          if (
            snap.activeLoaderCount === 0 &&
            !routeCommittedRef.current &&
            originRouteKeyRef.current === currentKey &&
            pendingTargetHrefRef.current
          ) {
            fallbackHardNavigate(pendingTargetHrefRef.current);
          }
        }, SOFT_NAV_STALL_FALLBACK_MS);
      }

      hardSafetyTimerRef.current = setTimeout(() => {
        if (isNavigatingRef.current && getNavSyncSnapshot().activeLoaderCount === 0) {
          routeCommittedRef.current = true;
          tryCompleteWhenSettled();
        }
      }, HARD_SAFETY_RESET_MS);
    },
    [clearNavTimers, fallbackHardNavigate, tryCompleteWhenSettled]
  );

  const handleRouteKeyChange = useCallback(
    (nextRouteKey: string) => {
      if (lastRouteKeyRef.current === null) {
        lastRouteKeyRef.current = nextRouteKey;
        return;
      }
      if (lastRouteKeyRef.current !== nextRouteKey) {
        lastRouteKeyRef.current = nextRouteKey;
        if (isNavigatingRef.current) {
          isInitialLoadRef.current = false;
          routeCommittedRef.current = true;
          tryCompleteWhenSettled();
        }
      } else if (
        isNavigatingRef.current &&
        pendingTargetKeyRef.current &&
        pendingTargetKeyRef.current === nextRouteKey
      ) {
        routeCommittedRef.current = true;
        tryCompleteWhenSettled();
      }
    },
    [tryCompleteWhenSettled]
  );

  // Sync with PageLoadingView mount/unmount & initial document load
  useEffect(() => {
    const initialSnap = getNavSyncSnapshot();
    if (
      initialSnap.activeLoaderCount > 0 ||
      (typeof document !== "undefined" && document.readyState !== "complete")
    ) {
      beginNavigation(undefined, undefined, { isInitialLoad: true });
    }

    const onWindowLoad = () => {
      tryCompleteWhenSettled();
    };
    window.addEventListener("load", onWindowLoad);

    const unsubscribe = subscribeNavSync((snap) => {
      if (snap.activeLoaderCount > 0 && !isNavigatingRef.current) {
        beginNavigation(undefined, undefined, { isInitialLoad: true });
        return;
      }
      if (snap.activeLoaderCount === 0 && isNavigatingRef.current) {
        tryCompleteWhenSettled();
      }
    });

    return () => {
      window.removeEventListener("load", onWindowLoad);
      unsubscribe();
    };
  }, [beginNavigation, tryCompleteWhenSettled]);

  // Listen in capture phase so Next.js <Link> clicks trigger synced loading immediately,
  // and recover cleanly if a client chunk/RSC error prevents soft navigation from completing.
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

      const targetEl =
        e.target instanceof Element
          ? e.target
          : ((e.target as Node | null)?.parentElement ?? null);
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
          if (isNavigatingRef.current && getNavSyncSnapshot().activeLoaderCount === 0) {
            routeCommittedRef.current = true;
            tryCompleteWhenSettled();
          }
          return;
        }
        const resolvedHref = `${destUrl.pathname}${destUrl.search}${destUrl.hash}`;
        beginNavigation(nextKey, resolvedHref);
      } catch {
        // Ignore malformed URLs
      }
    };

    const handlePopState = () => {
      const nextKey = getWindowRouteKey();
      const observedKey = lastRouteKeyRef.current ?? nextKey;
      if (nextKey !== observedKey) {
        beginNavigation(nextKey, nextKey);
      }
    };

    const handleCustomNavStart = (e: Event) => {
      const customEvent = e as CustomEvent<NavStartDetail>;
      const requestedHref = customEvent.detail?.href || "";
      const requestedKey = customEvent.detail?.key || "";
      const currentKey = getWindowRouteKey();
      if (
        requestedKey &&
        (requestedKey === currentKey || requestedKey === lastRouteKeyRef.current)
      ) {
        return;
      }
      beginNavigation(requestedKey || undefined, requestedHref || undefined);
    };

    const handleBeforeUnload = () => {
      if (!isNavigatingRef.current) {
        beginNavigation(undefined, undefined, { isInitialLoad: true });
      }
    };

    const handlePageShow = (ev: PageTransitionEvent) => {
      lastRouteKeyRef.current = getWindowRouteKey();
      if (ev.persisted && isNavigatingRef.current) {
        routeCommittedRef.current = true;
        tryCompleteWhenSettled();
      }
    };

    const handleWindowError = (ev: ErrorEvent) => {
      if (!isNavigatingRef.current || !pendingTargetHrefRef.current) return;
      const errText = String(ev.message || ev.error?.message || "");
      if (isNavigationChunkErrorText(errText)) {
        fallbackHardNavigate(pendingTargetHrefRef.current);
      }
    };

    const handleUnhandledRejection = (ev: PromiseRejectionEvent) => {
      if (!isNavigatingRef.current || !pendingTargetHrefRef.current) return;
      const reasonText = String(
        (ev.reason && (ev.reason.message || ev.reason)) || ""
      );
      if (isNavigationChunkErrorText(reasonText)) {
        fallbackHardNavigate(pendingTargetHrefRef.current);
      }
    };

    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener("popstate", handlePopState);
    window.addEventListener(NAV_START_EVENT, handleCustomNavStart);
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("error", handleWindowError);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);

    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener(NAV_START_EVENT, handleCustomNavStart);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("error", handleWindowError);
      window.removeEventListener("unhandledrejection", handleUnhandledRejection);
      clearNavTimers();
    };
  }, [beginNavigation, clearNavTimers, fallbackHardNavigate, tryCompleteWhenSettled]);

  const roundedPercent = Math.min(100, Math.max(0, Math.round(navProgress)));

  return (
    <>
      <Suspense fallback={null}>
        <NavigationRouteObserver onRouteKeyChange={handleRouteKeyChange} />
      </Suspense>

      {barVisible && (
        <div
          aria-hidden="true"
          className="lms-nav-loader pointer-events-none fixed inset-x-0 top-0 z-[120] h-[3px] bg-slate-200/40 overflow-hidden"
        >
          <div
            className={`h-full w-full origin-left bg-blue-600 will-change-transform ${
              isCompleting
                ? "transition-[transform,opacity] duration-150 ease-out"
                : "transition-[transform,opacity] duration-200 ease-out"
            }`}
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
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 backdrop-blur-sm px-3.5 py-1.5 shadow-md">
            <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
            <span className="text-xs font-medium text-slate-700 whitespace-nowrap tabular-nums">
              {tr("Memuat halaman...", "Loading page...")} ({roundedPercent}%)
            </span>
          </div>
        </div>
      )}
    </>
  );
}
