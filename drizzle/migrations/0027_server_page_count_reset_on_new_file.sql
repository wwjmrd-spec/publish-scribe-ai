CREATE OR REPLACE FUNCTION public.protect_server_page_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trusted boolean := auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin'::user_role);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_trusted THEN NEW.server_page_count := NULL; END IF;
    RETURN NEW;
  END IF;
  IF NOT v_trusted THEN
    NEW.server_page_count := OLD.server_page_count;
  END IF;
  -- A new manuscript file must be counted again unless a trusted caller set a new count with it.
  IF NEW.document_url IS DISTINCT FROM OLD.document_url
     AND NEW.server_page_count IS NOT DISTINCT FROM OLD.server_page_count THEN
    NEW.server_page_count := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.protect_server_page_count() FROM public, anon, authenticated;