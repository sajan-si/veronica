import {execFileSync} from "node:child_process";
import {mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import {parseRawPanel,parseRawColumn} from "../lib/rawLabel.mjs";
import {analyzeLabelColumns,analyzeLabelRetry} from "../lib/labelColumns.mjs";
import {inspectEvidence, readOcrEvidence} from "../lib/ocrEvidence.mjs";
import {amountsAt,comparisonSnapshot,compareProducts,portionOptions,sumLogged} from "../lib/portions.mjs";
import {resolveCategory,scoreAnalysis} from "../lib/scoringAdapter.mjs";
import {validateBarcodeNutrition} from "../lib/nutritionValidation.js";
import {preferenceWarnings} from "../lib/preferences.mjs";
import {findIndianProduct} from "../lib/indiaCatalogue.mjs";
import {savedReport,validReport} from "../public/offline-store.mjs";
import lookup from "../pages/api/scanBarcode/[barcode].js";

const heading = "Nutrition Information (per 100 g)*";
const text = "Energy 532 kcal, Protein 7.8 g, Carbohydrate 58.1 g, Total Sugars 50.9 g, Added Sugars 37.7 g, Total Fat 30.4 g, Saturated Fat 18.7 g, Trans Fat 0.1 g, Sodium 104 mg";
const product = {product_category:"Chocolate",package_quantity:"137 g"};
const run = (...columns) => analyzeLabelColumns(product,parseRawPanel({serving_size:"20 g",columns}));
const chocolate = {...product,...run({heading,text})};

test("repeating the same heading preserves all nine values and a determinate E",()=>{
  const result = run({heading,text:heading+" "+text+" % RDA per serve Sodium 1%"});
  assert.deepEqual(result.nutrition,chocolate.nutrition);
  assert.equal(Object.values(result.nutrition).filter(Number.isFinite).length,9);
  assert.equal(result.nutrition_score.grade,"E");
  assert.equal(run({heading,text:"Per serving "+text}).nutrition_score.grade,null);
  assert.equal(parseRawColumn({heading,text:"Protein 7 g per serving Sugar 2 g"}).total_sugar_g,undefined);
});
test("dual energy units and short headings keep names, units and rounding",()=>{
  const result=run({heading,text:text.replace("532 kcal","532 kcal / 2226 kJ").replace("Saturated Fat","Sat. Fat").replace("Carbohydrate","Total Carb.")});
  assert.equal(result.nutrition.energy_kj,2226);
  assert.equal(result.nutrition.saturated_fat_g,18.7);
  assert.equal(result.nutrition.carbohydrates_g,58.1);
  assert.equal(result.nutrition_score.grade,"E");
  assert.equal(run({heading,text:text.replace("532 kcal","532 kcal / 100 kJ")}).nutrition_score.grade,null);
});
test("one conflicting sodium value cannot erase eight reliable rows",()=>{
  const result=run({heading,text},{heading:"Per serving",text:"Energy 106 kcal, Protein 1.56 g, Total sugars 10.18 g, Sodium 100 mg"});
  assert.equal(result.nutrition.sodium_mg,null);
  assert.equal(result.nutrition.added_sugar_g,37.7);
  assert.equal(result.nutrition_score.grade,"E");
  assert.equal(result.nutrition_score.rawScore,null);
  assert.ok(result.nutrition_validation.disputed_fields.includes("sodium_mg"));
});
test("a 42 g serving of 910 kJ is never treated as independent evidence against 2160 kJ per 100 g",()=>{
  const e=readOcrEvidence("Avg Qty per Serving %DI Avg Qty per100g Energy 910 kJ 2160 kJ");
  assert.deepEqual(e.cells,{});
  const panel={columns:[{heading,energy_kj:"2160 kJ"},{heading:"per serving",energy_kj:"910 kJ"}]};
  assert.deepEqual(inspectEvidence(panel,readOcrEvidence("per 100g Energy 910 kJ")).conflicts,[]);
});
test("20 g portion and full 137 g packet scale once and preserve unknowns",()=>{
  const b=portionOptions(chocolate);
  assert.equal(b.serving,20);assert.equal(b.pack,137);
  const serving=amountsAt(chocolate,b.serving,"g");
  assert.equal(serving.added_sugar_g.toFixed(2),"7.54");
  assert.equal(serving.fiber_g,null);
  assert.equal(amountsAt(chocolate,137,"g").calories.toFixed(2),"728.84");
  assert.equal(amountsAt(chocolate,100,"ml"),null);
  assert.equal(portionOptions({...chocolate,package_quantity:"2 x 137 g"}).pack,null);
  assert.equal(amountsAt({...chocolate,nutrition_validation:{status:"needs_verification"}},20,"g"),null);
  assert.deepEqual(sumLogged([]).calories,{value:null,count:0});
  assert.deepEqual(sumLogged([{nutrition:serving},{nutrition:{fiber_g:0}}]).fiber_g,{value:0,count:1});
});
test("comparison aligns a serving with 100 g, skips blanks and refuses cross-unit comparisons",()=>{
  const a=comparisonSnapshot(chocolate,"A");
  const b=comparisonSnapshot({nutrition:{label_basis:"per_serving",serving_size:"20 g",total_sugar_g:6.4}},"B");
  assert.deepEqual(compareProducts(a,b),[{key:"total_sugar_g",a:50.9,b:32,change:-37}]);
  assert.deepEqual(compareProducts(a,{...b,unit:"ml"}),[]);
});
test("diet and trace declarations stay separate",()=>{
  const result=preferenceWarnings({ingredients:["sugar","whey"],allergens:"Contains milk. May contain groundnuts.",traces:"soy"},
    {allergies:"peanuts, milk, soy",dietaryPreferences:"vegan"});
  assert.deepEqual(result.direct,["milk"]);assert.deepEqual(result.possible,["peanuts","soy"]);
  assert.ok(result.dietary.length);
  assert.equal(preferenceWarnings({ingredients:["egg"]},{dietaryPreferences:"Non-vegetarian"}).conflict,false);
});
test("specific Indian names are mapped without assigning a catchall grade",()=>{
  for (const [name,category] of Object.entries({Namkeen:"general",Bhujia:"general",Curd:"general",Paneer:"cheese",Lassi:"beverage",Chaas:"beverage",Yogurt:"general"}))
    assert.equal(resolveCategory({product_category:name}).category,category);
  assert.equal(resolveCategory({product_category:"mystery food"}).category,undefined);
});
test("Indian records are keyed by exact barcode and do not need a network request",async t=>{
  t.mock.method(globalThis,"fetch",async()=>{throw Error("Unnecessary network request");});
  for (const code of ["7622201761561","7622202216831","8904111603551"]) {
    assert.equal([...code].reduce((acc,char,i)=>acc+Number(char)*(i%2?3:1),0)%10,0);
    const res={status(n){this.code=n;return this;},json(data){this.body=data;}};
    await lookup({method:"GET",query:{barcode:code}},res);
    assert.equal(res.code,200);
    assert.equal(res.body.data.barcode,code);
    assert.equal(validateBarcodeNutrition(res.body.data).status,"verified");
  }
  assert.equal(findIndianProduct("7622202852589"),null);
});
test("explicit volume from the catalogue reaches the beverage scorer",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({status:1,product:{
    categories_tags:["en:beverages"],nutrition_data_per:"100ml",traces_tags:["en:milk"],
    nutriments:{"energy-kcal_100g":48,sugars_100g:12,proteins_100g:0,fat_100g:0,carbohydrates_100g:12},
  }}));
  const res={status(){return this;},json(data){this.data=data.data;}};
  await lookup({method:"GET",query:{barcode:"8901234567890"}},res);
  const v=validateBarcodeNutrition(res.data);
  assert.equal(v.nutrition.label_basis,"per_100ml");
  assert.equal(res.data.traces,"en:milk");
  assert.notEqual(scoreAnalysis(res.data,v.nutrition).status,"invalid_input");
  assert.equal(validateBarcodeNutrition({serving_size:"200 ml",nutrients_per_100g:{}}).nutrition.label_basis,"per_100g");
});
test("saved reports expire and exclude profiles, photos and generated personal text",()=>{
  const barcode="7622201761561";
  const report={barcode,profile:{allergies:"milk"},photo:"photo",user_specific_summary:"private",nutrition_source:"india_label",
    nutrition_validation:{status:"verified"},nutrition_score:chocolate.nutrition_score};
  const row=savedReport(barcode,report,100);
  assert.equal(validReport(row,200),true);
  assert.equal(validReport(row,100+7*86400000),false);
  assert.equal(validReport({...row,edition:"old"},200),false);
  assert.equal(row.data.profile,undefined);assert.equal(row.data.photo,undefined);
  assert.equal(row.data.user_specific_summary,undefined);
  assert.equal(savedReport(barcode,{...report,nutrition_source:"package_scan"}),null);
});

