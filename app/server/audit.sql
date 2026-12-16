-- Schema setup grants no table privileges to the app. In single-login mode,
-- migrate.js allows only trigger inserts through a forced row policy.
ALTER TABLE public.records ADD COLUMN IF NOT EXISTS audit_state text;
CREATE TABLE IF NOT EXISTS public.financial_audit(
  sequence_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL, occurred_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  operation text NOT NULL, kind text NOT NULL, record_id text NOT NULL,
  source text NOT NULL, request_id uuid, transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
  previous jsonb, current_value jsonb
);
CREATE INDEX IF NOT EXISTS financial_audit_history ON public.financial_audit(user_id,occurred_at DESC);
REVOKE ALL ON public.financial_audit FROM PUBLIC,centlet_app;
ALTER TABLE public.financial_audit ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.audit_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $audit$
DECLARE
  a jsonb; b jsonb; uid uuid; category text; identifier text;
  origin text := coalesce(nullif(current_setting('centlet.source',true),''),'manual');
BEGIN
  uid := coalesce(NEW.user_id,OLD.user_id);
  IF TG_TABLE_NAME='records' THEN
    IF TG_OP='UPDATE' AND OLD.fingerprint=NEW.fingerprint THEN RETURN NULL; END IF;
    category := coalesce(NEW.kind,OLD.kind);
    identifier := coalesce(NEW.id,OLD.id);
    IF TG_OP<>'INSERT' THEN
      a := jsonb_build_object('fingerprint',OLD.fingerprint,'sealed',OLD.audit_state);
    END IF;
    IF TG_OP<>'DELETE' THEN
      IF NEW.audit_state IS NULL THEN RAISE EXCEPTION 'Missing audit snapshot'; END IF;
      b := jsonb_build_object('fingerprint',NEW.fingerprint,'sealed',NEW.audit_state);
    END IF;
  ELSE
    category := 'preferences';
    identifier := uid::text;
    IF TG_OP<>'INSERT' THEN
      a := jsonb_build_object('currency',OLD.settings->'currency','theme',OLD.settings->'theme',
        'budget',OLD.settings->'budgetEnabled','income',OLD.settings->'incomeEnabled','messages',OLD.messages,'plan',OLD.copy_plan,'connected',OLD.telegram IS NOT NULL);
    END IF;
    IF TG_OP<>'DELETE' THEN
      b := jsonb_build_object('currency',NEW.settings->'currency','theme',NEW.settings->'theme',
        'budget',NEW.settings->'budgetEnabled','income',NEW.settings->'incomeEnabled','messages',NEW.messages,'plan',NEW.copy_plan,'connected',NEW.telegram IS NOT NULL);
    END IF;
    IF a IS NOT DISTINCT FROM b THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO public.financial_audit(user_id,operation,kind,record_id,source,request_id,previous,current_value)
    VALUES(uid,TG_OP,category,identifier,origin,nullif(current_setting('centlet.request',true),'')::uuid,a,b);
  RETURN NULL;
END $audit$;
REVOKE ALL ON FUNCTION public.audit_change() FROM PUBLIC,centlet_app;
GRANT EXECUTE ON FUNCTION public.audit_change() TO CURRENT_USER;
DROP TRIGGER IF EXISTS ledger_history ON public.records;
CREATE TRIGGER ledger_history AFTER INSERT OR UPDATE OR DELETE ON public.records
FOR EACH ROW EXECUTE FUNCTION public.audit_change();
DROP TRIGGER IF EXISTS settings_history ON public.preferences;
CREATE TRIGGER settings_history AFTER INSERT OR UPDATE OF settings,messages,copy_plan,telegram OR DELETE ON public.preferences
FOR EACH ROW EXECUTE FUNCTION public.audit_change();
