import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { AUTHOR_OFFER_KEY, offerDismissalKey, parseAuthorOffer, shouldShowAuthorOffer, type AuthorOffer } from '@/lib/authorOffer';
import { OfferDialog } from './OfferDialog';

export function AuthorOfferPopup() {
  const {user,userRole,loading}=useAuth();
  const [active,setActive]=useState<{offer:AuthorOffer;key:string}|null>(null);
  useEffect(()=>{
    setActive(null);
    if(loading || !user || userRole!=='author') return;
    let cancelled=false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const readDismissed=(key:string)=>{try{return sessionStorage.getItem(key)==='closed';}catch{return false;}};
    void (async()=>{
      const {data,error}=await supabase.from('admin_settings').select('setting_value,updated_at').eq('setting_key',AUTHOR_OFFER_KEY).maybeSingle();
      if(cancelled || error || !data) return;
      const offer=parseAuthorOffer(data.setting_value);
      const key=offerDismissalKey(user.id,user.last_sign_in_at || '',data.updated_at);
      if(!offer || !shouldShowAuthorOffer(userRole,offer,readDismissed(key))) return;
      const show=()=>{
        if(cancelled) return;
        // Existing country/referral dialogs and onboarding always finish first.
        if(document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [class*="z-[99999]"]')) {
          timer=setTimeout(show,750); return;
        }
        setActive({offer,key});
      };
      timer=setTimeout(show,2500);
    })().catch(()=>{});
    return ()=>{cancelled=true;if(timer)clearTimeout(timer);};
  },[loading,user?.id,user?.last_sign_in_at,userRole]);
  if(!active || userRole!=='author') return null;
  const close=()=>{try{sessionStorage.setItem(active.key,'closed');}catch{/* Closing still works without storage. */}setActive(null);};
  return <OfferDialog offer={active.offer} open onClose={close}/>;
}