import test from "node:test";
import assert from "node:assert/strict";
import {energyDensityStatus} from "../lib/energyDensity.mjs";
test("chocolate is high energy density in either printed energy unit",()=>{
  assert.equal(energyDensityStatus({calories:532,label_basis:"per_100g"}).label,"High");
  assert.equal(energyDensityStatus({energy_kj:532*4.184,label_basis:"per_100g"}).label,"High");
});
test("solid boundary classifications",()=>{
  for(const [calories,label] of [[0,"Low"],[100,"Low"],[100.1,"Moderate"],[250,"Moderate"],[250.1,"High"]]){
    assert.equal(energyDensityStatus({calories,label_basis:"per_100g"}).label,label);
  }
});
test("beverage boundary classifications",()=>{
  for(const [calories,label] of [[20,"Low"],[20.1,"Moderate"],[50,"Moderate"],[50.1,"High"]]){
    assert.equal(energyDensityStatus({calories,label_basis:"per_100ml"},"beverage").label,label);
  }
});
test("normalize serving to matching metric basis",()=>{
  assert.equal(energyDensityStatus({calories:106.4,label_basis:"per_serving",serving_size:"20 g"}).label,"High");
  assert.equal(energyDensityStatus({calories:100,label_basis:"per_serving",serving_size:"250 ml"},"beverage").label,"Moderate");
});
test("no classification on missing, invalid or incompatible inputs",()=>{
  for(const n of [{calories:null,label_basis:"per_100g"},{calories:-1,label_basis:"per_100g"},{calories:0,label_basis:"unknown"},{calories:100,label_basis:"per_serving",serving_size:"1 piece"},{calories:532,energy_kj:1392,label_basis:"per_100g"}])assert.equal(energyDensityStatus(n),null);
  assert.equal(energyDensityStatus({calories:40,label_basis:"per_100g"},"beverage"),null);
});
