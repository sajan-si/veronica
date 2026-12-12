// Only public catalogue facts belong here, never profiles, photos, private
// history or personalized explanations. Both shells share the same expiry.
export const edition = "v5.1";
const dbName = "veronica-public-" + edition;
const ttl = 7 * 86400000;
export function savedReport(barcode,data,now=Date.now()) {
  if (!/^\d{8,14}$/.test(barcode) || barcode !== data?.barcode ||
      !["india_label","open_food_facts"].includes(data.nutrition_source) ||
      data.nutrition_validation?.status !== "verified" || !data.nutrition_score?.algorithmVersion) return null;
  const fields = ["barcode","product_name","product_category","product_quantity","pack_size_verified",
    "nutrition","nutrition_score","nutrition_source","nutrition_validation","ingredients","ingredients_source",
    "allergens","traces","verification_required","reviewed"];
  return {barcode,savedAt:now,edition,data:Object.fromEntries(fields.map(key=>[key,data[key]]))};
}
export function validReport(row,now=Date.now()) {
  return Boolean(row && row.edition===edition && row.data?.nutrition_score?.algorithmVersion &&
    row.barcode===row.data?.barcode && now>=row.savedAt && now-row.savedAt<ttl);
}
function run(mode,action) {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(dbName,1);
    request.onupgradeneeded=()=>request.result.createObjectStore("reports",{keyPath:"barcode"});
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction("reports",mode);
      const result=action(tx.objectStore("reports"));
      tx.oncomplete=()=>{db.close();resolve(result.result);};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
}
export async function readReport(code) {
  try {
    const row=await run("readonly",store=>store.get(code));
    if (validReport(row)) return row;
    if (row) await run("readwrite",store=>store.delete(code));
  } catch {}
  return null;
}
export async function saveReport(code,data) {
  const row=savedReport(code,data);
  if (!row) return false;
  try {await run("readwrite",store=>store.put(row));return true;}
  catch {return false;}
}
export function clearReports() {
  return run("readwrite",store=>store.clear());
}
