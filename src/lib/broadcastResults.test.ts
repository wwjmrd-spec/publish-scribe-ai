import { describe, expect, it } from 'vitest';
import { summarizeDeliveries } from './broadcastResults';
import { collectAuthorProfilePages } from './adminAuthorProfiles';
import { providerDeliveryStatus, uniqueEmailTargets } from '../../supabase/functions/_shared/broadcast';
describe('broadcast rules',()=>{
  it('includes all 1382 authors and new signups beyond response caps',async()=>{
    const authors=Array.from({length:1382},(_,id)=>({id}));
    const read=()=>collectAuthorProfilePages(async(from,to)=>({data:authors.slice(from,to+1),error:null}));
    expect((await read()).length).toBe(1382);authors.push({id:1382});expect((await read()).length).toBe(1383);
  });
  it('includes unique coauthors without sending twice to shared author addresses',()=>{
    expect(uniqueEmailTargets([{email:'Author@University.edu'},{email:' author@university.edu '},{email:'coauthor@university.edu'},{email:''}]).map(r=>r.email)).toEqual(['author@university.edu','coauthor@university.edu']);
  });
  it('separates sent, not sent and confirmed bounces without counting events twice',()=>{
    const stats=summarizeDeliveries([{id:'1',status:'sent'},{id:'1',status:'delivered'},{id:'2',status:'failed'},{id:'3',status:'bounced'},{id:'4',status:'pending'},{id:'5',status:'unknown'}]);
    expect(stats).toEqual({total:5,sent:1,delivered:1,failed:1,bounced:1,complained:0,unknown:1,pending:1,sending:0});
  });
  it('only labels a bounce or delivery when reported by the provider',()=>{
    expect(providerDeliveryStatus('sent')).toBeNull();expect(providerDeliveryStatus('bounced')).toBe('bounced');expect(providerDeliveryStatus('delivered')).toBe('delivered');expect(providerDeliveryStatus('complained')).toBe('complained');
  });
});
