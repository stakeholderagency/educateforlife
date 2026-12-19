-- Membership tiers and the Builders application.
--
-- Every member is in the same profiles table. Tier 1 (Pathways) is the default;
-- Tier 2 (Builders) is reached only through an accepted application. Members can
-- never set their own tier: the profile trigger keeps it for non-admins, and the
-- only way to change it is review_builder_application(), which checks for admin.

-- 1) Tier on every member ---------------------------------------------------
CREATE TYPE public.membership_tier AS ENUM ('pathways', 'builders');

ALTER TABLE public.profiles
  ADD COLUMN membership_tier public.membership_tier NOT NULL DEFAULT 'pathways',
  ADD COLUMN builder_since timestamptz;

CREATE OR REPLACE FUNCTION public.protect_profile_audit_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    NEW.referral_count := OLD.referral_count;
    NEW.join_date := OLD.join_date;
    NEW.referrer_email := OLD.referrer_email;
    NEW.referrer_name := OLD.referrer_name;
    NEW.membership_tier := OLD.membership_tier;
    NEW.builder_since := OLD.builder_since;
  END IF;
  RETURN NEW;
END;
$$;

-- 2) Applications ----------------------------------------------------------
CREATE TYPE public.builder_application_status AS ENUM
  ('submitted', 'in_review', 'accepted', 'declined', 'withdrawn');

CREATE TABLE public.builder_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status public.builder_application_status NOT NULL DEFAULT 'submitted',

  -- Outside-in: who you serve and their problem
  who_you_serve text NOT NULL CHECK (length(btrim(who_you_serve)) BETWEEN 10 AND 2000),
  problem text NOT NULL CHECK (length(btrim(problem)) BETWEEN 10 AND 2000),
  listening_so_far text CHECK (length(listening_so_far) <= 2000),
  first_offer text CHECK (length(first_offer) <= 2000),
  venture_stage text NOT NULL DEFAULT 'idea'
    CHECK (venture_stage IN ('idea', 'listening', 'piloting', 'paying_clients')),

  -- Constellation and Crew
  strengths text NOT NULL CHECK (length(btrim(strengths)) BETWEEN 10 AND 2000),
  crew_needs text CHECK (length(crew_needs) <= 2000),
  crew_status text NOT NULL DEFAULT 'match_me'
    CHECK (crew_status IN ('match_me', 'partial_crew', 'full_crew')),
  crew_members text CHECK (length(crew_members) <= 1000),
  focus_skills text[] NOT NULL DEFAULT '{}' CHECK (cardinality(focus_skills) <= 10),

  -- Commitment and teaching
  hours_per_week integer CHECK (hours_per_week BETWEEN 1 AND 80),
  will_teach boolean NOT NULL DEFAULT false,
  teach_topic text CHECK (length(teach_topic) <= 500),
  links text CHECK (length(links) <= 1000),

  -- Agreement to the "we grow when you grow" principle on /programs
  revenue_share_ack boolean NOT NULL CHECK (revenue_share_ack),
  contact_email text,

  -- Review (set only through review_builder_application)
  reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text,          -- internal, admins only in the UI
  decision_message text,     -- shown to the applicant

  submitted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX builder_applications_user_idx ON public.builder_applications (user_id);
CREATE INDEX builder_applications_status_idx ON public.builder_applications (status, submitted_at);
-- One open application per member at a time.
CREATE UNIQUE INDEX builder_applications_one_open
  ON public.builder_applications (user_id) WHERE status IN ('submitted', 'in_review');

GRANT SELECT, INSERT, UPDATE ON public.builder_applications TO authenticated;
GRANT ALL ON public.builder_applications TO service_role;
ALTER TABLE public.builder_applications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Applicants read their own; admins and moderators read all"
  ON public.builder_applications FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'moderator')
  );

CREATE POLICY "Members submit their own application"
  ON public.builder_applications FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Applicants edit or withdraw an application not yet reviewed"
  ON public.builder_applications FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND status = 'submitted')
  WITH CHECK (user_id = auth.uid() AND status IN ('submitted', 'withdrawn'));

-- Guard fields the applicant must not set, and check eligibility on submit.
CREATE OR REPLACE FUNCTION public.guard_builder_application()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p record;
BEGIN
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

    INSERT INTO public.user_consents (user_id, consent_type, version)
    VALUES (NEW.user_id, 'builders_revenue_share', 'v0.1')
    ON CONFLICT (user_id, consent_type, version) DO NOTHING;
  ELSIF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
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
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_builder_application_trg
  BEFORE INSERT OR UPDATE ON public.builder_applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_builder_application();

-- 3) Review --------------------------------------------------------------
-- Admins move an application to in_review, accepted or declined. Accepting makes
-- the member a Builder; nothing else changes the tier.
CREATE OR REPLACE FUNCTION public.review_builder_application(
  _application_id uuid,
  _status public.builder_application_status,
  _decision_message text DEFAULT NULL,
  _review_note text DEFAULT NULL
)
RETURNS public.builder_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  app public.builder_applications;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('in_review', 'accepted', 'declined') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO app FROM public.builder_applications WHERE id = _application_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF app.status NOT IN ('submitted', 'in_review') THEN
    RAISE EXCEPTION 'already_decided' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.builder_applications
     SET status = _status,
         reviewer_id = auth.uid(),
         reviewed_at = CASE WHEN _status IN ('accepted', 'declined') THEN now() ELSE reviewed_at END,
         decision_message = COALESCE(_decision_message, decision_message),
         review_note = COALESCE(_review_note, review_note)
   WHERE id = _application_id
   RETURNING * INTO app;

  IF _status = 'accepted' THEN
    UPDATE public.profiles
       SET membership_tier = 'builders',
           builder_since = COALESCE(builder_since, now())
     WHERE user_id = app.user_id;
  END IF;

  RETURN app;
END;
$$;

REVOKE ALL ON FUNCTION public.review_builder_application(uuid, public.builder_application_status, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_builder_application(uuid, public.builder_application_status, text, text) TO authenticated;
