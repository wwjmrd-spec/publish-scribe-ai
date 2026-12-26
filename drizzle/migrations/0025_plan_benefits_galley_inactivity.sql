ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS inactivity_warning_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS inactivity_warning_status text,
  ADD COLUMN IF NOT EXISTS galley_last_reminder_at timestamptz,
  ADD COLUMN IF NOT EXISTS galley_deadline_extended_at timestamptz;

CREATE INDEX IF NOT EXISTS articles_inactivity_warning_idx ON public.articles (inactivity_warning_sent_at) WHERE inactivity_warning_sent_at IS NOT NULL;

CREATE TABLE public.plan_article_benefits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  article_id uuid NOT NULL UNIQUE REFERENCES public.articles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('short_free','long_paid','long_free')),
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX plan_article_benefits_user_idx ON public.plan_article_benefits (user_id, created_at DESC);
CREATE INDEX plan_article_benefits_payment_idx ON public.plan_article_benefits (payment_id);
GRANT SELECT ON public.plan_article_benefits TO authenticated;
GRANT ALL ON public.plan_article_benefits TO service_role;
ALTER TABLE public.plan_article_benefits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners and admins read plan benefits" ON public.plan_article_benefits
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin'::user_role)));

CREATE OR REPLACE FUNCTION public.record_plan_article_benefits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
BEGIN
  IF NEW.payment_status = 'success'::payment_status
     AND (TG_OP = 'INSERT' OR OLD.payment_status IS DISTINCT FROM NEW.payment_status)
     AND jsonb_typeof(NEW.payment_items) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(NEW.payment_items) LOOP
      IF v_item->>'type' = 'article_fee'
         AND v_item->>'plan_benefit' IN ('short_free','long_paid','long_free')
         AND v_item->>'articleId' ~* '^[0-9a-f-]{36}$' THEN
        INSERT INTO public.plan_article_benefits (user_id, article_id, kind, payment_id)
        VALUES (NEW.user_id, (v_item->>'articleId')::uuid, v_item->>'plan_benefit', NEW.id)
        ON CONFLICT (article_id) DO NOTHING;
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.record_plan_article_benefits() FROM public, anon, authenticated;

CREATE TRIGGER trg_record_plan_article_benefits
AFTER INSERT OR UPDATE OF payment_status ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.record_plan_article_benefits();

CREATE OR REPLACE FUNCTION public.extend_galley_deadline(p_article_id uuid, p_date date)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
  v_status article_status;
  v_sent timestamptz;
  v_deadline timestamptz;
  v_new timestamptz;
BEGIN
  SELECT author_id, status, galley_proof_sent_at, galley_proof_deadline
    INTO v_owner, v_status, v_sent, v_deadline
  FROM public.articles WHERE id = p_article_id;

  IF v_owner IS NULL THEN RAISE EXCEPTION 'Article not found'; END IF;
  IF auth.uid() IS DISTINCT FROM v_owner AND NOT public.has_role(auth.uid(), 'admin'::user_role) THEN
    RAISE EXCEPTION 'permission denied';
  END IF;
  IF v_status <> 'galley_proof_sent'::article_status THEN
    RAISE EXCEPTION 'The deadline can only be extended while the galley proof awaits your review';
  END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'Invalid date'; END IF;

  -- End of the chosen day, India time.
  v_new := ((p_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') - interval '1 minute';
  IF v_new <= now() OR (v_deadline IS NOT NULL AND v_new <= v_deadline)
     OR v_new > COALESCE(v_sent, now()) + interval '9 days' + interval '1 day' THEN
    RAISE EXCEPTION 'Invalid date';
  END IF;

  UPDATE public.articles
  SET galley_proof_deadline = v_new,
      galley_deadline_extended_at = now()
  WHERE id = p_article_id;
  RETURN v_new;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.extend_galley_deadline(uuid, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.extend_galley_deadline(uuid, date) TO authenticated, service_role;