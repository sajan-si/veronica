import { findIndianProduct } from "../../../lib/indiaCatalogue.mjs";

// Treat legacy suffixes as volume only with an explicit declaration.
function nutrients(product) {
  const entries = Object.entries(product.nutriments || {});
  const volume = entries.filter(([key]) => key.endsWith("_100ml"));
  const byVolume = volume.length || /^100\s*ml$/i.test(product.nutrition_data_per || "");
  const rows = volume.length ? volume : entries.filter(([key]) => key.endsWith("_100g"));
  return {[byVolume ? "nutrients_per_100ml" : "nutrients_per_100g"]:
    Object.fromEntries(rows.map(([key, value]) => [key.replace(/_100(?:g|ml)$/, ""), value]))};
}

const cleanFoodData = (product) => ({
  barcode: product.code || "Unknown",
  product_name: product.product_name || product.product_name_en || "Unknown",
  brand: product.brands || "Unknown",
  categories: product.categories_tags
    ? product.categories_tags.join(", ")
    : "Unknown",
  countries: product.countries_tags
    ? product.countries_tags.join(", ")
    : "Unknown",
  image_front_url: product.image_front_url || product.image_url || product.image_front_small_url || null,
  image_nutrition_url: product.image_nutrition_url || null,
  quantity: product.quantity || "Unknown",
  product_type: product.product_type || "food",
  serving_size: product.serving_size || "Unknown",
  serving_quantity: product.serving_quantity || "Unknown",
  serving_quantity_unit: product.serving_quantity_unit || "Unknown",

  ...nutrients(product),

  nutrient_levels: product.nutrient_levels || "Unknown",
  nutriscore_grade:
    product.nutriscore_grade || product.nutriscore_2023_tags?.[0] || "Unknown",
  nutriscore_score:
    product.nutriscore_score || product.nutrition_score_fr || "Unknown",
  nutriscore_version: product.nutriscore_version || "2023",
  ecoscore_grade: product.ecoscore_grade || "Unknown",
  ecoscore_version: product.ecoscore_version || "2023",

  pnns_groups_1: product.pnns_groups_1 || "Unknown",
  pnns_groups_2: product.pnns_groups_2 || "Unknown",
  ingredients:
    product.ingredients_text || product.ingredients_text_en || "Unknown",
  allergens:
    [product.allergens, product.allergens_from_ingredients, product.allergens_tags?.join(", ")].filter(Boolean).join(", ") || null,
  traces: product.traces || product.traces_tags?.join(", ") || null,
  nova_group: product.nova_groups_tags
    ? product.nova_groups_tags[0]
    : "Unknown",
  popularity_key: product.popularity_key || "Unknown",

  packaging: product.packagings
    ? product.packagings.map((p) => p.material).join(", ")
    : "Unknown",
  data_quality_warnings: product.data_quality_warnings_tags
    ? product.data_quality_warnings_tags.join(", ")
    : "Unknown",

  rating: null,
});

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const { barcode } = req.query;

  if (typeof barcode !== "string" || !/^\d{8,14}$/.test(barcode)) {
    return res.status(400).json({ success: false, error: "Enter a valid product barcode (8–14 digits)." });
  }

  const local = findIndianProduct(barcode);
  if (local) return res.status(200).json({success:true, data:local});

  try {
    const response = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`,
      {
        headers: {
          "User-Agent": "Veronica/0.1 (https://github.com/sajan-si/veronica)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(12000),
      }
    );

    if (!response.ok && response.status !== 404) {
      console.error("Open Food Facts request failed:", response.status);
      return res.status(503).json({
        success: false,
        error: "The food database is temporarily unavailable. Please try again.",
      });
    }

    const data = await response.json();

    // Open Food Facts returns status 0 for a missing product, including with HTTP 404.
    if (data.status === 0) {
      return res.status(404).json({ success: false, code: "PRODUCT_NOT_FOUND", error: "Product not found" });
    }

    if (response.ok && data.status === 1 && data.product) {
      if (data.product.code && String(data.product.code) !== barcode) {
        return res.status(502).json({success:false, error:"The returned product code did not match."});
      }
      const cleanedData = cleanFoodData({...data.product, code:barcode});
      console.log("Open Food Facts product retrieved:", barcode);
      res.status(200).json({ success: true, data: cleanedData });
    } else {
      res.status(503).json({ success: false, error: "The food database returned an unexpected response. Please try again." });
    }
  } catch (error) {
    console.error("Error fetching product details:", error);
    res.status(503).json({
      success: false,
      error: "Unable to reach the food database. Check your connection and try again.",
    });
  }
}
