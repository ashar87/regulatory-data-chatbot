/** @type {import('next').NextConfig} */
const nextConfig = {
  // Prevent webpack from bundling packages that rely on native Node.js bindings
  experimental: {
    serverComponentsExternalPackages: ["pdf-parse"],
  },
};

export default nextConfig;
