CREATE POLICY "Sub admins cannot read payment activity directly" ON public.payment_activity AS RESTRICTIVE FOR SELECT TO authenticated
USING (NOT (select public.is_sub_admin((select auth.uid()))));

CREATE POLICY "Sub admins need a payments tab to read payments" ON public.payments AS RESTRICTIVE FOR SELECT TO authenticated
USING (user_id = (select auth.uid()) OR (select public.sub_admin_allows(ARRAY['dashboard','articles','authors','revenue','usdt-payments','pro-subscribers','doi-requests','publish-queue'])));

CREATE POLICY "Sub admins need Questions tab" ON public.contact_questions AS RESTRICTIVE FOR ALL TO authenticated
USING ((select public.sub_admin_allows(ARRAY['questions']))) WITH CHECK ((select public.sub_admin_allows(ARRAY['questions'])));

CREATE POLICY "Sub admins need Notifications tab" ON public.broadcast_runs AS RESTRICTIVE FOR ALL TO authenticated
USING ((select public.sub_admin_allows(ARRAY['notifications']))) WITH CHECK ((select public.sub_admin_allows(ARRAY['notifications'])));
CREATE POLICY "Sub admins need Notifications tab" ON public.broadcast_deliveries AS RESTRICTIVE FOR ALL TO authenticated
USING ((select public.sub_admin_allows(ARRAY['notifications']))) WITH CHECK ((select public.sub_admin_allows(ARRAY['notifications'])));
CREATE POLICY "Sub admins need Notifications tab" ON public.scheduled_broadcasts AS RESTRICTIVE FOR ALL TO authenticated
USING ((select public.sub_admin_allows(ARRAY['notifications']))) WITH CHECK ((select public.sub_admin_allows(ARRAY['notifications'])));

CREATE POLICY "Sub admins need Email Assistant tab" ON public.ai_emails AS RESTRICTIVE FOR ALL TO authenticated
USING ((select public.sub_admin_allows(ARRAY['email-assistant']))) WITH CHECK ((select public.sub_admin_allows(ARRAY['email-assistant'])));
CREATE POLICY "Sub admins need Email Assistant tab" ON public.ai_draft_replies AS RESTRICTIVE FOR ALL TO authenticated
USING ((select public.sub_admin_allows(ARRAY['email-assistant']))) WITH CHECK ((select public.sub_admin_allows(ARRAY['email-assistant'])));
CREATE POLICY "Sub admins need Email Assistant tab" ON public.ai_email_logs AS RESTRICTIVE FOR ALL TO authenticated
USING ((select public.sub_admin_allows(ARRAY['email-assistant']))) WITH CHECK ((select public.sub_admin_allows(ARRAY['email-assistant'])));

-- Payment Activity for sub admins: no amounts, only whether it ended in a successful payment.
CREATE OR REPLACE FUNCTION public.payment_activity_without_amounts(_event_type text DEFAULT NULL)
RETURNS TABLE (
  id uuid, user_id uuid, user_email text, user_name text, event_type text, product_type text,
  article_id uuid, article_title text, article_reference text, payment_gateway text,
  created_at timestamptz, paid boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.user_role)
     OR NOT public.sub_admin_allows(ARRAY['payment-activity']) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT a.id, a.user_id, a.user_email, a.user_name, a.event_type, a.product_type,
         a.article_id, a.article_title, a.article_reference, a.payment_gateway, a.created_at,
         CASE
           WHEN a.event_type = 'cart_visit' THEN NULL
           WHEN a.article_id IS NOT NULL THEN EXISTS (
             SELECT 1 FROM public.payments p
             WHERE p.user_id = a.user_id AND p.payment_status = 'success'
               AND (a.article_id = ANY (p.article_ids)
                    OR (jsonb_typeof(p.payment_items) = 'array' AND EXISTS (
                      SELECT 1 FROM jsonb_array_elements(p.payment_items) i WHERE i->>'articleId' = a.article_id::text))))
           ELSE EXISTS (
             SELECT 1 FROM public.payments p
             WHERE p.user_id = a.user_id AND p.payment_status = 'success'
               AND p.created_at >= a.created_at - interval '10 minutes'
               AND (a.product_type IS NULL
                    OR jsonb_typeof(p.payment_items) IS DISTINCT FROM 'array'
                    OR jsonb_array_length(p.payment_items) = 0
                    OR EXISTS (SELECT 1 FROM jsonb_array_elements(p.payment_items) i WHERE i->>'type' = a.product_type)))
         END
  FROM public.payment_activity a
  WHERE _event_type IS NULL OR a.event_type = _event_type
  ORDER BY a.created_at DESC
  LIMIT 500;
END $$;
REVOKE EXECUTE ON FUNCTION public.payment_activity_without_amounts(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payment_activity_without_amounts(text) TO authenticated, service_role;