/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ['tesseract.js', 'exceljs'],
};

export default nextConfig;
