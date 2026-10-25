import type { NextConfig } from "next";

const config: NextConfig = {
  ...(process.env.FOCUSFLOW_TEST_BUILD_DIR && {
    distDir: process.env.FOCUSFLOW_TEST_BUILD_DIR,
    typescript: {
      tsconfigPath: process.env.FOCUSFLOW_TEST_TSCONFIG || "tsconfig.json",
    },
  }),
  outputFileTracingRoot: process.cwd(),
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};
export default config;
