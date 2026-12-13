"use client";

import { useEffect, useState } from "react";
import { useUserProfile } from "@/context/UserProfileContext";
import { amountsAt, compareProducts, comparisonFields, comparisonSnapshot, portionOptions } from "@/lib/portions.mjs";
import { labelFields } from "@/lib/labelFields.mjs";

const names = {
  calories:"ऊर्जा", total_sugar_g:"कुल शक्कर", added_sugar_g:"मिलाई गई शक्कर",
  saturated_fat_g:"संतृप्त वसा", sodium_mg:"सोडियम", protein_g:"प्रोटीन",
  fiber_g:"फाइबर", total_fat_g:"कुल वसा", carbohydrates_g:"कार्बोहाइड्रेट",
};
const factors = {
  sugars:["total sugars","कुल शक्कर"], saturatedFat:["saturated fat","संतृप्त वसा"],
  salt:["salt","नमक"], energy:["energy","ऊर्जा"], sweeteners:["sweeteners","स्वीटनर"],
  protein:["protein","प्रोटीन"], fibre:["fibre","फाइबर"], eligiblePlants:["plant content","फल, सब्ज़ियाँ और दालें"],
};
function explain(score,hi) {
  if (!score?.grade) return hi ? "अभी ग्रेड तय करने के लिए पर्याप्त जानकारी नहीं है।" : "There is no reliable grade yet.";
  if (score.breakdown?.waterException) return hi ? "सादे पानी के लिए ग्रेड A है।" : "Plain water receives A under the water rule.";
  const reasons = section => Object.entries(section || {}).filter(([key,n])=>factors[key] && n>0)
    .sort((a,b)=>b[1]-a[1]).slice(0,2).map(([key,n])=>factors[key][Number(hi)]+" ("+n+")").join(", ");
  const plus = reasons(score.breakdown?.negative), minus = reasons(score.breakdown?.positive);
  return [
    hi ? "ग्रेड "+score.grade+"। कम अंक बेहतर हैं।" : "Grade "+score.grade+". Lower points are better.",
    plus && (hi ? "अंक बढ़े - " : "Most points added by ") + plus + ".",
    minus && (hi ? "अंक घटे - " : "Points deducted for ") + minus + ".",
    score.status==="grade_only" && (hi ? "कुछ जानकारी अधूरी है, लेकिन ग्रेड नहीं बदलता।" : "Missing values cannot change this grade."),
  ].filter(Boolean).join(" ");
}
function number(value,key) {
  return value==null ? "—" : value.toLocaleString("en-IN",{maximumFractionDigits:2})+" "+labelFields[key][1];
}

