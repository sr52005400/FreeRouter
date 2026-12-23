import type {NextConfig} from 'next';
import {PHASE_DEVELOPMENT_SERVER} from 'next/constants';

export default function createNextConfig(phase: string): NextConfig {
  const isDevServer = phase === PHASE_DEVELOPMENT_SERVER;

  return {
    distDir: isDevServer ? '.next-dev' : '.next',
    reactStrictMode: true,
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
      // Type-checking runs sequentially in scripts/build.mjs after `next build`
      // exits so peak memory stays safe on 4 GB no-swap build containers.
      ignoreBuildErrors: true,
    },
    // Allow access to remote image placeholder.
    images: {
      remotePatterns: [
        {
          protocol: 'https',
          hostname: 'picsum.photos',
          port: '',
          pathname: '/**', // This allows any path under the hostname
        },
      ],
    },
    output: 'standalone',
    outputFileTracingIncludes: {
      '/api/firebase-config': ['./firebase-applet-config.json'],
    },
    compress: true,
    poweredByHeader: false,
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
    webpack: (config, {dev}) => {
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
