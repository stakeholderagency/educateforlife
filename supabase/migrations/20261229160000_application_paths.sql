-- The Builders application asks which path: A (co-creator, revenue share) or
-- B (independent, monthly fee). It also keeps which version of the terms the
-- applicant saw, so a later price change never alters what somebody agreed to.

ALTER TABLE public.builder_applications
  ADD COLUMN path text NOT NULL DEFAULT 'co_creator'
    CHECK (path IN ('co_creator', 'independent')),
  ADD COLUMN membership_fee_ack boolean NOT NULL DEFAULT false,
  -- NULL = no amounts had been set when the member applied.
  ADD COLUMN terms_id bigint REFERENCES public.builder_terms(id);

-- Each path needs its own agreement; Path B no longer needs the revenue share.
ALTER TABLE public.builder_applications
  DROP CONSTRAINT builder_applications_revenue_share_ack_check,
  ALTER COLUMN revenue_share_ack SET DEFAULT false,
  ADD CONSTRAINT builder_applications_path_ack_check CHECK (
    (path = 'co_creator' AND revenue_share_ack) OR (path = 'independent' AND membership_fee_ack)
  );

-- The current terms for a signed-in member who is applying. Unlike
-- public_builder_terms(), this ignores show_on_site: an applicant must see what
-- they agree to.
CREATE OR REPLACE FUNCTION public.current_builder_terms()
RETURNS TABLE (id bigint, revenue_share_percent numeric, monthly_fee numeric, currency text, seeds_per_unit numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, t.revenue_share_percent, t.monthly_fee, t.currency, t.seeds_per_unit
    FROM public.builder_terms t ORDER BY t.id DESC LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_builder_terms() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_builder_terms() TO authenticated;

-- Same guard as before, plus: the terms must be the current ones, and the
-- consent logged is the one for the chosen path.
CREATE OR REPLACE FUNCTION public.guard_builder_application()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p record;
  by_applicant boolean;
BEGIN
  by_applicant := TG_OP = 'INSERT'
    OR (auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'));

  IF TG_OP = 'INSERT' THEN
    SELECT membership_tier, onboarding_completed INTO p
      FROM public.profiles WHERE user_id = NEW.user_id;
    IF p IS NULL OR NOT p.onboarding_completed THEN
      RAISE EXCEPTION 'profile_incomplete' USING ERRCODE = 'P0001';
    END IF;
    IF p.membership_tier = 'builders' THEN
      RAISE EXCEPTION 'already_builder' USING ERRCODE = 'P0001';
    END IF;
    NEW.status := 'submitted';
    NEW.submitted_at := now();
    NEW.reviewer_id := NULL;
    NEW.reviewed_at := NULL;
    NEW.review_note := NULL;
    NEW.decision_message := NULL;
    NEW.contact_email := COALESCE(auth.jwt() ->> 'email', NEW.contact_email);
  ELSIF by_applicant THEN
    -- Applicant edits: review fields, identity and dates stay as they were.
    NEW.user_id := OLD.user_id;
    NEW.reviewer_id := OLD.reviewer_id;
    NEW.reviewed_at := OLD.reviewed_at;
    NEW.review_note := OLD.review_note;
    NEW.decision_message := OLD.decision_message;
    NEW.contact_email := OLD.contact_email;
    NEW.submitted_at := OLD.submitted_at;
    NEW.created_at := OLD.created_at;
  END IF;

  IF by_applicant AND (
    TG_OP = 'INSERT'
    OR NEW.path IS DISTINCT FROM OLD.path
    OR NEW.terms_id IS DISTINCT FROM OLD.terms_id
  ) THEN
    -- NULL is allowed: the form showed no amounts.
    IF NEW.terms_id IS NOT NULL
       AND NEW.terms_id IS DISTINCT FROM (SELECT max(t.id) FROM public.builder_terms t) THEN
      RAISE EXCEPTION 'terms_changed' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.user_consents (user_id, consent_type, version)
    VALUES (
      NEW.user_id,
      CASE WHEN NEW.path = 'independent' THEN 'builders_membership_fee' ELSE 'builders_revenue_share' END,
      'v0.1'
    )
    ON CONFLICT (user_id, consent_type, version) DO NOTHING;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
