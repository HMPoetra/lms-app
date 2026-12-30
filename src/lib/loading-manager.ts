export type LoadingKind =
  | "global"
  | "page"
  | "content"
  | "action"
  | "data"
  | "navigation";

export type LoadingMode = "determinate" | "indeterminate";

export type LoadingStatus =
  | "loading"
  | "retrying"
  | "completing"
  | "success"
  | "error"
  | "cancelled";

export type LoadingErrorKind =
  | "timeout"
  | "network"
  | "unauthorized"
  | "forbidden"
  | "server"
  | "cancelled";

export interface LoadingTask {
  id: string;
  kind: LoadingKind;
  scope: string;
  title: string;
  statusText: string;
  mode: LoadingMode;
  progress: number;
  status: LoadingStatus;
  blocking: boolean;
  errorMessage?: string;
  errorKind?: LoadingErrorKind;
  retryCount: number;
  hasRetry: boolean;
  startedAt: number;
  updatedAt: number;
}

export interface LoadingManagerSnapshot {
  tasks: LoadingTask[];
  activeCount: number;
  blockingTask: LoadingTask | null;
  errorTask: LoadingTask | null;
  primaryTask: LoadingTask | null;
  aggregateMode: LoadingMode;
  aggregateProgress: number;
}

export interface StartTaskOptions {
  id?: string;
  kind?: LoadingKind;
  scope?: string;
  title: string;
  statusText?: string;
  mode?: LoadingMode;
  progress?: number;
  blocking?: boolean;
  onRetry?: () => void | Promise<unknown>;
  abortController?: AbortController;
}

type Listener = () => void;

const listeners = new Set<Listener>();
const taskMap = new Map<string, LoadingTask>();
const retryCallbacks = new Map<string, () => void | Promise<unknown>>();
const abortControllers = new Map<string, AbortController>();
const completionTimers = new Map<string, ReturnType<typeof setTimeout>>();

let seq = 0;

function computeSnapshot(): LoadingManagerSnapshot {
  const tasks = Array.from(taskMap.values()).sort((a, b) => a.startedAt - b.startedAt);
  const runningTasks = tasks.filter(
    (t) => t.status === "loading" || t.status === "retrying" || t.status === "completing"
  );
  const blockingErrorTask =
    [...tasks]
      .reverse()
      .find((t) => t.status === "error" && (t.blocking || t.kind === "global" || t.kind === "page")) ||
    null;

  const errorTask =
    blockingErrorTask ||
    [...tasks].reverse().find((t) => t.status === "error") ||
    null;

  const blockingTask =
    blockingErrorTask ||
    [...runningTasks].reverse().find((t) => t.blocking) ||
    null;

  const primaryTask =
    blockingTask ||
    [...runningTasks].reverse().find((t) => t.kind === "page" || t.kind === "global") ||
    [...runningTasks].reverse()[0] ||
    null;

  let aggregateMode: LoadingMode = "indeterminate";
  let aggregateProgress = 0;

  if (blockingTask?.status === "error") {
    aggregateMode = blockingTask.mode;
    aggregateProgress = blockingTask.progress;
  } else if (runningTasks.length === 1) {
    aggregateMode = runningTasks[0].mode;
    aggregateProgress = runningTasks[0].progress;
  } else if (runningTasks.length > 1) {
    const allDeterminate = runningTasks.every((t) => t.mode === "determinate");
    if (allDeterminate) {
      aggregateMode = "determinate";
      const sum = runningTasks.reduce((acc, t) => acc + t.progress, 0);
      aggregateProgress = Math.round(sum / runningTasks.length);
    } else if (runningTasks.some((t) => t.mode === "determinate")) {
      const det = runningTasks.filter((t) => t.mode === "determinate");
      const doneFraction =
        tasks.filter((t) => t.status === "completing" || t.status === "success").length;
      const denom = runningTasks.length + doneFraction;
      if (det.length === runningTasks.length || denom > 0) {
        aggregateMode = "indeterminate";
        aggregateProgress = Math.round(
          det.reduce((acc, t) => acc + t.progress, 0) / det.length
        );
      }
    }
  }

  return {
    tasks,
    activeCount: runningTasks.length,
    blockingTask,
    errorTask,
    primaryTask,
    aggregateMode,
    aggregateProgress: Math.min(100, Math.max(0, aggregateProgress)),
  };
}

