CREATE TABLE public.sub_admin_permissions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  allowed_tabs text[] NOT NULL DEFAULT '{}',
  can_edit boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.sub_admin_permissions TO authenticated;
GRANT ALL ON public.sub_admin_permissions TO service_role;
ALTER TABLE public.sub_admin_permissions ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_sub_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.sub_admin_permissions WHERE user_id = _user_id)
$$;

CREATE OR REPLACE FUNCTION public.is_full_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_user_id, 'admin'::public.user_role) AND NOT public.is_sub_admin(_user_id)
$$;

-- True for everyone except a view-only sub admin.
CREATE OR REPLACE FUNCTION public.sub_admin_can_write()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT can_edit FROM public.sub_admin_permissions WHERE user_id = auth.uid()), true)
$$;

-- True for everyone except a sub admin who has none of the given tabs.
CREATE OR REPLACE FUNCTION public.sub_admin_allows(_tabs text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT allowed_tabs && _tabs FROM public.sub_admin_permissions WHERE user_id = auth.uid()), true)
$$;

REVOKE EXECUTE ON FUNCTION public.is_sub_admin(uuid), public.is_full_admin(uuid), public.sub_admin_can_write(), public.sub_admin_allows(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_sub_admin(uuid), public.is_full_admin(uuid), public.sub_admin_can_write(), public.sub_admin_allows(text[]) TO authenticated, service_role;

CREATE POLICY "Own row or main admin can read sub admin permissions"
ON public.sub_admin_permissions FOR SELECT TO authenticated
USING (user_id = (select auth.uid()) OR (select public.is_full_admin((select auth.uid()))));

-- Sub admins never manage roles.
CREATE POLICY "Sub admins cannot insert roles" ON public.user_roles AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (NOT (select public.is_sub_admin((select auth.uid()))));
CREATE POLICY "Sub admins cannot update roles" ON public.user_roles AS RESTRICTIVE FOR UPDATE TO authenticated
USING (NOT (select public.is_sub_admin((select auth.uid()))));
CREATE POLICY "Sub admins cannot delete roles" ON public.user_roles AS RESTRICTIVE FOR DELETE TO authenticated
USING (NOT (select public.is_sub_admin((select auth.uid()))));

-- View-only sub admins cannot change data.
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
      AND c.relname NOT IN ('notifications','bug_reports','chat_conversations','chat_messages','sub_admin_permissions','user_roles')
  LOOP
    EXECUTE format('CREATE POLICY "View-only sub admins cannot insert" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((select public.sub_admin_can_write()))', t);
    EXECUTE format('CREATE POLICY "View-only sub admins cannot update" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING ((select public.sub_admin_can_write()))', t);
    EXECUTE format('CREATE POLICY "View-only sub admins cannot delete" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING ((select public.sub_admin_can_write()))', t);
  END LOOP;
END $$;

-- Settings that belong to one tab need that tab.
CREATE POLICY "Sub admins need Fee Settings tab to insert" ON public.publication_fees AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((select public.sub_admin_allows(ARRAY['fees'])));
CREATE POLICY "Sub admins need Fee Settings tab to update" ON public.publication_fees AS RESTRICTIVE FOR UPDATE TO authenticated USING ((select public.sub_admin_allows(ARRAY['fees'])));
CREATE POLICY "Sub admins need Fee Settings tab to delete" ON public.publication_fees AS RESTRICTIVE FOR DELETE TO authenticated USING ((select public.sub_admin_allows(ARRAY['fees'])));

CREATE POLICY "Sub admins need Discount Codes tab to insert" ON public.discount_codes AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((select public.sub_admin_allows(ARRAY['discounts'])));
CREATE POLICY "Sub admins need Discount Codes tab to update" ON public.discount_codes AS RESTRICTIVE FOR UPDATE TO authenticated USING ((select public.sub_admin_allows(ARRAY['discounts'])));
CREATE POLICY "Sub admins need Discount Codes tab to delete" ON public.discount_codes AS RESTRICTIVE FOR DELETE TO authenticated USING ((select public.sub_admin_allows(ARRAY['discounts'])));

CREATE POLICY "Sub admins need Email Templates tab to insert" ON public.email_templates AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((select public.sub_admin_allows(ARRAY['email-templates'])));
CREATE POLICY "Sub admins need Email Templates tab to update" ON public.email_templates AS RESTRICTIVE FOR UPDATE TO authenticated USING ((select public.sub_admin_allows(ARRAY['email-templates'])));
CREATE POLICY "Sub admins need Email Templates tab to delete" ON public.email_templates AS RESTRICTIVE FOR DELETE TO authenticated USING ((select public.sub_admin_allows(ARRAY['email-templates'])));

CREATE POLICY "Sub admins need Reminders tab to insert" ON public.reminder_settings AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((select public.sub_admin_allows(ARRAY['reminders'])));
CREATE POLICY "Sub admins need Reminders tab to update" ON public.reminder_settings AS RESTRICTIVE FOR UPDATE TO authenticated USING ((select public.sub_admin_allows(ARRAY['reminders'])));
CREATE POLICY "Sub admins need Reminders tab to delete" ON public.reminder_settings AS RESTRICTIVE FOR DELETE TO authenticated USING ((select public.sub_admin_allows(ARRAY['reminders'])));

CREATE POLICY "Sub admins need Email Assistant tab" ON public.ai_email_settings AS RESTRICTIVE FOR ALL TO authenticated
USING ((select public.sub_admin_allows(ARRAY['email-assistant']))) WITH CHECK ((select public.sub_admin_allows(ARRAY['email-assistant'])));