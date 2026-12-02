import {writeFile,mkdir} from "node:fs/promises";
import sharp from "sharp";
import {parseServingSize} from "../lib/servingSize.mjs";
const agent="Veronica/0.4 (one-time OCR benchmark; https://github.com/sajan-si/veronica)";
const groups=["chocolates","biscuits","potato-chips","breakfast-cereals","soft-drinks"];
const target=10;
const endpoint="https://veronica-steel.vercel.app/api/analyzeImage";
const out="benchmark-results";
const rows=[], shortages=[], selected=new Set();
const fields={calories:"energy-kcal",total_fat_g:"fat",saturated_fat_g:"saturated-fat",carbohydrates_g:"carbohydrates",total_sugar_g:"sugars",added_sugar_g:"added-sugars",fiber_g:"fiber",protein_g:"proteins",sodium_mg:"sodium"};
await mkdir(out,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const num=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0?v:null;
function refValues(p){
  return Object.fromEntries(Object.entries(fields).map(([key,off])=>{
    const n=num(p.nutriments?.[off+"_100g"]);
    return [key,n===null?null:key==="sodium_mg"?n*1000:n];
  }));
}
function imgId(p){
  const images=p.images||{};
  return images.nutrition_en?.imgid||images.selected?.nutrition?.en?.imgid||images.selected?.nutrition?.en?.id||null;
}
function imageUrl(p){
  const id=String(imgId(p)||"");
  if(!/^\d+$/.test(id)||!/^\d{8,14}$/.test(p.code))return null;
  const code=p.code.padStart(13,"0");
  const path=code.replace(/^(\d{3})(\d{3})(\d{3})(\d+)$/,"$1/$2/$3/$4");
  return "https://openfoodfacts-images.s3.eu-west-3.amazonaws.com/data/"+path+"/"+id+".jpg";
}
async function save(){
  const scored=rows.filter(r=>r.status==="ok");
  const counts=scored.reduce((s,r)=>{for(const x of r.comparison||[])s[x.status]=(s[x.status]||0)+1;return s;},{});
  const total=(counts.match||0)+(counts.mismatch||0)+(counts.missing||0);
  const summary={requested:50,attempted:rows.filter(r=>r.api_attempted).length,successful:scored.length,grade_available:scored.filter(r=>r.grade).length,fields:counts,reference_agreement_percent:total?100*(counts.match||0)/total:null,shortages,warning:"Open Food Facts crowd-sourced database comparison, not manually verified ground truth. Per 100 g/ml semantics and product revisions may differ. Missing reference values are not evidence of hallucination. A grade is not necessarily correct just because available."};
  await writeFile(out+"/report.json",JSON.stringify({summary,rows},null,2));
  const heading=["Category","Barcode","Product","Status","Latency ms","Grade","Reference match","Mismatch","Missing","Comparison details"];
  const csv=x=>'"'+String(x??"").replaceAll('"','""')+'"';
  await writeFile(out+"/report.csv",[heading,...rows.map(r=>[r.group,r.code,r.name,r.status,r.latency_ms,r.grade,r.comparison?.filter(x=>x.status==="match").length,r.comparison?.filter(x=>x.status==="mismatch").length,r.comparison?.filter(x=>x.status==="missing").length,JSON.stringify(r.comparison||[])])].map(row=>row.map(csv).join(",")).join("\n"));
  console.log("BENCHMARK_SUMMARY "+JSON.stringify(summary));
}
async function fetchCandidates(group){
  const params=new URLSearchParams({categories_tags_en:group,lc:"en",page_size:"100",sort_by:"popularity_key",fields:"code,product_name,product_name_en,nutriments,images,selected_images,nutrition_data_per,serving_size"});
  const r=await fetch("https://world.openfoodfacts.org/api/v2/search?"+params,{headers:{"User-Agent":agent},signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Error("OFF search HTTP "+r.status);
  return (await r.json()).products||[];
}
let halted=false;
try{
  for(const group of groups){
    if(halted)break;
    let candidates;
    try{candidates=await fetchCandidates(group);}catch(e){shortages.push({group,reason:String(e)});break;}
    let attempted=0;
    for(const p of candidates){
      if(attempted>=target||halted)break;
      const url=imageUrl(p), reference=refValues(p);
      if(!url||selected.has(p.code)||Object.values(reference).filter(x=>x!==null).length<5)continue;
      selected.add(p.code);
      let photo;
      try{
        const image=await fetch(url,{signal:AbortSignal.timeout(25000)});
        if(!image.ok)continue;
        const declared=Number(image.headers.get("content-length"));
        if(declared>20_000_000)continue;
        const buf=Buffer.from(await image.arrayBuffer());
        if(buf.length>20_000_000)continue;
        photo=await sharp(buf,{limitInputPixels:30_000_000}).rotate().resize({width:2200,height:2200,fit:"inside",withoutEnlargement:true}).jpeg({quality:85}).toBuffer();
        if(photo.length>2_800_000)continue;
      }catch{continue;}
      attempted++;
      const row={group,code:p.code,name:p.product_name_en||p.product_name||p.code,source_image:url,reference,reference_basis:group==="soft-drinks"?"per_100ml":"per_100g",api_attempted:true,status:"pending"};
      const start=Date.now();
      try{
        const form=new FormData();
        form.append("image",new Blob([photo],{type:"image/jpeg"}),"nutrition.jpg");
        form.append("profile","{}");
        const response=await fetch(endpoint,{method:"POST",body:form,signal:AbortSignal.timeout(100000)});
        const json=await response.json().catch(()=>null);
        row.latency_ms=Date.now()-start;
        row.http_status=response.status;
        if(!response.ok||!json?.success||!json.data){
          row.status="api_error";
          row.error=String(json?.error||json?.message||"HTTP "+response.status).slice(0,250);
          // Do not repeatedly hit a limited/unavailable production provider.
          if([401,403,429,503].includes(response.status))halted=true;
        }else{
          const d=json.data,n=d.nutrition||{};
          row.status="ok";row.grade=d.nutrition_score?.grade??null;row.validation=d.nutrition_validation?.status;row.basis=n.label_basis;row.crosscheck=d.nutrition_crosscheck??null;
          row.extracted=Object.fromEntries(Object.keys(fields).map(k=>[k,num(n[k])]));
          let factor=null;
          if(n.label_basis===row.reference_basis)factor=1;
          else if(n.label_basis==="per_serving"){
            const size=parseServingSize(n.serving_size);
            if(size&&"per_100"+size.unit===row.reference_basis)factor=100/size.quantity;
          }
          row.comparison=Object.entries(reference).filter(([,v])=>v!==null).map(([key,expected])=>{
            let actual=row.extracted[key];
            if(key==="calories"&&actual===null&&num(n.energy_kj)!==null)actual=n.energy_kj/4.184;
            if(key==="sodium_mg"&&actual===null&&num(n.salt_g)!==null)actual=n.salt_g/0.0025;
            if(actual===null||factor===null)return {field:key,expected,actual:null,status:"missing"};
            actual*=factor;
            const tolerance=Math.max(key==="sodium_mg"?5:key==="calories"?2:0.1,expected*0.02);
            return {field:key,expected,actual,status:Math.abs(actual-expected)<=tolerance?"match":"mismatch"};
          });
        }
      }catch(e){row.status="request_error";row.error=String(e).slice(0,250);row.latency_ms=Date.now()-start;halted=true;}
      rows.push(row);
      console.log("RESULT "+JSON.stringify({group,code:row.code,name:row.name,status:row.status,grade:row.grade,latency_ms:row.latency_ms,error:row.error}));
      await save();
      if(!halted)await sleep(2500);
    }
    if(attempted<target)shortages.push({group,attempted,reason:halted?"provider limit or unavailable":"insufficient usable English label images"});
  }
}finally{await save();}
