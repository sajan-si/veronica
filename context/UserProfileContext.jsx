"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";

const blank = {name:"",email:"",diseases:"",allergies:"",dietaryPreferences:"",household:{members:[],active:0}};
const UserProfileContext = createContext({profile:blank, account:blank, loading:false});

function Account({children, userId, isLoaded}) {
  const [account,setAccount] = useState(blank);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  useEffect(() => {
    // The old browser-wide key has no verifiable owner. Never import it.
    try { localStorage.removeItem("veronica-profile"); } catch {}
    if (!userId) { setLoading(false); return; }
    const controller = new AbortController();
    fetch("/api/auth/userProfile",{cache:"no-store",signal:controller.signal})
      .then(async response => {
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted && data.userId === userId) setAccount({...blank,...data,household:data.household || blank.household});
      }).catch(() => { if (!controller.signal.aborted) setError("Profile unavailable. Personal checks are paused. Reload to retry."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  },[userId]);
  async function saveAccount(changes) {
    if (!userId || loading || error) throw Error("Please reload your profile.");
    const res = await fetch("/api/auth/userProfile", {method:"PUT", headers:{"Content-Type":"application/json"},body:JSON.stringify(changes)});
    const result = await res.json();
    if (!res.ok || result.userId !== userId) throw Error(result.error || "Account changed. Reload to continue.");
    setAccount(result);
  }
  const profile = account.household?.members?.[account.household.active-1] || account;
  return <UserProfileContext.Provider value={{account,profile,saveAccount,error,userId,loading:loading || !isLoaded}}>
    {children}
  </UserProfileContext.Provider>;
}
function SignedContext({children}) {
  const {userId,isLoaded} = useAuth();
  return <Account key={userId || "guest"} userId={userId} isLoaded={isLoaded}>{children}</Account>;
}
export function UserProfileProvider({children}) {
  return process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ? <SignedContext>{children}</SignedContext> : children;
}
export const useUserProfile = () => useContext(UserProfileContext);
