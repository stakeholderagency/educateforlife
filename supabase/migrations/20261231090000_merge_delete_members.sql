-- Admins merge duplicate members and delete member records (Lazi, 2026-12-30).
--
-- Both run through the member-account edge function (admin_merge / admin_delete), which
-- checks the caller is an admin and keeps Brevo in step. The functions here are service
-- role only, and each one is a single transaction: either all of it happens or nothing.

-- 1) removed_members: two more reasons, where a merged record went, and who did it -----
ALTER TABLE public.removed_members DROP CONSTRAINT removed_members_reason_check;
ALTER TABLE public.removed_members ADD CONSTRAINT removed_members_reason_check CHECK (reason IN
  ('unsubscribed', 'spam_report', 'declined_invitation', 'account_deleted', 'deleted_by_admin', 'merged'));
ALTER TABLE public.removed_members
  ADD COLUMN merged_into_user_id uuid,     -- no FK, like the other ids here
  ADD COLUMN merged_into_legacy_id uuid,
  ADD COLUMN merged_emails text[],         -- every address the merged records had, also the kept one's
  ADD COLUMN removed_by uuid;              -- the admin, for deleted_by_admin and merged

-- 2) Login emails of all accounts, so admins can tell duplicates apart ------------------
CREATE OR REPLACE FUNCTION public.admin_member_emails()
RETURNS TABLE (user_id uuid, email text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'admins_only';
  END IF;
  RETURN QUERY SELECT u.id, u.email::text FROM auth.users u;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_member_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_member_emails() TO authenticated;

-- 3) Delete one record ------------------------------------------------------------------
-- Exactly one of _user_id / _legacy_id. Records it in removed_members, then deletes it; for an
-- account everything the member owns goes with it (cascade). Returns the email address.
CREATE OR REPLACE FUNCTION public.admin_delete_member(_user_id uuid, _legacy_id uuid, _admin uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l legacy_members; p profiles; e text;
BEGIN
  IF (_user_id IS NULL) = (_legacy_id IS NULL) THEN RAISE EXCEPTION 'bad_request'; END IF;

  IF _legacy_id IS NOT NULL THEN
    SELECT * INTO l FROM legacy_members WHERE id = _legacy_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    e := nullif(lower(btrim(l.email)), '');
    INSERT INTO removed_members (reason, name, email, legacy_member_id, legacy_snapshot, removed_by)
    VALUES ('deleted_by_admin',
            coalesce(nullif(l.display_name, ''), nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), '')),
            e, l.id, to_jsonb(l), _admin);
    UPDATE legacy_invitations SET revoked_at = now()
      WHERE legacy_member_id = l.id AND accepted_at IS NULL AND revoked_at IS NULL;
    DELETE FROM legacy_members WHERE id = l.id;
  ELSE
    IF _user_id = _admin THEN RAISE EXCEPTION 'own_account'; END IF;
    IF has_role(_user_id, 'admin'::app_role) THEN RAISE EXCEPTION 'is_admin'; END IF;
    SELECT lower(btrim(email)) INTO e FROM auth.users WHERE id = _user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    SELECT * INTO p FROM profiles WHERE user_id = _user_id;
    INSERT INTO removed_members (reason, name, email, user_id, removed_by)
    VALUES ('deleted_by_admin',
            coalesce(nullif(p.display_name, ''), nullif(p.full_name, ''), nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')),
            e, _user_id, _admin);
    DELETE FROM connection_requests WHERE from_user_id = _user_id OR to_user_id = _user_id;  -- no FK
    DELETE FROM auth.users WHERE id = _user_id;
  END IF;

  -- An unsubscribe or spam report outlives the record, so the address is never emailed again.
  DELETE FROM email_contacts WHERE email = e AND unsubscribed_at IS NULL AND spam_reported_at IS NULL;
  UPDATE email_contacts SET user_id = NULL, legacy_member_id = NULL WHERE email = e;
  RETURN e;
END $$;

-- 4) Move everything one account owns to another ----------------------------------------
-- Every foreign key to auth.users is followed, so tables added later are covered too. A row the
-- kept account already has (both joined the same group, both going to the same event) stays
-- behind and goes when the duplicate account is deleted.
CREATE OR REPLACE FUNCTION public.move_member_rows(_from uuid, _to uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; row_id tid; room record; other uuid; target uuid; k text;
BEGIN
  -- One-to-one chats are keyed by the two people in them.
  FOR room IN SELECT c.id, c.direct_key FROM chat_rooms c JOIN chat_room_members m ON m.room_id = c.id
              WHERE c.kind = 'direct' AND m.user_id = _from LOOP
    SELECT x::uuid INTO other FROM unnest(string_to_array(room.direct_key, ':')) x WHERE x <> _from::text;
    IF other = _to THEN  -- the person's chat with themselves
      DELETE FROM chat_rooms WHERE id = room.id;
      CONTINUE;
    END IF;
    k := least(other::text, _to::text) || ':' || greatest(other::text, _to::text);
    SELECT id INTO target FROM chat_rooms WHERE direct_key = k;
    IF target IS NULL THEN
      UPDATE chat_rooms SET direct_key = k WHERE id = room.id;
    ELSE
      UPDATE chat_messages SET room_id = target WHERE room_id = room.id;
      UPDATE chat_invites SET room_id = target WHERE room_id = room.id;
      DELETE FROM chat_rooms WHERE id = room.id;
    END IF;
  END LOOP;

  -- The kept account's current job stays the current one.
  IF EXISTS (SELECT 1 FROM member_work WHERE user_id = _to) THEN
    UPDATE member_work SET is_current = false WHERE user_id = _from;
  END IF;
  DELETE FROM member_interests a USING member_interests b
    WHERE a.user_id = _from AND b.user_id = _to AND lower(a.interest) = lower(b.interest) AND a.category = b.category;

  FOR r IN
    SELECT c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = 'auth.users'::regclass AND cardinality(c.conkey) = 1
      AND c.connamespace = 'public'::regnamespace AND c.conrelid <> 'public.profiles'::regclass
    UNION ALL VALUES ('public.connection_requests'::regclass, 'from_user_id'::name),
                     ('public.connection_requests'::regclass, 'to_user_id'::name)
  LOOP
    BEGIN
      EXECUTE format('UPDATE %s SET %I = $1 WHERE %I = $2', r.tbl, r.col, r.col) USING _to, _from;
    EXCEPTION WHEN unique_violation OR check_violation THEN
      -- Some rows clash: move the others one by one.
      FOR row_id IN EXECUTE format('SELECT ctid FROM %s WHERE %I = $1', r.tbl, r.col) USING _from LOOP
        BEGIN
          EXECUTE format('UPDATE %s SET %I = $1 WHERE ctid = $2', r.tbl, r.col) USING _to, row_id;
        EXCEPTION WHEN unique_violation OR check_violation THEN NULL;
        END;
      END LOOP;
    END;
  END LOOP;
  DELETE FROM connection_requests WHERE from_user_id = _from OR to_user_id = _from;  -- no FK
  UPDATE chat_messages SET mentions = array_replace(mentions, _from, _to) WHERE _from = ANY (mentions);
  -- Nobody confirms their own Seeds: a claim between the two accounts goes to an admin.
  UPDATE seed_claims SET beneficiary_id = NULL, admin_due_at = now()
    WHERE user_id = _to AND beneficiary_id = _to AND status = 'pending';
END $$;

-- 5) Merge duplicates into one record ---------------------------------------------------
--   _keep     the record that stays; _others the ones that go into it (1 to 4).
--             Each is 'user:<user_id>' or 'legacy:<legacy id>'. If any of them has an account,
--             the one that stays must be an account.
--   _email    the address the merged member keeps: one of the addresses of these records.
--             For an account the login itself is changed by the edge function afterwards.
--   _choices  {"name"|"photo"|"headline"|"bio"|"location": "<record>"}: whose version to use.
--             Without a choice the kept record's own value stays, and what it lacks is filled in.
CREATE OR REPLACE FUNCTION public.admin_merge_members(_keep text, _others text[], _email text, _choices jsonb, _admin uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  refs text[] := _keep || _others;
  ref text;
  kid uuid := split_part(_keep, ':', 2)::uuid;
  oid uuid;
  keep_user boolean := _keep LIKE 'user:%';
  recs jsonb := '{}';          -- record -> its row
  mails jsonb := '{}';         -- record -> its address
  r jsonb; o jsonb;
  groups jsonb := '{"name": ["first_name", "last_name", "display_name", "full_name"], "photo": ["avatar_url"],
                    "headline": ["headline"], "bio": ["bio"], "location": ["location_city", "location_country"]}';
  g text; f text; src jsonb; cols text; fields text[];
  final text := nullif(lower(btrim(_email)), '');
  old text; addresses text[]; res text;
  unsub timestamptz; spam timestamptz;
