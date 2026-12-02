import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateNutritionScore as score} from '../lib/nutritionScoring.mjs';
import {explainGrade, predictContributor} from '../lib/gradeExplanation.mjs';

const snack = {eligibility:'eligible',category:'general',basis:'per_100g',
  nutrients:{energyKj:1500,sugarsG:12,saturatedFatG:2,saltG:0.5,fibreG:4,proteinG:5,eligiblePlantPercent:0}};
test('preserves exact grade, range, and incomplete or invalid states', () => {
  const run = (input) => explainGrade(score(input));
  assert.match(run(snack), /add 10 penalty points, then subtract 1 for fibre and 2 for protein/);
  assert.match(run({...snack,nutrients:{...snack.nutrients,fibreG:null}}), /Missing from the calculation: fibre/);
  assert.match(run(snack), /Energy contributed the most penalty points \(4\).*score is 7, which gives grade C/);
  assert.match(run({...snack,nutrients:{...snack.nutrients,fibreG:null}}), /from 3 to 8 gives grade C/);
  assert.match(run({...snack,nutrients:{}}), /span more than one grade/);
  assert.match(run({...snack,eligibility:'ineligible'}), /outside/);
  assert.match(run({...snack,category:'unknown'}), /More product information/);
  assert.match(run({...snack,basis:'invalid'}), /Check the label/);
  assert.match(run({...snack,category:'water',basis:'per_100ml',nutrients:{}}), /grade A/);
  assert.match(explainGrade(null), /Scan the label/);
});
test('handles ties and zero points', () => {
  const base=score(snack);
  base.breakdown.negative.energy=3;
  assert.match(explainGrade(base),/Energy and Total sugars each contributed 3/);
  for(const k of Object.keys(base.breakdown.negative)) base.breakdown.negative[k]=0;
  assert.match(explainGrade(base),/No penalty points/);
});
test('checks the trained selector across integer point combinations', () => {
  let unique=0, correct=0;
  for(let a=0;a<=10;a++) for(let b=0;b<=15;b++) for(let c=0;c<=10;c++)
  for(let d=0;d<=20;d++) for(const e of [0,4]){
    const p=[a,b,c,d,e], m=Math.max(...p);
    if(p.filter(v=>v===m).length!==1) continue;
    unique++;
    if(p[predictContributor(p)]===m) correct++;
    else assert.equal(explainGrade({status:'scored',grade:'D',rawScore:15,breakdown:{negative:
      Object.fromEntries(['energy','sugars','saturatedFat','salt','sweeteners'].map((k,i)=>[k,p[i]]))}}),'The score is 15, which gives grade D.');
  }
  console.log({unique,correct}); assert.ok(correct/unique>.99);
});

import {explainBand, productDetails} from '../lib/gradeExplanation.mjs';
import {gradeBands} from '../lib/nutritionScoring.mjs';
test('explains the cutoffs used by the scorer in each category', () => {
  assert.match(explainBand(score(snack)), /Grade C covers scores of 3 to 10. Grade B requires 2 or below/);
  assert.match(explainBand({category:'beverage', grade:'E', normalized:{basis:'per_100ml'}}), /100 ml.*10 or above.*D requires 9.*plain water/);
  assert.equal(gradeBands('fats_nuts_seeds')[0].max,-6);
  assert.equal(explainBand(score({...snack,category:'water',basis:'per_100ml',nutrients:{}})),'');
});
test('describes the printed portion, distinct sugar rows, zero values and separate trace statement', () => {
  const details = productDetails({ingredients:['Wheat flour','Milk'], traces:'Peanuts', nutrition:{
    label_basis:'per_serving', serving_size:'32 g',total_sugar_g:17,added_sugar_g:16,trans_fat_g:0,sodium_mg:null}});
  assert.deepEqual(details.amounts,[['Trans fat','0 g'],['Total sugars','17 g'],['Added sugars','16 g']]);
  assert.equal(details.basis,'Per serving (32 g)');
  assert.ok(details.facts.some(([k,v])=>k==='Possible traces' && v==='Peanuts'));
  assert.match(Object.fromEntries(details.facts)['Allergen statement'],/Unavailable/);
  assert.match(explainGrade(score({...snack,nutrients:{...snack.nutrients,fibreG:null}})),/Known penalty points include energy \(4\)/);
});
