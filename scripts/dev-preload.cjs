"use strict";

/**
 * Dev-only preload guard for Next.js `.next-dev/trace` WriteStream.
 * Next.js `RotatingWriteStream` opens `trace` via `fs.createWriteStream` without attaching
 * an `error` listener, so any transient Windows/USB lock error (`UNKNOWN` / `EBUSY`) on `trace`
 * crashes the whole dev server with an unhandled WriteStream error event.
 */
const fs = require("fs");
const path = require("path");

const originalCreateWriteStream = fs.createWriteStream;
let traceErrorWarned = false;

function isNextTraceTarget(targetPath) {
  if (typeof targetPath !== "string" && !Buffer.isBuffer(targetPath)) {
    return false;
  }
  const normalized = path.normalize(String(targetPath)).toLowerCase();
  return (
    (normalized.endsWith(`${path.sep}.next-dev${path.sep}trace`) ||
      normalized.endsWith(`${path.sep}.next${path.sep}trace`))
  );
}

fs.createWriteStream = function guardedCreateWriteStream(filePath, options) {
  const stream = originalCreateWriteStream.call(this, filePath, options);
  if (isNextTraceTarget(filePath) && stream && typeof stream.on === "function") {
    stream.on("error", (err) => {
      if (!traceErrorWarned) {
        traceErrorWarned = true;
        const code = err && err.code ? err.code : "UNKNOWN";
        console.warn(
          `[DEV_TRACE_WARN] Tidak dapat menulis log trace Next.js (${code}); dev server tetap berjalan.`
        );
      }
    });
  }
  return stream;
};