BEGIN
  IF coalesce(cardinality(_others), 0) NOT BETWEEN 1 AND 4
     OR (SELECT count(DISTINCT x) FROM unnest(refs) x) <> cardinality(refs)
     OR EXISTS (SELECT 1 FROM unnest(refs) x WHERE x !~ '^(user|legacy):[0-9a-f-]{36}$')
  THEN RAISE EXCEPTION 'bad_request'; END IF;
  IF NOT keep_user AND EXISTS (SELECT 1 FROM unnest(_others) x WHERE x LIKE 'user:%') THEN RAISE EXCEPTION 'keep_the_account'; END IF;

  FOREACH ref IN ARRAY refs LOOP
    oid := split_part(ref, ':', 2)::uuid;
    o := NULL; old := NULL;
    IF ref LIKE 'user:%' THEN
      SELECT to_jsonb(p), lower(btrim(u.email)) INTO o, old
        FROM auth.users u JOIN profiles p ON p.user_id = u.id WHERE u.id = oid FOR UPDATE OF p, u;
      IF ref <> _keep AND oid = _admin THEN RAISE EXCEPTION 'own_account'; END IF;
      IF ref <> _keep AND has_role(oid, 'admin'::app_role) THEN RAISE EXCEPTION 'is_admin'; END IF;
    ELSE
      SELECT to_jsonb(l) || jsonb_build_object('full_name', nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), '')),
             nullif(lower(btrim(l.email)), '')
        INTO o, old FROM legacy_members l WHERE id = oid FOR UPDATE;
    END IF;
    IF o IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
    recs := recs || jsonb_build_object(ref, o);
    mails := mails || jsonb_build_object(ref, old);
  END LOOP;
  SELECT array_agg(DISTINCT value) INTO addresses FROM jsonb_each_text(mails) WHERE value IS NOT NULL;
  IF final IS NULL AND addresses IS NOT NULL OR final IS NOT NULL AND NOT final = ANY (coalesce(addresses, '{}')) THEN
    RAISE EXCEPTION 'bad_email';
  END IF;

  -- The merged profile.
  r := recs -> _keep;
  FOR g IN SELECT jsonb_object_keys(groups) LOOP
    IF coalesce(_choices, '{}') ? g THEN
      src := recs -> (_choices ->> g);
      IF src IS NULL THEN RAISE EXCEPTION 'bad_request'; END IF;
      FOR f IN SELECT jsonb_array_elements_text(groups -> g) LOOP
        r := r || jsonb_build_object(f, src -> f);
      END LOOP;
    END IF;
  END LOOP;
  FOREACH ref IN ARRAY _others LOOP
    o := recs -> ref;
    -- What the kept record lacks. Name and place are only completed from a record that agrees with
    -- them, so nobody ends up in "Paris, Denmark".
    FOR g IN SELECT jsonb_object_keys(groups) LOOP
      CONTINUE WHEN coalesce(_choices, '{}') ? g;
      SELECT array_agg(x) INTO fields FROM jsonb_array_elements_text(groups -> g) x;
      CONTINUE WHEN g IN ('name', 'location') AND EXISTS (SELECT 1 FROM unnest(fields) x
        WHERE x NOT IN ('display_name', 'full_name') AND nullif(btrim(r ->> x), '') IS NOT NULL AND nullif(btrim(o ->> x), '') IS NOT NULL
          AND lower(btrim(r ->> x)) <> lower(btrim(o ->> x)));
      FOREACH f IN ARRAY fields LOOP
        IF nullif(btrim(r ->> f), '') IS NULL THEN r := r || jsonb_build_object(f, o -> f); END IF;
      END LOOP;
    END LOOP;
    FOREACH f IN ARRAY ARRAY['referrer_name', 'referrer_email', 'member_type', 'phone', 'mission_statement', 'looking_for', 'offering',
        'linkedin_url', 'website_url', 'intro_video_url', 'skills', 'languages', 'here_for', 'goals', 'growing_skills', 'help_ways', 'seeking', 'offers'] LOOP
      IF o ? f AND coalesce(btrim(r ->> f), '') IN ('', '[]') AND coalesce(btrim(o ->> f), '') NOT IN ('', '[]') THEN
        r := r || jsonb_build_object(f, o -> f);
      END IF;
    END LOOP;
    r := r || jsonb_build_object(
      'join_date', least((r ->> 'join_date')::date, (o ->> 'join_date')::date),
      'referral_count', (r ->> 'referral_count')::int + (o ->> 'referral_count')::int);
    IF keep_user THEN
      -- A legacy record joining an account activates its Legacy privileges, as the invite would.
      IF ref LIKE 'legacy:%' OR (o ->> 'is_legacy_member')::boolean THEN
        r := r || jsonb_build_object('is_legacy_member', true,
          'legacy_activated_at', coalesce(r ->> 'legacy_activated_at', o ->> 'legacy_activated_at', now()::text));
      END IF;
      IF ref LIKE 'legacy:%' OR (o ->> 'onboarding_completed')::boolean THEN
        r := r || '{"onboarding_completed": true}';
      END IF;
      IF o ->> 'membership_tier' = 'builders' AND r ->> 'membership_tier' IS DISTINCT FROM 'builders' THEN
        r := r || jsonb_build_object('membership_tier', 'builders', 'builder_since', o -> 'builder_since');
      END IF;
    END IF;
  END LOOP;

  -- Email status belongs to the person: one unsubscribe or spam report counts for the merged member.
  SELECT min(unsubscribed_at), min(spam_reported_at) INTO unsub, spam FROM email_contacts WHERE email = ANY (addresses);

  FOREACH ref IN ARRAY _others LOOP
    oid := split_part(ref, ':', 2)::uuid;
    o := recs -> ref;
    INSERT INTO removed_members (reason, name, email, user_id, legacy_member_id, legacy_snapshot, merged_into_user_id, merged_into_legacy_id, merged_emails, removed_by)
    VALUES ('merged', coalesce(nullif(o ->> 'display_name', ''), o ->> 'full_name'), mails ->> ref,
            CASE WHEN ref LIKE 'user:%' THEN oid END, CASE WHEN ref LIKE 'legacy:%' THEN oid END,
            CASE WHEN ref LIKE 'legacy:%' THEN o - 'full_name' END,
            CASE WHEN keep_user THEN kid END, CASE WHEN NOT keep_user THEN kid END, addresses, _admin);
    -- Follow earlier merges into a record that is now merged itself.
    UPDATE removed_members SET merged_into_user_id = CASE WHEN keep_user THEN kid END,
                               merged_into_legacy_id = CASE WHEN NOT keep_user THEN kid END
      WHERE merged_into_user_id = oid OR merged_into_legacy_id = oid;

    IF ref LIKE 'user:%' THEN
      PERFORM move_member_rows(oid, kid);
      DELETE FROM auth.users WHERE id = oid;
    ELSE
      UPDATE legacy_invitations SET revoked_at = coalesce(revoked_at, now()),
          legacy_member_id = CASE WHEN keep_user THEN NULL ELSE kid END,
          email = CASE WHEN keep_user THEN email ELSE coalesce(mails ->> _keep, email) END
        WHERE legacy_member_id = oid AND accepted_at IS NULL AND declined_at IS NULL;
      IF keep_user THEN
        UPDATE member_emails SET user_id = kid, legacy_member_id = NULL WHERE legacy_member_id = oid;
      ELSE
        UPDATE member_emails SET legacy_member_id = kid WHERE legacy_member_id = oid;
      END IF;
      -- Invitations to connect that wait for this person. A second one from the same member goes.
      DELETE FROM connection_requests a WHERE a.to_legacy_id = oid AND (keep_user AND a.from_user_id = kid
        OR a.status = 'pending' AND EXISTS (SELECT 1 FROM connection_requests b WHERE b.from_user_id = a.from_user_id AND b.status = 'pending'
              AND CASE WHEN keep_user THEN b.to_user_id ELSE b.to_legacy_id END = kid));
      UPDATE connection_requests SET to_user_id = CASE WHEN keep_user THEN kid END, to_legacy_id = CASE WHEN NOT keep_user THEN kid END
        WHERE to_legacy_id = oid;
      DELETE FROM legacy_members WHERE id = oid;
    END IF;
  END LOOP;

  -- Save the merged profile: only what changed.
  SELECT string_agg(format('%I = x.%I', key, key), ', ') INTO cols
    FROM jsonb_each(r) WHERE value IS DISTINCT FROM recs -> _keep -> key AND (keep_user OR key <> 'full_name');
  IF cols IS NOT NULL THEN
    EXECUTE format('UPDATE %I t SET %s FROM jsonb_populate_record(NULL::%I, $1) x WHERE t.id = x.id',
      CASE WHEN keep_user THEN 'profiles' ELSE 'legacy_members' END, cols,
      CASE WHEN keep_user THEN 'profiles' ELSE 'legacy_members' END) USING r;
  END IF;

  IF NOT keep_user AND final IS NOT NULL THEN
    res := set_legacy_email(kid, final);  -- also ends open invites when the address changes
    IF res NOT IN ('changed', 'unchanged') THEN RAISE EXCEPTION 'email_taken'; END IF;
  END IF;

  -- One email_contacts row for the merged member, under the address it keeps.
  IF EXISTS (SELECT 1 FROM email_contacts WHERE email = ANY (addresses)) THEN
    INSERT INTO email_contacts (email, legacy_status, invited_at, activated_at)
      SELECT final, c.legacy_status, c.invited_at, c.activated_at FROM email_contacts c
        WHERE c.email = ANY (addresses) ORDER BY c.email = mails ->> _keep DESC, c.invited_at DESC NULLS LAST LIMIT 1
      ON CONFLICT (email) DO NOTHING;
    UPDATE email_contacts SET unsubscribed_at = unsub, spam_reported_at = spam,
        user_id = CASE WHEN keep_user THEN kid END, legacy_member_id = CASE WHEN NOT keep_user THEN kid END,
        legacy_status = CASE WHEN keep_user AND legacy_status IS NOT NULL THEN 'activated' ELSE legacy_status END,
        activated_at = CASE WHEN keep_user AND legacy_status IS NOT NULL THEN coalesce(activated_at, now()) ELSE activated_at END
      WHERE email = final;
    DELETE FROM email_contacts WHERE email = ANY (addresses) AND email <> final AND unsubscribed_at IS NULL AND spam_reported_at IS NULL;
    UPDATE email_contacts SET user_id = NULL, legacy_member_id = NULL WHERE email = ANY (addresses) AND email <> final;
  END IF;

  RETURN jsonb_build_object('previous_email', mails ->> _keep, 'email', final, 'unsubscribed', unsub IS NOT NULL OR spam IS NOT NULL,
    'dropped_emails', (SELECT coalesce(jsonb_agg(a), '[]') FROM unnest(addresses) a WHERE a <> final),
    -- Addresses that must stay blocked in Brevo.
    'blocked_emails', (SELECT coalesce(jsonb_agg(c.email), '[]') FROM email_contacts c WHERE c.email = ANY (addresses) AND c.email <> final));
