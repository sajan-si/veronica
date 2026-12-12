import { scoringFields } from "@/lib/scoringAdapter.mjs";
import {
  enrichProductFromWeb,
  needsWebEnrichment,
} from "@/lib/productWebEnrichment";
import { validateBarcodeNutrition } from "@/lib/nutritionValidation";

const MODEL_NAME = "qwen/qwen3.8-27b";

const schema = {
  type: "object",
  additionalProperties: false,
  properties: {
    harmful_ingredients: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          impact: { type: "string" },
        },
        required: ["name", "impact"],
      },
    },
    summary: { type: "string" },
    user_specific_summary: { type: "string" },
    ingredient_explanations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          purpose: { type: "string" },
          explanation: { type: "string" },
        },
        required: ["name", "purpose", "explanation"],
      },
    },
  },
  required: [
    "harmful_ingredients",
    "summary",
    "user_specific_summary",
    "ingredient_explanations",
  ],
};

function isUnknown(value) {
  const text = String(value ?? "").trim().toLowerCase();
  return !text || text === "unknown" || text === "n/a" || text === "null";
}

function nutritionCount(nutrition) {
  return [
    nutrition.calories,
    nutrition.total_fat_g,
    nutrition.saturated_fat_g,
    nutrition.carbohydrates_g,
    nutrition.total_sugar_g,
    nutrition.protein_g,
    nutrition.sodium_mg,
  ].filter((value) => value != null).length;
}

function nutritionToProductShape(nutrition) {
  if (!nutrition) return {};

  return {
    "energy-kcal": nutrition.calories,
    "energy-kj": nutrition.energy_kj,
    fat: nutrition.total_fat_g,
    "saturated-fat": nutrition.saturated_fat_g,
    "trans-fat": nutrition.trans_fat_g,
    carbohydrates: nutrition.carbohydrates_g,
    fiber: nutrition.fiber_g,
    sugars: nutrition.total_sugar_g,
    added_sugar_g: nutrition.added_sugar_g,
    proteins: nutrition.protein_g,
    sodium_mg: nutrition.sodium_mg,
  };
}

