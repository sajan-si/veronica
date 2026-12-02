import test from "node:test";
import assert from "node:assert/strict";
import { readOcrEvidence, inspectEvidence, reconcileEvidence } from "../lib/ocrEvidence.mjs";
import { analyzeLabelColumns } from "../lib/labelColumns.mjs";
const text = "Serving size 20 g. Nutrition Information (per 100 g): Energy 532 kcal, Protein 7.8 g, Carbohydrate 58.1 g, Total Sugars 50.9 g, Added Sugars 37.7 g, Total Fat 30.4 g, Saturated Fat 18.7 g, Trans Fat 0.1 g, Sodium 104 mg. % RDA per serve Energy 5%, Added Sugars 15%.";
const good = {heading:"per 100 g",calories:"532 kcal",protein_g:"7.8 g",carbohydrates_g:"58.1 g",total_sugar_g:"50.9 g",added_sugar_g:"37.7 g",total_fat_g:"30.4 g",saturated_fat_g:"18.7 g",sodium_mg:"104 mg"};
const wrong = {columns:[{...good,total_sugar_g:"30.8 g",added_sugar_g:null}]};
test("explicit quantity evidence excludes RDA",()=>{
  const e=readOcrEvidence(text);
  assert.equal(e.basis,"per_100g");
  assert.equal(e.cells.total_sugar_g,"50.9 g");
  assert.equal(e.cells.added_sugar_g,"37.7 g");
  assert.equal(e.cells.sodium_mg,"104 mg");
  assert.deepEqual(inspectEvidence(wrong,e).conflicts,["total_sugar_g"]);
});
test("independent agreement resolves screenshot sugar error",()=>{
  const r=reconcileEvidence(wrong,{columns:[good]},readOcrEvidence(text));
  assert.deepEqual(r.resolved,["total_sugar_g"]);
  assert.equal(r.panel.columns[0].total_sugar_g,"50.9 g");
  assert.equal(analyzeLabelColumns({product_category:"Chocolate"},r.panel).nutrition_score.grade,"E");
});
test("unresolved conflict is removed rather than guessed",()=>{
  const r=reconcileEvidence(wrong,wrong,readOcrEvidence(text));
  assert.equal(r.panel.columns[0].total_sugar_g,null);
  assert.deepEqual(r.unresolved,["total_sugar_g"]);
  assert.equal(r.confidence.total_sugar_g,"disputed");
});
test("ambiguous OCR symbols or absent basis cannot authorize correction",()=>{
  assert.deepEqual(readOcrEvidence("Total sugars 50.9 g").cells,{});
  assert.deepEqual(readOcrEvidence("per 100 g Total Sugars $0.9 g").cells,{});
  assert.deepEqual(readOcrEvidence("per 100 g Total Sugars 50.9 ¢").cells,{});
});
test("trim white margins without depending on vision coordinates",async()=>{
  const { default: sharp }=await import("sharp");
  const { preprocessLabel }=await import("../lib/labelOcr.mjs");
  const packet=await sharp({create:{width:300,height:100,channels:3,background:"#582873"}}).png().toBuffer();
  const image=await sharp({create:{width:500,height:500,channels:3,background:"#ffffff"}}).composite([{input:packet,left:100,top:200}]).png().toBuffer();
  const r=await preprocessLabel(image);
  assert.equal(r.changed,true);
  const meta=await sharp(r.buffer).metadata();
  assert.ok(meta.width/meta.height>2.8);
});
