CREATE OR REPLACE FUNCTION public.claim_broadcast_deliveries() RETURNS SETOF public.broadcast_deliveries LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN
IF NOT pg_catalog.pg_try_advisory_xact_lock(781324911) THEN RETURN; END IF;
IF EXISTS (SELECT 1 FROM public.broadcast_deliveries WHERE status='sending') THEN RETURN; END IF;
RETURN QUERY WITH candidates AS (SELECT d.id FROM public.broadcast_deliveries d JOIN public.broadcast_runs r ON r.id=d.run_id WHERE d.status='pending' AND r.status IN ('queued','sending') ORDER BY d.created_at,d.id LIMIT 5 FOR UPDATE OF d SKIP LOCKED) UPDATE public.broadcast_deliveries d SET status='sending',claimed_at=now(),updated_at=now() FROM candidates c WHERE d.id=c.id RETURNING d.*;
END $$;
REVOKE ALL ON FUNCTION public.claim_broadcast_deliveries() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_broadcast_deliveries() TO service_role;