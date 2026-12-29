-- Admins can edit every member's profile, including the email address (Lazi, 2026-12-29).
--
--  * Profile, work and interests: admins write the tables directly (RLS below), the same
--    way they already could for legacy_members. Members still write only their own rows.
--  * Email: login emails live in auth.users, which only the service role can change, and
--    a new address must also reach email_contacts, Brevo and open Legacy invitations.
--    So emails are changed only by the member-account edge function (admin_set_email).

-- 1) Admin write access ---------------------------------------------------------------
CREATE POLICY "Admins can update all profiles" ON public.profiles FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can manage member work" ON public.member_work FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can manage member interests" ON public.member_interests FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- Photos: members upload into their own folder, admins into any folder of the bucket.
CREATE POLICY "Admins can upload member avatars" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND public.has_role(auth.uid(), 'admin'::app_role));

-- 2) The login details of one member, for admins --------------------------------------
CREATE OR REPLACE FUNCTION public.admin_member_account(_user_id uuid)
RETURNS TABLE (email text, last_sign_in_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'admins_only';
  END IF;
  RETURN QUERY SELECT u.email::text, u.last_sign_in_at FROM auth.users u WHERE u.id = _user_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_member_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_member_account(uuid) TO authenticated;

-- 3) New email for a legacy member (service role only) --------------------------------
-- Returns 'changed', 'unchanged', 'not_found', 'has_account' or 'used_by_legacy'.
-- An open invitation would create the account with the old address, so it stops working;
-- the admin sends a new one. Its row follows the new address so that "Decline" in the old
-- email still removes this member. member_emails keeps where it was really sent.
CREATE OR REPLACE FUNCTION public.set_legacy_email(_legacy_id uuid, _email text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  e text := lower(btrim(_email));
  old text;
BEGIN
  SELECT lower(btrim(coalesce(email, ''))) INTO old FROM legacy_members WHERE id = _legacy_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF old = e THEN RETURN 'unchanged'; END IF;
  IF user_id_by_email(e) IS NOT NULL THEN RETURN 'has_account'; END IF;
  IF EXISTS (SELECT 1 FROM legacy_members WHERE lower(btrim(email)) = e AND id <> _legacy_id) THEN
    RETURN 'used_by_legacy';
  END IF;
  UPDATE legacy_members SET email = e WHERE id = _legacy_id;
  UPDATE legacy_invitations SET email = e, revoked_at = coalesce(revoked_at, now())
    WHERE legacy_member_id = _legacy_id AND accepted_at IS NULL AND declined_at IS NULL;
  RETURN 'changed';
END $$;
REVOKE EXECUTE ON FUNCTION public.set_legacy_email(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_legacy_email(uuid, text) TO service_role;
