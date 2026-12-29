-- Seeds for scheduled activities, and paying the Builders Path B fee with Seeds.
--
-- 1. An event can request Seeds (seed_activity_id). Empty = the organiser opted out:
--    nobody is asked and no Seeds are earned.
-- 2. event_call_joins  who entered the video call of an event, so the question goes to
--    the people who really took part.
-- 3. ask_event_seeds() runs every minute. Five minutes before the end it opens one claim
--    for the organiser and asks every participant. The approval rules are those of any
--    audience claim (20261229170000_seeds.sql).
-- 4. builder_fee_payments  each row pays one month of Path B. Seeds are the only way to
--    pay so far.

-- 1. The organiser's choice ------------------------------------------------------------
ALTER TABLE public.community_events
  ADD COLUMN seed_activity_id uuid REFERENCES public.seed_activities(id) ON DELETE SET NULL;
ALTER TABLE public.seed_claims
  ADD COLUMN event_id uuid UNIQUE REFERENCES public.community_events(id) ON DELETE SET NULL;  -- one claim per event

CREATE OR REPLACE FUNCTION public.event_end(_starts timestamptz, _ends timestamptz)
RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(_ends, _starts + interval '2 hours') $$;

-- 2. Who joined the call ---------------------------------------------------------------
CREATE TABLE public.event_call_joins (
  event_id uuid NOT NULL REFERENCES public.community_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
-- Nobody reads this through the API; only the functions below use it.
REVOKE ALL ON public.event_call_joins FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.event_call_joins TO service_role;
ALTER TABLE public.event_call_joins ENABLE ROW LEVEL SECURITY;

-- Called when a member enters a video room. Returns the event taking place there, if any.
CREATE OR REPLACE FUNCTION public.join_event_call(_team_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _event uuid;
BEGIN
  IF NOT is_active_member(auth.uid()) THEN RETURN NULL; END IF;
  IF _team_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM community_team_members WHERE team_id = _team_id AND user_id = auth.uid()) THEN RETURN NULL; END IF;
  SELECT e.id INTO _event FROM community_events e
   WHERE now() BETWEEN e.starts_at - interval '15 minutes' AND event_end(e.starts_at, e.ends_at)
     AND ((_team_id IS NULL AND e.location_kind = 'townhall') OR (e.location_kind = 'group' AND e.team_id = _team_id))
   -- Back to back events: the one that has started wins over the one about to.
   ORDER BY (e.starts_at <= now()) DESC, e.starts_at DESC LIMIT 1;
  IF _event IS NOT NULL THEN
    INSERT INTO event_call_joins (event_id, user_id) VALUES (_event, auth.uid()) ON CONFLICT DO NOTHING;
  END IF;
  RETURN _event;
END $$;

-- 3. Ask the participants --------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ask_event_seeds()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _e record; _people uuid[]; _claim uuid; _s seed_settings; _p uuid; _asked integer := 0;
BEGIN
  SELECT * INTO _s FROM seed_settings;
  FOR _e IN
    SELECT e.id, e.title, e.starts_at, e.location_kind, e.created_by, a.id AS activity_id, a.title AS activity, a.seeds
      FROM community_events e
      JOIN seed_activities a ON a.id = e.seed_activity_id AND a.active AND a.seeds IS NOT NULL AND a.confirm_by = 'audience'
     WHERE e.starts_at <= now()
       AND event_end(e.starts_at, e.ends_at) - interval '5 minutes' <= now()
       AND event_end(e.starts_at, e.ends_at) > now() - interval '2 days'
       AND is_active_member(e.created_by)
       AND NOT EXISTS (SELECT 1 FROM seed_claims c WHERE c.event_id = e.id)
       FOR UPDATE OF e SKIP LOCKED
  LOOP
    -- In our own video rooms: who entered the call. Elsewhere: who said they were going.
    SELECT array_agg(x.user_id) INTO _people FROM (
      SELECT j.user_id FROM event_call_joins j
       WHERE j.event_id = _e.id AND _e.location_kind IN ('townhall', 'group')
      UNION
      SELECT t.user_id FROM community_event_attendees t
       WHERE t.event_id = _e.id AND t.status = 'going' AND _e.location_kind NOT IN ('townhall', 'group')
    ) x WHERE x.user_id <> _e.created_by AND is_active_member(x.user_id);
    CONTINUE WHEN _people IS NULL;   -- nobody took part (yet)

    INSERT INTO seed_claims (user_id, activity_id, activity_title, seeds, happened_on, details, confirm_by,
                             participants, confirmations_needed, admin_due_at, event_id)
    VALUES (_e.created_by, _e.activity_id, _e.activity, _e.seeds, (_e.starts_at AT TIME ZONE 'UTC')::date,
            'Event: ' || _e.title, 'audience', least(cardinality(_people), 10000),
            least(_s.audience_confirmations, ceil(cardinality(_people) / 2.0)::int),
            now() + make_interval(days => _s.admin_after_days), _e.id)
    RETURNING id INTO _claim;
    FOREACH _p IN ARRAY _people LOOP
      PERFORM notify(_p, 'seeds_confirm', 'Was "' || _e.title || '" valuable to you?',
        member_short_name(_e.created_by) || ' earns Seeds if the people who took part say yes.', '/seeds/confirm/' || _claim);
    END LOOP;
    _asked := _asked + 1;
  END LOOP;
  RETURN _asked;
END $$;

-- The question for a member who is still in the call: the claim to confirm, or nothing.
CREATE OR REPLACE FUNCTION public.event_seed_question(_event_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id FROM seed_claims c
   WHERE c.event_id = _event_id AND c.status = 'pending' AND c.user_id <> auth.uid()
     AND EXISTS (SELECT 1 FROM event_call_joins j WHERE j.event_id = _event_id AND j.user_id = auth.uid())
     AND NOT EXISTS (SELECT 1 FROM seed_confirmations x WHERE x.claim_id = c.id AND x.user_id = auth.uid())
$$;

-- As before, plus: not for a scheduled activity, and event claims don't use up the limit.
CREATE OR REPLACE FUNCTION public.claim_seeds(
  _activity_id uuid, _happened_on date, _details text, _beneficiary_id uuid DEFAULT NULL, _participants integer DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _a seed_activities; _s seed_settings; _id uuid; _admin uuid;
BEGIN
  IF _me IS NULL OR NOT is_active_member(_me) THEN RAISE EXCEPTION 'not_a_member'; END IF;
  SELECT * INTO _a FROM seed_activities WHERE id = _activity_id AND active AND seeds IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'activity_unavailable'; END IF;
  -- A day of slack: it may already be tomorrow where the member is.
  IF _happened_on IS NULL OR _happened_on > current_date + 1 OR _happened_on < current_date - 366 THEN
    RAISE EXCEPTION 'bad_date';
  END IF;
  IF _a.confirm_by = 'member' THEN
    IF _beneficiary_id IS NULL OR _beneficiary_id = _me OR NOT is_active_member(_beneficiary_id)
       OR is_blocked_pair(_me, _beneficiary_id) THEN RAISE EXCEPTION 'bad_beneficiary'; END IF;
  ELSE _beneficiary_id := NULL; END IF;
  IF _a.confirm_by = 'audience' THEN
    IF coalesce(_participants, 0) NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'bad_participants'; END IF;
    -- For a scheduled activity the organiser's choice there decides, so it can't be claimed by hand too.
    IF EXISTS (SELECT 1 FROM community_events e WHERE e.created_by = _me
                AND (e.starts_at AT TIME ZONE 'UTC')::date = _happened_on AND e.starts_at <= now()) THEN
      RAISE EXCEPTION 'scheduled_event';
    END IF;
  ELSE _participants := NULL; END IF;
  -- One at a time per member, so the limit below holds.
  PERFORM pg_advisory_xact_lock(hashtext('claim_seeds:' || _me::text));
  IF (SELECT count(*) FROM seed_claims WHERE user_id = _me AND status = 'pending' AND event_id IS NULL) >= 10 THEN
    RAISE EXCEPTION 'too_many_pending';
  END IF;
  SELECT * INTO _s FROM seed_settings;
  INSERT INTO seed_claims (user_id, activity_id, activity_title, seeds, happened_on, details, confirm_by,
                           beneficiary_id, participants, confirmations_needed, admin_due_at)
  VALUES (_me, _a.id, _a.title, _a.seeds, _happened_on, btrim(_details), _a.confirm_by, _beneficiary_id, _participants,
          -- Half of a small group is enough.
          CASE WHEN _a.confirm_by = 'audience' THEN least(_s.audience_confirmations, ceil(_participants / 2.0)::int) END,
          CASE WHEN _a.confirm_by = 'admin' THEN now() ELSE now() + make_interval(days => _s.admin_after_days) END)
  RETURNING id INTO _id;
  IF _a.confirm_by = 'member' THEN
    PERFORM notify(_beneficiary_id, 'seeds_confirm', member_short_name(_me) || ' asks you to confirm: ' || _a.title,
      left(btrim(_details), 140), '/seeds/confirm/' || _id);
  ELSIF _a.confirm_by = 'admin' THEN
    FOR _admin IN SELECT user_id FROM user_roles WHERE role = 'admin' AND user_id <> _me LOOP
      PERFORM notify(_admin, 'seeds_claim', 'Seeds to confirm: ' || _a.title, left(btrim(_details), 140), '/admin/seeds');
    END LOOP;
  END IF;
  RETURN _id;
END $$;

-- 4. Path B fee ------------------------------------------------------------------------
CREATE TABLE public.builder_fee_payments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end > period_start),   -- first day that is not paid
  monthly_fee numeric(10, 2) NOT NULL,
  currency text NOT NULL,
  seeds integer NOT NULL CHECK (seeds > 0),
  seed_entry_id bigint NOT NULL UNIQUE REFERENCES public.seed_entries(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, period_start)
);
REVOKE ALL ON public.builder_fee_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.builder_fee_payments TO authenticated;
GRANT ALL ON public.builder_fee_payments TO service_role;
ALTER TABLE public.builder_fee_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their own fee payments; admins see all"
  ON public.builder_fee_payments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- The fee of the signed-in Path B member; no row for anyone else. The fee is the one they
-- agreed to when they applied. The Seeds rate is today's, unless the currency changed since.
CREATE OR REPLACE FUNCTION public.my_builder_fee()
RETURNS TABLE (monthly_fee numeric, currency text, seeds integer, paid_until date, next_start date, next_end date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH app AS (
    SELECT a.path, a.terms_id FROM builder_applications a JOIN profiles p ON p.user_id = a.user_id
     WHERE a.user_id = auth.uid() AND a.status = 'accepted' AND p.membership_tier = 'builders'
     ORDER BY a.reviewed_at DESC NULLS LAST LIMIT 1
  ), cur AS (SELECT * FROM builder_terms ORDER BY id DESC LIMIT 1
  ), fee AS (
    SELECT CASE WHEN t.monthly_fee IS NOT NULL THEN t.monthly_fee ELSE cur.monthly_fee END AS amount,
           CASE WHEN t.monthly_fee IS NOT NULL THEN t.currency ELSE cur.currency END AS currency,
           CASE WHEN t.monthly_fee IS NOT NULL AND t.currency <> cur.currency THEN t.seeds_per_unit ELSE cur.seeds_per_unit END AS rate
      FROM app LEFT JOIN builder_terms t ON t.id = app.terms_id LEFT JOIN cur ON true
     WHERE app.path = 'independent'
  ), paid AS (SELECT max(period_end) AS until FROM builder_fee_payments WHERE user_id = auth.uid())
  SELECT fee.amount, fee.currency, ceil(fee.amount * fee.rate)::integer, paid.until,
         greatest(paid.until, current_date),
         (greatest(paid.until, current_date) + interval '1 month')::date
    FROM fee, paid
$$;

-- Pays one month. _seeds is the price the member saw: if it changed, nothing is taken.
CREATE OR REPLACE FUNCTION public.pay_builder_fee_with_seeds(_seeds integer)
RETURNS date LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _f record; _entry bigint;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'not_path_b'; END IF;
  -- One payment at a time per member, so Seeds are never spent twice.
  PERFORM pg_advisory_xact_lock(hashtext('spend_seeds:' || _me::text));
  SELECT * INTO _f FROM my_builder_fee();
  IF NOT FOUND THEN RAISE EXCEPTION 'not_path_b'; END IF;
  IF _f.seeds IS NULL OR _f.seeds <= 0 THEN RAISE EXCEPTION 'no_price'; END IF;
  IF _seeds IS DISTINCT FROM _f.seeds THEN RAISE EXCEPTION 'price_changed'; END IF;
  IF _f.next_start > current_date + 31 THEN RAISE EXCEPTION 'paid_ahead'; END IF;
  IF my_seed_balance() < _f.seeds THEN RAISE EXCEPTION 'not_enough_seeds'; END IF;
  INSERT INTO seed_entries (user_id, amount, description, created_by)
  VALUES (_me, -_f.seeds, 'Builders Path B, ' || to_char(_f.next_start, 'FMDD Mon YYYY') || ' to ' || to_char(_f.next_end, 'FMDD Mon YYYY'), _me)
  RETURNING id INTO _entry;
  INSERT INTO builder_fee_payments (user_id, period_start, period_end, monthly_fee, currency, seeds, seed_entry_id)
  VALUES (_me, _f.next_start, _f.next_end, _f.monthly_fee, _f.currency, _f.seeds, _entry);
  RETURN _f.next_end;
END $$;

REVOKE ALL ON FUNCTION public.ask_event_seeds() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.join_event_call(uuid), public.event_seed_question(uuid), public.my_builder_fee(),
  public.pay_builder_fee_with_seeds(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_event_call(uuid), public.event_seed_question(uuid), public.my_builder_fee(),
  public.pay_builder_fee_with_seeds(integer) TO authenticated;

DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('ask-event-seeds', '* * * * *', 'SELECT public.ask_event_seeds()');
  END IF;
END $do$;
