import type { NextConfig } from 'next';

const basePath = process.env.NEXT_PUBLIC_HR_BASE_PATH || '/voronkahr';
if (basePath !== '/voronkahr' && basePath !== '/hhvoronka') throw new Error('NEXT_PUBLIC_HR_BASE_PATH must be /voronkahr or /hhvoronka.');

const config: NextConfig = {
  basePath,
  env: { NEXT_PUBLIC_HR_BASE_PATH: basePath },
  async headers() {
    return [{ source: '/sw.js', headers: [
      { key: 'Service-Worker-Allowed', value: basePath },
      { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
    ] }];
  },
  poweredByHeader: false,
  devIndicators: false,
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  serverExternalPackages: ['node:sqlite'],
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
};
export default config;
