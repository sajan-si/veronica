import { preferenceWarnings } from "../../../lib/preferences.mjs";
import { amountsAt } from "../../../lib/portions.mjs";
const OFF_BASE_URL = "https://world.openfoodfacts.org";
const OFF_USER_AGENT = "Veronica/1.0 (healthy alternatives; https://veronica-steel.vercel.app)";

const CATEGORY_WEIGHTS = {
  beverages: { sugar: 0.35, sodium: 0.2, saturatedFat: 0.15, calories: 0.2, fiber: 0.05, protein: 0.05 },
  snacks: { sodium: 0.3, saturatedFat: 0.25, calories: 0.2, sugar: 0.15, fiber: 0.05, protein: 0.05 },
  chips: { sodium: 0.35, saturatedFat: 0.3, calories: 0.2, sugar: 0.05, fiber: 0.05, protein: 0.05 },
  biscuits: { sugar: 0.3, saturatedFat: 0.3, calories: 0.15, sodium: 0.1, fiber: 0.1, protein: 0.05 },
  cereals: { sugar: 0.3, fiber: 0.25, protein: 0.15, saturatedFat: 0.1, sodium: 0.1, calories: 0.1 },
  yogurts: { sugar: 0.3, protein: 0.2, saturatedFat: 0.15, calories: 0.15, fiber: 0.1, sodium: 0.1 },
  dairy: { sugar: 0.25, saturatedFat: 0.25, protein: 0.2, calories: 0.15, sodium: 0.1, fiber: 0.05 },
  sauces: { sodium: 0.4, sugar: 0.25, calories: 0.1, saturatedFat: 0.1, fiber: 0.1, protein: 0.05 },
  frozen: { sodium: 0.3, saturatedFat: 0.25, calories: 0.2, sugar: 0.1, protein: 0.1, fiber: 0.05 },
  default: { sugar: 0.2, sodium: 0.2, saturatedFat: 0.2, calories: 0.15, fiber: 0.15, protein: 0.1 },
};

