import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Pages must never talk to Postgres. They only call the Hono API on /api/*.
  serverExternalPackages: ['@neondatabase/serverless', 'ws'],
};

export default nextConfig;
