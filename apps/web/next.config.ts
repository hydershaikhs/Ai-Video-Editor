import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@hyder/shared'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
