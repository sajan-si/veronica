import { labelFields } from "./labelFields.mjs";
import { printedBasis } from "./labelColumns.mjs";

const patterns = {
  calories: /\b(?:energy|calories)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(kcal)\b/gi,
  energy_kj: /\b(?:energy)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(kj)\b/gi,
  total_sugar_g: /\btotal\s+sugars?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g)\b/gi,
  added_sugar_g: /\badded\s+sugars?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g)\b/gi,
  total_fat_g: /\btotal\s+fat\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g)\b/gi,
  saturated_fat_g: /\bsaturated\s+fat\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g)\b/gi,
  trans_fat_g: /\btrans\s+fat\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g)\b/gi,
  protein_g: /\bprotein\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g)\b/gi,
  carbohydrates_g: /\b(?:total\s+)?carbohydrates?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g)\b/gi,
  fiber_g: /\b(?:dietary\s+)?fib(?:er|re)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g)\b/gi,
  sodium_mg: /\bsodium\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(mg|g)\b/gi,
  salt_g: /\bsalt\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(g|mg)\b/gi,
};
function canonical(raw, key) {
  const m = String(raw ?? "").trim().match(/^(\d+(?:\.\d+)?)\s*(kcal|kj|mg|g)$/i);
  if (!m) return null;
  let n = Number(m[1]);
  const unit = m[2].toLowerCase(), expected = labelFields[key][1].toLowerCase();
  if (unit === "g" && expected === "mg") n *= 1000;
  else if (unit === "mg" && expected === "g") n /= 1000;
  else if (unit !== expected) return null;
  return n;
}
// Deliberately narrow paragraph parser: do not guess units, digits, column order,
// or convert ambiguous OCR symbols into numbers. Ignore percentage sections.
export function readOcrEvidence(raw) {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  const heading = /\bper\s*100\s*(g|ml)\b/i.exec(text);
  if (!heading) return { basis: null, cells: {}, text };
  // Plain text loses x/y positions. It cannot disambiguate table rows
  // with both serving and 100-unit headings on the same line.
  const before = text.slice(0, heading.index);
  let section = text.slice(heading.index + heading[0].length);
  if (/\bper\s*(?:serving|serve|portion|container|pack|\d+(?:\.\d+)?\s*(?:g|ml))\b/i.test(before) ||
      /\b(?:prepared|reconstituted|diluted)\b/i.test(before) ||
      /^\s*[(),:*]*\s*(?:with\b|\+|as prepared|prepared|reconstituted|diluted)/i.test(section))
    return { basis: null, cells: {}, text };
  section = section.split(/%|\brda\b|\bdaily\s+value\b|\breference\s+intake\b|\bper\s+(?:serving|serve|portion|container)\b|\bper\s*\d+(?:\.\d+)?\s*(?:g|ml)\b/i)[0];
  const cells = {};
  for (const [key, regex] of Object.entries(patterns)) {
    const matches = [...section.matchAll(regex)].map(m => m[1] + " " + m[2]);
    if (matches.length === 1) cells[key] = matches[0];
  }
  return { basis: heading[1].toLowerCase() === "g" ? "per_100g" : "per_100ml", cells, text };
}
function chosen(panel, basis) {
  const columns = (panel?.columns || []).filter(c => printedBasis(c?.heading) === basis);
  return columns.length === 1 ? columns[0] : null;
}
export function inspectEvidence(panel, evidence) {
  const basis = evidence?.basis;
  const quantities = (panel?.columns || []).filter(c => printedBasis(c?.heading) !== "percentage");
  // Only positional evidence can distinguish side-by-side quantities.
  const layoutOK = quantities.length === 1 || (evidence?.layout === "table" &&
    quantities.every(c => [basis, "per_serving", "prepared", "per_container"].includes(printedBasis(c?.heading))));
  const column = basis && layoutOK && chosen(panel, basis);
  const conflicts = [], confirmed = [];
  if (!column) return { confirmed, conflicts };
  for (const [key, raw] of Object.entries(evidence.cells || {})) {
    const a = canonical(column[key], key), b = canonical(raw, key);
    if (a == null || b == null) continue;
    if (Math.abs(a-b) < 1e-8) confirmed.push(key);
    else conflicts.push(key);
  }
  return { confirmed, conflicts };
}
// Do not substitute OCR-only numbers. A fresh vision reading must agree with
// independent OCR before replacing a disputed value; otherwise it stays unknown.
export function reconcileEvidence(panel, retry, evidence) {
  const { conflicts, confirmed } = inspectEvidence(panel, evidence);
  const basis = evidence?.basis;
  const a = basis && chosen(panel,basis), b = basis && chosen(retry,basis);
  const resolved = [], unresolved = [];
  const confidence = {};
  for (const key of Object.keys(labelFields)) confidence[key] = confirmed.includes(key) ? "cross_checked" : "single_source";
  if (!a) return { panel, confidence, conflicts, resolved, unresolved };
  const patched = { ...a };
  for (const key of conflicts) {
    const second = b && canonical(b[key], key);
    const expected = canonical(evidence.cells[key], key);
    if (second != null && Math.abs(second-expected) < 1e-8) {
      patched[key] = b[key];
      resolved.push(key);
      confidence[key] = "cross_checked";
    } else {
      patched[key] = null;
      unresolved.push(key);
      confidence[key] = "disputed";
    }
  }
  // An alternate unit must not restore a disputed nutrient in scoring or
  // in the portion calculator (e.g. kcal converted back from kJ).
  for (const pair of [["calories","energy_kj"], ["salt_g","sodium_mg"]]) {
    if (!pair.some(key => unresolved.includes(key))) continue;
    for (const key of pair) {
      if (panel.columns.some(c => c[key] != null) && !unresolved.includes(key)) {
        unresolved.push(key);
        confidence[key] = "disputed";
        if (resolved.includes(key)) resolved.splice(resolved.indexOf(key), 1);
      }
    }
  }
  // Remove unresolved amounts from every column: another column must not
  // silently restore an amount that is currently disputed.
  const columns = panel.columns.map(c => {
    const copy = c === a ? patched : { ...c };
    for (const key of unresolved) copy[key] = null;
    return copy;
  });
  return { panel: { ...panel, columns }, confidence, conflicts, resolved, unresolved };
}
