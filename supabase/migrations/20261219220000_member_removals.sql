-- Removing members from the directory, and the admin list of removed members.
--
-- A member leaves the directory when they unsubscribe from our emails (or report
-- spam), decline their Legacy invitation, or delete their account. Each case adds
-- a row to removed_members (name + email for admins). remove_member() does the work
-- and is called only by edge functions (service role):
--   brevo-webhook   -> 'unsubscribed' / 'spam_report'
--   legacy-invite   -> 'declined_invitation'
--   member-account  -> 'account_deleted' (records first, then deletes the auth user)
-- A legacy row is moved out (snapshot kept, row deleted). A signed-up member keeps
-- their account but their profile is hidden from other members.

-- 1) Profiles: directory removal flag (admin / service role only) -------------
ALTER TABLE public.profiles
  ADD COLUMN directory_removed_at timestamptz,
  ADD COLUMN directory_removed_reason text;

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
    NEW.directory_removed_at := OLD.directory_removed_at;
    NEW.directory_removed_reason := OLD.directory_removed_reason;
  END IF;
  RETURN NEW;
END;
$$;

-- 2) Directory view: hide removed members from everyone but themselves and admins,
--    and expose the Legacy flag for the "Active" / "Legacy" badges. Same columns as
--    before, new ones appended; still security_invoker = off on purpose (CLAUDE.md).
CREATE OR REPLACE VIEW public.public_profiles WITH (security_invoker = off) AS
SELECT id, user_id,
  CASE WHEN has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) THEN display_name
       WHEN auth.uid() IS NOT NULL THEN display_name ELSE NULL::text END AS display_name,
  CASE WHEN has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) THEN full_name
       WHEN auth.uid() IS NOT NULL THEN COALESCE(first_name, ''::text) ||
         CASE WHEN last_name IS NOT NULL AND last_name <> ''::text THEN (' '::text || "left"(last_name, 1)) || '.'::text ELSE ''::text END
       ELSE NULL::text END AS full_name,
  CASE WHEN auth.uid() IS NOT NULL THEN first_name ELSE NULL::text END AS first_name,
  CASE WHEN has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) THEN last_name
       WHEN auth.uid() IS NOT NULL AND last_name IS NOT NULL AND last_name <> ''::text THEN "left"(last_name, 1) || '.'::text
       ELSE NULL::text END AS last_name,
  headline, bio, avatar_url, location_city, location_country, member_type, onboarding_completed, join_date,
  referral_count, timezone, languages, skills, mission_statement, looking_for, offering, linkedin_url, website_url,
  created_at, updated_at, intro_video_url,
  is_legacy_member,
  directory_removed_at
FROM profiles
WHERE auth.uid() IS NOT NULL
  AND (directory_removed_at IS NULL OR user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));

ALTER VIEW public.public_profiles SET (security_invoker = off);
REVOKE SELECT ON public.public_profiles FROM anon;

-- 3) Removed members (admin list) ---------------------------------------------
CREATE TABLE public.removed_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reason text NOT NULL CHECK (reason IN ('unsubscribed', 'spam_report', 'declined_invitation', 'account_deleted')),
  name text,
  email text,
  user_id uuid,              -- no FK: the account may be deleted
  legacy_member_id uuid,     -- no FK: the legacy row is deleted
  legacy_snapshot jsonb,     -- the legacy row as it was, so it could be restored
  removed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX removed_members_email_idx ON public.removed_members (lower(email));

ALTER TABLE public.removed_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can view removed members"
  ON public.removed_members FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
REVOKE ALL ON public.removed_members FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.removed_members FROM authenticated;

-- 4) Invitations and email status: declined ------------------------------------
ALTER TABLE public.legacy_invitations ADD COLUMN declined_at timestamptz;

ALTER TABLE public.email_contacts DROP CONSTRAINT IF EXISTS email_contacts_legacy_status_check;
ALTER TABLE public.email_contacts ADD CONSTRAINT email_contacts_legacy_status_check
  CHECK (legacy_status IN ('invited', 'activated', 'declined'));

-- 5) remove_member(): one place for every removal (service role only) ---------
-- Returns what was removed: 'legacy', 'profile', 'already' or 'not_found'.
CREATE OR REPLACE FUNCTION public.remove_member(_email text, _reason text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e text := lower(btrim(_email));
  l public.legacy_members;
  uid uuid;
  p public.profiles;
BEGIN
  IF e IS NULL OR e = '' THEN RETURN 'not_found'; END IF;

  SELECT * INTO l FROM public.legacy_members WHERE lower(email) = e LIMIT 1;
  IF l.id IS NOT NULL THEN
    INSERT INTO public.removed_members (reason, name, email, legacy_member_id, legacy_snapshot)
    VALUES (_reason,
            COALESCE(NULLIF(l.display_name, ''), NULLIF(btrim(COALESCE(l.first_name, '') || ' ' || COALESCE(l.last_name, '')), '')),
            e, l.id, to_jsonb(l));
    UPDATE public.legacy_invitations SET revoked_at = now()
      WHERE lower(email) = e AND accepted_at IS NULL AND revoked_at IS NULL;
    DELETE FROM public.legacy_members WHERE id = l.id;
    RETURN 'legacy';
  END IF;

  SELECT id INTO uid FROM auth.users WHERE lower(email) = e LIMIT 1;
  IF uid IS NULL THEN RETURN 'not_found'; END IF;
  SELECT * INTO p FROM public.profiles WHERE user_id = uid;

  IF _reason <> 'account_deleted' AND p.directory_removed_at IS NOT NULL THEN RETURN 'already'; END IF;

  INSERT INTO public.removed_members (reason, name, email, user_id)
  VALUES (_reason,
          COALESCE(NULLIF(p.display_name, ''), NULLIF(p.full_name, ''),
                   NULLIF(btrim(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), '')),
          e, uid);
  UPDATE public.profiles
    SET directory_removed_at = now(), directory_removed_reason = _reason
    WHERE user_id = uid;
  RETURN 'profile';
END;
$$;

REVOKE ALL ON FUNCTION public.remove_member(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_member(text, text) TO service_role;
