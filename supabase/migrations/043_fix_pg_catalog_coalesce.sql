-- =============================================
-- Migration 043: Repair handle_new_user and recompute_event_balance
--
-- Migration 038 wrote pg_catalog.coalesce(...) and pg_catalog.nullif(...).
-- COALESCE and NULLIF are SQL syntax, not functions, so those calls compile but
-- fail when they run:
--   ERROR: function pg_catalog.coalesce(...) does not exist
-- Effect once 038 is applied: every signup fails, and so does every insert,
-- edit or delete of a transaction that belongs to an event.
--
-- Only those calls change. The search_path pins from 038 and the EXECUTE
-- grants from 041 are kept (CREATE OR REPLACE preserves grants).
-- Re-runnable.
-- =============================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_full_name TEXT;
  v_course TEXT;
  v_year TEXT;
  v_year_num INTEGER;
  v_enroll_yr INTEGER;
BEGIN
  v_full_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    'COE Student'
  );
  v_course := NEW.raw_user_meta_data->>'course';
  v_year := NEW.raw_user_meta_data->>'year_level';

  v_year_num := COALESCE(
    NULLIF(pg_catalog.regexp_replace(v_year, '[^0-9]', '', 'g'), '')::INTEGER,
    1
  );
  v_enroll_yr := 2026 - (v_year_num - 1);

  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    role,
    course,
    year_level,
    enrollment_year,
    is_verified
  )
  VALUES (
    NEW.id,
    NEW.email,
    v_full_name,
    'student',
    v_course,
    v_year,
    v_enroll_yr,
    FALSE
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = EXCLUDED.email,
    full_name = CASE
      WHEN public.profiles.full_name = 'COE Member' OR public.profiles.full_name = 'COE Student'
      THEN EXCLUDED.full_name
      ELSE public.profiles.full_name
    END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION public.recompute_event_balance(target_event_id UUID)
RETURNS VOID AS $$
BEGIN
  IF target_event_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.events e
  SET remaining_budget =
      e.allocated_budget
      + COALESCE((
          SELECT pg_catalog.sum(t.amount) FROM public.transactions t
          WHERE t.event_id = e.id
            AND ((t.type = 'transfer' AND t.direction = 'in') OR t.type = 'allocation')
        ), 0)
      - COALESCE((
          SELECT pg_catalog.sum(t.amount) FROM public.transactions t
          WHERE t.event_id = e.id
            AND (t.type = 'transfer' AND t.direction = 'out')
        ), 0)
      - COALESCE((
          SELECT pg_catalog.sum(t.amount) FROM public.transactions t
          WHERE t.event_id = e.id
            AND t.type = 'expense'
            AND t.use_allocation = true
        ), 0),
      updated_at = pg_catalog.now()
  WHERE e.id = target_event_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
