import path from "path";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

/** @param {string} phase @returns {import('next').NextConfig} */
export default function nextConfig(phase) {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    // Isolate dev artifacts from production `.next` to prevent webpack chunk collisions (`Cannot find module './611.js'`)
    distDir: isDev ? ".next-dev" : ".next",
    reactStrictMode: true,
    poweredByHeader: false,
    serverExternalPackages: ["node:sqlite"],
    async headers() {
      const scriptSrc = isDev
        ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
        : "script-src 'self' 'unsafe-inline'";
      const connectSrc = isDev
        ? "connect-src 'self' ws: wss:"
        : "connect-src 'self'";
      const csp = [
        "default-src 'self'",
        scriptSrc,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        "media-src 'self' blob: https:",
        "frame-src 'self' blob: https:",
        connectSrc,
        "object-src 'self' blob:",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'",
      ].join("; ");
      return [
        {
          source: "/:path*",
          headers: [
            { key: "X-Frame-Options", value: "SAMEORIGIN" },
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
            {
              key: "Permissions-Policy",
              value: "camera=(), microphone=(), geolocation=()",
            },
            {
              key: "Strict-Transport-Security",
              value: "max-age=31536000; includeSubDomains",
            },
            { key: "Content-Security-Policy", value: csp },
          ],
        },
      ];
    },
    webpack: (config, { isServer }) => {
      config.resolve.alias["@"] = path.resolve(process.cwd(), "src");
      if (isServer) {
        config.externals = config.externals || [];
        if (Array.isArray(config.externals)) {
          config.externals.push({ "node:sqlite": "commonjs node:sqlite" });
        }
      }
      return config;
    },
  };
}
