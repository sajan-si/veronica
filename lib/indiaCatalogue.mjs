// Exact GTIN matches only. Transcribed from Indian retail labels reviewed
// 2026-12-13. Omit unreadable values and upper bounds. No photos or user data.
const labels = [
  {
    barcode: "7622201761561", product_name: "Composite Chocolate", categories: "en:chocolates",
    quantity: "137 g", serving_size: "20 g",
    allergens: "Milk, cashew nut and sulphites", traces: "Wheat, barley, soy and other tree nuts",
    ingredients: "Sugar, milk solids, cocoa butter, cocoa solids, raisins, cashew nuts, apricot kernels, emulsifiers 442 and 476, flavouring substances",
    nutrients_per_100g: { "energy-kcal":532, fat:30.4, "saturated-fat":18.7, "trans-fat":0.1,
      carbohydrates:58.1, sugars:50.9, added_sugar_g:37.7, proteins:7.8, sodium_mg:104 },
  },
  {
    barcode: "7622202216831", product_name: "Milk Chocolate", categories:"en:milk-chocolates",
    quantity: "64 g", serving_size:"20 g",
    allergens:"Milk", traces:"Tree nuts, wheat, barley and soy",
    ingredients:"Sugar, milk solids, cocoa butter, cocoa solids, emulsifiers 442 and 476, flavouring substances",
    nutrients_per_100g: { "energy-kcal":543, fat:31.4, "saturated-fat":21.5, "trans-fat":0.1,
      carbohydrates:58.5, sugars:55.3, added_sugar_g:45.9, proteins:7.6, sodium_mg:125 },
  },
  {
    barcode:"8904111603551", product_name:"Frontier Butter Kaju Biscuits", categories:"en:biscuits",
    quantity:"400 g", serving_size:"50 g",
    allergens:"Wheat gluten and nuts",
    ingredients:"Refined wheat flour, butter, natural annatto color, iodized salt, sugar, cashew nut, dextrose powder",
    nutrients_per_100g: { "energy-kcal":508.04, fat:26.08, carbohydrates:60.75, sugars:20.08,
      added_sugar_g:18.38, proteins:7.58, sodium_mg:226 },
  },
];
export function findIndianProduct(barcode) {
  const row = labels.find(item => item.barcode === barcode);
  return row ? {...row, catalogue:"india_label", reviewed:"2026-12-13", countries:"en:india"} : null;
}

// The same barcode can outlive a recipe change. Flag unmatched words as a
// second source of information, never append them to the photo or the grade.
export function compareLabelIngredients(barcode, product) {
  const record = findIndianProduct(barcode);
  if (!record || !Array.isArray(product?.ingredients)) return null;
  const weight = value => String(value || "").replace(/\s+/g,"").toLowerCase();
  if (product.package_quantity && weight(product.package_quantity) !== weight(record.quantity)) return null;
  const normalize = s => String(s).toLowerCase()
    .replace(/\bflavou?r(?:ing)?s?\b/g,"flavour")
    .replace(/\b(nut|kernel|emulsifier|raisin|substance)s\b/g,"$1")
    .replace(/\([^()]*%\)/g," ")
    .replace(/[^a-z0-9]+/g," ").trim();
  const seen = " "+normalize(product.ingredients.join(" "))+" ";
  const extra = record.ingredients.split(", ").filter(item=>{
    const term = normalize(item);
    if (term.startsWith("emulsifier ")) {
      return !term.split(" ").filter(token=>/^\d+$/.test(token)).every(token=>seen.includes(" "+token+" "));
    }
    if (term.startsWith("flavour ")) return !seen.includes(" flavour ");
    return !seen.includes(" "+term+" ");
  });
  return extra.length ? {barcode, reviewed:record.reviewed, extra} : null;
}
