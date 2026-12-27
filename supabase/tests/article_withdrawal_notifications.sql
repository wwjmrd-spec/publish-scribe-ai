-- Run with a privileged SQL session. All test rows are rolled back.
BEGIN;
DO $$
DECLARE
  article_id uuid := gen_random_uuid();
  author_id uuid;
  test_title text := 'Withdrawal regression ' || article_id::text;
  admin_count integer;
  actual_count integer;
BEGIN
  SELECT p.id INTO STRICT author_id FROM public.profiles p
    WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role = 'admin') LIMIT 1;
  SELECT count(DISTINCT user_id) INTO admin_count FROM public.user_roles WHERE role = 'admin';
  IF admin_count = 0 THEN RAISE EXCEPTION 'Test requires an admin'; END IF;
  INSERT INTO public.articles (id, author_id, title, reference_number, status, automation_paused, allow_withdrawal)
    VALUES (article_id, author_id, test_title, '', 'submitted', true, true);
  UPDATE public.articles SET status = 'withdrawn' WHERE id = article_id;
  SELECT count(*) INTO actual_count FROM public.notifications n
    WHERE n.user_id = author_id AND n.title = 'Article Status Updated' AND position(test_title in n.message) > 0;
  IF actual_count <> 1 THEN RAISE EXCEPTION 'Expected one author withdrawal notification, got %', actual_count; END IF;
  SELECT count(*) INTO actual_count FROM public.notifications n
    WHERE n.title = 'Article Withdrawn' AND n.link = '/admin/articles/' || article_id::text
      AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = n.user_id AND r.role = 'admin');
  IF actual_count <> admin_count THEN RAISE EXCEPTION 'Expected % admin notifications, got %', admin_count, actual_count; END IF;
  UPDATE public.articles SET status = 'withdrawn' WHERE id = article_id;
  SELECT count(*) INTO actual_count FROM public.notifications n
    WHERE position(test_title in n.message) > 0 AND n.title IN ('Article Withdrawn', 'Article Status Updated');
  IF actual_count <> admin_count + 1 THEN RAISE EXCEPTION 'Repeated withdrawal created duplicate notifications'; END IF;
END;
$$;
ROLLBACK;