// Evaluate identical labelled images across OCR engines using literal transcriptions.
// Input JSON: [{id,expected:{field:"50.9 g",...},expectedBasis:"per_100g",
//              engines:{qwen:{basis:"per_100g",text:"..."},tesseract:{text:"..."},paddle:{text:"..."}}}]
// Each expected field can be null to test hallucinated values on absent fields.
// Run: node scripts/benchmarkOcr.mjs /path/to/results.json
import {readFile} from "node:fs/promises";
import {parseRawColumn} from "../lib/rawLabel.mjs";
import {readOcrEvidence} from "../lib/ocrEvidence.mjs";
import {labelFields} from "../lib/labelFields.mjs";
const headings={per_100g:"per 100 g",per_100ml:"per 100 ml",per_serving:"per serving",per_container:"per container"};
function norm(raw,key){
  const m=String(raw??"").trim().match(/^(\d+(?:\.\d+)?)\s*(kcal|kj|mg|g)$/i);
  if(!m)return null;
  const unit=m[2].toLowerCase(), expected=labelFields[key]?.[1].toLowerCase();
  const n=Number(m[1]);
  if(unit===expected)return n;
  if(unit==="g"&&expected==="mg")return n*1000;
  if(unit==="mg"&&expected==="g")return n/1000;
  return null;
}
if(!process.argv[2])throw Error("Usage: node scripts/benchmarkOcr.mjs results.json");
const samples=JSON.parse(await readFile(process.argv[2],"utf8"));
if(!Array.isArray(samples)||!samples.length)throw Error("At least one sample is required");
const summary={};
for(const sample of samples){
  if(!sample.id||!sample.expectedBasis||!sample.expected||!sample.engines)throw Error("Invalid sample");
  for(const [engine,result] of Object.entries(sample.engines)){
    const s=summary[engine]??={samples:0,basisCorrect:0,known:0,correct:0,wrong:0,missing:0,absent:0,invented:0,disagreements:[]};
    s.samples++;
    const e=result.basis&&headings[result.basis] ? {basis:result.basis,cells:parseRawColumn({heading:headings[result.basis],text:result.text})}:readOcrEvidence(result.text);
    const basisCorrect=e.basis===sample.expectedBasis;
    if(basisCorrect)s.basisCorrect++;
    for(const [field,expected] of Object.entries(sample.expected)){
      if(!labelFields[field])throw Error("Unknown field "+field);
      const actual=norm(e.cells[field],field);
      if(expected==null){s.absent++;if(actual!=null){s.invented++;s.disagreements.push({id:sample.id,field,expected:null,actual:e.cells[field]});}continue;}
      const target=norm(expected,field);
      if(target==null)throw Error("Invalid expected value "+field);
      s.known++;
      if(actual==null)s.missing++;
      else if(basisCorrect&&Math.abs(target-actual)<1e-8)s.correct++;
      else s.wrong++;
      if(actual==null||!basisCorrect||Math.abs(target-actual)>=1e-8)s.disagreements.push({id:sample.id,field,expected,actual:e.cells[field]??null,basis:e.basis});
    }
  }
}
for(const s of Object.values(summary)){
  s.exactExtractionPercent=s.known?100*s.correct/s.known:null;
  s.basisAccuracyPercent=s.samples?100*s.basisCorrect/s.samples:null;
  s.falseFillPercent=s.absent?100*s.invented/s.absent:null;
}
console.log(JSON.stringify(summary,null,2));
