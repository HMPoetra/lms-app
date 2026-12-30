import path from "path";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

/** @param {string} phase @returns {import('next').NextConfig} */
export default function nextConfig(phase) {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    // Isolate dev artifacts from production `.next` to prevent webpack chunk collisions (`Cannot find module './611.js'`)
    distDir: isDev ? ".next-dev" : ".next",
    serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
    reactStrictMode: true,
    poweredByHeader: false,
    productionBrowserSourceMaps: false,
    compress: true,
    experimental: {
      optimizePackageImports: ["lucide-react", "recharts"],
      middlewareClientMaxBodySize: "18mb",
    },
    async headers() {
      const scriptSrc = isDev
        ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://challenges.cloudflare.com"
        : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://challenges.cloudflare.com";
      const connectSrc = "connect-src 'self' ws: wss: https:";
      const csp = [
        "default-src 'self'",
        scriptSrc,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        "media-src 'self' blob: data: https:",
        "frame-src 'self' blob: https:",
        "worker-src 'self' blob:",
        connectSrc,
        "object-src 'none'",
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
            { key: "X-XSS-Protection", value: "0" },
            { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
            { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
            { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
            {
              key: "Permissions-Policy",
              value: "camera=(self), microphone=(self), display-capture=(self), geolocation=()",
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
    webpack: (config, { dev }) => {
      config.resolve.alias["@"] = path.resolve(process.cwd(), "src");
      if (dev) {
        // Keep webpack compilation cache in memory during dev to eliminate heavy .pack.gz disk churn,
        // and explicitly ignore `.next-dev` so Watchpack never watches Next's own dev output folder.
        config.cache = { type: "memory" };
        config.watchOptions = {
          ...(config.watchOptions || {}),
          ignored:
            /[\\/](?:\.git|\.next|\.next-dev|node_modules|database-audit|data)(?:[\\/]|$)/,
        };
      }
      return config;
    },
  };
}
