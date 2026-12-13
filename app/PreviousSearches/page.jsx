"use client";

import { useEffect, useMemo, useState } from "react";
import { portionOptions, sumLogged } from "@/lib/portions.mjs";
import { labelFields } from "@/lib/labelFields.mjs";
import { preferenceWarnings } from "@/lib/preferences.mjs";
import { useUserProfile } from "@/context/UserProfileContext";
import ShoppingTools from "../_components/ShoppingTools";

const historyUrl="/api/previousSearches/products";
const logUrl="/api/previousSearches/intake";
async function request(url,method="GET",body) {
  const response = await fetch(url,{method,cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Request failed");
  return result;
}
function dayKey(value) {
  return new Date(value).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});
}
function amount(n) {
  return n==null ? "—" : n.toLocaleString("en-IN",{maximumFractionDigits:2});
}
function Scan({row,log,busy}) {
  const {profile} = useUserProfile();
  const product = row.aiData || {};
  const base = portionOptions(product);
  const [portion,setPortion] = useState(base?.serving || "");
  const [open,setOpen] = useState(false);
  const warnings = preferenceWarnings(product,profile);
  const image = row.imageFrontUrl || row.imageNutritionImage;
  return <article className="glass-surface rounded-2xl p-4">
    <button className="flex w-full items-center gap-3 text-left" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {image && <img alt="" loading="lazy" className="h-14 w-14 rounded-xl bg-white object-contain" src={image}/>}
      <span className="min-w-0 flex-1"><strong className="block break-words">{row.productName}</strong>
        <span className="text-xs">{dayKey(row.createdAt)} · {product.nutrition_score?.grade ? "Grade "+product.nutrition_score.grade : "No grade"}</span>
      </span>
      <span className="text-xs font-bold text-emerald-900">{open?"Close":"View / log"}</span>
    </button>
    {open && <>
      {warnings.conflict && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm">Possible profile match · {[...warnings.direct,...warnings.possible,...warnings.dietary].join(", ")}</p>}
      <p className="mt-3 text-xs">Declaration · {warnings.contains || "Unknown"}</p>
      <p className="text-xs">Possible traces · {warnings.traces || "Unknown"}. Check the original label.</p>
      {product.ingredients?.length>0 && <p className="mt-2 text-xs">Ingredients · {String(product.ingredients)}</p>}
      {product.catalogue_check?.extra?.length>0 && <p className="mt-2 text-sm text-amber-900">Barcode record only · {product.catalogue_check.extra.join(", ")}. Check the printed ingredients.</p>}
      <ShoppingTools product={product} name={row.productName}/>
      {base ? <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event=>{event.preventDefault();log("POST",{id:row.id,portion:Number(portion),unit:base.unit});}}>
        <label className="min-w-0 flex-1 text-xs font-semibold">Amount consumed ({base.unit})
          <input type="number" min="0.01" step="any" max="100000" required className="glass-input mt-1" value={portion} onChange={event=>setPortion(event.target.value)}/>
        </label>
        <button className="liquid-glass-button px-4 py-3 text-xs" disabled={busy}>Log amount</button>
      </form> : <p className="mt-3 text-sm">Rescan the nutrition panel to log a quantity.</p>}
    </>}
  </article>;
}
export default function PreviousSearchesPage() {
  const [scans,setScans] = useState([]);
  const [entries,setEntries] = useState([]);
  const [period,setPeriod] = useState(1);
  const [busy,setBusy] = useState(true);
  const [more,setMore] = useState(false);
  const [notice,setNotice] = useState("");
  useEffect(()=>{
    let active = true;
    Promise.allSettled([request(historyUrl),request(logUrl)]).then(([a,b])=>{
      if (!active) return;
      if (a.status==="fulfilled") { setScans(a.value); setMore(a.value.length===25); }
      if (b.status==="fulfilled") setEntries(b.value);
      if (a.status==="rejected" || b.status==="rejected") setNotice("Some records are unavailable. Reload to retry.");
      setBusy(false);
    });
    return ()=>{active=false;};
  },[]);
  async function log(method,body) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await request(logUrl,method,body);
      setEntries(rows=>method==="POST"?[result,...rows]:rows.filter(row=>row.id!==body.id));
      setNotice(method==="POST"?"Added to the food log.":"Entry removed.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  async function next() {
    setBusy(true);
    try {
      const rows = await request(historyUrl+"?cursor="+encodeURIComponent(scans.at(-1).id));
      setScans(current=>current.concat(rows)); setMore(rows.length===25);
    } catch { setNotice("Unable to load earlier scans."); }
    finally {setBusy(false);}
  }
  const visible = useMemo(()=>{
    const start=new Date();
    start.setHours(0,0,0,0);
    start.setDate(start.getDate()-period+1);
    return entries.filter(e=>new Date(e.consumedAt)>=start);
  },[entries,period]);
  const totals = sumLogged(visible);
  const days = [...new Set(visible.map(e=>dayKey(e.consumedAt)))];
  return <main className="app-canvas">
    <div className="mx-auto max-w-3xl space-y-5">
      <section className="glass-panel p-5">
        <p className="eyebrow">Food log</p><h1 className="mt-2 text-2xl font-bold">What you logged</h1>
        <p className="my-3 text-sm">Only amounts you log count here. Open a scan below to add one.</p>
        <div className="flex gap-2">{[1,7,30].map(n=><button key={n} onClick={()=>setPeriod(n)} aria-pressed={n===period} className={"rounded-full px-3 py-2 text-xs "+(n===period?"bg-emerald-800 text-white":"bg-white/80")}>{n===1?"Today":n+" days"}</button>)}</div>
        {visible.length>0 ? <>
          <div className="my-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Object.entries(totals).map(([key,{value,count}])=><div key={key} className="rounded-xl bg-white/70 p-3">
              <span className="block text-xs">{labelFields[key][0]}</span><strong>{amount(value)} {value!=null && labelFields[key][1]}</strong>
              {count<visible.length && <p className="text-xs text-amber-900">{count} of {visible.length} entries available</p>}
            </div>)}
          </div>
          {days.map(day=>{
            const items=visible.filter(e=>dayKey(e.consumedAt)===day);
            const calories=sumLogged(items).calories;
            return <details className="my-2 text-sm" key={day} open={period===1}>
              <summary className="cursor-pointer font-semibold">{day} · {items.length} logged · {amount(calories.value)} kcal {calories.count<items.length?"(partial)":""}</summary>
              {items.map(item=><div className="flex items-center justify-between gap-2 py-2" key={item.id}>
                <span>{item.productName} · {item.portion} {item.unit}</span>
                <button className="text-xs underline" disabled={busy} onClick={()=>log("DELETE",{id:item.id})}>Undo log</button>
              </div>)}
            </details>;
          })}
        </> : <p className="mt-4 text-sm">{busy?"Loading…":"No amounts logged for this period."}</p>}
        <p className="mt-2 text-sm" role="status">{notice}</p>
      </section>
      <section className="glass-panel space-y-3 p-5">
        <p className="eyebrow">Scan history</p>
        <h2 className="text-xl font-bold">Review, compare or log</h2>
        {!scans.length && !busy && <p>Your saved scans will appear here.</p>}
        {scans.map(row=><Scan key={row.id} row={row} log={log} busy={busy}/>)}
        {more && <button className="underline" disabled={busy} onClick={next}>Earlier scans</button>}
      </section>
    </div>
  </main>;
}
