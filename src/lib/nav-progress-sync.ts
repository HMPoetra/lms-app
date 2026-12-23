export type NavSyncPhase = "idle" | "loading" | "completing";

export interface NavSyncSnapshot {
  active: boolean;
  progress: number;
  mode: "determinate" | "indeterminate";
  statusText: string;
  phase: NavSyncPhase;
  activeLoaderCount: number;
  pendingTargetKey: string | null;
  pendingTargetHref: string | null;
}

type NavSyncListener = (snapshot: NavSyncSnapshot) => void;

const listeners = new Set<NavSyncListener>();

let state: NavSyncSnapshot = {
  active: false,
  progress: 0,
  mode: "indeterminate",
  statusText: "Menyiapkan halaman...",
  phase: "idle",
  activeLoaderCount: 0,
  pendingTargetKey: null,
  pendingTargetHref: null,
};

function emit() {
  const snap = { ...state };
  listeners.forEach((listener) => {
    try {
      listener(snap);
    } catch {
      // ignore subscriber failure
    }
  });
}

export function normalizeRouteKey(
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

export function getWindowRouteKey(): string {
  if (typeof window === "undefined") return "/";
  return normalizeRouteKey(window.location.pathname, window.location.search);
}

export function getNavSyncSnapshot(): NavSyncSnapshot {
  return { ...state };
}

export function updateNavSyncState(patch: Partial<NavSyncSnapshot>) {
  state = { ...state, ...patch };
  emit();
}

export function subscribeNavSync(listener: NavSyncListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Registers a blocking page-level loading view (AppShell hydration or Next.js loading.tsx)
 * so global navigation/reload indicators never declare completion before content is mounted.
 */
export function registerActivePageLoader(): () => void {
  state = {
    ...state,
    activeLoaderCount: state.activeLoaderCount + 1,
    active: true,
    phase: state.phase === "idle" ? "loading" : state.phase,
    statusText: state.statusText || "Memuat halaman dan data pelatihan...",
  };
  emit();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    state = {
      ...state,
      activeLoaderCount: Math.max(0, state.activeLoaderCount - 1),
    };
    emit();
  };
}
