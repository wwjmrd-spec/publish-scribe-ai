import { supabase } from '@/integrations/supabase/client';
import { collectAuthorProfilePages } from './adminAuthorProfiles';
import { uniqueEmailTargets } from '../../supabase/functions/_shared/broadcast';
export { uniqueEmailTargets };
export async function fetchNotificationAudience() {
  const [roles, profiles, subs, articles, coauthors] = await Promise.all([
    collectAuthorProfilePages((from,to)=>supabase.from('user_roles').select('id,user_id,role').order('id').range(from,to)),
    collectAuthorProfilePages((from,to)=>supabase.from('profiles').select('id,full_name,email,created_at,is_indian,country').order('created_at').order('id').range(from,to)),
    collectAuthorProfilePages((from,to)=>supabase.from('user_subscriptions').select('id,user_id,plan_type,is_active,expires_at').eq('is_active',true).order('id').range(from,to)),
    collectAuthorProfilePages((from,to)=>supabase.from('articles').select('id,author_id,created_at,status').order('id').range(from,to)),
    collectAuthorProfilePages((from,to)=>supabase.from('co_authors').select('id,article_id,email,name').order('id').range(from,to)),
  ]);
  const authorIds = new Set(roles.filter(r=>r.role==='author').map(r=>r.user_id));
  return {profiles:profiles.filter(p=>authorIds.has(p.id)),subs:subs.filter(s=>authorIds.has(s.user_id)),articles:articles.filter(a=>authorIds.has(a.author_id)),coauthors};
}
