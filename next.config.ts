import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  basePath: "/hrm-management-system",
  assetPrefix: "/hrm-management-system",
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false
};

export default nextConfig;
