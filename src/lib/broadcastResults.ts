export function summarizeDeliveries(rows: Array<{id:string;status:string}>) {
  const unique=[...new Map(rows.map(r=>[r.id,r])).values()];
  const count=(status:string)=>unique.filter(r=>r.status===status).length;
  return {total:unique.length,sent:count('sent')+count('delivered'),delivered:count('delivered'),failed:count('failed'),bounced:count('bounced'),complained:count('complained'),unknown:count('unknown'),pending:count('pending'),sending:count('sending')};
}