let cachedSnapshot: LoadingManagerSnapshot = computeSnapshot();

function notify() {
  cachedSnapshot = computeSnapshot();
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber exception
    }
  });
}

function clearCompletionTimer(id: string) {
  const timer = completionTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    completionTimers.delete(id);
  }
}

export function clampProgress(value: number, allowComplete = false): number {
  if (!Number.isFinite(value)) return 0;
  const max = allowComplete ? 100 : 99;
  return Math.min(max, Math.max(0, Math.round(value)));
}

export function classifyLoadingError(
  err: unknown,
  httpStatus?: number
): { kind: LoadingErrorKind; message: string } {
  if (httpStatus === 401) {
    return {
      kind: "unauthorized",
      message: "Sesi login Anda telah berakhir atau tidak valid. Silakan masuk kembali.",
    };
  }
  if (httpStatus === 403) {
    return {
      kind: "forbidden",
      message: "Anda tidak memiliki izin untuk menjalankan tindakan ini.",
    };
  }
  if (err instanceof DOMException && err.name === "AbortError") {
    return {
      kind: "cancelled",
      message: "Proses dibatalkan atau melebihi batas waktu koneksi.",
    };
  }
  if (err instanceof Error) {
    const low = err.message.toLowerCase();
    if (low.includes("timeout") || low.includes("waktu") || low.includes("abort")) {
      return {
        kind: "timeout",
        message: err.message || "Waktu permintaan habis (timeout). Periksa koneksi Anda.",
      };
    }
    if (
      (typeof navigator !== "undefined" && navigator.onLine === false) ||
      low.includes("failed to fetch") ||
      low.includes("networkerror") ||
      low.includes("network") ||
      low.includes("load failed")
    ) {
      return {
        kind: "network",
        message: "Koneksi jaringan terputus. Periksa internet Anda lalu coba lagi.",
      };
    }
    return {
      kind: "server",
      message: err.message || "Terjadi kesalahan saat memproses permintaan.",
    };
  }
  return {
    kind: "server",
    message: typeof err === "string" && err.trim() ? err : "Terjadi kesalahan sistem.",
  };
}

