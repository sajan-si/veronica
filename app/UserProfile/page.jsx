"use client";
import { useState } from "react";
import { useUserProfile } from "@/context/UserProfileContext";

const diets = ["","Vegetarian","Non-vegetarian","Vegan","Gluten-free"];
function ProfileEditor({account,saveAccount}) {
  const [draft,setDraft] = useState(account);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const {members,active} = draft.household;
  const selected = active ? members[active-1] : draft;
  function household(next) {
    setNotice("");
    setDraft({...draft,household:{members,active,...next}});
  }
  function change(key,value) {
    const edited = {...selected,[key]:value};
    setNotice("");
    if (!active) setDraft(edited);
    else household({members:members.map((member,i) => i+1 === active ? edited : member)});
  }
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await saveAccount(draft);
      setNotice("Saved. Scans use the selected profile.");
    } catch (err) { setNotice(err.message || "Please try again."); }
    finally { setBusy(false); }
  }
  const diet = selected.dietaryPreferences || "";
  return <form className="glass-panel mx-auto max-w-xl p-5 sm:p-8" onSubmit={save}>
    <p className="eyebrow">Food preferences</p>
    <h1 className="mt-2 text-2xl font-bold">Who is scanning?</h1>
    <p className="my-3 text-sm">Select a profile for diet and allergy notices. The nutrition grade stays the same. Food logs belong to the signed-in account.</p>
    <fieldset disabled={busy} className="space-y-4 text-sm font-semibold">
      <div className="flex flex-wrap gap-2">
        {[draft,...members].map((person,i) => <button key={i} type="button" aria-pressed={i===active}
          className={i===active?"liquid-glass-button px-4 py-2":"rounded-full bg-white/70 px-4 py-2"}
          onClick={()=>household({active:i})}>{person.name || (i ? "New member" : "Me")}</button>)}
        {members.length<10 && <button type="button" className="p-2 underline" onClick={()=>household({active:members.length+1,members:[...members,{name:"",allergies:"",dietaryPreferences:""}]})}>+ Add family</button>}
      </div>
      <label className="block">Name<input className="glass-input mt-1" maxLength={80} required={!!active} value={selected.name || ""} onChange={e=>change("name",e.target.value)}/></label>
      {!active && <><label className="block">Email<input className="glass-input mt-1" type="email" maxLength={254} value={draft.email || ""} onChange={e=>change("email",e.target.value)}/></label>
        <label className="block">Personal health notes (optional)<input className="glass-input mt-1" maxLength={500} value={draft.diseases || ""} onChange={e=>change("diseases",e.target.value)}/></label></>}
      <label className="block">Diet<select className="glass-input mt-1" value={diet} onChange={e=>change("dietaryPreferences",e.target.value)}>
        {(!diets.includes(diet)?[...diets,diet]:diets).map(value=><option key={value} value={value}>{value || "No preference"}</option>)}
      </select></label>
      <label className="block">Allergies, separated by commas<input className="glass-input mt-1" placeholder="Milk, peanuts, soy" maxLength={500} value={selected.allergies || ""} onChange={e=>change("allergies",e.target.value)}/></label>
      {active>0 && <button className="text-red-800 underline" type="button" onClick={()=>household({active:0,members:members.filter((_,i)=>i+1!==active)})}>Remove this member from draft</button>}
      <button type="submit" className="liquid-glass-button w-full py-3">{busy?"Saving…":"Save profiles and selection"}</button>
    </fieldset>
    <p className="mt-3 text-sm" role="status">{notice}</p>
    <p className="mt-2 text-xs">Profiles are saved to your account. Health notes stay out of image analysis. Check the original packet for allergen details.</p>
  </form>;
}
export default function UserProfile() {
  const {loading,userId,error,account,saveAccount} = useUserProfile();
  return <main className="app-canvas">{loading || error || !userId ? <p role="status" className="glass-panel mx-auto max-w-lg p-6">{loading?"Loading profile…":error || "Sign in to save preferences."}</p>
    : <ProfileEditor key={userId} account={account} saveAccount={saveAccount}/>}</main>;
}
