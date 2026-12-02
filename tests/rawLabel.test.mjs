import test from "node:test";
import assert from "node:assert/strict";
import {parseRawPanel,parseRawColumn,macroMassConflict} from "../lib/rawLabel.mjs";
import {analyzeLabelColumns} from "../lib/labelColumns.mjs";
const chocolate={product_category:"Chocolate"};
const transcript="Energy 532 kcal, Protein 7.8 g, Carbohydrate 58.1 g, Total Sugars 50.9 g, Added Sugars 37.7 g, Total Fat 30.4 g, Saturated Fat 18.7 g, Trans Fat 0.1 g, Cholesterol 22.4 mg, Sodium 104 mg.";
test("literal wrapper transcription maps added sugar and fat by name",()=>{
  const raw={serving_size:"20 g",columns:[{heading:"Nutrition information (per 100 g)",text:transcript},{heading:"% RDA per serve",text:"Energy 5%, Added Sugars 15%, Total Fat 9%"}]};
  const panel=parseRawPanel(raw);
  assert.equal(panel.columns[0].added_sugar_g,"37.7 g");
  assert.equal(panel.columns[0].total_fat_g,"30.4 g");
  assert.equal(panel.columns[0].fiber_g,undefined);
  assert.equal(panel.columns[0].sodium_mg,"104 mg");
  const result=analyzeLabelColumns(chocolate,panel);
  assert.equal(result.nutrition_score.grade,"E");
  assert.deepEqual(result.nutrition_score.scoreRange,{min:21,max:31});
  assert.equal(macroMassConflict(result.nutrition),false);
});
test("suspicious swapped fat passes no mass sanity check",()=>{
  assert.equal(macroMassConflict({label_basis:"per_100g",total_fat_g:37.7,carbohydrates_g:58.1,protein_g:7.8}),true);
  assert.equal(macroMassConflict({label_basis:"per_100ml",total_fat_g:37.7,carbohydrates_g:58.1,protein_g:7.8}),false);
});
test("duplicate conflicting entries, percent, missing units and extra values are not accepted",()=>{
  const r=parseRawColumn({heading:"per 100 g",text:"Total sugars 50.9 g; Total sugars 30.8 g; Protein 7.8; Fibre 5%; Total fat 30.4 g 8 g"});
  assert.equal(r.total_sugar_g,undefined);
  assert.equal(r.protein_g,undefined);
  assert.equal(r.fiber_g,undefined);
  assert.equal(r.total_fat_g,undefined);
});
test("separate columns, printed row units and inequalities survive",()=>{
  const panel=parseRawPanel({serving_size:"20 g",columns:[{heading:"per 100 g",text:"Energy (kJ) 2160\nCalories 516\nTotal fat (g) 26.5\nSaturated fat ≤ 14.8 g\nSodium (mg) 78"},{heading:"per serving",text:"Energy 432 kJ\nTotal fat 5.3 g"}]});
  assert.equal(panel.columns[0].energy_kj,"2160 kJ");
  assert.equal(panel.columns[0].calories,"516 kcal");
  assert.equal(panel.columns[0].total_fat_g,"26.5 g");
  assert.equal(panel.columns[0].saturated_fat_g,"≤ 14.8 g");
  assert.equal(panel.columns[0].sodium_mg,"78 mg");
  assert.equal(panel.columns[1].total_fat_g,"5.3 g");
});
