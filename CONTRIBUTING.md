# Contributing to Veronica

A useful contribution can be as small as one label the scanner misreads. Start with a reproducible example so reviewers can see the problem and confirm the fix.

## Report a problem

Search [existing issues](https://github.com/sajan-si/veronica/issues) first. Include the app version or commit, browser, device and the steps to reproduce the issue. Describe the expected and actual results.

For a label problem, a short transcription is often enough. For example, “The standard column lists 37.7 g of added sugars per 100 g. One serving is 20 g. I expected 7.54 g in the serving view, but it showed 37.7 g.” Include the column headings, units and any missing fields. For a camera issue, mention whether manual barcode entry works.

Use synthetic examples or material you have permission to share. Remove names, faces, location metadata, account IDs and health information. Never share tokens, cookies, database URLs, private scan history or unredacted logs. For a security issue, use GitHub's private reporting option if available or contact the maintainer privately. Keep sensitive details out of public issues.

## Make a change

1. Fork the repository. Clone your fork, then create a branch from the latest `main`.
2. Run the [local setup](README.md#run-the-full-app-locally) if you need the web app. The standalone example and focused scoring tests run with Node.js 22.12+ and no service credentials.
3. Reproduce the issue. Add a small failing test where possible, fix the behaviour and run the relevant checks.
4. Review `git diff` for secrets and unrelated changes. Push your branch to your fork and open a pull request against `sajan-si/veronica:main`.

```sh
git switch -c fix/serving-rounding
npm run demo
node --test tests/demo.test.mjs tests/quantityColumns.test.mjs
```

### Find the relevant code

| Change | Start here | Example check |
| --- | --- | --- |
| Camera and barcode lookup | [Camera selection](lib/barcodeCamera.mjs), [lookup handler](pages/api/scanBarcode/%5Bbarcode%5D.js) | `node --test tests/barcodeCamera.test.mjs tests/scanBarcode.test.mjs` |
| Photo columns and OCR | [Column reader](lib/labelColumns.mjs), [evidence](lib/ocrEvidence.mjs), [protocol](docs/label-reading.md) | `node --test tests/quantityColumns.test.mjs tests/tableEvidence.test.mjs` |
| Categories and scoring | [Adapter](lib/scoringAdapter.mjs), [scorer](lib/nutritionScoring.mjs), [reference](docs/nutrition-scoring.md) | `node --test tests/nutritionScoring.test.mjs tests/scoringIntegration.test.mjs` |
| Portions and demo | [Portions](lib/portions.mjs), [sample generator](scripts/demo.mjs), [demo](public/demo.html) | `node --test tests/demo.test.mjs` |

Keep unknown nutrients distinct from zero. Test both sides of a threshold and include the original basis. Support a rule change with the published reference and consider whether saved scores need a new version. Keep model output separate from grade calculation.

### Update the demo

Open `public/demo.html` directly in a browser. Pick each packet and switch between serving, standard and pack. The demo embeds a snapshot so the file can travel by itself. Its test checks the snapshot against the actual catalogue, validation, scoring and portion functions.

If an intentional change affects those values, inspect `npm run demo` first. Run `npm run demo -- --update` to regenerate the embedded examples. Review the diff, update the README table and any affected assertions, and rerun the checks. Avoid hand-editing the JSON block.

## Checks before a pull request

After installing the locked dependencies, run the checks relevant to your change and say which passed. The full local sequence is

```sh
npm ci
npm test
npm run lint
npm run build
```

The [validation workflow](.github/workflows/reliability.yml) also rehearses migrations on temporary PostgreSQL 16 and exercises the built app in Chromium. For schema changes, add a migration under `prisma/migrations` and test `npm run db:deploy` against a disposable database. Check the target before running migrations.

### Browser checks

Run this from the project root after `npm run build`, using a Python virtual environment. Use a clean checkout without live service credentials. The script starts its own server on port 3410.

```sh
python -m pip install playwright==1.51.0
python -m playwright install chromium
python scripts/mobileSmoke.py
```

The script checks the standalone demo, photo cancellation and replacement, portions, Hindi text, packet comparison and offline restart. It uses a simulated guest and photo responses. For camera or provider changes, also describe what you tried on a real device and what remains untested.

## What to include in the pull request

- Link the issue, describe the user-visible change and list the commands you ran.
- For UI work, include a small-screen example using public or synthetic data. Check keyboard navigation, readable labels and horizontal overflow.
- For extraction changes, show the expected quantities beside the old and new output. State the sample size and include failed reads.
- Keep the change focused. Explain any new dependency, required setting or migration and update the related documentation.

Only contribute material you have permission to share under the [MIT License](LICENSE). Identify third-party material and its source and terms in [the notices](THIRD_PARTY_NOTICES.md).
