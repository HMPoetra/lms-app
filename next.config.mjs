import path from "path";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

/** @param {string} phase @returns {import('next').NextConfig} */
export default function nextConfig(phase) {
  return {
    // Isolate dev artifacts from production `.next` to prevent webpack chunk collisions (`Cannot find module './611.js'`)
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
    reactStrictMode: true,
    serverExternalPackages: ["node:sqlite"],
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
