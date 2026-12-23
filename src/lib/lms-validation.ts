import {
  ApprovalStatus,
  AttendanceStatus,
  EnrollmentStatus,
  TrainingMethod,
  UserRole,
} from "./lms-types";

export interface ValidationResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  fieldErrors?: Record<string, string>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CERT_SERIAL_RE = /^[A-Z0-9\-\/]{6,48}$/;
const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;
const INDONESIAN_WA_RE = /^(?:\+62|62|0)8[1-9][0-9]{7,11}$/;

export const ALLOWED_USER_ROLES: readonly UserRole[] = [
  "kepala_admin",
  "admin",
  "trainer",
  "trainee",
];

/**
 * Strips potentially dangerous HTML tags, script injections, and control characters
 * from user-supplied plain text inputs while preserving normal punctuation.
 */
export function sanitizePlainText(input: unknown, maxLength = 500): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<(?:iframe|object|embed|svg|style)\b[^<]*(?:(?!<\/(?:iframe|object|embed|svg|style)>)<[^<]*)*<\/(?:iframe|object|embed|svg|style)>/gi, "")
    .replace(/on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:javascript|vbscript)\s*:/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Escapes CSV cells safely and neutralizes Excel/Sheets formula injection (=, +, -, @, tab, CR).
 */
