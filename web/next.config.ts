import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Keep the route badge off the research desk. Compile and runtime errors still surface.
  devIndicators: false,
};

export default nextConfig;
