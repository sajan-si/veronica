import { parseServingSize } from "./servingSize.mjs";
import { labelFields } from "./labelFields.mjs";

export const comparisonFields = ["calories","total_sugar_g","added_sugar_g","saturated_fat_g","sodium_mg","protein_g","fiber_g","total_fat_g","carbohydrates_g"];

function metric(raw) {
  const m = String(raw || "").trim().match(/^(\d+(?:\.\d+)?)\s*(kg|g|ml|l)$/i);
  if (!m) return null;
  const unit = m[2].toLowerCase();
  const quantity = Number(m[1]) * (["kg", "l"].includes(unit) ? 1000 : 1);
  return quantity > 0 && Number.isFinite(quantity) ? {quantity, unit:unit.endsWith("g") ? "g" : "ml"} : null;
}

// Use a single unit throughout. A pack weight never supplies a serving size.
export function portionOptions(product) {
  const n = product?.nutrition;
  if (!n || product?.nutrition_validation?.status === "needs_verification") return null;
  const serving = parseServingSize(n.serving_size);
  const pack = metric(product.package_quantity || product.product_quantity);
  const base = n.label_basis === "per_serving" ? serving :
    n.label_basis === "per_100g" ? {quantity:100, unit:"g"} :
    n.label_basis === "per_100ml" ? {quantity:100, unit:"ml"} : null;
  if (!base || !Object.keys(labelFields).some(key => Number.isFinite(n[key]))) return null;
  return { ...base, serving: serving?.unit === base.unit ? serving.quantity : null,
    pack: pack?.unit === base.unit ? pack.quantity : null };
}

export function amountsAt(product, quantity, unit) {
  const base = portionOptions(product);
  if (!base || unit !== base.unit || !Number.isFinite(quantity) || quantity <= 0) return null;
  const n = {...product.nutrition};
  // Use printed rounding for exactly one serving. All comparisons and other
  // portions continue to use the original standard basis, scaled once.
  const printed = quantity === base.serving && quantity !== 100 &&
    product.nutrition_validation?.status === "extracted" && n.label_basis === "per_100" + unit
    ? product.nutrition_validation.serving_amounts : null;
  if (n.calories == null && Number.isFinite(n.energy_kj)) n.calories = n.energy_kj / 4.184;
  if (n.sodium_mg == null && Number.isFinite(n.salt_g)) n.sodium_mg = n.salt_g * 400;
  return Object.fromEntries(Object.keys(labelFields).map(key => {
    const value = n[key];
    const amount = Number.isFinite(printed?.[key]) && printed[key] >= 0
      ? printed[key] : value * (quantity / base.quantity);
    return [key, Number.isFinite(value) && value >= 0 && Number.isFinite(amount) ? amount : null];
  }));
}

export function sumLogged(entries) {
  return Object.fromEntries(comparisonFields.map(key => {
    const values = entries.map(entry => entry.nutrition?.[key]).filter(Number.isFinite);
    return [key, {value: values.length ? values.reduce((a,b) => a+b,0) : null, count: values.length}];
  }));
}

export function comparisonSnapshot(product, name) {
  const base = portionOptions(product);
  if (!base) return null;
  return { name: name || product.product_name || "Scanned product", unit:base.unit,
    grade: product.nutrition_score?.grade || null, amounts:amountsAt(product,100,base.unit) };
}

export function compareProducts(a,b) {
  if (!a || !b || a.unit !== b.unit) return [];
  return comparisonFields.filter(key => [a.amounts[key],b.amounts[key]].every(Number.isFinite))
    .map(key => {
      const x = a.amounts[key], y = b.amounts[key];
      const change = x ? Math.round((y - x) * 100 / x) : null;
      return {key, a:x, b:y, change};
    });
}
