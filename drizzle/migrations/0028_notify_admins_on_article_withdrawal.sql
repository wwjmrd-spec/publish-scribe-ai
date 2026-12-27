CREATE OR REPLACE FUNCTION public.notify_admins_on_article_withdrawal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'withdrawn' AND OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    SELECT DISTINCT ur.user_id, 'Article Withdrawn',
      'Article "' || NEW.title || '" (' || NEW.reference_number || ') by ' || COALESCE(NULLIF(NEW.author_name, ''), 'the author') || ' has been withdrawn.',
      'warning', '/admin/articles/' || NEW.id::text
    FROM public.user_roles ur WHERE ur.role = 'admin';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_admins_on_article_withdrawal() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER notify_admins_on_article_withdrawal_trigger
AFTER UPDATE OF status ON public.articles FOR EACH ROW
WHEN (NEW.status = 'withdrawn' AND OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.notify_admins_on_article_withdrawal();