import {readReport} from "./offline-store.mjs";
const report=document.querySelector("#report"), code=document.querySelector("#code");
const video=document.querySelector("video"), button=document.querySelector("#camera");
let running=false;
function stop(){
  running=false;
  video.srcObject?.getTracks().forEach(t=>t.stop());
  video.srcObject=null;
  video.hidden=true;
  button.textContent="Scan a barcode";
}
async function show(){
  stop();
  const row=await readReport(code.value.trim());
  if (!row) {report.textContent="No current report saved for that barcode. Connect and scan online.";return;}
  const data=row.data, score=data.nutrition_score, n=data.nutrition;
  const basis={per_100g:"100 g",per_100ml:"100 ml",per_serving:n.serving_size}[n.label_basis];
  const lines=[data.product_name,score.grade?"Grade "+score.grade:"Grade unavailable","Saved "+new Date(row.savedAt).toLocaleDateString(),"Per "+basis];
  for (const [key,label,unit] of [["calories","Energy","kcal"],["energy_kj","Energy","kJ"],["total_sugar_g","Total sugar","g"],["added_sugar_g","Added sugar","g"],["saturated_fat_g","Saturated fat","g"],["sodium_mg","Sodium","mg"],["protein_g","Protein","g"]]){
    if(Number.isFinite(n[key])) lines.push(label+" · "+n[key]+" "+unit);
  }
  lines.push("Allergens · "+(data.allergens || "Unknown"), "Possible traces · "+(data.traces || "Unknown"),"Check the current label for changes.",score.algorithmVersion);
  report.textContent=lines.join("\n");
}
document.querySelector("form").onsubmit=event=>{event.preventDefault();void show();};
button.hidden=!(window.BarcodeDetector && navigator.mediaDevices);
button.onclick=async()=>{
  if (running) {stop();return;}
  try{
    const detector=new window.BarcodeDetector({formats:["ean_13","ean_8","upc_a","upc_e"]});
    video.srcObject=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});
    video.hidden=false;
    await video.play();
    running=true;
    button.textContent="Stop camera";
    while(running){
      const [item]=await detector.detect(video);
      if (running && item && /^\d{8,14}$/.test(item.rawValue)){code.value=item.rawValue;await show();return;}
      await new Promise(resolve=>setTimeout(resolve,160));
    }
  }catch{stop();report.textContent="Camera unavailable. Type the barcode above.";}
};
window.addEventListener("pagehide",stop);