END $$;

-- 6) remove_member(): an unsubscribe or decline from an address that was merged away counts for
--    the member it was merged into. The rest is unchanged.
ALTER FUNCTION public.remove_member(text, text) RENAME TO remove_member_by_email;
CREATE OR REPLACE FUNCTION public.remove_member(_email text, _reason text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE res text := remove_member_by_email(_email, _reason); m removed_members; e text;
BEGIN
  IF res <> 'not_found' OR _reason = 'account_deleted' THEN RETURN res; END IF;
  SELECT * INTO m FROM removed_members WHERE reason = 'merged' AND lower(btrim(_email)) = ANY (merged_emails) ORDER BY removed_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN res; END IF;
  SELECT email INTO e FROM legacy_members WHERE id = m.merged_into_legacy_id;
  IF e IS NULL THEN
    SELECT u.email INTO e FROM auth.users u WHERE u.id = coalesce(m.merged_into_user_id,
      -- the legacy member it was merged into has activated since
      (SELECT x.user_id FROM member_emails x WHERE x.legacy_member_id = m.merged_into_legacy_id AND x.user_id IS NOT NULL LIMIT 1));
  END IF;
  IF e IS NULL THEN RETURN res; END IF;
  RETURN remove_member_by_email(e, _reason);
END $$;

REVOKE ALL ON FUNCTION public.admin_delete_member(uuid, uuid, uuid), public.move_member_rows(uuid, uuid),
  public.admin_merge_members(text, text[], text, jsonb, uuid), public.remove_member(text, text),
  public.remove_member_by_email(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_member(uuid, uuid, uuid),
  public.admin_merge_members(text, text[], text, jsonb, uuid), public.remove_member(text, text) TO service_role;
