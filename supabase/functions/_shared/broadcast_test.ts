import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { collectPages, providerDeliveryStatus, uniqueEmailTargets } from './broadcast.ts';
import { safeEmailUrl } from './glassEmail.ts';
Deno.test('all authors and coauthors are collected beyond the response cap',async()=>{
  const rows=Array.from({length:1501},(_,id)=>({id}));
  const loaded=await collectPages(async(from,to)=>({data:rows.slice(from,to+1),error:null}));
  assertEquals(loaded.length,1501);assertEquals(loaded[1500].id,1500);
});
Deno.test('coauthors sharing an author email receive just one email',()=>{
  assertEquals(uniqueEmailTargets([{email:'A@school.edu'},{email:' a@school.edu '},{email:'b@school.edu'}]).length,2);
});
Deno.test('sent cannot be claimed as delivered or bounced',()=>{
  assertEquals(providerDeliveryStatus('sent'),null);assertEquals(providerDeliveryStatus('bounced'),'bounced');assertEquals(providerDeliveryStatus('delivered'),'delivered');
});
Deno.test('reject non-HTTPS banner and dangerous links',()=>{
  assertEquals(safeEmailUrl('javascript:alert(1)'),undefined);assertEquals(safeEmailUrl('http://example.com/banner.png',true),undefined);assertEquals(safeEmailUrl('/author'),'https://wwjmrdai.online/author');
});
