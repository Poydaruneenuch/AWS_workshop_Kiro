/** @type {import('next').NextConfig} */

// Origin of the foundation API. The browser talks to the Next.js server
// (same-origin `/api/v1`), which proxies to this origin — avoiding CORS in
// local development. Override via API_PROXY_TARGET when the API runs elsewhere.
const API_PROXY_TARGET = process.env.API_PROXY_TARGET ?? "http://localhost:3001";

const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@election/shared-types"],
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${API_PROXY_TARGET}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
