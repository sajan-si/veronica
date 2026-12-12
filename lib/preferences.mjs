// Shared by results and alternatives. Keep precautionary statements separate.
function text(value) {
  const s = String(value || "").trim();
  return !s || /^(unknown|n\/a|null)$/i.test(s) ? "" : s;
}
export function declarations(product) {
  const statement = text(product.allergens);
  const index = statement.search(/\b(?:may (?:also )?contain|possible traces|manufactured in|made in a facility|processed in)\b/i);
  const contains = (index < 0 ? statement : statement.slice(0,index)).trim();
  const traces = [index < 0 ? "" : statement.slice(index), text(product.traces)].filter(Boolean).join(" ");
  return { contains, traces };
}
const patterns = new Map([
  ["milk", /\b(milk|dairy|butter|whey|casein|caseinates?|lactose|ghee|paneer|curd|dahi)\b/i],
  ["peanut", /\b(pea[- ]?nuts?|ground[- ]?nuts?|moongphali)\b/i],
  ["nut", /\b(tree[- ]nuts?|almonds?|cashews?|hazelnuts?|walnuts?|pistachios?|nuts?|kaju|badam)\b/i],
  ["egg", /\b(eggs?|albumin|albumen)\b/i],
  ["soy", /\b(soy|soya|soybeans?|soya[- ]?beans?)\b/i],
  ["gluten", /\b(wheat|barley|rye|malt|gluten|maida|atta)\b/i],
  ["fish", /\b(fish|anchov(?:ies|y)|tuna|salmon)\b/i],
  ["shellfish", /\b(shrimp|prawns?|crab|lobster|shellfish)\b/i],
]);
function matchesAllergen(alias,item,value) {
  // Cocoa butter and nut butters alone do not establish a dairy declaration.
  // Keep separate "milk" and "butter" mentions elsewhere in the same list.
  const source = alias === "milk"
    ? value.replace(/\b(cocoa|cacao|peanut|cashew|almond|nut|sunflower|shea)\s+butter\b/gi,"$1") : value;
  const pattern = patterns.get(alias);
  if (pattern) return pattern.test(source);
  const term = item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(?:^|[^\\p{L}\\p{N}])"+term+"s?(?=$|[^\\p{L}\\p{N}])","iu").test(source);
}
export function preferenceWarnings(product, profile = {}) {
  const {contains,traces} = declarations(product);
  const ingredients = text(product.ingredients);
  const source = ingredients + " " + contains;
  const diet = text(profile.dietaryPreferences).toLowerCase();
  const allergies = [...new Set(text(profile.allergies).toLowerCase().split(/[,;]+/).map(x=>x.trim()).filter(Boolean))];
  const direct = [], possible = [], dietary = [];
  for (const item of allergies) {
    const alias = item.replace(/^tree nuts?$/, "nut").replace(/^dairy$/, "milk").replace(/^soya$/, "soy").replace(/s$/, "");
    const matches = value => matchesAllergen(alias,item,value);
    if (matches(source)) direct.push(item);
    else if (matches(traces)) possible.push(item);
  }
  const meat = /\b(gelatin|gelatine|meat|chicken|beef|pork|fish|anchovy|eggs?|mutton|lamb|prawns?|shrimp)\b/i.test(source);
  if (diet.includes("vegan") && (meat || matchesAllergen("milk","milk",source) || /\bhoney\b/i.test(source))) dietary.push("Possible non-vegan ingredient");
  if (/\bvegetarian\b/.test(diet) && !/non[- ]vegetarian/.test(diet) && meat) dietary.push("Possible non-vegetarian ingredient");
  if (/gluten[- ]?free/.test(diet) && patterns.get("gluten").test(source)) dietary.push("Possible gluten ingredient");
  return {contains,traces,direct,possible,dietary,hasPreferences: Boolean(allergies.length || diet),
    conflict: Boolean(direct.length || possible.length || dietary.length)};
}
