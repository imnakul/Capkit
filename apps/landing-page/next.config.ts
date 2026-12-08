import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Framer page was previewed at /v2 before it replaced the home page.
  async redirects() {
    return [{ source: "/v2", destination: "/", permanent: false }];
  },
};

export default nextConfig;
