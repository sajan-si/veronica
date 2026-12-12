// Evaluate identical labelled images across OCR engines using literal transcriptions.
// Input JSON: [{id,expected:{field:"50.9 g",...},expectedBasis:"per_100g",
//              engines:{qwen:{basis:"per_100g",text:"..."},tesseract:{text:"..."},paddle:{text:"..."}}}]
// Optional expectedGrade on each sample and measured grade, durationMs and error
// on each result. Grades must come from the application, never a model guess.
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
const summary=Object.create(null);
const engines=new Set(samples.flatMap(sample=>Object.keys(sample?.engines || {})));
if(!engines.size) throw Error("At least one named engine is required");
for(const sample of samples){
  if(!sample.id||!sample.expectedBasis||!sample.expected||!sample.engines)throw Error("Invalid sample");
  if(!Object.hasOwn(headings,sample.expectedBasis))throw Error("Invalid reference basis");
  for(const engine of engines){
    const result=Object.hasOwn(sample.engines,engine) ? sample.engines[engine] : null;
    const s=summary[engine]??={samples:0,failed:0,timed:0,durations:[],gradesExpected:0,gradesCorrect:0,gradesWrong:0,gradesMissing:0,basisCorrect:0,known:0,correct:0,wrong:0,missing:0,absent:0,invented:0,disagreements:[]};
    s.samples++;
    if(Number.isFinite(result?.durationMs)&&result.durationMs>=0)s.durations.push(result.durationMs);
    const failed=!!result?.error || typeof result?.text!=="string" || !result.text.trim();
    if(failed)s.failed++;
    if(sample.expectedGrade!=null){
      if(!/^[A-E]$/.test(sample.expectedGrade))throw Error("Invalid reference grade");
      s.gradesExpected++;
      if(failed||!result.grade)s.gradesMissing++;
      else if(result.grade===sample.expectedGrade)s.gradesCorrect++;
      else s.gradesWrong++;
    }
    const e=failed ? {basis:null,cells:{}} : Object.hasOwn(headings,result.basis) ? {basis:result.basis,cells:parseRawColumn({heading:headings[result.basis],text:result.text})}:readOcrEvidence(result.text);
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
  s.durations.sort((a,b)=>a-b);
  s.timed=s.durations.length;
  s.p95Ms=s.durations[Math.ceil(s.timed*0.95)-1]??null;
  delete s.durations;
  s.gradeAccuracyPercent=s.gradesExpected?100*s.gradesCorrect/s.gradesExpected:null;
  s.exactExtractionPercent=s.known?100*s.correct/s.known:null;
  s.basisAccuracyPercent=s.samples?100*s.basisCorrect/s.samples:null;
  s.falseFillPercent=s.absent?100*s.invented/s.absent:null;
}
console.log(JSON.stringify(summary,null,2));