export function sanitizeCsvCell(val: unknown): string {
  const raw = val === null || val === undefined ? "" : String(val);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

/**
 * Parses CSV or TSV text into a matrix of trimmed cells supporting quoted values.
 */
export function parseDelimitedText(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = text.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const sample = lines[0];
  const tabCount = (sample.match(/\t/g) || []).length;
  const semiCount = (sample.match(/;/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;
  const delimiter = tabCount >= semiCount && tabCount >= commaCount && tabCount > 0
    ? "\t"
    : semiCount > commaCount
      ? ";"
      : ",";

  return lines.map((line) => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

/**
 * Validates HTTP(S) or safe relative workspace URLs and blocks javascript:/data:/vbscript: vectors.
 */
export function validateSafeUrl(rawUrl: string): ValidationResult<string> {
  const cleaned = sanitizePlainText(rawUrl, 1024);
  if (!cleaned) {
    return { ok: false, error: "URL tidak boleh kosong." };
  }
  const normalizedForScheme = cleaned
    .replace(/[\u0000-\u0020]+/g, "")
    .replace(/%6a/gi, "j")
    .replace(/%76/gi, "v");
  if (/^(javascript|data|vbscript):/i.test(cleaned) || /^(javascript|data|vbscript):/i.test(normalizedForScheme)) {
    return { ok: false, error: "Skema URL tidak diizinkan demi keamanan." };
  }
  if (cleaned.startsWith("/")) {
    if (cleaned.startsWith("//")) {
      return { ok: false, error: "URL protocol-relative (//) tidak diizinkan." };
    }
    return { ok: true, data: cleaned };
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Gunakan protokol HTTP atau HTTPS yang valid." };
    }
    return { ok: true, data: parsed.toString() };
  } catch {
    return { ok: false, error: "Format URL tidak valid." };
  }
}

export const DEFAULT_LMS_EMAIL_DOMAIN = "lms.id";

export function buildAutoEmailFromName(
  fullName: string,
  existingEmails?: ReadonlySet<string>
): string {
  const localBase = fullName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.{2,}/g, ".")
    .slice(0, 64)
    .replace(/\.+$/g, "");
  if (!localBase) return "";

  const baseEmail = `${localBase}@${DEFAULT_LMS_EMAIL_DOMAIN}`;
  if (!existingEmails || !existingEmails.has(baseEmail)) {
    return baseEmail;
  }

  let seq = 2;
  while (existingEmails.has(`${localBase}${seq}@${DEFAULT_LMS_EMAIL_DOMAIN}`)) {
    seq += 1;
  }
  return `${localBase}${seq}@${DEFAULT_LMS_EMAIL_DOMAIN}`;
}

export function appendDefaultEmailDomain(rawEmail: unknown): string {
  const cleaned = sanitizePlainText(rawEmail, 160)
    .toLowerCase()
    .replace(/\s+/g, "");
  if (!cleaned) return "";
  if (cleaned.includes("@")) return cleaned;
  const safeLocal = cleaned.replace(/^\.+|\.+$/g, "");
  return safeLocal ? `${safeLocal}@${DEFAULT_LMS_EMAIL_DOMAIN}` : "";
}

export function validateEmail(emailRaw: unknown): ValidationResult<string> {
  const cleaned = sanitizePlainText(emailRaw, 160).toLowerCase();
  if (!cleaned) {
    return { ok: false, error: "Email wajib diisi." };
  }
  if (!EMAIL_RE.test(cleaned)) {
    return { ok: false, error: "Format email tidak valid." };
  }
  return { ok: true, data: cleaned };
}

export function validateLoginInput(payload: {
  role?: unknown;
  email?: unknown;
  identifier?: unknown;
  password?: unknown;
}): ValidationResult<{ role?: UserRole; email: string; password: string }> {
  const rawRole = typeof payload.role === "string" ? payload.role.trim() : "";
  const role = rawRole ? (rawRole as UserRole) : undefined;
  const fieldErrors: Record<string, string> = {};

  if (role && !ALLOWED_USER_ROLES.includes(role)) {
    fieldErrors.role = "Role akun tidak dikenali.";
  }

  const rawId = sanitizePlainText(payload.identifier ?? payload.email, 160).toLowerCase();
  let normalizedId = "";
  if (!rawId) {
    fieldErrors.email = "Email atau username wajib diisi.";
  } else if (rawId.includes("@")) {
    const emailRes = validateEmail(rawId);
    if (!emailRes.ok || !emailRes.data) {
      fieldErrors.email = emailRes.error || "Email tidak valid.";
    } else {
      normalizedId = emailRes.data;
    }
  } else if (!USERNAME_RE.test(rawId)) {
    fieldErrors.email = "Format username atau email tidak valid.";
  } else {
    normalizedId = rawId;
  }

  const password = typeof payload.password === "string" ? payload.password : "";
  if (password.trim().length === 0) {
    fieldErrors.password = "Kata sandi wajib diisi.";
  } else if (password.length < 4) {
    fieldErrors.password = "Kata sandi minimal 4 karakter.";
  } else if (password.length > 128) {
    fieldErrors.password = "Kata sandi maksimal 128 karakter.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      error: Object.values(fieldErrors)[0],
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      ...(role ? { role } : {}),
      email: normalizedId,
      password,
    },
  };
}

export function validateCertificateSerialQuery(serialRaw: unknown): ValidationResult<string> {
  const cleaned = sanitizePlainText(serialRaw, 64).toUpperCase();
  if (!cleaned) {
    return { ok: false, error: "Nomor seri sertifikat wajib diisi." };
  }
  if (!CERT_SERIAL_RE.test(cleaned)) {
    return {
      ok: false,
      error:
        "Nomor seri hanya boleh berisi huruf kapital, angka, '-' atau '/' (6-48 karakter).",
    };
  }
  return { ok: true, data: cleaned };
}

export function validateProfileUpdateInput(payload: {
  fullName?: unknown;
  phoneNumber?: unknown;
  division?: unknown;
  password?: unknown;
}): ValidationResult<{
  fullName: string;
  phoneNumber: string;
  division?: string;
  password?: string;
}> {
  const fieldErrors: Record<string, string> = {};
  const fullName = sanitizePlainText(payload.fullName, 120);
  const phoneNumber = sanitizePlainText(payload.phoneNumber, 32);
  const division =
    payload.division !== undefined
      ? sanitizePlainText(payload.division, 120)
      : undefined;

  if (fullName.length < 2) {
    fieldErrors.fullName = "Nama lengkap minimal 2 karakter.";
  }
  if (phoneNumber && !/^[0-9+\-\s()]{6,24}$/.test(phoneNumber)) {
    fieldErrors.phoneNumber = "Format nomor telepon tidak valid.";
  }

  let password: string | undefined;
  if (typeof payload.password === "string" && payload.password.trim().length > 0) {
    if (payload.password.trim().length < 6) {
      fieldErrors.password = "Kata sandi baru minimal 6 karakter.";
    } else {
      password = payload.password.trim().slice(0, 128);
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, error: Object.values(fieldErrors)[0], fieldErrors };
  }

  return { ok: true, data: { fullName, phoneNumber, division, password } };
}

export function validateModuleInput(payload: {
  moduleTitle?: unknown;
  syllabusSummary?: unknown;
  standardHours?: unknown;
  passingGrade?: unknown;
}): ValidationResult<{
  moduleTitle: string;
  syllabusSummary: string;
  standardHours: number;
  passingGrade: number;
}> {
  const fieldErrors: Record<string, string> = {};
  const moduleTitle = sanitizePlainText(payload.moduleTitle, 180);
  const syllabusSummary = sanitizePlainText(payload.syllabusSummary, 1200);
  const standardHours = Number(payload.standardHours);
  const passingGrade = Number(payload.passingGrade ?? 75);

  if (moduleTitle.length < 3) {
    fieldErrors.moduleTitle = "Judul modul minimal 3 karakter.";
  }
  if (!Number.isFinite(standardHours) || standardHours <= 0 || standardHours > 500) {
    fieldErrors.standardHours = "Durasi standar harus antara 1 sampai 500 jam.";
  }
  if (!Number.isFinite(passingGrade) || passingGrade < 40 || passingGrade > 100) {
    fieldErrors.passingGrade = "Ambang batas kelulusan harus antara 40 hingga 100.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, error: Object.values(fieldErrors)[0], fieldErrors };
  }

  return {
    ok: true,
    data: { moduleTitle, syllabusSummary, standardHours, passingGrade },
  };
}

export function validateScheduleInput(payload: {
  moduleId?: unknown;
  trainerId?: unknown;
  method?: unknown;
  roomOrLink?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  maxQuota?: unknown;
}): ValidationResult<{
  moduleId: number;
  trainerId: string;
  method: TrainingMethod;
  roomOrLink: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  maxQuota: number;
}> {
  const fieldErrors: Record<string, string> = {};
  const moduleId = Number(payload.moduleId);
  const trainerId = sanitizePlainText(payload.trainerId, 80);
  const method = String(payload.method || "Online") as TrainingMethod;
  const roomOrLink = sanitizePlainText(payload.roomOrLink, 240);
  const startDate = sanitizePlainText(payload.startDate, 20);
  const endDate = sanitizePlainText(payload.endDate || payload.startDate, 20);
  const startTime = sanitizePlainText(payload.startTime, 10);
  const endTime = sanitizePlainText(payload.endTime, 10);
  const maxQuota = Number(payload.maxQuota);

  if (!Number.isInteger(moduleId) || moduleId <= 0) {
    fieldErrors.moduleId = "Modul pelatihan wajib dipilih.";
  }
  if (!trainerId) fieldErrors.trainerId = "Trainer wajib dipilih.";
  if (!["Online", "Offline", "Hybrid"].includes(method)) {
    fieldErrors.method = "Metode harus Online, Offline, atau Hybrid.";
  }
  if (!roomOrLink) fieldErrors.roomOrLink = "Ruangan atau tautan sesi wajib diisi.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    fieldErrors.startDate = "Tanggal mulai harus format YYYY-MM-DD.";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    fieldErrors.endDate = "Tanggal selesai harus format YYYY-MM-DD.";
  } else if (startDate > endDate) {
    fieldErrors.endDate = "Tanggal selesai tidak boleh sebelum tanggal mulai.";
  }
  if (!/^\d{2}:\d{2}$/.test(startTime)) fieldErrors.startTime = "Jam mulai tidak valid.";
  if (!/^\d{2}:\d{2}$/.test(endTime)) fieldErrors.endTime = "Jam selesai tidak valid.";
  if (startDate === endDate && startTime >= endTime) {
    fieldErrors.endTime = "Jam selesai harus lebih akhir dari jam mulai.";
  }
  if (!Number.isInteger(maxQuota) || maxQuota < 1 || maxQuota > 1000) {
    fieldErrors.maxQuota = "Kuota kelas harus 1 - 1000 peserta.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, error: Object.values(fieldErrors)[0], fieldErrors };
  }

  return {
    ok: true,
    data: {
      moduleId,
      trainerId,
      method,
      roomOrLink,
      startDate,
      endDate,
      startTime,
      endTime,
      maxQuota,
    },
  };
}

export function validateEnrollmentStatusPatch(payload: {
  enrollmentId?: unknown;
  attendanceStatus?: unknown;
  status?: unknown;
}): ValidationResult<{
  enrollmentId: number;
  attendanceStatus?: AttendanceStatus;
  status?: EnrollmentStatus;
}> {
  const enrollmentId = Number(payload.enrollmentId);
  if (!Number.isInteger(enrollmentId) || enrollmentId <= 0) {
    return { ok: false, error: "ID enrollment wajib berupa bilangan bulat positif." };
  }
  const attendanceStatus = payload.attendanceStatus as AttendanceStatus | undefined;
  const status = payload.status as EnrollmentStatus | undefined;

  if (
    attendanceStatus &&
    !["Hadir", "Izin", "Alpha", "Belum Dicatat"].includes(attendanceStatus)
  ) {
    return { ok: false, error: "Status presensi tidak valid." };
  }
  if (
    status &&
    !["Pending", "On Progress", "Completed", "Suspended", "Failed", "Cancelled"].includes(status)
  ) {
    return { ok: false, error: "Status enrollment tidak valid." };
  }
  return { ok: true, data: { enrollmentId, attendanceStatus, status } };
}

export function validateApprovalStatus(raw: unknown): ValidationResult<ApprovalStatus> {
  const rawStr = String(raw || "").trim();
  const val = (rawStr === "Pending Verification" ? "Pending Approval" : rawStr) as ApprovalStatus;
  if (
    ![
      "Draft",
      "Pending Approval",
      "Pending Verification",
      "Under Review",
      "Revision Required",
      "Approved",
      "Done",
      "Rejected",
      "Archived",
    ].includes(val)
  ) {
    return { ok: false, error: "Status persetujuan tidak valid." };
  }
  return { ok: true, data: val };
}

export function normalizeUsername(raw: unknown): string {
  return sanitizePlainText(raw, 64)
    .toLowerCase()
    .replace(/\s+/g, ".")
    .replace(/[^a-z0-9._-]/g, "");
}

export function validateUsernameInput(raw: unknown): ValidationResult<string> {
  const clean = normalizeUsername(raw);
  if (!clean) {
    return { ok: false, error: "Username wajib diisi." };
  }
  if (!USERNAME_RE.test(clean)) {
    return {
      ok: false,
      error: "Username harus 3-40 karakter (huruf kecil, angka, titik, '-' atau '_').",
    };
  }
  return { ok: true, data: clean };
}

export function validateNikInput(raw: unknown): ValidationResult<string> {
  const digits = String(raw ?? "")
    .replace(/[\s\-]/g, "")
    .trim();
  if (!digits) {
    return { ok: false, error: "NIK 16 digit wajib diisi." };
  }
  if (!/^\d{16}$/.test(digits)) {
    return { ok: false, error: "NIK harus terdiri dari tepat 16 digit angka." };
  }
  if (/^(\d)\1{15}$/.test(digits)) {
    return { ok: false, error: "Format NIK tidak valid (pola angka berulang)." };
  }
  const regionCode = digits.slice(0, 6);
  const rawDay = Number(digits.slice(6, 8));
  const month = Number(digits.slice(8, 10));
  const serial = digits.slice(12, 16);
  const day = rawDay > 40 ? rawDay - 40 : rawDay;
  if (
    regionCode === "000000" ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    serial === "0000"
  ) {
    return {
      ok: false,
      error: "Struktur NIK tidak sesuai standar KTP Indonesia (wilayah/tanggal lahir/nomor urut).",
    };
  }
  return { ok: true, data: digits };
}

export function normalizeIndonesianWhatsApp(raw: unknown): string {
  const cleaned = String(raw ?? "")
    .replace(/[\s\-().]/g, "")
    .trim();
  if (!cleaned) return "";
  if (cleaned.startsWith("+62")) return `0${cleaned.slice(3)}`;
  if (cleaned.startsWith("62")) return `0${cleaned.slice(2)}`;
  return cleaned;
}

export function validateIndonesianWhatsApp(
  raw: unknown,
  options?: { required?: boolean }
): ValidationResult<string> {
  const normalized = normalizeIndonesianWhatsApp(raw);
  if (!normalized) {
    if (options?.required) {
      return { ok: false, error: "Nomor WhatsApp aktif wajib diisi." };
    }
    return { ok: true, data: "" };
  }
  if (!INDONESIAN_WA_RE.test(normalized)) {
    return {
      ok: false,
      error:
        "Format nomor WhatsApp Indonesia tidak valid. Gunakan awalan 08xx atau +628xx (10-15 digit).",
    };
  }
  return { ok: true, data: normalized };
}

/**
 * Generates an unpredictable temporary initial password (avoiding ambiguous characters)
 * without using static fallback literals.
 */
export function generateReadableTemporaryPassword(length = 10): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const all = upper + lower + digits;
  const targetLen = Math.max(8, Math.min(24, length));

  const randomInt = (max: number): number => {
    const gCrypto = globalThis.crypto;
    if (gCrypto && typeof gCrypto.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      const limit = Math.floor(0x100000000 / max) * max;
      let val = 0;
      do {
        gCrypto.getRandomValues(buf);
        val = buf[0];
      } while (val >= limit);
      return val % max;
    }
    return Math.floor(Math.random() * max);
  };

  const chars: string[] = [
    upper[randomInt(upper.length)],
    lower[randomInt(lower.length)],
    digits[randomInt(digits.length)],
  ];
  while (chars.length < targetLen) {
    chars.push(all[randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join("");
}

/**
 * Strictly parses account active/inactive status from manual UI or bulk CSV/XLSX files.
 */
export function parseUserStatusInput(
  raw: unknown
): ValidationResult<boolean> {
  if (typeof raw === "boolean") {
    return { ok: true, data: raw };
  }
  if (typeof raw === "number") {
    if (raw === 1) return { ok: true, data: true };
    if (raw === 0) return { ok: true, data: false };
    return { ok: false, error: `Status "${raw}" tidak valid (gunakan Aktif atau Nonaktif).` };
  }
  const s = sanitizePlainText(raw, 40).toLowerCase();
  if (!s) {
    return { ok: false, error: "Status pengguna wajib diisi (Aktif / Nonaktif)." };
  }
  if (["aktif", "active", "ya", "yes", "1", "true"].includes(s)) {
    return { ok: true, data: true };
  }
  if (["nonaktif", "non-aktif", "non aktif", "inactive", "tidak", "no", "0", "false"].includes(s)) {
    return { ok: true, data: false };
  }
  return {
    ok: false,
    error: `Status "${s}" tidak dikenali. Gunakan "Aktif" atau "Nonaktif".`,
  };
}

/**
 * Validates first-login onboarding employment & gender selection strictly against active Master Data.
 */
export function validateOnboardingMasterProfileInput(params: {
  gender: unknown;
  companyId: unknown;
  placementId: unknown;
  jobPositionId: unknown;
  jobLevelId: unknown;
  companies: readonly { id: number; isActive?: boolean }[];
  placements: readonly { id: number; isActive?: boolean }[];
  jobPositions: readonly { id: number; isActive?: boolean }[];
  jobLevels: readonly { id: number; isActive?: boolean }[];
}): ValidationResult<{
  gender: "Male" | "Female";
  companyId: number;
  placementId: number;
  jobPositionId: number;
  jobLevelId: number;
}> {
  const fieldErrors: Record<string, string> = {};

  const activeCompanies = params.companies.filter((c) => c.isActive !== false);
  const activePlacements = params.placements.filter((p) => p.isActive !== false);
  const activePositions = params.jobPositions.filter((jp) => jp.isActive !== false);
  const activeLevels = params.jobLevels.filter((jl) => jl.isActive !== false);

  if (
    activeCompanies.length === 0 ||
    activePlacements.length === 0 ||
    activePositions.length === 0 ||
    activeLevels.length === 0
  ) {
    return {
      ok: false,
      error:
        "Master Data (Perusahaan / System Operasi / Jabatan / Job Level) belum tersedia di sistem. Silakan hubungi Administrator.",
    };
  }

  const rawGender = String(params.gender ?? "").trim().toLowerCase();
  const gender =
    rawGender === "male" || rawGender === "laki-laki" || rawGender === "l"
      ? "Male"
      : rawGender === "female" || rawGender === "perempuan" || rawGender === "wanita" || rawGender === "p"
        ? "Female"
        : null;
  if (!gender) {
    fieldErrors.gender = "Gender wajib dipilih (Laki-laki / Perempuan).";
  }

  const companyId = Number(params.companyId || 0);
  if (!Number.isInteger(companyId) || !activeCompanies.some((c) => c.id === companyId)) {
    fieldErrors.companyId = "Perusahaan wajib dipilih dari Master Data yang aktif.";
  }

  const placementId = Number(params.placementId || 0);
  if (!Number.isInteger(placementId) || !activePlacements.some((p) => p.id === placementId)) {
    fieldErrors.placementId = "System Operasi / Placement wajib dipilih dari Master Data yang aktif.";
  }

  const jobPositionId = Number(params.jobPositionId || 0);
  if (!Number.isInteger(jobPositionId) || !activePositions.some((jp) => jp.id === jobPositionId)) {
    fieldErrors.jobPositionId = "Job Position / Jabatan wajib dipilih dari Master Data yang aktif.";
  }

  const jobLevelId = Number(params.jobLevelId || 0);
  if (!Number.isInteger(jobLevelId) || !activeLevels.some((jl) => jl.id === jobLevelId)) {
    fieldErrors.jobLevelId = "Job Level wajib dipilih dari Master Data yang aktif.";
  }

  if (Object.keys(fieldErrors).length > 0 || !gender) {
    return {
      ok: false,
      error: Object.values(fieldErrors)[0] || "Data profil kepegawaian belum lengkap.",
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      gender,
      companyId,
      placementId,
      jobPositionId,
      jobLevelId,
    },
  };
}
