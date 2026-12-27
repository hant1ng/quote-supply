import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "pg", "exceljs"],
  outputFileTracingIncludes: {
    "/*": ["./migrations/**/*.sql"],
  },
  async redirects() {
    return [
      { source: "/purchases", destination: "/orders", permanent: false },
      { source: "/purchases/:path*", destination: "/orders", permanent: false },
    ];
  },
};

export default nextConfig;