export const loadingManager = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getSnapshot(): LoadingManagerSnapshot {
    return cachedSnapshot;
  },

  startTask(opts: StartTaskOptions): string {
    const id =
      opts.id || `lds_${opts.kind || "global"}_${Date.now()}_${++seq}`;
    clearCompletionTimer(id);

    const now = Date.now();
    const prev = taskMap.get(id);
    const mode: LoadingMode = opts.mode || "indeterminate";
    const initialProgress =
      mode === "determinate"
        ? clampProgress(opts.progress ?? 0, false)
        : 0;

    const nextTask: LoadingTask = {
      id,
      kind: opts.kind || "global",
      scope: opts.scope || id,
      title: opts.title,
      statusText: opts.statusText || "Memproses permintaan...",
      mode,
      progress: initialProgress,
      status: prev?.status === "retrying" ? "retrying" : "loading",
      blocking: Boolean(opts.blocking),
      errorMessage: undefined,
      errorKind: undefined,
      retryCount: prev?.status === "retrying" ? prev.retryCount : 0,
      hasRetry: Boolean(opts.onRetry),
      startedAt: prev?.startedAt ?? now,
      updatedAt: now,
    };

    if (opts.onRetry) retryCallbacks.set(id, opts.onRetry);
    else retryCallbacks.delete(id);

    if (opts.abortController) abortControllers.set(id, opts.abortController);
    else abortControllers.delete(id);

    taskMap.set(id, nextTask);
    notify();
    return id;
  },

  advanceTask(
    id: string,
    patch: {
      progress?: number;
      statusText?: string;
      mode?: LoadingMode;
      title?: string;
    }
  ) {
    const curr = taskMap.get(id);
    if (!curr || curr.status === "error" || curr.status === "cancelled") return;

    const nextMode = patch.mode ?? curr.mode;
    let nextProgress = curr.progress;
    if (typeof patch.progress === "number" && Number.isFinite(patch.progress)) {
      const clamped = clampProgress(patch.progress, false);
      // Strictly monotonic forward during normal loading
      nextProgress =
        curr.status === "retrying" ? clamped : Math.max(curr.progress, clamped);
    }

    taskMap.set(id, {
      ...curr,
      title: patch.title ?? curr.title,
      statusText: patch.statusText ?? curr.statusText,
      mode: nextMode,
      progress: nextMode === "determinate" ? nextProgress : curr.progress,
      status: curr.status === "retrying" ? "loading" : curr.status,
      updatedAt: Date.now(),
    });
    notify();
  },

  markRetrying(id: string, statusText = "Mencoba ulang permintaan...") {
    const curr = taskMap.get(id);
    if (!curr) return;
    clearCompletionTimer(id);
    taskMap.set(id, {
      ...curr,
      status: "retrying",
      progress: 0,
      errorMessage: undefined,
      errorKind: undefined,
      retryCount: curr.retryCount + 1,
      statusText,
      updatedAt: Date.now(),
    });
    notify();
  },

  completeTask(
    id: string,
    statusText = "Selesai",
    holdMs = 340
  ) {
    const curr = taskMap.get(id);
    if (!curr) return;
    if (curr.status === "error" || curr.status === "cancelled") return;

    clearCompletionTimer(id);
    taskMap.set(id, {
      ...curr,
      mode: "determinate",
      progress: 100,
      status: "completing",
      statusText,
      updatedAt: Date.now(),
    });
    notify();

    const timer = setTimeout(() => {
      completionTimers.delete(id);
      const latest = taskMap.get(id);
      if (!latest || latest.status !== "completing") return;
      taskMap.delete(id);
      retryCallbacks.delete(id);
      abortControllers.delete(id);
      notify();
    }, holdMs);
    completionTimers.set(id, timer);
  },

  failTask(
    id: string,
    opts: {
      message: string;
      kind?: LoadingErrorKind;
      allowRetry?: boolean;
    }
  ) {
    const curr = taskMap.get(id);
    if (!curr) return;
    clearCompletionTimer(id);
    abortControllers.delete(id);

    taskMap.set(id, {
      ...curr,
      status: "error",
      // Never show 100% on a failed process
      progress: Math.min(99, curr.progress),
      statusText: "Terjadi kendala saat memproses",
      errorMessage: opts.message || "Permintaan gagal diproses.",
      errorKind: opts.kind || "server",
      hasRetry: opts.allowRetry ?? retryCallbacks.has(id),
      updatedAt: Date.now(),
    });
    notify();
  },

  retryTask(id: string) {
    const cb = retryCallbacks.get(id);
    if (!cb) return;
    this.markRetrying(id, "Menghubungkan ulang...");
    void Promise.resolve(cb()).catch(() => undefined);
  },

  cancelTask(id: string) {
    clearCompletionTimer(id);
    const ctrl = abortControllers.get(id);
    if (ctrl) {
      try {
        ctrl.abort(new DOMException("Dibatalkan oleh pengguna", "AbortError"));
      } catch {
        // ignore
      }
      abortControllers.delete(id);
    }
    taskMap.delete(id);
    retryCallbacks.delete(id);
    notify();
  },

  dismissTask(id: string) {
    clearCompletionTimer(id);
    taskMap.delete(id);
    retryCallbacks.delete(id);
    abortControllers.delete(id);
    notify();
  },

  clearAllTasks() {
    for (const timer of completionTimers.values()) clearTimeout(timer);
    completionTimers.clear();
    for (const ctrl of abortControllers.values()) {
      try {
        ctrl.abort();
      } catch {
        // ignore
      }
    }
    abortControllers.clear();
    retryCallbacks.clear();
    taskMap.clear();
    notify();
  },
};

