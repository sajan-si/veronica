// Generate the offline examples with the same modules used by barcode analysis.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { findIndianProduct } from "../lib/indiaCatalogue.mjs";
import { validateBarcodeNutrition } from "../lib/nutritionValidation.js";
import { scoreAnalysis } from "../lib/scoringAdapter.mjs";
import { gradeBands } from "../lib/nutritionScoring.mjs";
import { amountsAt, portionOptions } from "../lib/portions.mjs";

const samples = ["7622201761561", "7622202216831", "8904111603551"];
const nutrients = ["calories", "total_sugar_g", "added_sugar_g", "saturated_fat_g", "protein_g", "sodium_mg"];

export function demoProducts() {
  return samples.map(barcode => {
    const product = findIndianProduct(barcode);
    const validation = validateBarcodeNutrition(product);
    if (validation.status !== "verified") throw new Error("Check the demo label for " + barcode);
    const { nutrition } = validation;
    const score = scoreAnalysis(product, nutrition);
    const view = { nutrition, nutrition_validation: validation, package_quantity: product.quantity };
    const { serving, pack, unit } = portionOptions(view);
    const portions = [serving, 100, pack].map(quantity => {
      const values = amountsAt(view, quantity, unit);
      const amounts = nutrients.map(key => {
        const n = values[key];
        return n == null ? null : Math.round((n + Number.EPSILON) * 100) / 100;
      });
      return { size: quantity + " " + unit, amounts };
    });
    const { min, max } = score.scoreRange;
    const letters = gradeBands(score.category)
      .filter(b => (b.max ?? Infinity) >= min && (b.min ?? -Infinity) <= max)
      .map(b => b.letter);
    return {
      barcode, name: product.product_name, portions,
      grade: score.grade, status: score.status, min, max, letters, missing: score.missingFields,
    };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const products = demoProducts();
  if (process.argv.includes("--update")) {
    const file = new URL("../public/demo.html", import.meta.url);
    const html = readFileSync(file, "utf8");
    const block = /(<script id="samples" type="application\/json">)[\s\S]*?(<\/script>)/;
    if (!block.test(html)) throw new Error("Missing demo data block");
    const data = JSON.stringify(products).replaceAll("<", "\\u003c");
    writeFileSync(file, html.replace(block, (_, start, end) => start + data + end));
  }
  console.table(products.map(p => ({
    product: p.name, serving: p.portions[0].size, kcal: p.portions[0].amounts[0],
    grade: p.grade ?? "Withheld", possiblePoints: p.min + "–" + p.max,
  })));
  console.log("Open public/demo.html in your browser to explore the portions.");
}
