# How Veronica reads a photo

Start with a close-up of the entire nutrition panel. Keep the column headings, units and serving size in frame. If the result asks for a closer photo, reduce glare and frame the table again. A printed daily percentage and the amount in a serving mean different things.

## From photo to quantities

1. [The uploader](../lib/foodLabelUpload.mjs) prepares the image and sends it to `/api/analyzeImage`. The request includes the image and excludes the profile. Cancelling or replacing a photo prevents late results from replacing the new scan. The server can still finish a request it already received.
2. [The image handler](../pages/api/analyzeImage.js) asks the vision provider for the literal text in each column. The primary path uses Qwen through Groq. [The OCR worker](../lib/labelOcr.mjs) uses Tesseract and the bundled English data to independently check printed numbers.
3. [The parser](../lib/rawLabel.mjs) maps names, values and units. [Column selection](../lib/labelColumns.mjs) keeps per-100 g or per-100 ml values, servings, prepared mixtures and daily percentages separate. A missing pack size alone need not block a valid nutrition column.
4. Unreadable or conflicting cells stay unknown. The [scoring adapter](../lib/scoringAdapter.mjs) uses the validated numbers. [Serving amounts](../lib/portions.mjs) can respect the label's rounding when the serving and standard columns agree. Changing portions leaves the grade unchanged.

The image can contain incidental personal information. Crop out anything unrelated to the label before uploading. The optional fallback requires both `VERONICA_FALLBACK_OPENAI_API_KEY` and `VERONICA_FALLBACK_VISION_MODEL`. It can send the photo to OpenAI if primary extraction fails or produces unusable evidence. Use a vision model supporting strict JSON schemas and review your privacy notice before enabling a second provider.

## Cross-checks and limits

Veronica trims near-white margins when suitable. If a nutrition panel was located but the reading fails, the handler can request another read using a padded crop prepared with Sharp. Invalid coordinates and decoding errors leave the original photo available. Crop coordinates tell the app where to look. They cannot supply nutrient values.

The whole-photo OCR pass has a four-second limit. For a single column with little usable evidence, a close-up pass can run within the shared 24-second request budget. A provider outage or a blurry image can still prevent a result.

- Paragraphs need an explicit standard heading and printed units. For tables, [word positions](../lib/tableEvidence.mjs) help locate the heading, including headings split across lines. The table check requires at least three legible rows and two rows with side-by-side values.
- Ambiguous units, low-confidence readings, impossible quantities and missing cells contribute no evidence. A disjoint macronutrient sum above 102 g per 100 g triggers another attempt when possible. Unresolved conflicting totals are withheld.
- Two independent rows can establish a serving ratio and isolate a conflict. When time permits, disputed values get a fresh vision read. For an OCR dispute the new reading must agree with the independent evidence. Remaining disputes and equivalent units are removed from scoring. Tesseract alone cannot fill a missing cell.
- Statements about allergens and possible traces are transcribed separately. The number of fields in agreement describes one panel. Measuring overall accuracy requires a labelled evaluation set.

## Benchmark a reader

Use the same consented images for each engine. Independently transcribe the expected basis and values. Set absent fields to `null`. The [benchmark script](../scripts/benchmarkOcr.mjs) documents the JSON format, including separate entries for Qwen, Tesseract and PaddleOCR.

```sh
node scripts/benchmarkOcr.mjs results.json
```

This command evaluates saved transcriptions. It makes no paid requests and does not run PaddleOCR. Compare basis selection, exact numeric matches, missed values and invented quantities. Add `expectedGrade` per labelled sample and `grade`, `durationMs` or `error` per engine result to measure grade accuracy, p95 latency and failures.

For an engine comparison, use at least 50 diverse real photos, including multi-column tables, paragraph labels and unreadable fields. Keep failed reads and missing engines in the same denominator. Document the sample and limitations alongside any result.

[Back to the README](../README.md)
