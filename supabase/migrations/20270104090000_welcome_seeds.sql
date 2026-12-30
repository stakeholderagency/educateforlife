-- 2 welcome Seeds for every member who is not Legacy (Lazi, 2026-12-30).
--
-- 1. seed_entries.welcome   marks the welcome Seeds; a member can have them only once. When two
--                           accounts are merged, the kept one's stay and the other's go.
-- 2. New members            get them when they complete their profile, which is when an account
--                           becomes a member. By then we know whether they are Legacy.
-- 3. Accounts of today      get them now, also those that haven't completed their profile yet.
--
-- Legacy = an activated Legacy account, or an account whose email still has a legacy record
-- waiting to be activated.

-- 1 -----------------------------------------------------------------------------------
ALTER TABLE public.seed_entries ADD COLUMN welcome boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX seed_entries_one_welcome ON public.seed_entries (user_id) WHERE welcome;

-- 2 -----------------------------------------------------------------------------------
CREATE FUNCTION public.give_welcome_seeds(_user_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO seed_entries (user_id, amount, description, welcome)
  SELECT u.id, 2, 'Welcome to EducateforLife', true FROM auth.users u
  WHERE u.id = _user_id AND NOT has_legacy_access(u.id)
    AND NOT EXISTS (SELECT 1 FROM legacy_members l WHERE lower(btrim(l.email)) = lower(btrim(u.email)))
  ON CONFLICT (user_id) WHERE welcome DO NOTHING
$$;

CREATE FUNCTION public.welcome_new_member()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM give_welcome_seeds(NEW.user_id);
  RETURN NULL;
END $$;
CREATE TRIGGER welcome_new_member_insert AFTER INSERT ON public.profiles
  FOR EACH ROW WHEN (NEW.onboarding_completed) EXECUTE FUNCTION public.welcome_new_member();
CREATE TRIGGER welcome_new_member_update AFTER UPDATE ON public.profiles
  FOR EACH ROW WHEN (NEW.onboarding_completed AND NOT OLD.onboarding_completed) EXECUTE FUNCTION public.welcome_new_member();

REVOKE ALL ON FUNCTION public.give_welcome_seeds(uuid), public.welcome_new_member() FROM PUBLIC, anon, authenticated;

-- 3 -----------------------------------------------------------------------------------
SELECT public.give_welcome_seeds(user_id) FROM public.profiles;
