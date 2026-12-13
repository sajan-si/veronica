import { labelFields } from "./labelFields.mjs";
import { printedBasis } from "./labelColumns.mjs";

const nullableText = {type:["string","null"]};
export const rawLabelSchema = {
  type:"object", additionalProperties:false,
  properties:{
    serving_size:nullableText,
    servings_per_container:{type:["number","null"]},
    panel_box:{type:["array","null"],items:{type:"integer"}},
    columns:{type:"array",items:{
      type:"object",additionalProperties:false,
      properties:{heading:{type:"string"},text:{type:"string"}},
      required:["heading","text"],
    }},
  },
  required:["serving_size","servings_per_container","panel_box","columns"],
};

// Explicit named quantities, never positional number arrays. Long aliases
// precede their short forms; a suffix of another nutrient name is not a row.
const names = [
  ["total_sugar_g","(?:total\\s+sugars?|sugars?)"],
  ["added_sugar_g","(?:includes?\\s+)?added\\s+sugars?"],
  ["saturated_fat_g","(?:(?:saturated|sat\\.?)\\s+(?:fat|fatty\\s+acids)|saturates)"],
  ["trans_fat_g","trans\\s+(?:fat|fatty\\s+acids)"],
  ["total_fat_g","(?:total\\s+fat|fat)"],
  ["carbohydrates_g","(?:total\\s+)?(?:carbohydrates?|carbs?\\.?)"],
  ["fiber_g","(?:dietary\\s+)?fib(?:re|er)"],
  ["protein_g","proteins?"],
  ["sodium_mg","sodium"],
  ["salt_g","salt"],
  ["energy","energy|calories"],
];
const prefix = "(?<![\\w.])";
const suffix = "(?![\\w])";
const expression = new RegExp(prefix+"("+names.map(([,name])=>"(?:"+name+")").join("|")+")"+suffix,"gi");
function keyFor(name) {
  return names.find(([,pattern])=>new RegExp("^(?:"+pattern+")$","i").test(name))?.[0];
}
const amount = /^\s*(?:\((kcal|kJ|mg|g)\)\s*)?[:=-]?\s*(?:(<=|<|≤|not more than|less than)\s*)?(\d+(?:\.\d+)?)(?![\d.])\s*(kcal|kJ|mg|g|Calories?)?(?!\w)\s*(?!%)/i;

export function parseRawColumn(column) {
  const heading = String(column?.heading || "");
  const cells = {heading};
  if (!["per_100g","per_100ml","per_serving","per_container"].includes(printedBasis(heading))) return cells;
  // Never allow a later RDA paragraph or a second printed basis to be read
  // as part of the selected quantity column.
  let text = String(column?.text || "").slice(0, 24000).trim();
  // A literal transcript can include its own heading. Strip only a matching
  // prefix. A new basis after any quantity still ends this column.
  const echo = text.match(/^(?:(?:nutrition(?:al)?\s*(?:information|facts)?|avg\.?\s*qty|amount)\s*)?[:(]*\s*(per\s*(?:\d+(?:\.\d+)?\s*(?:g(?:m|ms|rams?)?|ml)|serving|serve|portion|container|pack))\b[)*:\s-]*/i);
  if (echo && /^(?:\(?\s*with\b|\+)/i.test(text.slice(echo[0].length))) return cells;
  if (echo && printedBasis(echo[1]) === printedBasis(heading)) {
    const compact = value => value.toLowerCase().replace(/[\s*]/g,"");
    if (printedBasis(heading) !== "per_serving" || !/\d/.test(echo[1]) ||
        compact(echo[1]) === compact(heading)) text = text.slice(echo[0].length);
  }
  text = text.split(/(?:%\s*)?\b(?:RDA|DV|DI)\b|\b(?:daily value|reference intake)\b|\bper\s*(?:\d+(?:\.\d+)?\s*(?:g(?:m|ms|rams?)?|ml)|serving|serve|portion|container|pack)\b/i)[0];
  // Accept two different, explicit energy units only. parseColumn checks
  // that the two quantities describe the same energy within rounding.
  text = text.replace(/\b(energy\s*:?\s*\d+(?:\.\d+)?\s*)(kcal|kj)\s*\/\s*(\d+(?:\.\d+)?\s*)(kj|kcal)\b/gi,
    (all, a, unit, b, other) => unit.toLowerCase() === other.toLowerCase() ? all : a + unit + " Energy " + b + other);
  const matches = [...text.matchAll(expression)];
  const ambiguous = new Set();
  for (let i=0;i<matches.length;i++) {
    const match=matches[i], key=keyFor(match[1]);
    const tail=text.slice(match.index+match[0].length,matches[i+1]?.index ?? text.length);
    const m=amount.exec(tail);
    if (!m) continue;
    // Reject percentages, extra digits or a second value following this one:
    // those indicate an unseparated table row rather than a single quantity.
    const rest=tail.slice(m[0].length);
    if (/^\s*(?:%|[/|]|\d)/.test(rest) || /^\s*[,;]\s*\d/.test(rest)) continue;
    let unit=(m[4] || m[1] || (match[1].toLowerCase()==="calories" ? "kcal" : "")).toLowerCase();
    if (unit==="calorie" || unit==="calories") unit="kcal";
    if (!unit || (m[1] && m[4] && m[1].toLowerCase()!==unit)) continue;
    const field=key==="energy" ? (unit==="kj"?"energy_kj":unit==="kcal"?"calories":null) : key;
    if (!field || !labelFields[field]) continue;
    const expected=labelFields[field][1].toLowerCase();
    if (unit!==expected && !(["g","mg"].includes(unit)&&["g","mg"].includes(expected))) continue;
    const literal=(m[2]?m[2]+" ":"")+m[3]+" "+(unit==="kj"?"kJ":unit);
    if (cells[field]!=null && cells[field]!==literal) ambiguous.add(field);
    else cells[field]=literal;
  }
  for (const field of ambiguous) delete cells[field];
  return cells;
}

export function parseRawPanel(panel) {
  const rawColumns=Array.isArray(panel?.columns)?panel.columns.slice(0,12):[];
  return {serving_size:panel?.serving_size ?? null, servings_per_container:panel?.servings_per_container ?? null,
    panel_box:panel?.panel_box ?? null,columns:rawColumns.map(parseRawColumn)};
}

// Supplemental sanity check, separate from Nutri-Score. Use disjoint
// macronutrient totals only; never add sugars or saturated fat a second time.
export function macroMassConflict(nutrition) {
  if (!nutrition || nutrition.label_basis!=="per_100g") return false;
  const values=["total_fat_g","carbohydrates_g","protein_g"].map(k=>nutrition[k]);
  return values.every(v=>typeof v==="number"&&Number.isFinite(v)) && values.reduce((a,b)=>a+b,0)>102;
}
