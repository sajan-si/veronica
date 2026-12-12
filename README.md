# Veronica

Veronica reads packaged food labels and barcodes, checks printed quantities and
computes an A–E nutrition grade using deterministic rules. Photo extraction,
grade calculation and personal preference notices are separate steps.

## Run locally

Use Node.js 22, install dependencies with `npm ci` and start `npm run dev`.
Open [the scanner](http://localhost:3000/dashboard/BarcodeScanning).
Use a development Clerk application for sign-in and a private development
PostgreSQL database for profiles and logs. Configure `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`,
`CLERK_SECRET_KEY`, `DATABASE_URL` and, for photo analysis, `GROQ_API_KEY` outside Git.

## Scanning and shopping

- The three exact Indian barcodes in `lib/indiaCatalogue.mjs` use label transcriptions.
  Other codes use Open Food Facts. A missing product offers a label scan.
  Recheck the printed packet for changes in formulation and trace warnings.
- On a verified barcode result, select **Compare with another packet** and scan
  the second product in the same tab. The table compares only shared quantities
  per 100 g or per 100 ml. Portion views never change the grade.
- Use the हिन्दी button for grade explanations and portion figures.
  Grade calculations work without downloading the optional FLAN summary model.
- Profile selection applies diet and allergy checks for one household member.
  Trace warnings and direct ingredient matches are separate. An absent warning
  does not establish suitability. The old shared browser profile is discarded
  because it has no account owner. Save local-only preferences again in Profile.
- Signed-in scan history stores small thumbnails privately. The old public
  upload endpoint is retired. Previously uploaded files require a separate
  storage review. History opens a separate food log for the account. Only
  manually logged quantities contribute to the daily, 7-day and 30-day totals.
- The browser can reuse verified public barcode facts on this device for seven
  days. Refresh from the result or clear saved barcodes on the scanner page.
  On offline restart enter a saved code or use the native scanner where supported.
  New photos, fresh lookups, profile sync and history require connectivity.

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

When Qwen locates a nutrition panel but fails to transcribe it, the API attempts a padded crop using sharp (installed by Next.js). Invalid crop coordinates or image decoding errors fall back to the original image. The browser sends the label photo without health notes or profile fields. No nutrient quantities are inferred from the crop coordinates.

### OCR cross-check

Food photos with near-white borders are automatically trimmed before vision transcription. Tesseract reads the same image or the located nutrition crop independently using bundled English data. Its conservative paragraph parser requires an explicit per-100-g/ml heading and printed units. A disagreement triggers a fresh vision read when time permits and only agreement with the OCR evidence can resolve it. Unresolved amounts are removed from scoring, and the API exposes per-field evidence status. The image API allows up to four seconds for this check inside a shared 24-second request budget. On unreadable or unavailable OCR, values remain single-source rather than claiming independent verification. Multi-column layouts and illegible OCR are intentionally not guessed. Real-world camera/vision accuracy still needs production testing.

### Reading a nutrition panel

The vision provider returns literal named nutrient text for each printed column. The app selects the basis automatically. A conflicting value is isolated when two independent rows support the serving ratio. Unresolved column errors prompt a close-up. A partial panel earns a grade only when every possible score gives the same letter. JavaScript deterministically maps each explicit name, quantity and unit. Unknown or repeated conflicting cells are left blank. A disjoint macronutrient sum above 102 g per 100 g triggers retry; unresolved conflicting totals are withheld. Allergen statements are separately transcribed verbatim, including trace warnings. Tesseract remains the independent OCR engine; a PaddleOCR comparison and a representative real-photo accuracy benchmark are required before choosing another engine. No accuracy target is claimed as achieved.

### OCR benchmark protocol

Use identical, consented label photos for Qwen, Tesseract and PaddleOCR, and retain each raw transcription. Create a JSON file with one entry per image using the input format documented in `scripts/benchmarkOcr.mjs`. Hand-transcribe the reference values and basis independently; set absent fields to null. Run `node scripts/benchmarkOcr.mjs results.json` to compare exact numeric extraction, basis correctness, missing quantities and invented values. Include at least 50 diverse real photos, multi-column and paragraph labels, and unreadable fields before choosing a replacement. Missing engines and failed reads count against the same sample set. Add expectedGrade on labelled samples, plus grade from the application and durationMs on each result for grade accuracy and p95 latency. Record failures with an error field. The script evaluates saved transcriptions and does not itself run PaddleOCR or call a paid model.


## Release checks

GitHub Actions rehearses the migrations on disposable PostgreSQL and runs the
tests, lint and production build. The Chromium smoke test at 375 px verifies
the composite chocolate serving, Hindi switch, side-by-side comparison, cached
lookup and offline restart. It uses a synthetic guest configuration. Real-device
camera, provider quality and authenticated account tests are separate checks.
