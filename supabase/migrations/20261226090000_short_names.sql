-- Members see each other by first name and last initial only (Lazi, 2026-12-22).
-- The masked views already shortened last_name and full_name, but display_name
-- (often the full name, for example on imported and legacy profiles) and the legacy
-- referrer_name went through unchanged, so the directory showed full names.
-- Admins and moderators still see full names to manage members.

CREATE OR REPLACE FUNCTION public.short_person_name(_first text, _last text, _display text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN coalesce(btrim(_first), '') <> '' THEN
      btrim(_first) || CASE WHEN coalesce(btrim(_last), '') <> '' THEN ' ' || left(btrim(_last), 1) || '.' ELSE '' END
    WHEN coalesce(btrim(_display), '') <> '' THEN (
      SELECT CASE WHEN cardinality(w) > 1 THEN w[1] || ' ' || left(w[cardinality(w)], 1) || '.' ELSE w[1] END
      FROM (SELECT regexp_split_to_array(btrim(_display), '\s+') AS w) s)
    ELSE NULL END
$$;

CREATE OR REPLACE VIEW public.public_profiles WITH (security_invoker = off) AS
SELECT id, user_id,
  CASE WHEN has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) THEN display_name
       WHEN auth.uid() IS NOT NULL THEN short_person_name(first_name, last_name, display_name) ELSE NULL::text END AS display_name,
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
  directory_removed_at,
  goals, offers, seeking, here_for,
  growing_skills, help_ways
FROM profiles
WHERE auth.uid() IS NOT NULL
  AND (directory_removed_at IS NULL OR user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));
ALTER VIEW public.public_profiles SET (security_invoker = off);
REVOKE SELECT ON public.public_profiles FROM anon;

CREATE OR REPLACE VIEW public.public_legacy_members AS
SELECT
  id,
  CASE WHEN auth.uid() IS NOT NULL THEN first_name ELSE NULL END AS first_name,
  CASE
    WHEN public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'moderator') THEN last_name
    WHEN auth.uid() IS NOT NULL AND last_name IS NOT NULL AND last_name <> '' THEN left(last_name, 1) || '.'
    ELSE NULL
  END AS last_name,
  CASE
    WHEN public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'moderator') THEN display_name
    WHEN auth.uid() IS NOT NULL THEN public.short_person_name(first_name, last_name, display_name)
    ELSE NULL
  END AS display_name,
  headline,
  bio,
  avatar_url,
  location_city,
  location_country,
  member_type,
  join_date,
  referral_count,
  CASE
    WHEN public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'moderator') THEN referrer_name
    ELSE public.short_person_name(NULL, NULL, referrer_name)
  END AS referrer_name,
  created_at
FROM legacy_members
WHERE auth.uid() IS NOT NULL;
ALTER VIEW public.public_legacy_members SET (security_invoker = off);
REVOKE SELECT ON public.public_legacy_members FROM anon;

-- Names in chat, suggestions and work groups: same rule when only a display name exists.
CREATE OR REPLACE FUNCTION public.member_short_name(_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(short_person_name(p.first_name, p.last_name, p.display_name), 'A member')
  FROM profiles p WHERE p.user_id = _user_id
$$;
