import { parseRawColumn } from "./rawLabel.mjs";

// Plain OCR text loses the position of empty cells. Only use a number when
// its word box actually sits beneath a single printed standard heading.
function wordLines(tsv) {
  const lines = new Map();
  for (const row of String(tsv || "").split("\n")) {
    const fields = row.split("\t");
    if (fields[0] !== "5" || fields.length !== 12) continue;
    const [left, top, width, height, confidence] = fields.slice(6, 11).map(Number);
    const text = fields[11].trim();
    if (!text || ![left, top, width, height, confidence].every(Number.isFinite) ||
        left < 0 || top < 0 || width <= 0 || height <= 0) continue;
    const id = fields.slice(1, 5).join(".");
    if (!lines.has(id)) lines.set(id, []);
    lines.get(id).push({ text, left, top, right: left + width, height, confidence, x: left + width / 2 });
  }
  return [...lines.values()].map(line => line.sort((a, b) => a.left - b.left));
}

function standardHeading(lines) {
  const headers = [];
  const words = lines.flat();
  for (const line of lines) {
    for (const [i, word] of line.entries()) {
      const next = line[i + 1];
      const parts = word.text === "100" && next && next.left - word.right < word.height
        ? [word, next] : [word];
      const match = parts.map(w => w.text).join("").match(/^(per)?100(g|ml)\*?$/i);
      if (!match) continue;
      const right = parts.at(-1).right;
      const above = words.find(w => /^per$/i.test(w.text) && w.top < word.top &&
        word.top - w.top < word.height * 2 && w.x >= word.left && w.x <= right);
      const prev = line[i - 1];
      const prefix = prev && /^per$/i.test(prev.text) && word.left - prev.right < 1.5 * word.height ? prev : above;
      if (!match[1] && !prefix) continue;
      if (parts.some(w => w.confidence < 75) || (!match[1] && prefix.confidence < 65)) return null;
      const left = prefix === prev && prev ? prev.left : word.left;
      // A prepared or percentage column is never independent evidence for
      // the product as sold, even if its heading mentions 100 g.
      if (words.some(w => w.x >= left - word.height && w.x <= right + word.height &&
          Math.abs(w.top - word.top) <= 2.5 * word.height &&
          /%|\+|\b(?:dv|rda|prepared|reconstituted|diluted|with|milk|water)\b/i.test(w.text))) return null;
      headers.push({ left, right, top: word.top, height: word.height, unit: match[2].toLowerCase() });
    }
  }
  return headers.length === 1 ? headers[0] : null;
}

const rowLabel = /^(?:energy|calories|protein|total fat|saturated fat|trans fat|(?:total )?carbohydrates?|(?:dietary )?fib(?:re|er)|(?:total|added) sugars?|sodium|(?:total )?salt)\s*\((?:g|mg|kcal|kj)\)$/i;
const numeric = /^\d+(?:\.\d+)?$/;

export function readTableEvidence(tsv) {
  const lines = wordLines(tsv);
  const header = standardHeading(lines);
  if (!header) return null;
  const { left, right, top, height, unit } = header;
  const heading = "per 100 " + unit;
  const cells = {};
  const repeated = new Set();
  let multi = 0;
  for (const line of lines) {
    const band = line.filter(w => w.x >= left && w.x <= right);
    if (band.length !== 1) continue;
    const value = band[0];
    if (value.top < top + height || !numeric.test(value.text) || value.confidence < 85) continue;
    const index = line.indexOf(value);
    if (index < 1 || /^[%.,/]|^(g|mg|kcal|kj)$/i.test(line[index + 1]?.text || "")) continue;
    // The row name and explicit unit must precede the first number. Refuse
    // to reinterpret OCR confusions such as "(9)" in place of "(g)".
    const tokens = line.slice(0, index);
    // A vertical caption alongside the table sometimes contributes a
    // stray token. Ignore it only across a wide gap before the row name.
    while (tokens.length > 1 && tokens[0].confidence < 60 &&
           tokens[1].left - tokens[0].right > 2 * value.height) tokens.shift();
    const first = tokens.findIndex(w => numeric.test(w.text));
    const label = first === -1 ? tokens : tokens.slice(0, first);
    const name = label.map(w => w.text).join(" ");
    if (!rowLabel.test(name) || label.some(w => w.confidence < 65) ||
        tokens.slice(label.length).some(w => !numeric.test(w.text))) continue;
    if (line.some(w => w !== value && numeric.test(w.text) && Math.abs(w.x - value.x) < height * 2)) continue;
    const { heading: _heading, ...parsed } = parseRawColumn({ heading, text: name + " " + value.text });
    const [key] = Object.keys(parsed);
    if (!key) continue;
    // A dropped decimal can still receive high OCR confidence. Impossible
    // masses cannot challenge a valid standard quantity. Avoid density
    // assumptions for liquid labels.
    if (unit === "g") {
      const limit = { g: 100, mg: 100000, kcal: 1000, kj: 4200 };
      const printedUnit = parsed[key].split(" ").at(-1).toLowerCase();
      if (Number(value.text) > limit[printedUnit]) continue;
    }
    if (Object.hasOwn(cells, key)) repeated.add(key);
    cells[key] = parsed[key];
    if (line.some(w => w !== value && numeric.test(w.text))) multi++;
  }
  for (const key of repeated) delete cells[key];
  if (multi < 2 || Object.keys(cells).length < 3) return null;
  return { basis: "per_100" + unit, cells, layout: "table" };
}
