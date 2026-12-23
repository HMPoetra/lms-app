export type LibraryCategory = "video" | "pdf" | "modul_kerja" | "tutorial";

import type { ApprovalStatus } from "./lms-types";

export type LibraryTabFilter = "all" | LibraryCategory;

export const LIBRARY_ALL_DIVISIONS_LABEL = "Semua Divisi";
export const LIBRARY_ALL_DEPARTMENTS_DISPLAY = "Semua Department";

export function isAllLibraryDepartments(raw: string | null | undefined): boolean {
  const clean = (raw || "").trim().toLowerCase();
  return !clean || clean === "semua divisi" || clean === "semua department";
}

export function formatLibraryDepartmentLabel(raw: string | null | undefined): string {
  const clean = (raw || "").trim();
  if (isAllLibraryDepartments(clean)) return LIBRARY_ALL_DEPARTMENTS_DISPLAY;
  return clean;
}

export const ALLOWED_LIBRARY_CATEGORIES: readonly LibraryCategory[] = [
  "video",
  "pdf",
  "modul_kerja",
  "tutorial",
];

export interface LibraryResourceItem {
  id: string;
  category: LibraryCategory;
  title: string;
  contentUrl: string;
  fileName: string | null;
  contentBody: string;
}

export interface LibraryItemRecord {
  id: number;
  title: string;
  description: string;
  category: LibraryCategory;
  division: string;
  departmentId?: number | null;
  targetJobLevelId?: number | null;
  restrictedToDivision: boolean;
  contentUrl: string;
  fileName: string | null;
  contentBody: string;
  resources: LibraryResourceItem[];
  tags: string[];
  isPinned: boolean;
  viewCount: number;
  approvalStatus?: ApprovalStatus;
  submittedBy?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  canEdit?: boolean;
  canDelete?: boolean;
}

export interface LibraryCategoryCounts {
  all: number;
  video: number;
  pdf: number;
  modul_kerja: number;
  tutorial: number;
}

export interface LibraryCategoryMeta {
  id: LibraryCategory;
  labelId: string;
  labelEn: string;
  shortDescId: string;
  shortDescEn: string;
  badgeClass: string;
  iconBgClass: string;
  viewerContentType: "Video" | "PDF" | "Slide" | "Text";
}

export const LIBRARY_CATEGORY_META: Record<LibraryCategory, LibraryCategoryMeta> = {
  video: {
    id: "video",
    labelId: "Video Tutorial",
    labelEn: "Video Tutorials",
    shortDescId: "Video panduan praktik per department",
    shortDescEn: "Practical tutorial videos by department",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    iconBgClass: "bg-blue-50 text-blue-600 border-blue-100",
    viewerContentType: "Video",
  },
  pdf: {
    id: "pdf",
    labelId: "Dokumen PDF",
    labelEn: "PDF Documents",
    shortDescId: "SOP, buku saku, dan diagram resmi",
    shortDescEn: "SOPs, handbooks, and official diagrams",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    iconBgClass: "bg-rose-50 text-rose-600 border-rose-100",
    viewerContentType: "PDF",
  },
  modul_kerja: {
    id: "modul_kerja",
    labelId: "Modul Kerja",
    labelEn: "Work Modules",
    shortDescId: "Panduan tugas harian, slide, dan template kerja",
    shortDescEn: "Daily job guides, slides, and work templates",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    iconBgClass: "bg-emerald-50 text-emerald-600 border-emerald-100",
    viewerContentType: "PDF",
  },
  tutorial: {
    id: "tutorial",
    labelId: "Tutorial",
    labelEn: "Tutorials",
    shortDescId: "Langkah cepat, checklist, dan solusi kendala",
    shortDescEn: "Quick steps, checklists, and troubleshooting",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    iconBgClass: "bg-amber-50 text-amber-600 border-amber-100",
    viewerContentType: "Text",
  },
};

export const LIBRARY_BUNDLE_PREFIX = "__LIB_BUNDLE_V1__\n";

export function getDistinctLibraryCategories(item: {
  category: LibraryCategory;
  resources?: LibraryResourceItem[];
}): LibraryCategory[] {
  const seen = new Set<LibraryCategory>();
  const result: LibraryCategory[] = [];
  if (Array.isArray(item.resources)) {
    for (const res of item.resources) {
      if (isLibraryCategory(res.category) && !seen.has(res.category)) {
        seen.add(res.category);
        result.push(res.category);
      }
    }
    return result;
  }
  if (isLibraryCategory(item.category)) {
    result.push(item.category);
  }
  return result;
}

export function isLibraryCategory(value: unknown): value is LibraryCategory {
  return (
    typeof value === "string" &&
    (ALLOWED_LIBRARY_CATEGORIES as readonly string[]).includes(value)
  );
}

export function resolveLibraryViewerContentType(
  category: LibraryCategory,
  contentUrl: string,
  fileName?: string | null
): "Video" | "PDF" | "Slide" | "Text" {
  const probe = `${fileName || ""} ${contentUrl || ""}`.toLowerCase().split("?")[0];
  if (category === "video") return "Video";
  if (probe.includes(".pptx") || probe.includes(".ppt")) return "Slide";
  if (probe.includes(".pdf")) return "PDF";
  if (probe.includes(".docx") || probe.includes(".doc")) return "Text";
  if (
    probe.includes("youtube.com") ||
    probe.includes("youtu.be") ||
    probe.includes("vimeo.com") ||
    probe.endsWith(".mp4") ||
    probe.endsWith(".webm")
  ) {
    return "Video";
  }
  return LIBRARY_CATEGORY_META[category].viewerContentType;
}

const RAW_LIBRARY_FILENAME_EXT_RE =
  /\.(?:jpe?g|png|webp|gif|bmp|svg|heic|pdf|docx?|pptx?|xlsx?|csv|txt|zip|rar|mp4|webm|mov|m4v|avi|mkv|mp3|wav)$/i;
const RAW_LIBRARY_AUTO_MEDIA_PREFIX_RE =
  /^(?:whatsapp\s+(?:image|video|audio|document)\b|screenshot[-_ ]?\d+|(?:img|vid|dsc|pxl)[-_ ]?\d+)/i;

export function isRawLibraryFilenameSource(
  title: string | null | undefined,
  fileName?: string | null
): boolean {
  const cleanTitle = (title || "").trim();
  if (!cleanTitle) return true;
  const cleanFile = (fileName || "").trim();
  if (cleanFile && cleanTitle.toLowerCase() === cleanFile.toLowerCase()) {
    return true;
  }
  return (
    RAW_LIBRARY_FILENAME_EXT_RE.test(cleanTitle) ||
    RAW_LIBRARY_AUTO_MEDIA_PREFIX_RE.test(cleanTitle)
  );
}

export function resolveLibraryResourceDisplayTitle(
  res: Pick<LibraryResourceItem, "title" | "fileName">,
  fallbackLabel: string
): string {
  const cleanTitle = (res.title || "").trim();
  if (!cleanTitle || isRawLibraryFilenameSource(cleanTitle, res.fileName)) {
    return fallbackLabel;
  }
  return cleanTitle;
}
