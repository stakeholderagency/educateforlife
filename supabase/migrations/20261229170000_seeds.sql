-- Seeds: a balance for every member, earned by helping others.
--
-- 1. seed_settings       confirmations a session needs, days until an admin steps in
-- 2. seed_activities     what earns Seeds, how many, and who confirms it
-- 3. seed_claims         "I did this": confirmed by the people who benefited
--      member    the one member who was helped (1-on-1, such as mentoring)
--      audience  the people who took part, through a link the member shares
--      admin     an admin
--    An admin can always decide instead, and can overrule any decision.
-- 4. seed_confirmations  who in an audience confirmed
-- 5. seed_entries        the ledger. A balance is the sum of its rows and is never stored
--                        anywhere else. Rows are only added, by the functions below.

-- 1. Settings (one row) ----------------------------------------------------------------
CREATE TABLE public.seed_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  audience_confirmations integer NOT NULL DEFAULT 3 CHECK (audience_confirmations BETWEEN 1 AND 100),
  admin_after_days integer NOT NULL DEFAULT 7 CHECK (admin_after_days BETWEEN 1 AND 90)
);
INSERT INTO public.seed_settings DEFAULT VALUES;
REVOKE ALL ON public.seed_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.seed_settings TO authenticated;
GRANT ALL ON public.seed_settings TO service_role;
ALTER TABLE public.seed_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read the Seeds settings" ON public.seed_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins edit the Seeds settings" ON public.seed_settings FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 2. Activities ----------------------------------------------------------------------
CREATE TABLE public.seed_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  seeds integer CHECK (seeds BETWEEN 1 AND 100000),   -- NULL = not decided, members don't see it
  confirm_by text NOT NULL DEFAULT 'admin' CHECK (confirm_by IN ('member', 'audience', 'admin')),
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.seed_activities FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.seed_activities TO authenticated;
GRANT ALL ON public.seed_activities TO service_role;
ALTER TABLE public.seed_activities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see activities that earn Seeds; admins see all"
  ON public.seed_activities FOR SELECT TO authenticated
  USING ((active AND seeds IS NOT NULL) OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins add activities" ON public.seed_activities FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins edit activities" ON public.seed_activities FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.seed_activities (title, description, confirm_by, sort) VALUES
  ('Facilitate a session', 'You led a Townhall session or another live conversation for members.', 'audience', 10),
  ('Offer mentoring', 'You gave another member your time and experience, one to one.', 'member', 20),
  ('Review a document', 'You read another member''s work and gave feedback they could use.', 'member', 25),
  ('Host a workshop', 'You taught members something you know.', 'audience', 30),
  ('Lead a work group meetup', 'You brought your work group together and moved its work forward.', 'audience', 40),
  ('Welcome a new member', 'You invited someone who joined, or helped a new member get started.', 'member', 50),
  ('Share a useful resource', 'You shared a recording, guide or tool that other members can use.', 'admin', 60);

-- 3. Claims --------------------------------------------------------------------------
CREATE TABLE public.seed_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES public.seed_activities(id),
  -- As they were when the member sent it: a later change never alters a claim.
  activity_title text NOT NULL,
  seeds integer NOT NULL CHECK (seeds > 0),
  happened_on date NOT NULL,
  details text NOT NULL CHECK (char_length(btrim(details)) BETWEEN 10 AND 1000),
  confirm_by text NOT NULL CHECK (confirm_by IN ('member', 'audience', 'admin')),
  beneficiary_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,   -- 'member' only
  participants integer CHECK (participants BETWEEN 1 AND 10000),      -- 'audience' only
  confirmations_needed integer,
  confirmations integer NOT NULL DEFAULT 0,
  admin_due_at timestamptz NOT NULL,                                  -- from then on an admin decides
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'withdrawn')),
  -- Who decided: the member who benefited or an admin. Empty when an audience did.
  reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  decision_message text CHECK (char_length(decision_message) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seed_claims_user_idx ON public.seed_claims (user_id, created_at DESC);
CREATE INDEX seed_claims_pending_idx ON public.seed_claims (admin_due_at) WHERE status = 'pending';
CREATE INDEX seed_claims_beneficiary_idx ON public.seed_claims (beneficiary_id) WHERE status = 'pending';
REVOKE ALL ON public.seed_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seed_claims TO authenticated;
GRANT ALL ON public.seed_claims TO service_role;
ALTER TABLE public.seed_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Claims: sender, member asked to confirm, admins"
  ON public.seed_claims FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR beneficiary_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 4. Audience confirmations --------------------------------------------------------------
CREATE TABLE public.seed_confirmations (
  claim_id uuid NOT NULL REFERENCES public.seed_claims(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (claim_id, user_id)
);
REVOKE ALL ON public.seed_confirmations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seed_confirmations TO authenticated;
GRANT ALL ON public.seed_confirmations TO service_role;
ALTER TABLE public.seed_confirmations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their own confirmations; admins see all"
  ON public.seed_confirmations FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 5. Ledger --------------------------------------------------------------------------
CREATE TABLE public.seed_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount <> 0),        -- above 0 earned, below 0 used
  description text NOT NULL CHECK (char_length(description) <= 200),
  claim_id uuid REFERENCES public.seed_claims(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seed_entries_user_idx ON public.seed_entries (user_id, id DESC);
REVOKE ALL ON public.seed_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seed_entries TO authenticated;
GRANT ALL ON public.seed_entries TO service_role;
ALTER TABLE public.seed_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their own Seeds; admins see all"
  ON public.seed_entries FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 6. Functions -----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_seed_balance()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(amount), 0)::bigint FROM seed_entries WHERE user_id = auth.uid()
$$;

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
  ELSE _participants := NULL; END IF;
  -- One at a time per member, so the limit below holds.
  PERFORM pg_advisory_xact_lock(hashtext('claim_seeds:' || _me::text));
  IF (SELECT count(*) FROM seed_claims WHERE user_id = _me AND status = 'pending') >= 10 THEN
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

CREATE OR REPLACE FUNCTION public.withdraw_seed_claim(_claim_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE seed_claims SET status = 'withdrawn' WHERE id = _claim_id AND user_id = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_pending'; END IF;
END $$;

-- Internal: the only place a claim is decided and Seeds move. Callers check who may do it.
CREATE OR REPLACE FUNCTION public.settle_seed_claim(_claim_id uuid, _approve boolean, _reviewer uuid, _message text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c seed_claims; _new text := CASE WHEN _approve THEN 'approved' ELSE 'declined' END;
BEGIN
  SELECT * INTO _c FROM seed_claims WHERE id = _claim_id FOR UPDATE;
  IF NOT FOUND OR _approve IS NULL OR _c.status IN ('withdrawn', _new) THEN RAISE EXCEPTION 'not_open'; END IF;
  UPDATE seed_claims SET status = _new, reviewer_id = _reviewer, reviewed_at = now(), decision_message = _message
   WHERE id = _claim_id;
  IF _approve THEN
    INSERT INTO seed_entries (user_id, amount, description, claim_id, created_by)
    VALUES (_c.user_id, _c.seeds, _c.activity_title, _c.id, _reviewer);
    PERFORM notify(_c.user_id, 'seeds_earned', 'You earned ' || _c.seeds || ' Seeds',
      coalesce(_message, 'Thank you: ' || _c.activity_title), '/me');
  ELSE
    IF _c.status = 'approved' THEN   -- overruled: take the Seeds back with a new row
      INSERT INTO seed_entries (user_id, amount, description, claim_id, created_by)
      VALUES (_c.user_id, -_c.seeds, 'Reversed: ' || _c.activity_title, _c.id, _reviewer);
    END IF;
    PERFORM notify(_c.user_id, 'seeds_declined', 'Your Seeds request was not confirmed',
      coalesce(_message, _c.activity_title), '/me');
  END IF;
END $$;

-- What the confirm page shows. Audience claims open for any member with the link.
CREATE OR REPLACE FUNCTION public.seed_claim_to_confirm(_claim_id uuid)
RETURNS TABLE (claimant_id uuid, claimant_name text, activity_title text, details text, happened_on date, seeds integer,
               status text, confirm_by text, is_mine boolean, confirmed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.user_id, member_short_name(c.user_id), c.activity_title, c.details, c.happened_on, c.seeds, c.status, c.confirm_by,
         c.user_id = auth.uid(),
         EXISTS (SELECT 1 FROM seed_confirmations x WHERE x.claim_id = c.id AND x.user_id = auth.uid())
  FROM seed_claims c
  WHERE c.id = _claim_id AND c.status <> 'withdrawn' AND is_active_member(auth.uid())
    AND (c.user_id = auth.uid() OR c.beneficiary_id = auth.uid() OR c.confirm_by = 'audience')
$$;

-- The people who benefited answer. A member confirms or declines; an audience can only confirm.
CREATE OR REPLACE FUNCTION public.answer_seed_claim(_claim_id uuid, _confirm boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _c seed_claims;
BEGIN
  IF _me IS NULL OR NOT is_active_member(_me) THEN RAISE EXCEPTION 'not_a_member'; END IF;
  SELECT * INTO _c FROM seed_claims WHERE id = _claim_id FOR UPDATE;
  IF NOT FOUND OR _c.user_id = _me THEN RAISE EXCEPTION 'not_allowed'; END IF;
  IF _c.status <> 'pending' THEN RAISE EXCEPTION 'not_open'; END IF;
  IF _c.confirm_by = 'member' AND _c.beneficiary_id = _me THEN
    PERFORM settle_seed_claim(_claim_id, _confirm, _me, NULL);
  ELSIF _c.confirm_by = 'audience' AND _confirm THEN
    INSERT INTO seed_confirmations (claim_id, user_id) VALUES (_claim_id, _me) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN; END IF;
    UPDATE seed_claims SET confirmations = confirmations + 1 WHERE id = _claim_id RETURNING * INTO _c;
    IF _c.confirmations >= _c.confirmations_needed THEN PERFORM settle_seed_claim(_claim_id, true, NULL, NULL); END IF;
  ELSE
    RAISE EXCEPTION 'not_allowed';
  END IF;
END $$;

-- An admin decides, at any time, also against an earlier decision.
CREATE OR REPLACE FUNCTION public.review_seed_claim(_claim_id uuid, _approve boolean, _message text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  PERFORM settle_seed_claim(_claim_id, _approve, auth.uid(), nullif(btrim(coalesce(_message, '')), ''));
END $$;

REVOKE ALL ON FUNCTION public.settle_seed_claim(uuid, boolean, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.my_seed_balance(), public.claim_seeds(uuid, date, text, uuid, integer),
  public.withdraw_seed_claim(uuid), public.seed_claim_to_confirm(uuid), public.answer_seed_claim(uuid, boolean),
  public.review_seed_claim(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_seed_balance(), public.claim_seeds(uuid, date, text, uuid, integer),
  public.withdraw_seed_claim(uuid), public.seed_claim_to_confirm(uuid), public.answer_seed_claim(uuid, boolean),
  public.review_seed_claim(uuid, boolean, text) TO authenticated;
