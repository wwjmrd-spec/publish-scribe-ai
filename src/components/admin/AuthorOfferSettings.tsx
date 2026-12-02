import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { Eye, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { AUTHOR_OFFER_KEY, authorOfferSchema, emptyAuthorOffer, parseAuthorOffer, type AuthorOffer } from '@/lib/authorOffer';
import { OfferDialog } from '@/components/offers/OfferDialog';

export function AuthorOfferSettings() {
  const {toast}=useToast();
  const [offer,setOffer]=useState<AuthorOffer>(emptyAuthorOffer);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [preview,setPreview]=useState(false);
  const [loadError,setLoadError]=useState(false);
  const [imageFailed,setImageFailed]=useState(false);
  useEffect(()=>{void (async()=>{
    try{
      const {data,error}=await supabase.from('admin_settings').select('setting_value').eq('setting_key',AUTHOR_OFFER_KEY).maybeSingle();
      if(error)throw error;
      setOffer(parseAuthorOffer(data?.setting_value) || emptyAuthorOffer);
    }catch{setLoadError(true);}finally{setLoading(false);}
  })();},[]);
  const upload=async(file:File|undefined)=>{
    if(!file)return;
    const extension=({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'} as Record<string,string>)[file.type];
    if(!extension || file.size>5*1024*1024){toast({title:'Choose a PNG, JPEG, WebP or GIF under 5 MB',variant:'destructive'});return;}
    setUploading(true);
    try{
      const path=`banners/${crypto.randomUUID()}.${extension}`;
      const {error}=await supabase.storage.from('email-assets').upload(path,file,{contentType:file.type});
      if(error)throw error;
      const {data}=supabase.storage.from('email-assets').getPublicUrl(path);
      setImageFailed(false);
      setOffer(v=>({...v,imageUrl:data.publicUrl}));
    }catch(error){toast({title:'Offer image upload failed',description:error instanceof Error?error.message:'Please try again',variant:'destructive'});}
    finally{setUploading(false);}
  };
  const save=async()=>{
    const result=authorOfferSchema.safeParse(offer);
    if(!result.success || (offer.enabled && imageFailed)){toast({title:'Check offer details',description:result.success?'The offer image could not load. Upload it again.':result.error.issues[0]?.message,variant:'destructive'});return;}
    setSaving(true);
    try{
      const {data:existing,error:readError}=await supabase.from('admin_settings').select('id').eq('setting_key',AUTHOR_OFFER_KEY).maybeSingle();
      if(readError)throw readError;
      const value=JSON.stringify(result.data);
      const write=existing
        ? supabase.from('admin_settings').update({setting_value:value,updated_at:new Date().toISOString()}).eq('id',existing.id)
        : supabase.from('admin_settings').insert({setting_key:AUTHOR_OFFER_KEY,setting_value:value});
      const {data,error}=await write.select('setting_value').single();
      if(error)throw error;
      if(data.setting_value!==value)throw new Error('The offer could not be confirmed. Please try again.');
      toast({title:'Author offer saved'});
    }catch(error){toast({title:'Offer save failed',description:error instanceof Error?error.message:'Please try again',variant:'destructive'});}
    finally{setSaving(false);}
  };
  if(loading)return <Loader2 className="w-5 h-5 animate-spin"/>;
  if(loadError)return <p className="text-destructive">Offer settings could not load. Refresh to try again.</p>;
  return <section className="border-y border-border py-6 space-y-5">
    <div className="flex items-center justify-between gap-4"><h2 className="font-semibold text-lg">Author Login Offer</h2><label className="flex items-center gap-2 text-sm font-medium">{offer.enabled?'Showing to authors':'Off — turn on to show'}<Switch aria-label="Enable author login offer" checked={offer.enabled} onCheckedChange={enabled=>setOffer(v=>({...v,enabled}))}/></label></div>
    <div className="space-y-2"><Label htmlFor="offer-title">Offer title</Label><Input id="offer-title" maxLength={100} value={offer.title} onChange={e=>setOffer(v=>({...v,title:e.target.value}))}/></div>
    <div className="space-y-2"><Label htmlFor="offer-image">Popup image</Label><Input id="offer-image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={uploading||saving} onChange={e=>void upload(e.target.files?.[0])}/></div>
    {uploading && <p className="text-sm text-muted-foreground">Uploading image…</p>}
    {offer.imageUrl && <div className="space-y-2"><img src={offer.imageUrl} alt={offer.title} onError={()=>setImageFailed(true)} onLoad={()=>setImageFailed(false)} className="max-h-64 max-w-full object-contain rounded-md"/><Button variant="ghost" size="sm" onClick={()=>setOffer(v=>({...v,imageUrl:'',enabled:false}))}><Trash2 className="w-4 h-4 mr-2"/>Remove image</Button></div>}
    <div className="space-y-3"><div className="flex items-center justify-between"><Label>Offer buttons</Label><Button variant="outline" size="sm" onClick={()=>setOffer(v=>({...v,buttons:[...v.buttons,{label:'',url:''}]}))}><Plus className="w-4 h-4 mr-2"/>Add button</Button></div>
      {offer.buttons.map((button,i)=><div key={i} className="flex flex-wrap sm:flex-nowrap gap-2">
        <Input aria-label={`Button ${i+1} label`} placeholder="Button label" maxLength={60} value={button.label} onChange={e=>setOffer(v=>({...v,buttons:v.buttons.map((b,j)=>j===i?{...b,label:e.target.value}:b)}))}/>
        <Input aria-label={`Button ${i+1} link`} placeholder="/author/cart or https://…" value={button.url} onChange={e=>setOffer(v=>({...v,buttons:v.buttons.map((b,j)=>j===i?{...b,url:e.target.value}:b)}))}/>
        <Button variant="ghost" size="icon" title="Remove button" aria-label={`Remove button ${i+1}`} className="shrink-0" onClick={()=>setOffer(v=>({...v,buttons:v.buttons.filter((_,j)=>j!==i)}))}><Trash2 className="w-4 h-4"/></Button>
      </div>)}
    </div>
    <div className="flex flex-wrap gap-3"><Button onClick={()=>void save()} disabled={saving||uploading}><Save className="w-4 h-4 mr-2"/>{saving?'Saving…':'Save author offer'}</Button><Button variant="outline" disabled={!offer.imageUrl||imageFailed||!authorOfferSchema.safeParse(offer).success} onClick={()=>setPreview(true)}><Eye className="w-4 h-4 mr-2"/>Preview offer</Button></div>
    {preview && <OfferDialog offer={offer} open onClose={()=>setPreview(false)}/>}
  </section>;
}