export default function ShoppingTools({product,name}) {
  const {userId} = useUserProfile();
  const [hi,setHi] = useState(false);
  const [pinned,setPinned] = useState(null);
  const [view,setView] = useState("serving");
  const [pinnedHere,setPinnedHere] = useState(false);
  const storageKey = "veronica.compare."+(userId || "guest");
  useEffect(()=>{
    try {
      setHi(localStorage.getItem("veronica-language")==="hi");
      const value=JSON.parse(sessionStorage.getItem(storageKey));
      if (value?.amounts && typeof value.name === "string") setPinned(value);
    } catch {}
  },[storageKey]);
  const base = portionOptions(product);
  const current = comparisonSnapshot(product,name);
  const rows = compareProducts(pinned,current);
  const options = base ? [
    ["serving",base.serving,hi?"एक सर्विंग":"Serving"],
    ["pack",base.pack,hi?"पूरा पैक":"Full pack"],
    ["standard",100,hi?"मानक":"Standard"],
  ].filter(([,qty])=>qty) : [];
  const chosen = options.find(([id])=>id===view) || options[0];
  const values = chosen && amountsAt(product,chosen[1],base.unit);
  const prepared = product.nutrition_validation?.excludes_preparation;
  const count = product.nutrition_crosscheck?.confirmed_fields?.length || 0;
  const label = key => hi ? names[key] : labelFields[key][0];
  function pin(snapshot) {
    setPinned(snapshot);
    setPinnedHere(Boolean(snapshot));
    try {
      if (snapshot) sessionStorage.setItem(storageKey,JSON.stringify(snapshot));
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }
  function switchLanguage() {
    setHi(!hi);
    try { localStorage.setItem("veronica-language",hi?"en":"hi"); } catch {}
  }
  return <section className="mt-3 space-y-3 text-sm" lang={hi?"hi":"en"}>
    <div className="rounded-2xl bg-white/75 p-4">
      <button className="float-right ml-2 font-bold text-emerald-800 underline" onClick={switchLanguage}>{hi?"English":"हिन्दी"}</button>
      <p className="leading-6">{explain(product.nutrition_score,hi)}</p>
      {values && <>
        {prepared && <p className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs leading-5 text-emerald-900">
          {hi ? "यहाँ पैकेट के मूल उत्पाद की मात्रा दिखाई गई है। तैयार मिश्रण शामिल नहीं है।"
            : "These amounts cover the product as sold. We excluded the prepared mixture."}
        </p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {options.map(([id,qty,title])=><button key={id} onClick={()=>setView(id)} aria-pressed={id===chosen[0]}
            className={"rounded-xl px-2 py-2 text-xs "+(id===chosen[0]?"bg-emerald-800 text-white":"bg-slate-100 text-slate-800")}>{title} · {qty} {base.unit}</button>)}
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-x-5 gap-y-1.5 sm:grid-cols-2">
          {comparisonFields.filter(key=>values[key]!=null).map(key=><div key={key} className="flex justify-between gap-2 border-b border-slate-200 pb-1 text-xs">
            <dt>{label(key)}</dt><dd className="shrink-0 font-bold">{number(values[key],key)}</dd>
          </div>)}
        </dl>
        <p className="mt-2 text-xs leading-5 text-slate-600">
          {hi ? "मात्रा बदलने से ग्रेड नहीं बदलता।" : "Changing portions keeps the same grade."}
          {count > 0 && (hi ? ` दो रीडिंग में ${count} मान एक जैसे मिले।`
            : ` Two readings agreed on ${count} ${count === 1 ? "value" : "values"} per 100 ${base.unit}.`)}
        </p>
      </>}
    </div>
    {current && !pinned && <button className="liquid-glass-button w-full px-3 py-3 text-xs font-bold" onClick={()=>pin(current)}>
      {hi?"दूसरे पैक से तुलना करें":"Compare with another packet"}</button>}
    {pinned && <div className="rounded-2xl bg-white/85 p-4">
      <div className="flex items-center justify-between gap-3"><strong>Compare packets</strong><button className="text-xs underline" onClick={()=>pin(null)}>Clear</button></div>
      <p className="mt-2 break-words text-xs">A · {pinned.name} {pinned.grade && "("+pinned.grade+")"}</p>
      {pinnedHere ? <p className="mt-2">Scan another product in this tab to compare it.</p> :
        !rows.length ? <p className="mt-2">A comparison requires shared nutrients on the same weight or volume basis.</p> : <>
          <p className="mt-1 break-words text-xs">B · {current.name} {current.grade && "("+current.grade+")"}</p>
          <table className="mt-3 w-full table-fixed text-right text-xs">
            <thead><tr><th className="w-[42%] text-left">Per 100 {current.unit}</th><th>A</th><th>B</th></tr></thead>
            <tbody>{rows.map(row=><tr className="border-t border-slate-200" key={row.key}>
              <td className="py-2 text-left">{label(row.key)}</td><td>{number(row.a,row.key)}</td><td>{number(row.b,row.key)}</td>
            </tr>)}</tbody>
          </table>
          {rows.filter(r=>r.change).slice(0,3).map(r=><p className="mt-1 text-xs" key={r.key}>
            B · {Math.abs(r.change)}% {r.change<0?(hi?"कम":"less"):(hi?"ज़्यादा":"more")} {label(r.key).toLowerCase()}
          </p>)}
        </>}
    </div>}
  </section>;
}
