import type { NextConfig } from "next";

// Where the FastAPI backend lives, e.g. "https://api.example.com". Set this
// on a hosted deployment (Vercel) together with NEXT_PUBLIC_API_URL=/api/v1.
// The browser then calls this site's own /api/v1/..., which is forwarded to
// the backend, so the session cookies stay first-party. They are
// SameSite=Lax and would not be sent to a backend on a different site.
// Unset (local dev), nothing is proxied and the browser calls the API
// directly at NEXT_PUBLIC_API_URL.
const apiTarget = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    if (!apiTarget) return [];
    return [
      { source: "/api/v1/:path*", destination: `${apiTarget}/api/v1/:path*` },
      // Uploaded product photos and shop logos are served by the backend.
      { source: "/uploads/:path*", destination: `${apiTarget}/uploads/:path*` },
    ];
  },
};

export default nextConfig;
