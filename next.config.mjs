/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["tesseract.js", "sharp"],
  outputFileTracingIncludes: {
    "/api/analyzeImage": ["./eng.traineddata", "./node_modules/tesseract.js/src/**/*", "./node_modules/tesseract.js-core/**/*"],
  },
  images: {
    domains: ["images.openfoodfacts.org"],
  },
};

export default nextConfig;
