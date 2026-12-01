import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Resolves the upload directory on disk, falling back cleanly to OS tmp
 * when running inside read-only serverless runtimes such as Netlify Functions.
 */
export function resolveWritableUploadsDir(): string {
  const configured = (process.env.LMS_UPLOADS_DIR || "").trim();
  if (configured) {
    return path.isAbsolute(configured)
      ? configured
      : path.resolve(process.cwd(), configured);
  }

  const isServerless = Boolean(
    process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME
  );
  if (isServerless) {
    return path.resolve(os.tmpdir(), "megavision-lms", "uploads");
  }

  return path.resolve(process.cwd(), "data", "uploads");
}

/**
 * Resolves all candidate directories when reading uploaded material files
 * (configured/active directory plus fallback workspace directory).
 */
export function resolveUploadFilePathForRead(safeFilename: string): string | null {
  const candidates = [
    resolveWritableUploadsDir(),
    path.resolve(process.cwd(), "data", "uploads"),
    path.resolve(os.tmpdir(), "megavision-lms", "uploads"),
  ];
  const seen = new Set<string>();
  for (const dir of candidates) {
    const resolvedDir = path.resolve(dir);
    if (seen.has(resolvedDir)) continue;
    seen.add(resolvedDir);
    const fullPath = path.resolve(resolvedDir, safeFilename);
    if (!fullPath.startsWith(`${resolvedDir}${path.sep}`)) continue;
    if (fs.existsSync(fullPath)) return fullPath;
  }
  return null;
}
