export const LMS_STORAGE_KEY_V2 = "megavision_lms_store_v2";
export const LMS_LEGACY_STORAGE_KEY_V1 = "megavision_lms_store_v1";
export const LMS_SESSION_KEY = "megavision_lms_session";

/**
 * Clears any legacy LocalStorage LMS snapshots so server Supabase remains the sole source of truth.
 */
export function clearLMSStoreFromStorage(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(LMS_STORAGE_KEY_V2);
    localStorage.removeItem(LMS_LEGACY_STORAGE_KEY_V1);
    localStorage.removeItem(LMS_SESSION_KEY);
  } catch {
    // Ignore storage access restriction errors
  }
}
