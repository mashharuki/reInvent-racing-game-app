import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The publishable key and URL are safe in browser code (RLS protects the data).
  // `aws amplifygen3 local run` and every deployment set them at build time.
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL,
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
  },
  // The dev badge sits over the sign-out button in the left panel.
  devIndicators: { position: "bottom-right" },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
