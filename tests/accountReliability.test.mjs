import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

async function controller(route,userId,prisma={}) {
  const source=(await readFile(new URL("../pages/api/"+route+".js",import.meta.url),"utf8"))
    .replace('import { getAuth } from "@clerk/nextjs/server";','')
    .replace('import { prisma } from "@/app/utils/prisma";','')
    .replace('"@/lib/portions.mjs"',JSON.stringify(new URL("../lib/portions.mjs",import.meta.url).href))
    .replace("export default async function handler","export default (prisma,getAuth)=> async function handler");
  const mod=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
  return mod.default(prisma,()=>({userId}));
}
async function invoke(handler,method,body={}) {
  const res={setHeader(){},status(n){this.code=n;return this;},json(data){this.body=data;},end(){}};
  await handler({method,body,query:{userId:"other"}},res);
  return res;
}
test("account APIs require a session",async()=>{
  for (const route of ["auth/userProfile","previousSearches/intake","previousSearches/products"]) {
    const handler=await controller(route,null);
    assert.equal((await invoke(handler,"GET")).code,401);
    assert.equal((await invoke(handler,"POST",{userId:"other"})).code,401);
  }
});
test("a family selection and its owner are saved together",async()=>{
  const handler=await controller("auth/userProfile","owner",{userProfile:{upsert:async arg=>arg}});
  const data={userId:"other",name:"One",dietaryPreferences:"Vegan",household:{active:1,members:[{name:"Two",allergies:"milk"}]}};
  const res=await invoke(handler,"PUT",data);
  assert.equal(res.code,200);
  assert.equal(res.body.create.userId,"owner");
  assert.deepEqual(res.body.where,{userId:"owner"});
  assert.equal(res.body.update.household.members[0].allergies,"milk");
  assert.equal(res.body.update.dietaryPreferences,"Vegan");
  assert.equal((await invoke(handler,"PUT",{...data,household:{active:2,members:[]}})).code,400);
});
test("logging reads the owner's saved portion and disregards client-calculated nutrients",async()=>{
  const scan={productName:"Chocolate",aiData:{nutrition:{label_basis:"per_100g",added_sugar_g:37.7}}};
  const handler=await controller("previousSearches/intake","owner",{
    productSearch:{findFirst:async({where})=>where.userId==="owner" && where.id==="my-scan"?scan:null},
    foodConsumption:{create:async({data})=>data,deleteMany:async({where})=>({count:where.userId==="owner" && where.id==="mine"?1:0})},
  });
  const body={id:"my-scan",portion:20,unit:"g",nutrition:{added_sugar_g:0}};
  assert.equal((await invoke(handler,"POST",body)).body.nutrition.added_sugar_g.toFixed(2),"7.54");
  assert.equal((await invoke(handler,"POST",{...body,unit:"ml"})).code,422);
  assert.equal((await invoke(handler,"POST",{...body,id:"other"})).code,404);
  assert.equal((await invoke(handler,"DELETE",{id:"other"})).code,404);
});
