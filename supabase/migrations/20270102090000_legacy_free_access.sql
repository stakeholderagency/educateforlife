-- Legacy members (Lazi, 2026-12-30): members who activated a legacy account join all community
-- activities at no charge, for life. They don't earn Seeds, and can still host and contribute.
--
-- 1. has_legacy_access()  the one question to ask. Anything that ever charges for a community
--                         activity must let these members in for free.
-- 2. No Seeds             no new claims, no approvals, and their events never request Seeds.
--                         Seeds they already have stay theirs.
-- 3. Becoming Legacy      open claims are withdrawn (kept, not deleted) and event requests end.
-- 4. Signing up with the email of a legacy record counts as activating it, like the invite does.

-- 1 -----------------------------------------------------------------------------------
CREATE FUNCTION public.has_legacy_access(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT p.is_legacy_member FROM profiles p WHERE p.user_id = _user_id), false)
$$;
REVOKE ALL ON FUNCTION public.has_legacy_access(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_legacy_access(uuid) TO service_role;

-- 2 -----------------------------------------------------------------------------------
CREATE FUNCTION public.no_seeds_for_legacy()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IN ('pending', 'approved') AND has_legacy_access(NEW.user_id) THEN
    IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION 'legacy_member'; END IF;
    -- A merge moved an open claim to a Legacy member.
    IF NEW.status = 'pending' THEN NEW.status := 'withdrawn'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER no_seeds_for_legacy BEFORE INSERT OR UPDATE OF status, user_id ON public.seed_claims
  FOR EACH ROW EXECUTE FUNCTION public.no_seeds_for_legacy();

CREATE FUNCTION public.no_event_seeds_for_legacy()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF has_legacy_access(NEW.created_by) THEN NEW.seed_activity_id := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER no_event_seeds_for_legacy BEFORE INSERT OR UPDATE OF seed_activity_id, created_by ON public.community_events
  FOR EACH ROW WHEN (NEW.seed_activity_id IS NOT NULL) EXECUTE FUNCTION public.no_event_seeds_for_legacy();

-- 3 -----------------------------------------------------------------------------------
CREATE FUNCTION public.end_seeds_for_legacy()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE seed_claims SET status = 'withdrawn' WHERE user_id = NEW.user_id AND status = 'pending';
  UPDATE community_events SET seed_activity_id = NULL WHERE created_by = NEW.user_id AND seed_activity_id IS NOT NULL
    AND event_end(starts_at, ends_at) > now() - interval '2 days';
  RETURN NEW;
END $$;
CREATE TRIGGER end_seeds_for_legacy AFTER UPDATE ON public.profiles
  FOR EACH ROW WHEN (NEW.is_legacy_member AND NOT OLD.is_legacy_member) EXECUTE FUNCTION public.end_seeds_for_legacy();

-- Members who are Legacy already.
UPDATE public.seed_claims SET status = 'withdrawn' WHERE status = 'pending' AND public.has_legacy_access(user_id);
UPDATE public.community_events SET seed_activity_id = NULL WHERE seed_activity_id IS NOT NULL AND public.has_legacy_access(created_by)
  AND public.event_end(starts_at, ends_at) > now() - interval '2 days';

-- 4 -----------------------------------------------------------------------------------
-- Unchanged, except that the Legacy columns may be set by another trigger (the one below),
-- never by the member's own update.
CREATE OR REPLACE FUNCTION public.protect_profile_audit_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    NEW.referral_count := OLD.referral_count;
    NEW.join_date := OLD.join_date;
    NEW.referrer_email := OLD.referrer_email;
    NEW.referrer_name := OLD.referrer_name;
    NEW.membership_tier := OLD.membership_tier;
    NEW.builder_since := OLD.builder_since;
    IF pg_trigger_depth() < 2 THEN
      NEW.is_legacy_member := OLD.is_legacy_member;
      NEW.legacy_activated_at := OLD.legacy_activated_at;
    END IF;
    NEW.directory_removed_at := OLD.directory_removed_at;
    NEW.directory_removed_reason := OLD.directory_removed_reason;
  END IF;
  RETURN NEW;
END $$;

-- Profile setup deletes the legacy record that has the member's own email, once it is copied.
CREATE FUNCTION public.legacy_record_claimed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = auth.uid() AND lower(u.email) = lower(btrim(OLD.email))) THEN
    UPDATE profiles SET is_legacy_member = true, legacy_activated_at = coalesce(legacy_activated_at, now()) WHERE user_id = auth.uid();
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER legacy_record_claimed AFTER DELETE ON public.legacy_members
  FOR EACH ROW EXECUTE FUNCTION public.legacy_record_claimed();

-- Members who were invited but signed up by themselves before this: their email shows it.
UPDATE public.profiles p SET is_legacy_member = true, legacy_activated_at = coalesce(p.legacy_activated_at, now())
FROM auth.users u JOIN public.email_contacts c ON c.email = lower(btrim(u.email))
WHERE p.user_id = u.id AND NOT p.is_legacy_member AND p.onboarding_completed AND c.legacy_status IN ('invited', 'activated')
  AND NOT EXISTS (SELECT 1 FROM public.legacy_members l WHERE lower(btrim(l.email)) = lower(btrim(u.email)));

REVOKE ALL ON FUNCTION public.no_seeds_for_legacy(), public.no_event_seeds_for_legacy(), public.end_seeds_for_legacy(),
  public.legacy_record_claimed() FROM PUBLIC, anon, authenticated;
