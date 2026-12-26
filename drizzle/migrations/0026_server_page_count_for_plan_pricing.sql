ALTER TABLE public.articles ADD COLUMN IF NOT EXISTS server_page_count integer;

CREATE OR REPLACE FUNCTION public.protect_server_page_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Service-role and database jobs have no auth.uid(); admins may correct it.
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin'::user_role) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.server_page_count := NULL;
  ELSE
    -- A new manuscript file must be counted again by the server.
    IF NEW.document_url IS DISTINCT FROM OLD.document_url THEN
      NEW.server_page_count := NULL;
    ELSE
      NEW.server_page_count := OLD.server_page_count;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.protect_server_page_count() FROM public, anon, authenticated;

CREATE TRIGGER trg_protect_server_page_count
BEFORE INSERT OR UPDATE ON public.articles
FOR EACH ROW EXECUTE FUNCTION public.protect_server_page_count();