async function analyzeWithGroq(apiKey, product) {
  const prompt = `
You are Veronica, a food-product nutrition and ingredient analyst.

Analyze the supplied product data. Use only information present in the product data; do not invent nutrition values or ingredients.

Give a practical general assessment. Do not diagnose, treat, or claim to medically clear a person.

Do not generate any rating, score, grade, or consumption-frequency recommendation. The server calculates nutrition grades using fixed rules.

Consider sugar, saturated fat, sodium, protein, fiber, calories, ingredients, additives, and processing when the data contains them.

For harmful_ingredients, list only ingredients or nutritional characteristics that are actually supported by the supplied product data. Explain the possible concern briefly. Return an empty array when nothing significant is supported.

Always return an empty user_specific_summary. Do not include numeric nutrition claims in summaries.

For ingredient_explanations, explain only additives, preservatives, sweeteners, colors, emulsifiers, flavor enhancers, or other notable ingredients actually present in the supplied ingredient list. Keep each explanation to one short sentence. Return an empty array when there are no notable ingredients.

PRODUCT DATA:
${JSON.stringify(product)}

`;

  const groqResponse = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL_NAME,
        temperature: 0.1,
        messages: [
          {
            role: "system",
            content:
              "Return only the requested JSON object. Never invent missing product facts.",
          },
          { role: "user", content: prompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "barcode_product_analysis",
            strict: true,
            schema,
          },
        },
      }),
    }
  );

  const raw = await groqResponse.text();

  if (!groqResponse.ok) {
    let details = raw;

    try {
      details = JSON.parse(raw)?.error?.message || raw;
    } catch {}

    throw new Error(details || "Groq analysis failed.");
  }

  const payload = JSON.parse(raw);
  const text = payload?.choices?.[0]?.message?.content;

  if (!text) {
    throw new Error("Groq returned an empty analysis.");
  }

  return JSON.parse(text);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res
      .status(405)
      .json({ success: false, message: "Method not allowed." });
  }

  const apiKey = process.env.GROQ_API_KEY;

  try {
    const { product, quick } = req.body || {};
    const quickResponse = quick === true;

    if (!product) {
      return res.status(400).json({
        success: false,
        message: "Product data is required.",
      });
    }

    const catalogue = product.catalogue === "india_label";
    const source = catalogue ? "india_label" : "open_food_facts";
    const enrichmentNeed = needsWebEnrichment(product);
    const offValidation = validateBarcodeNutrition(product);
    let webEnrichment = null;

    if (!quickResponse && apiKey && (enrichmentNeed.required || offValidation.requires_fallback)) {
      try {
        webEnrichment = await enrichProductFromWeb(product, apiKey);
      } catch (error) {
        // Web recovery is a fallback only. A search outage must never break
        // an otherwise usable barcode scan.
        console.warn("Barcode web enrichment failed:", error?.message || error);
      }
    }

    const sourceIngredients = String(product.ingredients || "").trim();
    const offIngredients =
      sourceIngredients && sourceIngredients.toLowerCase() !== "unknown"
        ? sourceIngredients
            .split(/\s*,\s*/)
            .map((item) => item.trim())
            .filter(Boolean)
        : [];

    const useWebIngredients =
      offIngredients.length === 0 && webEnrichment?.safe_to_use_ingredients;

    const ingredients = useWebIngredients
      ? webEnrichment.ingredients
      : offIngredients;

    const offNutrition = offValidation.nutrition;
    // Web-model estimates may explain missing data but must not become score inputs.

    const effectiveQuantity =
      !isUnknown(product.quantity)
        ? product.quantity
        : webEnrichment?.pack_size_verified
        ? webEnrichment.pack_size
        : "Unknown";

    const effectiveProduct = {
      ...product,
      quantity: effectiveQuantity,
      ingredients: ingredients.length ? ingredients.join(", ") : "Unknown",
      [offNutrition.label_basis === "per_100ml" ? "nutrients_per_100ml" : "nutrients_per_100g"]: nutritionToProductShape(offNutrition),
      data_provenance: {
        ingredients: useWebIngredients
          ? "web_verified"
          : offIngredients.length
          ? source
          : "unavailable",
        nutrition: offValidation.status === "verified" && nutritionCount(offNutrition) >= 3
          ? source
          : "unavailable",
        quantity: !isUnknown(product.quantity)
          ? source
          : webEnrichment?.pack_size_verified
          ? "web_verified"
          : "unavailable",
      },
    };

    let data = { summary: quickResponse && apiKey
      ? "Nutrition facts and the calculated grade are ready. Additional ingredient insights are loading."
      : "Product nutrition is shown below. AI explanation is unavailable.", harmful_ingredients: [], ingredient_explanations: [], user_specific_summary: "" };
    if (!quickResponse && apiKey) {
      try { data = await analyzeWithGroq(apiKey, effectiveProduct); }
      catch (error) { console.warn("Optional product explanation unavailable:", error?.message); }
    }

    const ingredientSource = useWebIngredients
      ? "web_verified"
      : offIngredients.length
      ? source
      : "unavailable";

    const nutritionSource = offValidation.status === "verified" && nutritionCount(offNutrition) >= 3
      ? source
      : "unavailable";

    const quantitySource = !isUnknown(product.quantity)
      ? source
      : webEnrichment?.pack_size_verified
      ? "web_verified"
      : "unavailable";

    const calculated = scoringFields(product, offValidation.nutrition, {
          blockedReason: offValidation.status === "needs_verification"
            ? "Barcode nutrition needs verification. Scan the package label."
            : undefined,
        });

    return res.status(200).json({
      success: true,
      data: {
        ...data,
        barcode: product.barcode || null,
        product_name: product.product_name || null,
        reviewed: product.reviewed || null,
        analysis_pending: quickResponse && Boolean(apiKey),
        product_category:
          product.categories ||
          product.pnns_groups_2 ||
          product.pnns_groups_1 ||
          "Unknown",
        product_quantity:
          effectiveQuantity === "Unknown" ? null : effectiveQuantity,
        pack_size_verified:
          quantitySource === "web_verified" ||
          quantitySource === source,
        ingredients,
        allergens: product.allergens || null,
        traces: product.traces || null,
        ingredients_source: ingredientSource,
        nutrition: offValidation.status === "verified" ? offValidation.nutrition : {},
        nutrition_source: nutritionSource,
        nutrition_validation: {
          status:
            nutritionSource === "unavailable"
              ? "needs_verification"
              : "verified",
          message: catalogue ? "From a reviewed Indian packet. Check the pack for recipe changes." :
            nutritionSource === "open_food_facts" && offValidation.corrected_fields.length
              ? "Open Food Facts data passed sanity checks after safe corrections derived from its own fields."
              : nutritionSource === "open_food_facts"
              ? "Open Food Facts nutrition passed consistency checks."
              : offValidation.issues.length
              ? `Open Food Facts data failed validation: ${offValidation.issues.join("; ")}. Scan the package label to verify.`
              : "Nutrition could not be verified from the barcode database or web fallback.",
          basis: offNutrition.label_basis,
          issues: offValidation.issues,
          corrected_fields: offValidation.corrected_fields,
        },
        nutriscore_grade: product.nutriscore_grade || null,
        nutriscore_score:
          product.nutriscore_score != null
            ? Number(product.nutriscore_score)
            : null,
        ...calculated,
        data_sources: {
          ingredients: ingredientSource,
          nutrition: nutritionSource,
          quantity: quantitySource,
          web: webEnrichment
            ? {
                confidence: webEnrichment.confidence,
                match_score: webEnrichment.match_score,
                source_type: webEnrichment.source_type,
                source_name: webEnrichment.source_name,
                source_url: webEnrichment.source_url,
                evidence_summary: webEnrichment.evidence_summary,
              }
            : null,
        },
        verification_required:
          ingredientSource === "unavailable" ||
          nutritionSource === "unavailable" ||
          quantitySource === "unavailable" ||
          offValidation.status === "needs_verification" ||
          !calculated.nutrition_score.grade,
      },
    });
  } catch (error) {
    console.error("Barcode Groq analysis failed:", error);

    return res.status(500).json({
      success: false,
      message:
        error?.message ||
        "Unable to analyze the scanned product right now.",
    });
  }
}
