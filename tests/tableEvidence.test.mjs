import test from "node:test";
import assert from "node:assert/strict";
import { readTableEvidence } from "../lib/tableEvidence.mjs";
import { readOcrEvidence, inspectEvidence, reconcileEvidence } from "../lib/ocrEvidence.mjs";
import { analyzeLabelColumns } from "../lib/labelColumns.mjs";

const rows = [
  ["Energy (kcal)", "386", "193", "339", "10%"],
  ["Protein (g)", "23.0", "11.5", "18.5", "21%"],
  ["Total Fat (g)", "10.7", "5.4", "14.4", "8%"],
  ["Saturated Fat (g)", "3.9", "2.0", "", "9%"],
  ["Total Sugar (g)", "20.2", "10.1", "20.1", ""],
  ["Added Sugar (g)", "15.0", "7.5", "", "15%"],
  ["Sodium (mg)", "89.6", "44.8", "95.8", "2%"],
];

function table({ unit = "g", flipped = false, body = rows, duplicate = false, weak = "", prepared = false } = {}) {
  const tsv = [];
  const word = (line, text, x, width = 40) => {
    if (text) tsv.push([5,1,1,1,line,1,x - width/2,line*30,width,20,text === weak ? 30 : 96,text].join("\t"));
  };
  const standard = flipped ? 440 : 300;
  const portion = flipped ? 300 : 440;
  word(1,"per",standard);
  word(1,"per",portion);
  word(1,"with",580);
  word(1,"%RDA",720);
  word(2,"100" + unit,standard,80);
  word(2,duplicate ? "100g" : "50" + unit,portion,80);
  word(2,"milk",580);
  if (prepared) word(3,"prepared", standard);
  body.forEach(([name,a,b,c,d],i) => {
    name.split(" ").forEach((token,j) => word(i+4, token, 50+70*j));
    word(i+4,a,standard);
    word(i+4,b,portion);
    word(i+4,c,580);
    word(i+4,d,720);
  });
  return tsv.join("\n");
}

test("a split standard heading is located by position even with serving first or gaps", () => {
  for (const flipped of [false,true]) {
    const result = readTableEvidence(table({flipped}));
    assert.equal(result.basis,"per_100g");
    assert.deepEqual(result.cells,{
      calories:"386 kcal",protein_g:"23.0 g",total_fat_g:"10.7 g",saturated_fat_g:"3.9 g",
      total_sugar_g:"20.2 g",added_sugar_g:"15.0 g",sodium_mg:"89.6 mg",
    });
    assert.equal(readTableEvidence(table({unit:"ml",flipped})).basis,"per_100ml");
  }
});

test("uncertain digits, unreadable units, duplicate rows and missing cells stay out", () => {
  const body = structuredClone(rows);
  body[2][0] = "Total Fat (9)";
  body[3][1] = "";
  body[4][1] = "20.2%";
  body.push(["Sodium (mg)","88.6","44.3"]);
  body.push(["Carbohydrate (g)","531","26.6"]);
  const {cells} = readTableEvidence(table({body}));
  assert.deepEqual(cells,{calories:"386 kcal",protein_g:"23.0 g",added_sugar_g:"15.0 g"});
  assert.equal(readTableEvidence(table({weak:"386"})).cells.calories,undefined);
  assert.equal(readTableEvidence(table({weak:"(g)"})),null);
  assert.equal(readTableEvidence(table({weak:"100g"})),null);
  assert.equal(readTableEvidence(table({duplicate:true})),null);
  assert.equal(readTableEvidence(table({prepared:true})),null);
  assert.equal(readTableEvidence(table({body:rows.slice(0,2)})),null);
  assert.equal(readTableEvidence("no geometry"),null);
});

test("flat OCR never mixes a measured portion or prepared recipe into a paragraph", () => {
  for (const text of ["Per 50 g per 100g Protein 23 g","per 100g per 50 g Energy 193 kcal",
    "Per 100 g with milk Protein 18.5 g","As prepared per 100g Energy 339 kcal"]) {
    assert.deepEqual(readOcrEvidence(text).cells,{});
  }
});

test("only a fresh independent match can correct the standard column", () => {
  const evidence = readTableEvidence(table());
  const bad = { heading:"per 100g",calories:"339 kcal",protein_g:"23 g",total_sugar_g:"20.2 g" };
  const serving = {heading:"per 50g",calories:"193 kcal",protein_g:"11.5 g",total_sugar_g:"10.1 g"};
  const panel = {serving_size:"50g",columns:[bad,serving,{heading:"50 g with milk"},{heading:"%RDA"}]};
  assert.deepEqual(inspectEvidence(panel,readOcrEvidence("per 100g Energy 386 kcal")).conflicts,[]);
  assert.deepEqual(inspectEvidence(panel,evidence).conflicts,["calories"]);
  const fixed = reconcileEvidence(panel,{columns:[{...bad,calories:"386 kcal"}]},evidence);
  assert.deepEqual(fixed.resolved,["calories"]);
  assert.equal(fixed.panel.columns[0].total_fat_g,undefined);
  assert.equal(analyzeLabelColumns({product_category:"Cereal"},fixed.panel).nutrition.calories,386);
  assert.equal(bad.calories,"339 kcal");
  const unresolved = reconcileEvidence(panel,null,evidence);
  assert.equal(unresolved.panel.columns[0].calories,null);
  assert.equal(unresolved.panel.columns[1].calories,null);
  assert.equal(unresolved.confidence.calories,"disputed");
});

test("alternate units cannot restore a disputed measurement", () => {
  const panel = {columns:[{heading:"per 100g",calories:"339 kcal",energy_kj:"1418 kJ",sodium_mg:"44 mg",salt_g:"0.11 g"}]};
  const result = reconcileEvidence(panel,null,readTableEvidence(table()));
  for (const key of ["calories","energy_kj","salt_g","sodium_mg"]) {
    assert.equal(result.confidence[key],"disputed");
    assert.equal(result.panel.columns[0][key],null);
  }
});
