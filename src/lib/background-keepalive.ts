"use client";

/**
 * Background-resilient timer powered by an inline Blob Web Worker.
 * Browser main-thread intervals (`window.setInterval`) are throttled or frozen
 * when a user switches tabs / Alt-Tabs to another application; Blob Worker ticks
 * continue reliably in the background so WebRTC heartbeats, virtual camera
 * processing, and signaling keep-alive stay active without dropping sessions.
 */
export function startBackgroundTicker(
  onTick: () => void,
  intervalMs: number
): () => void {
  const safeInterval = Math.max(16, Math.round(intervalMs));

  if (typeof window === "undefined") {
    return () => undefined;
  }

  if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined") {
    let worker: Worker | null = null;
    let blobUrl = "";
    try {
      const source = `
        var id = setInterval(function () { self.postMessage(1); }, ${safeInterval});
        self.onmessage = function (ev) {
          if (ev && ev.data === "stop") {
            clearInterval(id);
            self.close();
          }
        };
      `;
      const blob = new Blob([source], { type: "application/javascript" });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);
      worker.onmessage = () => {
        try {
          onTick();
        } catch {
          // isolate callback errors
        }
      };
      worker.onerror = () => {
        // Ignore worker runtime error; timer still cleanup-safe
      };

      return () => {
        try {
          worker?.postMessage("stop");
          worker?.terminate();
        } catch {
          // ignore
        }
        if (blobUrl) {
          try {
            URL.revokeObjectURL(blobUrl);
          } catch {
            // ignore
          }
        }
      };
    } catch {
      if (blobUrl) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
      }
      // Fall back to standard window.setInterval below
    }
  }

  const timerId = window.setInterval(() => {
    try {
      onTick();
    } catch {
      // ignore
    }
  }, safeInterval);

  return () => {
    window.clearInterval(timerId);
  };
}

/**
 * Holds a Web Lock while an active session/meeting tab runs so Chromium/Edge
 * Memory Saver & tab freezing do not suspend or discard the tab in background.
 */
export function acquireBackgroundTabLock(lockName: string): () => void {
  if (typeof navigator === "undefined" || !("locks" in navigator)) {
    return () => undefined;
  }

  let released = false;
  let releaseResolve: (() => void) | null = null;

  try {
    void navigator.locks
      .request(lockName, { mode: "exclusive", ifAvailable: true }, () => {
        if (released) return Promise.resolve();
        return new Promise<void>((resolve) => {
          releaseResolve = resolve;
        });
      })
      .catch(() => undefined);
  } catch {
    // ignore unsupported environments
  }

  return () => {
    released = true;
    releaseResolve?.();
    releaseResolve = null;
  };
}
