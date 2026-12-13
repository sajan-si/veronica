import test from "node:test";
import assert from "node:assert/strict";
import { parseRawPanel,parseRawColumn } from "../lib/rawLabel.mjs";
import { analyzeLabelColumns } from "../lib/labelColumns.mjs";
import { amountsAt } from "../lib/portions.mjs";

const standard={heading:"per 100g",text:"Energy (kcal) 386, Protein (g) 23.0, Total Fat (g) 10.7, Saturated Fat (g) 3.9, MUFA (g) 4.2, PUFA (g) 2.7, Omega-3 (g) 0.6, Trans Fat (g) 0.0, Cholesterol (mg) 0.0, Carbohydrate (g) 53.1, Dietary Fibre (g) 7.5, Total Sugar (g) 20.2, Added Sugar (g) 15.0, Total Salt (g) 0.2, Sodium (mg) 89.6"};
const serving={heading:"per 50g",text:"per 50g Energy (kcal) 193, Protein (g) 11.5, Total Fat (g) 5.4, Saturated Fat (g) 2.0, Trans Fat (g) 0.0, Carbohydrate (g) 26.6, Dietary Fibre (g) 3.8, Total Sugar (g) 10.1, Added Sugar (g) 7.5, Total Salt (g) 0.1, Sodium (mg) 44.8"};
const prepared={heading:"50g (with 200ml cow milk)",text:"Energy 339 kcal, Protein 18.5 g, Total Fat 14.4 g, Carbohydrate 36.6 g, Total Sugar 20.1 g, Sodium 95.8 mg"};
const rda={heading:"%RDA per serv.*",text:"Energy 10%, Protein 21%, Added Sugar 15%"};
const scan=(columns,serving_size="50 g")=>analyzeLabelColumns({product_category:"Cereals"},parseRawPanel({serving_size,servings_per_container:7,columns}));

test("four columns separate food, measured serving, added milk and RDA",()=>{
  for (const columns of [[standard,serving,prepared,rda],[rda,prepared,serving,standard]]) {
    const result=scan(columns);
    assert.equal(result.nutrition.label_basis,"per_100g");
    assert.equal(result.nutrition.calories,386);
    assert.equal(result.nutrition.protein_g,23);
    assert.equal(result.nutrition.added_sugar_g,15);
    assert.equal(result.nutrition.sodium_mg,89.6);
    assert.equal(result.nutrition.salt_g,0.2);
    assert.equal(result.nutrition_score.grade,"C");
    assert.equal(result.nutrition_score.rawScore,null);
    assert.deepEqual(result.nutrition_score.scoreRange,{min:4,max:9});
    const values=amountsAt(result,50,"g");
    assert.equal(values.calories,193);
    assert.equal(values.total_sugar_g,10.1);
    assert.equal(values.added_sugar_g,7.5);
    assert.equal(values.sodium_mg,44.8);
  }
});
test("only a matching portion can be used when the standard column is absent",()=>{
  assert.equal(scan([serving,prepared,rda]).nutrition.calories,193);
  assert.equal(scan([serving],null).nutrition_score.grade,null);
  assert.equal(scan([serving],"40g").nutrition_score.grade,null);
  assert.equal(scan([serving],"50ml").nutrition_score.grade,null);
  assert.equal(scan([prepared,rda]).nutrition.calories,null);
  assert.equal(scan([standard,{heading:"Other",text:"Energy 339 kcal"}]).nutrition.calories,null);
  assert.equal(parseRawColumn({heading:"per 50g",text:"per 50g (with milk) Energy 339 kcal"}).calories,undefined);
  assert.equal(parseRawColumn({heading:"per 50g",text:"per 55g Energy 193 kcal"}).calories,undefined);
  assert.equal(parseRawColumn({heading:"per 100g",text:"Energy 386 kcal per 50g Protein 11.5 g"}).protein_g,undefined);
});
test("honour displayed precision without accepting genuinely contradictory salt values",()=>{
  assert.equal(scan([standard]).nutrition_score.grade,"C");
  for (const salt of ["0.20","1.2"]) {
    const result=scan([{...standard,text:standard.text.replace("Salt (g) 0.2","Salt (g) "+salt)}]);
    assert.equal(result.nutrition_score.grade,null);
  }
});

test("one exact serving follows printed rounding without changing other portions", () => {
  const result = scan([standard, serving, prepared, rda]);
  const one = amountsAt(result, 50, "g");
  assert.equal(one.total_fat_g, 5.4);
  assert.equal(one.saturated_fat_g, 2);
  assert.equal(one.carbohydrates_g, 26.6);
  assert.equal(one.fiber_g, 3.8);
  assert.equal(amountsAt(result, 100, "g").total_fat_g, 10.7);
  assert.equal(amountsAt(result, 25, "g").total_fat_g, 2.675);
  assert.equal(result.nutrition_score.normalized.totalFatG, 10.7);
  assert.equal(result.nutrition_validation.excludes_preparation, true);
  assert.equal(scan([standard, serving]).nutrition_validation.excludes_preparation, undefined);
});

test("conflicting serving values stay hidden even in the serving view", () => {
  const disputed = scan([standard, {...serving,text:serving.text.replace("5.4","14.4")}]);
  assert.equal(amountsAt(disputed, 50, "g").total_fat_g, null);
  const invalid = scan([standard, serving], "45 g");
  assert.equal(invalid.nutrition_validation.serving_amounts, undefined);
  assert.equal(amountsAt(invalid, 50, "g"), null);
});

test("recognize common cereal category spellings without guessing from the milk column", () => {
  for (const product_category of ["Breakfast cereal","Muesli","Cereal","Granola","Rolled oats","Oats","Unknown"]) {
    const result = analyzeLabelColumns({product_category},parseRawPanel({serving_size:"50 g",columns:[standard,serving,prepared,rda]}));
    assert.equal(result.nutrition_score.grade, product_category === "Unknown" ? null : "C");
  }
});
