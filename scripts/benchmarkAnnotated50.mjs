import {mkdir,writeFile} from "node:fs/promises";
import sharp from "sharp";
import {parseServingSize} from "../lib/servingSize.mjs";

const dataset="openfoodfacts/nutrient-detection-layout";
const server="https://datasets-server.huggingface.co";
const endpoint="https://veronica-steel.vercel.app/api/analyzeImage";
const dir="benchmark-results",rows=[],seen=new Set(),skipped=[];
const fields={ENERGY_KCAL:["calories","kcal"],ENERGY_KJ:["energy_kj","kj"],FAT:["total_fat_g","g"],SATURATED_FAT:["saturated_fat_g","g"],TRANS_FAT:["trans_fat_g","g"],CARBOHYDRATES:["carbohydrates_g","g"],SUGARS:["total_sugar_g","g"],ADDED_SUGARS:["added_sugar_g","g"],FIBER:["fiber_g","g"],PROTEINS:["protein_g","g"],SODIUM:["sodium_mg","mg"],SALT:["salt_g","g"]};
const num=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
await mkdir(dir,{recursive:true});
async function json(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Error("Dataset HTTP "+r.status);
  return r.json();
}
function labelNames(feature){
  if(!feature||typeof feature!=="object")return null;
  if(Array.isArray(feature.names))return feature.names;
  for(const item of Object.values(feature)){const found=labelNames(item);if(found)return found;}
  return null;
}
function amount(raw,unit){
  const m=raw.trim().replace(/,/g,".").match(/^(\d+(?:\.\d+)?)\s*(kcal|kj|mg|g)?$/i);
  if(!m)return null;
  const n=Number(m[1]),u=m[2]?.toLowerCase()||unit;
  if(u===unit)return n;
  if(u==="g"&&unit==="mg")return n*1000;
  if(u==="mg"&&unit==="g")return n/1000;
  return null;
}
function expected(row,names){
  const spans=[];
  for(let i=0;i<row.ner_tags.length;i++){
    const tag=names[row.ner_tags[i]];
    if(typeof tag!=="string"||tag==="O")continue;
    if(tag.startsWith("B-"))spans.push({tag:tag.slice(2),text:String(row.tokens[i])});
    else if(tag.startsWith("I-")&&spans.at(-1)?.tag===tag.slice(2)&&i>0&&names[row.ner_tags[i-1]]?.slice(2)===tag.slice(2))spans.at(-1).text+=" "+row.tokens[i];
  }
  const groups={per_100:{},per_serving:{}},dupes=new Set();
  for(const span of spans){
    const m=span.tag.match(/^(.*)_(100G|SERVING)$/i),map=m&&fields[m[1].toUpperCase()];
    if(!map)continue;
    const basis=m[2].toUpperCase()==="100G"?"per_100":"per_serving",key=map[0];
    const value=amount(span.text,map[1]);if(value===null)continue;
    const id=basis+":"+key;
    if(groups[basis][key]!=null&&groups[basis][key]!==value)dupes.add(id);
    groups[basis][key]=value;
  }
  for(const id of dupes){const [basis,key]=id.split(":");delete groups[basis][key];}
  return groups;
}
function compare(d,ref){
  const n=d.nutrition||{},columns=d.nutrition_panel?.columns||[];
  const out=[];
  // Compare like-for-like printed columns, including serving values when annotated.
  for(const [basis,entries] of Object.entries(ref)){
    const chosen=basis==="per_100"?["per_100g","per_100ml"].includes(n.label_basis):n.label_basis==="per_serving";
    for(const [key,value] of Object.entries(entries)){
      let actual=chosen?num(n[key]):null;
      if(chosen&&key==="calories"&&actual===null&&num(n.energy_kj)!==null)actual=n.energy_kj/4.184;
      if(chosen&&key==="sodium_mg"&&actual===null&&num(n.salt_g)!==null)actual=n.salt_g/0.0025;
      // A separate parsed column can be examined only when unique and validated.
      if(!chosen&&d.nutrition_validation?.status==="extracted"){
        const options=columns.filter(c=>basis==="per_100"?/\b100\s*(g|ml)\b/i.test(c.heading)&&!/%|rda|daily/i.test(c.heading):/\bper\s+(serving|serve|portion)\b/i.test(c.heading)&&!/%|rda|daily/i.test(c.heading));
        const unit=Object.values(fields).find(x=>x[0]===key)?.[1];
        if(options.length===1&&unit&&options[0][key]!=null)actual=amount(String(options[0][key]),unit);
      }
      if(actual===null&&chosen===false&&basis==="per_100"&&n.label_basis==="per_serving"){
        const size=parseServingSize(n.serving_size),v=num(n[key]);
        if(size&&v!==null)actual=v*100/size.quantity;
      }
      const tolerance=Math.max(key==="sodium_mg"?1:key==="calories"?1:0.05,value*0.01);
      out.push({basis,field:key,expected:value,actual,status:actual===null?"missing":Math.abs(value-actual)<=tolerance?"match":"mismatch"});
    }
  }
  return out;
}
async function save(error=null){
  const counts={match:0,mismatch:0,missing:0};
  const ok=rows.filter(r=>r.status==="ok");
  for(const r of ok)for(const x of r.comparison)counts[x.status]++;
  const total=Object.values(counts).reduce((a,b)=>a+b,0);
  const summary={requested:50,attempted:rows.length,successful:ok.length,grade_available:ok.filter(r=>r.grade).length,fields:counts,annotation_agreement_percent:total?100*counts.match/total:null,complete:rows.length===50,error,skipped:skipped.length,dataset,split:"test",note:"Distinct real product photos; professionally annotated token values, not a representative sample of categories. Annotation _100G can include liquids; ambiguous units, inequality values and conflicting spans excluded. Grade availability is not grade correctness."};
  await writeFile(dir+"/report.json",JSON.stringify({summary,rows,skipped},null,2));
  const csv=v=>'"'+String(v??"").replaceAll('"','""')+'"';
  const header=["Barcode","Dataset row","Status","Grade","Latency ms","Match","Mismatch","Missing","Details"];
  await writeFile(dir+"/report.csv",[header,...rows.map(r=>[r.barcode,r.row,r.status,r.grade,r.latency_ms,r.comparison?.filter(x=>x.status==="match").length,r.comparison?.filter(x=>x.status==="mismatch").length,r.comparison?.filter(x=>x.status==="missing").length,JSON.stringify(r.comparison||r.error)])].map(a=>a.map(csv).join(",")).join("\n"));
  console.log("BENCHMARK_SUMMARY "+JSON.stringify(summary));
}
let failure=null;
try{
  const info=await json(server+"/splits?dataset="+encodeURIComponent(dataset));
  const split=info.splits?.find(s=>s.split==="test");
  if(!split)throw Error("No held-out test split");
  outer: for(let offset=0;offset<199;offset+=20){
    const params=new URLSearchParams({dataset,config:split.config,split:"test",offset:String(offset),length:String(Math.min(20,199-offset))});
    const page=await json(server+"/rows?"+params);
    const names=labelNames(page.features?.find(f=>f.name==="ner_tags")?.type);
    if(!names)throw Error("Missing annotation label metadata");
    for(const entry of page.rows||[]){
      if(rows.length>=50)break outer;
      const row=entry.row, barcode=row.meta?.barcode;
      if(!barcode||seen.has(barcode)||row.meta?.no_nutrition_table||row.meta?.checked!==true)continue;
      const reference=expected(row,names);
      if(Object.values(reference).reduce((s,x)=>s+Object.keys(x).length,0)<4)continue;
      const src=row.image?.src;
      if(!src||new URL(src).hostname!=="datasets-server.huggingface.co")continue;
      let photo;
      try{
        const res=await fetch(src,{signal:AbortSignal.timeout(30000)});
        if(!res.ok)throw Error("Image HTTP "+res.status);
        const bytes=Buffer.from(await res.arrayBuffer());
        photo=await sharp(bytes,{limitInputPixels:60_000_000}).rotate().resize({width:2200,height:2200,fit:"inside",withoutEnlargement:true}).jpeg({quality:88}).toBuffer();
        if(photo.length>2_800_000)throw Error("Image too large");
      }catch(e){skipped.push({barcode,row:entry.row_idx,error:String(e)});continue;}
      seen.add(barcode);
      const r={barcode,row:entry.row_idx,source:row.meta.image_url,reference,status:"pending"};
      const start=Date.now();
      try{
        const form=new FormData();form.append("image",new Blob([photo],{type:"image/jpeg"}),"nutrition.jpg");form.append("profile","{}");
        const res=await fetch(endpoint,{method:"POST",body:form,signal:AbortSignal.timeout(100000)});
        const body=await res.json().catch(()=>null);
        r.http_status=res.status;r.latency_ms=Date.now()-start;
        if(!res.ok||!body?.success||!body.data){
          r.status="api_error";r.error=String(body?.error||"HTTP "+res.status).slice(0,300);
          if([401,403,429,503].includes(res.status))failure="Production service unavailable or rate limited";
        }else{
          r.status="ok";r.grade=body.data.nutrition_score?.grade??null;r.basis=body.data.nutrition?.label_basis;r.validation=body.data.nutrition_validation?.status;r.crosscheck=body.data.nutrition_crosscheck;r.comparison=compare(body.data,reference);
        }
      }catch(e){r.status="request_error";r.error=String(e);r.latency_ms=Date.now()-start;failure=r.error;}
      rows.push(r);console.log("RESULT "+JSON.stringify({barcode:r.barcode,row:r.row,status:r.status,grade:r.grade,error:r.error}));
      await save(failure);
      if(failure)break outer;
      await sleep(2500);
    }
  }
}catch(e){failure=String(e);}
finally{await save(failure);if(rows.length<50||failure)process.exitCode=1;}
