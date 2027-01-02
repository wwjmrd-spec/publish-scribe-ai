declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };
import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.108.2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2.108.2/cors';
import { z } from 'npm:zod@3';
import { collectPages, uniqueEmailTargets } from '../_shared/broadcast.ts';
import { safeEmailUrl } from '../_shared/glassEmail.ts';

import { subAdminGuard } from "../_shared/subAdminGuard.ts";
const Schema = z.object({
  title: z.string().trim().min(1).max(500), message: z.string().trim().min(1).max(30000),
  type: z.enum(['info','success','warning','reward']).default('info'), link: z.string().max(2000).nullish(),
  recipients: z.array(z.object({ user_id: z.string().uuid(), email: z.string().optional(), name: z.string().nullish() })).min(1).max(20000),
  send_email: z.boolean(), include_coauthors: z.boolean().optional(), extra_emails: z.array(z.string().email()).max(5000).optional(),
  email_provider_override: z.enum(['resend','aws-ses','sendgrid','mailgun']).nullish(), email_from: z.string().max(320).nullish(),
  article_status_context: z.string().max(100).optional(), banner_url: z.string().url().max(2000).nullish(), scheduled_broadcast_id: z.string().uuid().optional(),
});
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' },405);
  try {
    const url = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'); const anon = Deno.env.get('SUPABASE_ANON_KEY');
    if (!url || !key || !anon) throw new Error('Sending is not configured');
    const admin = createClient(url,key);
    const internal = req.headers.get('x-internal-secret') === key;
    let creator: string | null = null;
    if (!internal) {
      const auth = createClient(url,anon,{global:{headers:{Authorization:req.headers.get('Authorization') || ''}}});
      const {data:{user}} = await auth.auth.getUser();
      if (!user) return reply({error:'Unauthorized'},401);
      const {data:role} = await admin.from('user_roles').select('role').eq('user_id',user.id).eq('role','admin').maybeSingle();
      if (!role) return reply({error:'Admin access required'},403);
      { const subAdminDenied = await subAdminGuard(admin, user.id, corsHeaders, ["notifications"]); if (subAdminDenied) return subAdminDenied; }
      creator = user.id;
    }
    const parsed = Schema.safeParse(await req.json());
    if (!parsed.success) return reply({error:'Invalid broadcast fields', details:parsed.error.flatten().fieldErrors},400);
    const body = parsed.data;
    if (body.banner_url && !safeEmailUrl(body.banner_url,true)) return reply({error:'Banner must use HTTPS'},400);
    if (body.link && !safeEmailUrl(body.link)) return reply({error:'Link must be a secure HTTPS link or site path'},400);
    // Internal scheduled calls only; a schedule cannot be impersonated by a browser.
    if (body.scheduled_broadcast_id && !internal) return reply({error:'Invalid schedule'},403);
    if (body.scheduled_broadcast_id) {
      const {data:existing} = await admin.from('broadcast_runs').select('id').eq('scheduled_broadcast_id',body.scheduled_broadcast_id).maybeSingle();
      if (existing) return reply({success:true,run_id:existing.id,queued:true});
    }
    const requested = new Set(body.recipients.map(r=>r.user_id));
    // Page all server data; never trust a client-supplied recipient email or name.
    const profiles = (await collectPages((from,to)=>admin.from('profiles').select('id,email,full_name,country,is_indian').order('id').range(from,to))).filter(p=>requested.has(p.id));
    if (profiles.length !== requested.size) return reply({error:'Some recipient accounts are unavailable. Refresh the audience.'},400);
    const articles = await collectPages((from,to)=>admin.from('articles').select('id,author_id,title,reference_number,status,page_count,created_at').order('created_at',{ascending:false}).order('id').range(from,to));
    const selectedArticles = articles.filter(a=>requested.has(a.author_id));
    const context = new Map<string, typeof articles[number]>();
    for (const a of selectedArticles) { const old=context.get(a.author_id); if (!old || (body.article_status_context && a.status===body.article_status_context && old.status!==body.article_status_context)) context.set(a.author_id,a); }
    const render = (text: string, p: typeof profiles[number]) => {
      const a=context.get(p.id); const values:Record<string,string>={author_name:p.full_name || 'Author',author_email:p.email,author_country:p.country || '',author_currency:p.is_indian?'INR':'USD',currency:p.is_indian?'INR':'USD',article_title:a?.title || '',article_reference:a?.reference_number || '',article_status:a?.status?.replace(/_/g,' ') || '',page_count:String(a?.page_count ?? '')};
      return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g,(_m,k)=>values[k] || '');
    };
    // Auth directory pagination resolves every address without 1,300 individual calls.
    const authEmails = new Map<string,string>();
    for (let page=1;;page++) {
      const {data,error}=await admin.auth.admin.listUsers({page,perPage:500});
      if(error) throw error;
      for(const user of data.users) if(user.email) authEmails.set(user.id,user.email);
      if(data.users.length<500) break;
    }
    type Target = {email:string;name:string|null;user_id:string|null;kind:string;subject:string;message:string;link:string|null};
    const primary: Target[] = profiles.map(p=>{
      const email=authEmails.get(p.id);
      if(!email) throw new Error('Could not resolve a recipient sign-in address');
      return {email,name:p.full_name,user_id:p.id,kind:'recipient',subject:render(body.title,p),message:render(body.message,p),link:body.link?render(body.link,p):null};
    });
    const targets = [...primary];
    if (body.send_email && body.include_coauthors) {
      const articleIds=new Set(selectedArticles.map(a=>a.id));
      const cas=await collectPages((from,to)=>admin.from('co_authors').select('id,article_id,name,email').order('id').range(from,to));
      for (const ca of cas) if(articleIds.has(ca.article_id)) targets.push({email:ca.email,name:ca.name,user_id:null,kind:'coauthor',subject:body.title,message:body.message.replace(/\{\{\s*author_name\s*\}\}/g,ca.name || 'Co-author').replace(/\{\{[^}]+\}\}/g,''),link:body.link || null});
    }
    for (const email of body.extra_emails || []) targets.push({email,name:null,user_id:null,kind:'extra',subject:body.title,message:body.message.replace(/\{\{[^}]+\}\}/g,''),link:body.link || null});
    const emailTargets=body.send_email?uniqueEmailTargets(targets):[];
    const {data:run,error:runError}=await admin.from('broadcast_runs').insert({title:body.title,created_by:creator,scheduled_broadcast_id:body.scheduled_broadcast_id,status:'preparing',notifications_total:profiles.length,email_total:emailTargets.length,options:{message:body.message,type:body.type,link:body.link,banner_url:body.banner_url,email_provider_override:body.email_provider_override,email_from:body.email_from}}).select('id').single();
    if (runError || !run) throw runError || new Error('Could not create broadcast');
    // Delivery rows are written before enabling worker claims.
    for(let i=0;i<emailTargets.length;i+=200) {
      const rows=emailTargets.slice(i,i+200).map(t=>({run_id:run.id,recipient_email:t.email,recipient_name:t.name,user_id:t.user_id,kind:t.kind,subject:t.subject,message:t.message,link:t.link}));
      const {error}=await admin.from('broadcast_deliveries').insert(rows); if(error) { await admin.from('broadcast_runs').update({status:'failed'}).eq('id',run.id); throw error; }
    }
    let sent=0; let failed=0;
    for(let i=0;i<primary.length;i+=100) {
      const rows=primary.slice(i,i+100).map(t=>({user_id:t.user_id,title:t.subject,message:t.message,type:body.type,link:t.link}));
      const {error}=await admin.from('notifications').insert(rows); if(error) failed+=rows.length; else sent+=rows.length;
      const {error:progressError}=await admin.from('broadcast_runs').update({notifications_sent:sent,notifications_failed:failed}).eq('id',run.id); if(progressError) throw progressError;
    }
    await admin.from('broadcast_runs').update({status:emailTargets.length?'queued':failed?'completed_with_errors':'completed'}).eq('id',run.id);
    // Durable rows survive browser navigation. Existing 5-minute scheduler is the fallback.
    const wake=fetch(`${url}/functions/v1/process-broadcast-queue`,{method:'POST',headers:{Authorization:`Bearer ${key}`,apikey:key,'Content-Type':'application/json'},body:'{}'}).then(r=>r.text()).catch(()=>{});
    EdgeRuntime.waitUntil(wake);
    return reply({success:true,queued:true,run_id:run.id,notifications_sent:sent,notifications_failed:failed,email_total:emailTargets.length});
  } catch (error) { return reply({error:error instanceof Error?error.message:'Could not queue broadcast'},500); }
});
