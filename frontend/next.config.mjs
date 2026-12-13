/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  images: {
    unoptimized: true,
  },
  async rewrites() {
    const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://librenms:8000';
    return [
      {
        source: '/api/wisp/:path*',
        destination: `${backendUrl}/api/wisp/:path*`,
      },
    ];
  },
};

export default nextConfig;
