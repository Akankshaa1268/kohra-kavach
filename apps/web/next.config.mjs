/** Static site: every page is plain HTML + JS, hosted on AWS Amplify. All backend work is in Lambda. */
const nextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ['@kk/core'],
  reactStrictMode: true
};
export default nextConfig;
