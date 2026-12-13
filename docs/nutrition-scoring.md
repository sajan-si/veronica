# Veronica nutrition scoring

[The scorer](../lib/nutritionScoring.mjs) is a dependency-free JavaScript implementation of the updated Nutri-Score numerical rules. It makes no network or AI calls. The current algorithm identifier is `veronica-0.3.0/nutriscore-2023`. The implementation is independent and carries no official certification.

## Run from the repository root

Use Node.js 22.12+.

```sh
npm run demo
node --test tests/nutritionScoring.test.mjs tests/officialNutriScore2023.test.mjs tests/missingNutrientBounds.test.mjs tests/scoringIntegration.test.mjs
```

## An example with incomplete data

The [catalogue](../lib/indiaCatalogue.mjs) lists 532 kcal, 50.9 g total sugars, 18.7 g saturated fat and 104 mg sodium per 100 g of composite chocolate. The scorer converts energy to 2,225.888 kJ and sodium to 0.26 g salt.

| Component | Points |
| --- | ---: |
| Energy | 6 |
| Total sugars | 14 |
| Saturated fat | 10 |
| Salt | 1 |
| Total before deductions | 31 |

At 31 negative points, this general food receives no protein deduction. The record lacks fibre and eligible plant percentage. Together they could subtract 0–10 points. Every value from 21 to 31 is in band E, so the result is `grade_only` with `rawScore: null`. By contrast, the biscuit example spans 4–24 points, which covers C, D and E. Veronica withholds that letter. [Try both examples](../public/demo.html).

## Input contract

The caller establishes eligibility, category, preparation state and measurement basis before calling `calculateNutritionScore`. The following example uses a separate milk chocolate record.

```js
import { calculateNutritionScore } from "./lib/nutritionScoring.mjs";

const result = calculateNutritionScore({
  eligibility: "eligible",
  category: "general",
  basis: "per_100g",
  nutrients: {
    energyKcal: 543, sugarsG: 55.3, saturatedFatG: 21.5, totalFatG: 31.4,
    sodiumMg: 125, proteinG: 7.6, carbohydratesG: 58.5,
    fibreG: null, eligiblePlantPercent: null
  }
});
// result.grade === "E" and result.scoreRange covers 22–32
```

- Accept finite nonnegative numbers. Omitted fields and `null` represent unknown values. Strings, booleans, infinity and NaN are invalid numerical inputs.
- Use `per_100g` for food and `per_100ml` for drinks. For `per_serving` include a compatible, positive serving such as `serving: {quantity: 20, unit: "g"}`. The conversion scales amounts once. A percentage stays a percentage. Density conversions need independent evidence.
- Use total sugars. Accept `saltG` or `sodiumMg`, and `energyKj` or `energyKcal`. If both units appear, discrepancies must stay within the larger of 0.01 g or 2% for salt, and 5 kJ or 2% for energy. These tolerances are implementation choices.
- Supported categories are `general`, `cheese`, `red_meat`, `fats_nuts_seeds`, `beverage` and `water`. Resolve the correct as-sold or as-prepared state upstream. Do not force excluded products such as infant formula, medical foods, alcohol or meal replacements into the general category. Verify plain water explicitly. Zero energy alone cannot establish it.
- Only include qualifying ingredients in `eligiblePlantPercent`. Ingredient order alone cannot establish a percentage. Follow the category guidance for concentrates, oils and milk-based drinks.
- For beverages, supply `hasSpecifiedSweeteners` as a verified boolean or leave it unknown. Unknown status contributes a 0–4 point range. It prevents an exact score and can still allow an invariant grade.

## Output

| Status | Meaning |
| --- | --- |
| `scored` | Exact points and letter, except that eligible plain water receives A directly and has no raw score |
| `grade_only` | Every possible point total falls in one band. The exact score is unknown |
| `insufficient_data` | Eligibility or category is unresolved, a validation block applies, or possible scores span different grades |
| `invalid_input` | A malformed quantity, incompatible basis or contradiction failed validation |
| `not_applicable` | The product was explicitly excluded |

The range bounds plausible outcomes conservatively. It can include combinations that cannot occur together. Missing point contributions stay unknown. For general foods protein stops contributing at 11 negative points, for fats at 7. Cheese has a protein exception and red meat has a two-point protein cap. The scorer checks protein eligibility at each possible negative total. See [the reference-derived fixtures](../tests/officialNutriScore2023.test.mjs) for thresholds and edge cases.

## Application integration

The [adapter](../lib/scoringAdapter.mjs) maps validated amounts and the [category decision](../lib/productCategory.mjs) into the scorer. The barcode and photo handlers return `nutrition_score` and keep the legacy `rating` field null. Barcode enrichment cannot supply the scoring numbers. Photo extraction can misread the label even when the calculation is correct. Check the printed evidence and see [photo validation](label-reading.md).

The UI requests a rescan for legacy results. Saved reports carry their algorithm version. When changing rules, review versioning and cache behaviour. The test cases exercise the implementation against reference-derived expectations. They do not establish clinical validity or an accuracy rate on real products.

## Source

The [French specification of 14 March 2025](https://www.legifrance.gouv.fr/loda/id/JORFTEXT000051329233/) describes the numerical tables and branching rules in sections 1.1, 1.2 and 2. Consult [Santé publique France](https://www.santepubliquefrance.fr/en/nutrition-and-physical-activity/nutri-score) for official category and logo guidance.
