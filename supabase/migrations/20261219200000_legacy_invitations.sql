-- Invitations for legacy members to activate an account on the new platform.
--
-- An admin sends an invite from the member directory (edge function
-- `legacy-invite`, mail through Brevo). The email carries a personal link with a
-- random token; only its SHA-256 hash is stored here. Opening the link and
-- pressing "Activate" calls the edge function, which runs
-- activate_legacy_invitation() as service_role: it makes sure an auth account
-- exists for the legacy email, copies the legacy record into the profile, marks
-- the profile as a Legacy account and removes the legacy row (the same claim the
-- sign-up flow in ProfileSetup does).

-- 1) Legacy flag on profiles (lifelong Legacy privileges hang off this) -------
ALTER TABLE public.profiles
  ADD COLUMN is_legacy_member boolean NOT NULL DEFAULT false,
  ADD COLUMN legacy_activated_at timestamptz;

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
    NEW.is_legacy_member := OLD.is_legacy_member;
    NEW.legacy_activated_at := OLD.legacy_activated_at;
  END IF;
  RETURN NEW;
END;
$$;

-- 2) Invitations -----------------------------------------------------------
CREATE TABLE public.legacy_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- SET NULL: the legacy row is deleted when the account is activated.
  legacy_member_id uuid REFERENCES public.legacy_members(id) ON DELETE SET NULL,
  email text NOT NULL,
  member_name text,
  token_hash text NOT NULL UNIQUE,
  subject text NOT NULL,
  body text NOT NULL,
  sent_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '60 days',
  brevo_message_id text,
  revoked_at timestamptz,      -- set when a newer invite replaces this one
  accepted_at timestamptz,
  accepted_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX legacy_invitations_member_idx ON public.legacy_invitations (legacy_member_id);

ALTER TABLE public.legacy_invitations ENABLE ROW LEVEL SECURITY;

-- Admins read them (invite status in the directory). Writes go only through the
-- edge function with the service role; tokens are never readable (hash only).
CREATE POLICY "Admins can view legacy invitations"
  ON public.legacy_invitations FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

REVOKE ALL ON public.legacy_invitations FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.legacy_invitations FROM authenticated;

-- 3) Activation (service_role only) ----------------------------------------
-- Copies the legacy record into the member's profile. Values the member already
-- has on their profile win; empty ones are filled from the legacy record.
CREATE OR REPLACE FUNCTION public.activate_legacy_invitation(_invitation_id uuid, _user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inv public.legacy_invitations;
  l public.legacy_members;
BEGIN
  SELECT * INTO inv FROM public.legacy_invitations WHERE id = _invitation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invitation_not_found'; END IF;
  IF inv.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'already_activated'; END IF;

  IF inv.legacy_member_id IS NOT NULL THEN
    SELECT * INTO l FROM public.legacy_members WHERE id = inv.legacy_member_id;
  END IF;

  IF l.id IS NOT NULL THEN
    UPDATE public.profiles p SET
      first_name       = COALESCE(NULLIF(p.first_name, ''), l.first_name),
      last_name        = COALESCE(NULLIF(p.last_name, ''), l.last_name),
      display_name     = COALESCE(NULLIF(p.display_name, ''), l.display_name),
      full_name        = COALESCE(NULLIF(p.full_name, ''), NULLIF(btrim(COALESCE(l.first_name, '') || ' ' || COALESCE(l.last_name, '')), '')),
      headline         = COALESCE(NULLIF(p.headline, ''), l.headline),
      bio              = COALESCE(NULLIF(p.bio, ''), l.bio),
      avatar_url       = COALESCE(NULLIF(p.avatar_url, ''), l.avatar_url),
      location_city    = COALESCE(NULLIF(p.location_city, ''), l.location_city),
      location_country = COALESCE(NULLIF(p.location_country, ''), l.location_country),
      member_type      = COALESCE(p.member_type, l.member_type),
      join_date        = COALESCE(l.join_date, p.join_date),
      referrer_email   = COALESCE(p.referrer_email, l.referrer_email),
      referrer_name    = COALESCE(NULLIF(p.referrer_name, ''), l.referrer_name),
      referral_count   = GREATEST(p.referral_count, l.referral_count)
    WHERE p.user_id = _user_id;
  END IF;

  UPDATE public.profiles SET
    is_legacy_member = true,
    legacy_activated_at = COALESCE(legacy_activated_at, now()),
    onboarding_completed = true
  WHERE user_id = _user_id;

  UPDATE public.legacy_invitations
    SET accepted_at = now(), accepted_user_id = _user_id
    WHERE id = _invitation_id;
  -- Other open invites for the same member can no longer be used.
  UPDATE public.legacy_invitations
    SET revoked_at = now()
    WHERE id <> _invitation_id AND lower(email) = lower(inv.email)
      AND accepted_at IS NULL AND revoked_at IS NULL;

  IF l.id IS NOT NULL THEN
    DELETE FROM public.legacy_members WHERE id = l.id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_legacy_invitation(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_legacy_invitation(uuid, uuid) TO service_role;
