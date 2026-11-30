import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { collectAuthorProfilePages } from '@/lib/adminAuthorProfiles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import { RefreshCw, ChevronLeft, ChevronRight, Download, ArrowDownUp } from 'lucide-react';
import { summarizeDeliveries } from '@/lib/broadcastResults';

export function BroadcastDeliveryPanel({ activeRunId }: { activeRunId: string | null }) {
  const client=useQueryClient(); const {toast}=useToast();
  const [range,setRange]=useState('7'); const [start,setStart]=useState(''); const [end,setEnd]=useState('');
  const [runFilter,setRunFilter]=useState('all'); const [statusFilter,setStatusFilter]=useState('all'); const [search,setSearch]=useState(''); const [page,setPage]=useState(0); const [descending,setDescending]=useState(true); const [refreshing,setRefreshing]=useState(false);
  const {data:runs=[],error:runError}=useQuery({queryKey:['broadcast-runs'],queryFn:async()=>{const {data,error}=await supabase.from('broadcast_runs').select('*').order('created_at',{ascending:false}).limit(200);if(error)throw error;return data;},refetchInterval:5000});
  const {data:rows=[],error:rowError}=useQuery({queryKey:['broadcast-deliveries',range,start,end],queryFn:async()=>{
    const since=range==='custom'?start?new Date(start).toISOString():null:new Date(Date.now()-Number(range)*86400000).toISOString();
    const until=range==='custom'&&end?new Date(`${end}T23:59:59.999`).toISOString():null;
    return collectAuthorProfilePages((from,to)=>{let q=supabase.from('broadcast_deliveries').select('*').order('created_at',{ascending:false}).order('id').range(from,to);if(since)q=q.gte('created_at',since);if(until)q=q.lte('created_at',until);return q;});
  },refetchInterval:5000});
  const {data:campaignRows=[]}=useQuery({
    queryKey:['broadcast-campaign-progress',runFilter],enabled:runFilter!=='all',
    queryFn:()=>collectAuthorProfilePages((from,to)=>supabase.from('broadcast_deliveries').select('id,status').eq('run_id',runFilter).order('id').range(from,to)),
    refetchInterval:5000,
  });
  useEffect(()=>{if(activeRunId){setRunFilter(activeRunId);setRange('7');}},[activeRunId]);
  useEffect(()=>{setPage(0);},[range,start,end,runFilter,statusFilter,search]);
  const activeRun=runs.find(r=>r.id===runFilter);
  const selected=rows.filter(r=>(runFilter==='all'||r.run_id===runFilter)&&(statusFilter==='all'||(statusFilter==='sent'?['sent','delivered'].includes(r.status):r.status===statusFilter))&&`${r.recipient_name} ${r.recipient_email}`.toLowerCase().includes(search.toLowerCase()));
  const stats=summarizeDeliveries(selected);
  const runStats=summarizeDeliveries(campaignRows);
  const completed=runStats.sent+runStats.failed+runStats.bounced+runStats.complained+runStats.unknown;
  const total=activeRun?.email_total || 0;
  const sorted=[...selected].sort((a,b)=>(descending?-1:1)*(a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id)));
  const totalPages=Math.max(1,Math.ceil(sorted.length/50)); const safePage=Math.min(page,totalPages-1);
  const refresh=async()=>{setRefreshing(true);try{const {data,error}=await supabase.functions.invoke('process-broadcast-queue',{body:{refresh:true,...(runFilter==='all'?{}:{run_id:runFilter})}});if(error||data?.error)throw error||new Error(data.error);await client.invalidateQueries({queryKey:['broadcast-deliveries']});toast({title:'Delivery status checked',description:`${data.checked} provider results refreshed. Other providers remain unconfirmed.`});}catch(e){toast({title:'Could not refresh delivery',description:e instanceof Error?e.message:'Try again later',variant:'destructive'});}finally{setRefreshing(false);}};
  const exportRows=()=>{const csv=[['Email','Name','Campaign','Status','Provider','Timestamp','Error'],...sorted.map(r=>[r.recipient_email,r.recipient_name||'',runs.find(b=>b.id===r.run_id)?.title||'',r.status,r.provider||'',r.created_at,r.error_message||''])].map(r=>r.map(v=>`"${String(v).replace(/^[=+\-@]/,"'").replace(/"/g,'""')}"`).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download='broadcast-deliveries.csv';a.click();URL.revokeObjectURL(url);};
  return <section className="space-y-4 border-t border-border pt-6" aria-label="Broadcast delivery status">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Delivery status</h2><div className="flex gap-2"><Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}><RefreshCw className="mr-2 h-4 w-4"/>Check delivery</Button><Button variant="outline" size="icon" onClick={exportRows} aria-label="Download recipient list" title="Download recipient list"><Download className="h-4 w-4"/></Button></div></div>
    <p className="text-xs text-muted-foreground">Admin-only recipient details. Sent means accepted by the email server, not confirmed in the inbox. Bounces and delivery confirmations are checked with Resend; other servers remain unconfirmed.</p>
    {(runError||rowError)&&<p role="alert" className="text-destructive">Delivery results could not be loaded.</p>}
    <div className="flex flex-wrap gap-2">{[['1','Last 24h'],['7','7 days'],['30','30 days'],['custom','Custom']].map(([v,label])=><Button key={v} variant={range===v?'default':'outline'} size="sm" onClick={()=>setRange(v)}>{label}</Button>)}</div>
    {range==='custom'&&<div className="grid grid-cols-2 gap-3"><div><Label htmlFor="delivery-start">From</Label><Input id="delivery-start" type="date" value={start} onChange={e=>setStart(e.target.value)}/></div><div><Label htmlFor="delivery-end">To</Label><Input id="delivery-end" type="date" value={end} min={start} onChange={e=>setEnd(e.target.value)}/></div></div>}
    <div className="grid gap-3 sm:grid-cols-2"><Select value={runFilter} onValueChange={setRunFilter}><SelectTrigger aria-label="Campaign filter"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">All campaigns</SelectItem>{runs.map(r=><SelectItem key={r.id} value={r.id}>{r.title} · {new Date(r.created_at).toLocaleString()}</SelectItem>)}</SelectContent></Select><Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger aria-label="Delivery status filter"><SelectValue/></SelectTrigger><SelectContent>{['all','pending','sending','sent','delivered','failed','bounced','complained','unknown'].map(v=><SelectItem key={v} value={v}>{v==='all'?'All statuses':v==='unknown'?'Unconfirmed':v.charAt(0).toUpperCase()+v.slice(1)}</SelectItem>)}</SelectContent></Select></div>
    <Input aria-label="Search delivery recipients" placeholder="Search name or email" value={search} onChange={e=>setSearch(e.target.value)}/>
    {activeRun&&<div className="space-y-2" aria-live="polite"><div className="flex flex-wrap justify-between gap-2 text-sm"><span>{activeRun.status.replace(/_/g,' ')} · {completed} / {total} emails processed</span><span>{activeRun.notifications_sent} / {activeRun.notifications_total} notifications · {activeRun.notifications_failed} failed</span></div><Progress value={total?Math.min(100,completed/total*100):activeRun.status.startsWith('completed')?100:0}/></div>}
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[['Total',stats.total],['Sent',stats.sent],['Not sent / unconfirmed',stats.failed+stats.pending+stats.sending+stats.unknown],['Bounced',stats.bounced]].map(([label,value])=><div key={label} className="rounded-md border border-border bg-muted/30 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-2xl font-semibold">{value}</p></div>)}</div>
    <p className="text-xs text-muted-foreground">{stats.delivered} delivered · {stats.pending} pending · {stats.sending} sending · {stats.failed} failed · {stats.unknown} unconfirmed · {stats.complained} complaints</p>
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-left text-muted-foreground"><th className="p-2">Recipient</th><th className="p-2">Campaign / type</th><th className="p-2">Status</th><th className="p-2"><Button variant="ghost" size="sm" onClick={()=>setDescending(v=>!v)}>Time<ArrowDownUp className="ml-1 h-3 w-3"/></Button></th></tr></thead><tbody>{sorted.slice(safePage*50,(safePage+1)*50).map(r=><tr key={r.id} className="border-b border-border"><td className="p-2"><p>{r.recipient_name||r.recipient_email}</p><p className="text-xs text-muted-foreground break-all">{r.recipient_email}</p></td><td className="p-2"><p>{runs.find(b=>b.id===r.run_id)?.title||r.subject}</p><p className="text-xs text-muted-foreground">{r.kind==='coauthor'?'Co-author':r.kind==='extra'?'Additional email':'Author'} · {r.provider||'Not yet sent'}</p></td><td className="p-2"><span className={`rounded px-2 py-1 text-xs ${['sent','delivered'].includes(r.status)?'bg-primary/10 text-primary':['failed','bounced','complained'].includes(r.status)?'bg-destructive/10 text-destructive':'bg-muted text-muted-foreground'}`}>{r.status==='unknown'?'Unconfirmed':r.status}</span>{r.error_message&&<p className="mt-2 max-w-64 break-words text-xs text-destructive">{r.error_message}</p>}</td><td className="p-2 text-xs">{new Date(r.created_at).toLocaleString()}</td></tr>)}</tbody></table>{!selected.length&&<p className="py-8 text-center text-muted-foreground">No delivery records in this selection.</p>}</div>
    <div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">{selected.length} unique emails · Page {safePage+1} of {totalPages}</span><div className="flex gap-2"><Button size="icon" variant="outline" aria-label="Previous results page" disabled={!safePage} onClick={()=>setPage(safePage-1)}><ChevronLeft className="h-4 w-4"/></Button><Button size="icon" variant="outline" aria-label="Next results page" disabled={safePage+1>=totalPages} onClick={()=>setPage(safePage+1)}><ChevronRight className="h-4 w-4"/></Button></div></div>
  </section>;
}