function finite(value) {
  if (value == null || typeof value === "boolean" ||
      (typeof value === "string" && !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function sodiumMilligramsFromGrams(value) {
  const grams = finite(value);
  return grams == null ? null : grams * 1000;
}

function currentPer100g(product) {
  // This catalogue currently supports solid comparisons only.
  const n = amountsAt(product,100,"g");
  if (!n) return null;
  return {sugar:n.total_sugar_g, sodium:n.sodium_mg, saturatedFat:n.saturated_fat_g,
    calories:n.calories, fiber:n.fiber_g, protein:n.protein_g};
}

function categoryTag(product) {
  const source = product?.categories || product?.product_category || "";
  const categories = String(source).split(",").map((item) => item.trim()).filter(Boolean);
  const useful = categories.map((item) => item.replace(/^en:/i, "")).filter((item) => item && item !== "foods");
  return useful[useful.length - 1] || useful[useful.length - 2] || null;
}

function normalizeCategoryTag(value) {
  const raw = String(value || "").toLowerCase().trim().replace(/^en:/, "");
  const aliases = {
    chocolate: "chocolates", "milk chocolate":"milk-chocolates",
    "composite chocolate":"chocolates", biscuit:"biscuits", curd:"curds", dahi:"curds",
    "potato chips": "chips-and-fries",
    chips: "chips-and-fries",
    crisps: "chips-and-fries",
    biscuits: "biscuits",
    cookies: "biscuits",
    cereals: "breakfast-cereals",
    yogurt: "yogurts",
    yoghurt: "yogurts",
    dairy: "dairies",
    beverages: "beverages",
    drinks: "beverages",
    snacks: "snacks",
    sauces: "sauces",
    frozen: "frozen-foods",
  };
  const tag = Object.hasOwn(aliases,raw) ? aliases[raw] : raw.replace(/\s+/g,"-");
  return /^(?:unknown|foods?|snacks?|sweet-snacks|salty-snacks|dairies|beverages|frozen-foods|processed-foods|sauces|desserts|confectioneries)$/.test(tag) ? null : tag;
}

function categoryBucket(product) {
  const text = [product?.categories, product?.pnns_groups_1, product?.pnns_groups_2, product?.product_name].filter(Boolean).join(" ").toLowerCase();
  if (/chip|crisp|snack/.test(text)) return "snacks";
  if (/biscuit|cookie|cracker/.test(text)) return "biscuits";
  if (/cereal|muesli|granola|breakfast/.test(text)) return "cereals";
  if (/yogurt|yoghurt|curd/.test(text)) return "yogurts";
  if (/milk|cheese|dairy/.test(text)) return "dairy";
  if (/juice|soda|soft drink|beverage|drink/.test(text)) return "beverages";
  if (/sauce|ketchup|dressing/.test(text)) return "sauces";
  if (/frozen/.test(text)) return "frozen";
  return "default";
}

function normalizedCandidate(product) {
  const nutrients = product?.nutriments || {};
  return {
    barcode: product?.code || null,
    name: product?.product_name || product?.product_name_en || "Unknown product",
    brand: product?.brands || "",
    image: product?.image_front_url || product?.image_url || null,
    nutriscore: product?.nutriscore_grade || null,
    categories: Array.isArray(product?.categories_tags) ? product.categories_tags : (Array.isArray(product?.categories_tags_en) ? product.categories_tags_en : []),
    ingredients: product?.ingredients_text || product?.ingredients_text_en || "",
    allergens: [...(Array.isArray(product?.allergens_tags) ? product.allergens_tags : []), ...(Array.isArray(product?.traces_tags) ? product.traces_tags : [])].join(" "),
    nutrients: {
      sugar: finite(nutrients.sugars_100g),
      sodium: sodiumMilligramsFromGrams(nutrients.sodium_100g),
      saturatedFat: finite(nutrients["saturated-fat_100g"]),
      transFat: finite(nutrients["trans-fat_100g"]),
      calories: finite(nutrients["energy-kcal_100g"]),
      fiber: finite(nutrients.fiber_100g),
      protein: finite(nutrients.proteins_100g),
    },
  };
}

function preferenceConflict(candidate, profile) {
  const warnings = preferenceWarnings(candidate,profile || {});
  return warnings.conflict || (warnings.hasPreferences && !candidate.ingredients.trim());
}

function scoreCandidate(current, candidate, bucket) {
  const weights = CATEGORY_WEIGHTS[bucket] || CATEGORY_WEIGHTS.default;
  let net = 0;
  const reasons = [];
  for (const [key, label, direction] of [
    ["sugar", "sugar", -1], ["sodium", "sodium", -1],
    ["saturatedFat", "saturated fat", -1], ["calories", "calories", -1],
    ["fiber", "fiber", 1], ["protein", "protein", 1],
  ]) {
    const a = current[key], b = candidate.nutrients[key];
    if (a == null || b == null || a === b) continue;
    const improvement = direction * (b - a);
    net += (weights[key] || 0.1) * improvement / Math.max(a, b);
    if (a > 0 && improvement / a > 0.05) reasons.push({
      key, text: Math.round(improvement / a * 100) + "% " + (direction < 0 ? "less " : "more ") + label,
      improvement: Math.round(improvement / a * 100),
    });
  }
  // The presence of a better database grade is not itself a comparable nutrient improvement.
  return { score: Math.round(50 + 50 * net), net, reasons: reasons.slice(0, 3) };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ success: false, message: "Method not allowed." });
  try {
    const { product, profile } = req.body || {};
    if (!product) return res.status(400).json({ success: false, message: "Product data is required." });
    const current = currentPer100g(product);
    if (!current) return res.status(200).json({ success: true, data: { alternatives: [], message: "Not enough nutrition information is available to compare alternatives reliably." } });
    const category = normalizeCategoryTag(categoryTag(product));
    if (!category) return res.status(200).json({ success: true, data: { alternatives: [], message: "Veronica could not identify a sufficiently specific product category." } });

    const params = new URLSearchParams({
      categories_tags: "en:" + category, countries_tags: "en:india", page: "1", page_size: "24", sort_by: "popularity_key",
      fields: "code,product_name,product_name_en,brands,image_front_url,nutriscore_grade,nutriments,ingredients_text,ingredients_text_en,allergens_tags,traces_tags,categories_tags,categories_tags_en,nutrition_data_per",
    });
    const response = await fetch(OFF_BASE_URL + "/api/v2/search?" + params.toString(), { headers: { "User-Agent": OFF_USER_AGENT }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Open Food Facts search failed with HTTP " + response.status);
    const payload = await response.json();
    const candidates = Array.isArray(payload?.products) ? payload.products.filter(p => !/^100\s*ml$/i.test(p.nutrition_data_per || "")).map(normalizedCandidate) : [];
    const currentBarcode = String(product?.barcode || product?.code || "");
    const bucket = categoryBucket(product);
    const ranked = candidates
      .filter((candidate) => candidate.barcode && candidate.barcode !== currentBarcode)
      .filter((candidate) => candidate.name && candidate.name !== "Unknown product")
      .filter((candidate) => !/\b(waters?|eau|aqua)\b/i.test(candidate.name) && !candidate.categories.some(tag => /(?:waters?|beverages|drinks)$/i.test(tag)))
      .filter((candidate) => candidate.categories.some(tag => normalizeCategoryTag(tag) === category))
      .filter((candidate) => Object.values(candidate.nutrients).some((value) => value != null))
      .filter((candidate) => !preferenceConflict(candidate, profile))
      .map((candidate) => ({ ...candidate, ...scoreCandidate(current, candidate, bucket) }))
      .filter((candidate) => candidate.net > 0 && candidate.reasons.length > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    return res.status(200).json({ success: true, data: { category, alternatives: ranked, message: ranked.length ? "These products have comparable category data and measurable differences from the scanned product." : "No comparable alternatives with enough nutrition data were found." } });
  } catch (error) {
    console.error("Healthy alternatives failed:", error);
    return res.status(500).json({ success: false, message: "Unable to find product alternatives right now." });
  }
}