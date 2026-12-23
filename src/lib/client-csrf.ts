"use client";

export const LMS_CSRF_COOKIE_NAME = "lms_csrf";

export function getClientCsrfToken(): string {
  if (typeof document === "undefined") return "";
  const rawCookie = document.cookie || "";
  for (const part of rawCookie.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === LMS_CSRF_COOKIE_NAME) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return "";
}

export function withCsrfHeaders(
  headers?: HeadersInit
): Record<string, string> {
  const result: Record<string, string> = {};
  if (headers instanceof Headers) {
    headers.forEach((v, k) => {
      result[k] = v;
    });
  } else if (Array.isArray(headers)) {
    for (const [k, v] of headers) {
      result[k] = v;
    }
  } else if (headers) {
    Object.assign(result, headers);
  }
  const csrf = getClientCsrfToken();
  if (csrf) {
    result["X-LMS-CSRF-Token"] = csrf;
  }
  return result;
}
