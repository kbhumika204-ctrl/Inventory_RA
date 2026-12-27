import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["pg", "exceljs"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
