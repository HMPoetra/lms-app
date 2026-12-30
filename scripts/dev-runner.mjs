import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const projectRoot = process.cwd();
const devDir = path.join(projectRoot, ".next-dev");
const traceFile = path.join(devDir, "trace");
const legacyWebpackCacheDir = path.join(devDir, "cache", "webpack");
const preloadPath = path.join(projectRoot, "scripts", "dev-preload.cjs");
const nextBinPath = path.join(projectRoot, "node_modules", "next", "dist", "bin", "next");

function safeRemove(targetPath) {
  try {
    fs.rmSync(targetPath, { recursive: true, force: true });
  } catch (err) {
    console.warn(
      `[DEV_PREP_WARN] Gagal membersihkan ${path.basename(targetPath)}:`,
      err instanceof Error ? err.message : String(err)
    );
  }
}

function prepareDevArtifacts() {
  // Always remove leftover `.next-dev/trace` so Next opens a clean file handle
  if (fs.existsSync(traceFile)) {
    safeRemove(traceFile);
  }

  // Remove old persistent disk webpack cache if left behind (memory cache is now used in dev)
  if (fs.existsSync(legacyWebpackCacheDir)) {
    safeRemove(legacyWebpackCacheDir);
  }

  // Verify `.next-dev` is readable and manifests are not truncated/corrupted
  if (fs.existsSync(devDir)) {
    try {
      const entries = fs.readdirSync(devDir);
      if (entries.includes("server")) {
        const manifestFiles = ["routes-manifest.json", "build-manifest.json"];
        for (const mf of manifestFiles) {
          const mfPath = path.join(devDir, mf);
          if (!fs.existsSync(mfPath)) {
            throw new Error(`Missing ${mf}`);
          }
          JSON.parse(fs.readFileSync(mfPath, "utf8"));
        }
      }
    } catch {
      console.warn(
        "[DEV_PREP_WARN] Mendeteksi cache .next-dev rusak/terpotong; membersihkan seluruh .next-dev sebelum memulai..."
      );
      safeRemove(devDir);
    }
  }
}

prepareDevArtifacts();

const preloadArg = preloadPath.includes(" ")
  ? `--require "${preloadPath}"`
  : `--require ${preloadPath}`;
const existingNodeOpts = (process.env.NODE_OPTIONS || "").trim();
const nextNodeOpts = existingNodeOpts.includes("dev-preload.cjs")
  ? existingNodeOpts
  : [existingNodeOpts, preloadArg].filter(Boolean).join(" ");

const child = spawn(
  process.execPath,
  [nextBinPath, "dev", ...process.argv.slice(2)],
  {
    cwd: projectRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_OPTIONS: nextNodeOpts,
      NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED || "1",
    },
  }
);

const forwardSignal = (signal) => {
  if (!child.killed) {
    try {
      child.kill(signal);
    } catch {
      // ignore
    }
  }
};

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
