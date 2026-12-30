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
  // Always wipe leftover `.next-dev` on fresh dev boot because dev webpack uses
  // an in-memory cache (`config.cache = { type: "memory" }`). Keeping stale
  // `.next-dev/server` artifacts across restarts causes missing vendor-chunk
  // errors such as `Cannot find module './vendor-chunks/lucide-react.js'`.
  if (fs.existsSync(devDir)) {
    safeRemove(devDir);
  }
  if (fs.existsSync(traceFile)) {
    safeRemove(traceFile);
  }
  if (fs.existsSync(legacyWebpackCacheDir)) {
    safeRemove(legacyWebpackCacheDir);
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
