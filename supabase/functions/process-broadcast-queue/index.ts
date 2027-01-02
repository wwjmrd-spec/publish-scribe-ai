declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };
import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.108.2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2.108.2/cors';
import { z } from 'npm:zod@3';
import { buildBroadcastEmail } from '../_shared/glassEmail.ts';
import { providerDeliveryStatus, collectPages } from '../_shared/broadcast.ts';
import { subAdminGuard } from "../_shared/subAdminGuard.ts";
const reply = (body: unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,'Content-Type':'application/json'}});
serve(async req=>{
  if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
  if(req.method!=='POST') return reply({error:'Method not allowed'},405);
  try {
    const url=Deno.env.get('SUPABASE_URL'); const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'); const anon=Deno.env.get('SUPABASE_ANON_KEY');
    if(!url || !key || !anon) throw new Error('Not configured');
    const admin=createClient(url,key); const token=(req.headers.get('Authorization') || '').replace(/^Bearer /,'');
    const internal=token===key;
    if(!internal) {
      const auth=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}}}); const {data:{user}}=await auth.auth.getUser();
      if(!user) return reply({error:'Unauthorized'},401);
      const {data:role}=await admin.from('user_roles').select('role').eq('user_id',user.id).eq('role','admin').maybeSingle(); if(!role) return reply({error:'Admin access required'},403);
      { const subAdminDenied = await subAdminGuard(admin, user.id, corsHeaders, ["notifications"]); if (subAdminDenied) return subAdminDenied; }
    }
    const parsed=z.object({refresh:z.boolean().optional(),run_id:z.string().uuid().optional()}).strict().safeParse(await req.json());
    if(!parsed.success) return reply({error:'Invalid request'},400);
    // A lost provider response is ambiguous. Never automatically re-send an uncertain email.
    const expiredRuns = new Set<string>();
    if(internal) {
      const {data:expired}=await admin.from('broadcast_deliveries').update({status:'unknown',error_message:'Send interrupted; delivery cannot be confirmed. Not automatically retried.',updated_at:new Date().toISOString()}).eq('status','sending').lt('claimed_at',new Date(Date.now()-10*60*1000).toISOString()).select('run_id');
      for(const row of expired || []) expiredRuns.add(row.run_id);
    }
    const settleRun=async(runId:string)=>{
      const rows=await collectPages((from,to)=>admin.from('broadcast_deliveries').select('id,status').eq('run_id',runId).order('id').range(from,to));
      const active=rows.some(r=>r.status==='pending'||r.status==='sending');
      const errors=rows.some(r=>['failed','unknown','bounced','complained'].includes(r.status));
      const {data:run}=await admin.from('broadcast_runs').select('notifications_failed,scheduled_broadcast_id').eq('id',runId).single();
      await admin.from('broadcast_runs').update({status:active?'sending':errors || run?.notifications_failed?'completed_with_errors':'completed'}).eq('id',runId);
      if(!active && run?.scheduled_broadcast_id) await admin.from('scheduled_broadcasts').update({status:errors?'failed':'sent',emails_sent:rows.filter(r=>r.status==='sent'||r.status==='delivered').length,emails_failed:rows.filter(r=>['failed','unknown','bounced','complained'].includes(r.status)).length,processed_at:new Date().toISOString()}).eq('id',run.scheduled_broadcast_id);
    };
    if(parsed.data.refresh) {
      const resendKey=Deno.env.get('RESEND_API_KEY');
      if(!resendKey) return reply({error:'Resend delivery tracking is not configured'},400);
      let q=admin.from('broadcast_deliveries').select('id,run_id,provider_message_id,status').eq('provider','resend').in('status',['sent','delivered']).or(`checked_at.is.null,checked_at.lt.${new Date(Date.now()-60000).toISOString()}`).not('provider_message_id','is',null).order('checked_at',{ascending:true,nullsFirst:true}).limit(20);
      if(parsed.data.run_id) q=q.eq('run_id',parsed.data.run_id);
      const {data:rows,error}=await q; if(error) throw error;
      const touched=new Set<string>(expiredRuns); let checked=0;
      for(const row of rows || []) {
        const response=await fetch(`https://api.resend.com/emails/${encodeURIComponent(row.provider_message_id)}`,{headers:{Authorization:`Bearer ${resendKey}`},signal:AbortSignal.timeout(10000)});
        if(response.status===429) break;
        if(!response.ok) continue;
        const data=await response.json(); const status=providerDeliveryStatus(String(data.last_event || ''));
        await admin.from('broadcast_deliveries').update({...(status?{status}:{}),checked_at:new Date().toISOString(),updated_at:new Date().toISOString(),...(status==='bounced'?{error_message:'Recipient mail server reported a bounce'}:{})}).eq('id',row.id);
        if(status) await admin.from('email_log').update({status}).contains('metadata',{broadcastDeliveryId:row.id});
        checked++; touched.add(row.run_id); await new Promise(resolve=>setTimeout(resolve,600));
      }
      for(const id of touched) await settleRun(id);
      return reply({checked,tracking:'Resend provider events'});
    }
    if(!internal) return reply({error:'Worker access required'},403);
    const {data:batch,error}=await admin.rpc('claim_broadcast_deliveries'); if(error) throw error;
    const touched=new Set<string>(expiredRuns);
    // Pace the active provider to avoid burst-induced throttling.
    for(const delivery of batch || []) {
      const {data:run,error:runError}=await admin.from('broadcast_runs').select('options').eq('id',delivery.run_id).single();
      if(runError) throw runError;
      const options=run?.options || {};
      let status='sent'; let detail:string|null=null; let provider:string|null=null; let messageId:string|null=null;
      try {
        const response=await fetch(`${url}/functions/v1/send-email`,{method:'POST',headers:{Authorization:`Bearer ${key}`,apikey:key,'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),body:JSON.stringify({to:delivery.recipient_email,template:'custom',subject:delivery.subject,html:buildBroadcastEmail(delivery.subject,delivery.message,delivery.link || undefined,options.banner_url),providerOverride:options.email_provider_override || undefined,from:options.email_from || undefined,data:{broadcastRunId:delivery.run_id,broadcastDeliveryId:delivery.id,userName:delivery.recipient_name}})});
        const result=await response.json();
        if(!response.ok || result.success===false || result.error) { status='failed'; detail=result.detail || result.error || 'Provider rejected email'; }
        provider=result.provider || null; messageId=result.provider_message_id || null;
      } catch(error) {
        const {data:saved}=await admin.from('broadcast_deliveries').select('status,provider,provider_message_id,error_message').eq('id',delivery.id).single();
        if(saved && ['sent','failed','delivered','bounced','complained'].includes(saved.status)) {status=saved.status;provider=saved.provider;messageId=saved.provider_message_id;detail=saved.error_message;}
        else {status='unknown';detail='Provider reply was interrupted; not automatically retried to avoid duplicate mail.';}
      }
      const {error:saveError}=await admin.from('broadcast_deliveries').update({status,error_message:detail,provider,provider_message_id:messageId,updated_at:new Date().toISOString()}).eq('id',delivery.id).in('status',['sending','unknown']);
      if(saveError) throw saveError;
      touched.add(delivery.run_id);
      await new Promise(resolve=>setTimeout(resolve,600));
    }
    for(const id of touched) await settleRun(id);
    const {count}=await admin.from('broadcast_deliveries').select('id',{count:'exact',head:true}).eq('status','pending');
    if(count && batch?.length) EdgeRuntime.waitUntil(fetch(`${url}/functions/v1/process-broadcast-queue`,{method:'POST',headers:{Authorization:`Bearer ${key}`,apikey:key,'Content-Type':'application/json'},body:'{}'}).then(r=>r.text()).catch(()=>{}));
    return reply({processed:batch?.length || 0});
  } catch(error) { return reply({error:error instanceof Error?error.message:'Worker failed'},500); }
});