export interface ManagedTaskControl {
  taskId: string;
  signal: AbortSignal;
  advance: (progress: number, statusText?: string) => void;
  setStatusText: (statusText: string) => void;
}

/**
 * Executes an async operation bound cleanly to the centralized loading manager
 * with timeout handling, AbortController cancellation, error state, and Retry support.
 */
export async function runManagedTask<T>(
  options: StartTaskOptions & {
    timeoutMs?: number;
    completeText?: string;
    keepErrorOverlay?: boolean;
  },
  executor: (ctl: ManagedTaskControl) => Promise<T>
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const fixedId =
    options.id || `lds_${options.kind || "action"}_${Date.now()}_${++seq}`;

  const runAttempt = async (): Promise<T> => {
    const controller = new AbortController();
    let timedOut = false;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort(
              new DOMException(
                "Permintaan melebihi batas waktu server. Silakan coba lagi.",
                "AbortError"
              )
            );
          }, timeoutMs)
        : null;

    loadingManager.startTask({
      ...options,
      id: fixedId,
      abortController: controller,
      onRetry: options.onRetry ?? runAttempt,
    });

    try {
      const result = await executor({
        taskId: fixedId,
        signal: controller.signal,
        advance: (progress: number, statusText?: string) => {
          loadingManager.advanceTask(fixedId, {
            mode: "determinate",
            progress,
            statusText,
          });
        },
        setStatusText: (statusText: string) => {
          loadingManager.advanceTask(fixedId, { statusText });
        },
      });
      loadingManager.completeTask(fixedId, options.completeText || "Selesai");
      return result;
    } catch (err) {
      if (timer) clearTimeout(timer);
      const classified = classifyLoadingError(
        timedOut
          ? new Error("Permintaan melebihi batas waktu server. Silakan coba lagi.")
          : err
      );
      if (classified.kind === "cancelled" && !timedOut && !options.keepErrorOverlay) {
        loadingManager.dismissTask(fixedId);
      } else {
        loadingManager.failTask(fixedId, {
          message: classified.message,
          kind: timedOut ? "timeout" : classified.kind,
          allowRetry: true,
        });
        if (!options.blocking && !options.keepErrorOverlay) {
          // For inline callers handling their own error UI, auto-dismiss global pill shortly after reporting
          setTimeout(() => {
            const t = taskMap.get(fixedId);
            if (t?.status === "error" && !t.blocking) {
              loadingManager.dismissTask(fixedId);
            }
          }, 4000);
        }
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  return runAttempt();
}

/**
 * Genuine byte-level upload helper (`XMLHttpRequest.upload.onprogress`) so upload
 * percentages reflect real network bytes transmitted instead of synthetic timers.
 */
export function uploadWithRealProgress<T = Record<string, unknown>>(params: {
  url: string;
  formData: FormData;
  headers?: Record<string, string>;
  title: string;
  scope?: string;
  blocking?: boolean;
  timeoutMs?: number;
  onProgress?: (percent: number, statusText: string) => void;
}): Promise<{ ok: boolean; status: number; data: T }> {
  const {
    url,
    formData,
    headers,
    title,
    scope = "upload:file",
    blocking = false,
    timeoutMs = 120_000,
    onProgress,
  } = params;

  const taskId = loadingManager.startTask({
    kind: "action",
    scope,
    title,
    statusText: "Menyiapkan berkas untuk diunggah...",
    mode: "determinate",
    progress: 0,
    blocking,
  });

  return new Promise((resolve, reject) => {
    if (typeof XMLHttpRequest === "undefined") {
      fetch(url, { method: "POST", body: formData, headers, credentials: "same-origin" })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as T;
          if (res.ok) loadingManager.completeTask(taskId, "Unggahan selesai");
          else loadingManager.failTask(taskId, { message: "Gagal mengunggah berkas." });
          resolve({ ok: res.ok, status: res.status, data });
        })
        .catch((err) => {
          loadingManager.failTask(taskId, classifyLoadingError(err));
          reject(err);
        });
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.withCredentials = true;
    xhr.timeout = timeoutMs;

    if (headers) {
      for (const [k, v] of Object.entries(headers)) {
        xhr.setRequestHeader(k, v);
      }
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        // Reserve 0..88% for real byte upload, 89..98% for server storage & verification
        const pct = Math.min(88, Math.max(1, Math.round((ev.loaded / ev.total) * 88)));
        const txt = `Mengunggah data ke database (${pct}%)...`;
        loadingManager.advanceTask(taskId, {
          mode: "determinate",
          progress: pct,
          statusText: txt,
        });
        onProgress?.(pct, txt);
      } else {
        const txt = "Mengunggah data ke server...";
        loadingManager.advanceTask(taskId, {
          mode: "indeterminate",
          statusText: txt,
        });
        onProgress?.(0, txt);
      }
    };

    xhr.upload.onload = () => {
      const txt = "Menyimpan & memvalidasi berkas di database...";
      loadingManager.advanceTask(taskId, {
        mode: "determinate",
        progress: 92,
        statusText: txt,
      });
      onProgress?.(92, txt);
    };

    xhr.onreadystatechange = () => {
      if (xhr.readyState !== XMLHttpRequest.DONE) return;
      let parsed = {} as T & { ok?: boolean; error?: string };
      try {
        parsed = JSON.parse(xhr.responseText || "{}") as T & { ok?: boolean; error?: string };
      } catch {
        // ignore JSON parse failure
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed.ok !== false) {
        loadingManager.completeTask(taskId, "Berkas berhasil tersimpan");
        onProgress?.(100, "Berkas berhasil tersimpan");
        resolve({ ok: true, status: xhr.status, data: parsed });
        return;
      }

      if (xhr.status === 0) {
        return; // Handled by onerror / ontimeout / onabort
      }

      const classified = classifyLoadingError(
        new Error(parsed.error || `Gagal mengunggah berkas (HTTP ${xhr.status}).`),
        xhr.status
      );
      loadingManager.failTask(taskId, {
        message: parsed.error || classified.message,
        kind: classified.kind,
        allowRetry: false,
      });
      resolve({ ok: false, status: xhr.status, data: parsed });
    };

    xhr.onerror = () => {
      const err = new Error("Koneksi terputus saat mengunggah berkas.");
      loadingManager.failTask(taskId, {
        message: err.message,
        kind: "network",
        allowRetry: false,
      });
      reject(err);
    };

    xhr.ontimeout = () => {
      const err = new Error("Batas waktu unggah terlampaui.");
      loadingManager.failTask(taskId, {
        message: err.message,
        kind: "timeout",
        allowRetry: false,
      });
      reject(err);
    };

    xhr.onabort = () => {
      loadingManager.dismissTask(taskId);
      reject(new DOMException("Unggahan dibatalkan.", "AbortError"));
    };

    xhr.send(formData);
  });
}

/**
 * Streams a fetch response and reports genuine `loaded / Content-Length` percentage
 * (or authentic `indeterminate` when `Content-Length` is unavailable).
 */
export async function readResponseTextWithRealProgress(
  response: Response,
  onBytesProgress: (loadedBytes: number, totalBytes: number | null) => void
): Promise<string> {
  const totalHeader = response.headers.get("content-length");
  const totalBytes =
    totalHeader && Number.isFinite(Number(totalHeader)) && Number(totalHeader) > 0
      ? Number(totalHeader)
      : null;

  if (!response.body) {
    const text = await response.text();
    onBytesProgress(text.length, totalBytes);
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onBytesProgress(loaded, totalBytes);
    }
  }

  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const ch of chunks) {
    merged.set(ch, offset);
    offset += ch.byteLength;
  }
  return new TextDecoder().decode(merged);
}