test("the benchmark counts timeouts and omitted engines against the same references",()=>{
  const dir=mkdtempSync(join(tmpdir(),"veronica-eval-"));
  try {
    const file=join(dir,"fixture.json");
    const record={expectedBasis:"per_100g",expected:{protein_g:"7.8 g"},expectedGrade:"E"};
    const found={text:"Per 100 g Protein 7.8 g",durationMs:520,grade:"E"};
    writeFileSync(file,JSON.stringify([
      {id:"a",...record,engines:{a:found,b:{...found,grade:"B"}}},
      {id:"b",...record,engines:{a:{error:"timeout",durationMs:8000}}},
    ]));
    const {a,b}=JSON.parse(execFileSync(process.execPath,["scripts/benchmarkOcr.mjs",file]));
    for (const result of [a,b]) {
      assert.equal(result.samples,2);
      assert.equal(result.failed,1);
      assert.equal(result.missing,1);
      assert.equal(result.gradesMissing,1);
      assert.equal(result.exactExtractionPercent,50);
    }
    assert.equal(a.p95Ms,8000);
    assert.equal(a.gradeAccuracyPercent,50);
    assert.equal(b.timed,1);
    assert.equal(b.gradesWrong,1);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test("plant butters alone do not imply dairy, and peanut warnings stay separate from tree nuts",()=>{
  const profile={allergies:"milk, tree nuts, peanut",dietaryPreferences:"Vegan"};
  const result=preferenceWarnings({ingredients:"cocoa butter, peanut butter",traces:"milk"},profile);
  assert.deepEqual(result.direct,["peanut"]);
  assert.deepEqual(result.possible,["milk"]);
  assert.deepEqual(result.dietary,[]);
  assert.ok(preferenceWarnings({ingredients:"cocoa butter, butter"},profile).dietary.length);
  assert.ok(preferenceWarnings({ingredients:"sesame seeds"},{allergies:"sesame"}).conflict);
});

test("reading only one column on retry cannot erase an earlier conflict",()=>{
  const first=run({heading,text},{heading:"Per serving",text:"Energy 106 kcal, Protein 1.56 g, Total sugars 10.18 g, Sodium 100 mg"});
  const retry=analyzeLabelRetry(product,parseRawPanel({columns:[{heading,text:text+", Fibre 1.5 g"}]}),first);
  assert.equal(retry.nutrition.sodium_mg,null);
  assert.equal(retry.nutrition.fiber_g,1.5);
  assert.ok(retry.nutrition_validation.disputed_fields.includes("sodium_mg"));
  assert.equal(retry.nutrition_score.grade,"E");
});

test("an exact packet match warns about omissions without changing the scan or its score",async()=>{
  const {compareLabelIngredients}=await import("../lib/indiaCatalogue.mjs");
  const ingredients=["Sugar","Milk Solids (20%)","Cocoa Butter","Cocoa Solids","Raisins (9%)",
    "Cashew Nuts (5%)","Emulsifiers (442, 476)","Flavours (Vanilla)"];
  const photo={...chocolate, ingredients,package_quantity:"137g"};
  const copy=structuredClone(photo);
  assert.deepEqual(compareLabelIngredients("7622201761561",photo).extra,["apricot kernels"]);
  assert.deepEqual(photo,copy);
  assert.equal(compareLabelIngredients("7622201761561",{...photo,ingredients:[...ingredients,"Apricot Kernels (3%)"]}),null);
  assert.equal(compareLabelIngredients("7622202216831",photo),null);
  assert.equal(compareLabelIngredients("7622202852589",photo),null);
});
