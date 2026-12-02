# veronica
A healthy app for analyzing food products.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.js`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Validation and database deployment

Use Node.js 22 LTS or newer and run:

```bash
npm ci
npm test
npm run lint
npm run build
```

Lint is non-interactive and fails on warnings. The build generates Prisma's
client and compiles the app; it does not run migrations or require DATABASE_URL.
Database-backed runtime features still need a valid DATABASE_URL.

Vercel uses `npm run build:deploy` via vercel.json. That command first runs
`npm run db:deploy` against the configured DATABASE_URL, then builds the app.
For other hosts, run migrations as an explicit release step before serving the
new build. Never point a validation job at a production database just to compile.

## Reliability configuration

Image analysis uses Groq by default. To opt in to an independent OpenAI vision fallback, set both `VERONICA_FALLBACK_OPENAI_API_KEY` and `VERONICA_FALLBACK_VISION_MODEL` to a vision model supporting strict JSON schemas. The fallback sends the uploaded label photo (not the user profile) to OpenAI only when primary extraction cannot be used. Review the application's privacy notice before enabling another processor. Without these settings, the existing Groq path remains in use. No fallback credentials are stored in Git.

Nutrition comparisons require a positive net difference among comparable nutrients. Allergy alerts are not a safety certification; missing ingredient data is treated as unknown. Missing pack size alone does not require nutrition-column verification. External requests are bounded by timeouts; real-world image quality, latency and camera behavior still require manual testing.

When Qwen locates a nutrition panel but fails to transcribe it, the API attempts a padded crop using sharp (installed by Next.js). Invalid crop coordinates or image decoding errors fall back to the original image. The original photo is not replaced in history. No nutrient quantities are inferred from the crop coordinates.

### OCR cross-check

Food photos with near-white borders are automatically trimmed before vision transcription. Tesseract reads the same image or the located nutrition crop independently using bundled English data. Its conservative paragraph parser requires an explicit per-100-g/ml heading and printed units. A disagreement triggers a fresh vision read; only agreement with the OCR evidence can resolve it. Unresolved amounts are removed from scoring, and the API exposes per-field evidence status. The OCR pass has a 12-second budget; on unreadable or unavailable OCR, values remain single-source rather than claiming independent verification. Multi-column layouts and illegible OCR are intentionally not guessed. Real-world camera/vision accuracy still needs production testing.

### v0.4 raw transcription

Vision now returns literal named nutrient text per printed column, not structured numeric nutrient fields. JavaScript deterministically maps each explicit name, quantity and unit. Unknown or repeated conflicting cells are left blank. A disjoint macronutrient sum above 102 g per 100 g triggers retry; unresolved conflicting totals are withheld. Allergen statements are separately transcribed verbatim, including trace warnings. Tesseract remains the independent OCR engine; a PaddleOCR comparison and a representative real-photo accuracy benchmark are required before choosing another engine. No accuracy target is claimed as achieved.

### OCR benchmark protocol

Use identical, consented label photos for Qwen, Tesseract and PaddleOCR, and retain each raw transcription. Create a JSON file with one entry per image using the input format documented in `scripts/benchmarkOcr.mjs`. Hand-transcribe the reference values and basis independently; set absent fields to null. Run `node scripts/benchmarkOcr.mjs results.json` to compare exact numeric extraction, basis correctness, missing quantities and invented values. Include at least 50 diverse real photos, multi-column and paragraph labels, and unreadable fields before choosing a replacement. Report each engine's sample count and runtime separately; missing results are not evidence of success. The script evaluates saved transcriptions and does not itself run PaddleOCR or call a paid model.

### Energy-density badges

Quick view displays Low/Moderate/High for energy in kcal or kJ. Veronica's display-only thresholds are ≤100, >100–250 and >250 kcal per 100 g; for volume-based labels, ≤20, >20–50 and >50 kcal per 100 ml. Serving quantities are normalized only when a positive metric serving size is available. Unknown basis, conflicting energy units and unsupported beverage mass-to-volume conversion suppress the badge. These are heuristic energy-density bands, not official nutrition claims or Nutri-Score thresholds. The underlying nutrition score is unchanged.
