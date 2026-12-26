import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

export default function nextConfig(phase: string): NextConfig {
  const isDevServer = phase === PHASE_DEVELOPMENT_SERVER;

  return {
    distDir: isDevServer ? '.next-dev' : '.next',
    reactStrictMode: true,
    poweredByHeader: false,
    compress: true,
  productionBrowserSourceMaps: false,
  serverExternalPackages: [
    'pg',
    'firebase-admin',
    'drizzle-orm',
    '@google/genai',
    '@ai-sdk/openai',
    'ai',
    '@octokit/rest',
    'zod',
    'playwright-core',
  ],
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    // Run `npm run typecheck` separately so low-memory containers never share
    // webpack peak heap with a forked TypeScript worker.
    ignoreBuildErrors: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
    ],
  },
  transpilePackages: ['motion'],
  experimental: {
    optimizePackageImports: ['lucide-react', 'motion'],
    cpus: 1,
    webpackBuildWorker: false,
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
  webpack: (config, { dev }) => {
    if (!dev) {
      config.cache = false;
    }

    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }

    return config;
  },
  };
}
