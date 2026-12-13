# Third-party materials

The [MIT License](LICENSE) covers the original Veronica software and documentation. Each dependency, pretrained model, external dataset, product image and third-party mark retains its own terms.

| Material | Use in Veronica | Reference |
| --- | --- | --- |
| npm packages | Application, build and test dependencies | [Locked versions and package license metadata](package-lock.json). Retain the license files shipped with dependencies when redistributing them. |
| Tesseract English data | [`eng.traineddata`](eng.traineddata) supplies English OCR data to [the local cross-check](lib/labelOcr.mjs). | [Tesseract language data](https://github.com/tesseract-ocr/tessdata) and [upstream Apache 2.0 license](https://github.com/tesseract-ocr/tessdata/blob/main/LICENSE). The original import did not record an exact upstream revision for this file. Verify provenance before repackaging the model. |
| Open Food Facts | Online barcode lookups may return product information and photos from Open Food Facts contributors. | [Open Food Facts licensing and attribution](https://openfoodfacts.github.io/openfoodfacts-server/api/tutorials/license-be-on-the-legal-side/). The database uses the Open Database License. Check the separate image terms before reusing photos. |
| Retail product labels | [Indian catalogue](lib/indiaCatalogue.mjs) and [demo](public/demo.html) use transcribed label quantities. | Product and brand names identify the samples. Product names, marks and packaging belong to their respective owners. |
| Optional browser summary | [Browser worker](public/flan-worker.js) loads Transformers.js and model files on demand. | [Xenova/flan-t5-small model card](https://huggingface.co/Xenova/flan-t5-small) and [Transformers.js](https://github.com/huggingface/transformers.js). |
| Nutrition rules | [Scoring documentation](docs/nutrition-scoring.md#source) identifies the published rules and guidance. | The implementation is independent. Its license grants no rights to the official Nutri-Score logo or marks. |

When contributing an asset, record its source, version and redistribution terms. Keep upstream attribution and any required license or notice files with it.
