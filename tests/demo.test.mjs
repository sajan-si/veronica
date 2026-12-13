import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { demoProducts } from "../scripts/demo.mjs";

test("the portable demo matches the current catalogue, scorer and serving calculations", () => {
  const html = readFileSync(new URL("../public/demo.html", import.meta.url), "utf8");
  const block = html.match(/<script id="samples" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(block, "The offline demo needs its embedded data");
  assert.deepEqual(JSON.parse(block[1]), demoProducts(), "Review the change and run npm run demo -- --update");
});

test("the README examples distinguish an invariant grade from a withheld grade", () => {
  const [chocolate, milk, biscuits] = demoProducts();
  assert.equal(chocolate.status, "grade_only");
  assert.equal(chocolate.grade, "E");
  assert.deepEqual(chocolate.letters, ["E"]);
  assert.deepEqual(chocolate.portions.map(p => p.size), ["20 g", "100 g", "137 g"]);
  assert.deepEqual(chocolate.portions.map(p => p.amounts[2]), [7.54, 37.7, 51.65]);
  assert.equal(milk.portions[0].amounts[2], 9.18);
  assert.equal(biscuits.portions[0].amounts[3], null);
  assert.equal(biscuits.status, "insufficient_data");
  assert.equal(biscuits.grade, null);
  assert.deepEqual(biscuits.letters, ["C", "D", "E"]);
});
