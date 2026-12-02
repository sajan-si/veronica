import { parseServingSize } from "./servingSize.mjs";

// Veronica display-only energy-density bands, not Nutri-Score thresholds or
// regulated nutrient-content claims. Liquid and solid comparisons differ.
export const ENERGY_DENSITY_BANDS = Object.freeze({
  per_100g: Object.freeze({lowMax:100, moderateMax:250}),
  per_100ml: Object.freeze({lowMax:20, moderateMax:50}),
});
function number(value){
  if(value==null||typeof value==="boolean"||(typeof value==="string"&&!value.trim()))return null;
  const n=Number(value);
  return Number.isFinite(n)&&n>=0?n:null;
}
export function energyDensityStatus(nutrition={},category){
  const kcal=number(nutrition.calories),kj=number(nutrition.energy_kj);
  if(kcal===null&&kj===null)return null;
  if(kcal!==null&&kj!==null&&Math.abs(kcal*4.184-kj)>Math.max(5,kj*.02))return null;
  let basis=nutrition.label_basis,factor=1;
  if(basis==="per_serving"){
    const serving=parseServingSize(nutrition.serving_size);
    if(!serving)return null;
    basis="per_100"+serving.unit;
    factor=100/serving.quantity;
  }
  const bands=ENERGY_DENSITY_BANDS[basis];
  if(!bands)return null;
  // A known beverage reported by mass cannot be converted to volume without density.
  if((category==="beverage"||category==="water")&&basis!=="per_100ml")return null;
  const density=(kcal??kj/4.184)*factor;
  if(!Number.isFinite(density))return null;
  const [label,tone]=density<=bands.lowMax+1e-8?["Low","emerald"]:density<=bands.moderateMax+1e-8?["Moderate","amber"]:["High","rose"];
  const unit=basis==="per_100ml"?"100 ml":"100 g";
  return {label,tone,basis,kcalPer100:density,description:label+" energy density per "+unit+" (Veronica display guide; not a health grade)"};
}
