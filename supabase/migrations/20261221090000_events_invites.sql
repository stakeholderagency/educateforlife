-- Events, invitations and in-app notifications for the Hub (design: "Member activity hub design").
--
-- 1. Events get a place (Townhall, group room, link, in person), seats, guests per
--    member, reminder choices and a series id for repeats.
-- 2. RSVPs: going / maybe / no, with a seat limit.
-- 3. Event hosts: admins give named members the right to create events.
-- 4. Event conversation (comments).
-- 5. In-app notifications (the bell) and the reminder log (1 day and 2 hours before,
--    by email through the hub-mail edge function, and in the app).
-- 6. Guest invitations to events (guests may join open Townhall sessions).
-- 7. Work group invitations by name and email; accepting creates the account.
-- Invitation tokens are 32 random bytes; only their SHA-256 hash is stored.

-- 1. Events ----------------------------------------------------------------------
ALTER TABLE public.community_events
  ADD COLUMN location_kind text NOT NULL DEFAULT 'townhall'
    CHECK (location_kind IN ('townhall', 'group', 'link', 'in_person')),
  ADD COLUMN address text CHECK (char_length(address) <= 200),
  ADD COLUMN capacity int CHECK (capacity BETWEEN 1 AND 10000),
  ADD COLUMN guests_per_member int NOT NULL DEFAULT 2 CHECK (guests_per_member BETWEEN 0 AND 5),
  ADD COLUMN remind_1d boolean NOT NULL DEFAULT true,
  ADD COLUMN remind_2h boolean NOT NULL DEFAULT true,
  ADD COLUMN series_id uuid,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.community_events DROP CONSTRAINT IF EXISTS community_events_description_check;
ALTER TABLE public.community_events ADD CONSTRAINT community_events_description_check
  CHECK (char_length(description) <= 2000);
ALTER TABLE public.community_events ADD CONSTRAINT community_events_place_check CHECK (
  (location_kind <> 'link' OR location_url ~* '^https://')
  AND (location_kind <> 'group' OR team_id IS NOT NULL)
  AND (ends_at IS NULL OR ends_at > starts_at));
UPDATE public.community_events SET location_kind = CASE
  WHEN location_url IS NOT NULL THEN 'link' WHEN team_id IS NOT NULL THEN 'group' ELSE 'townhall' END;
CREATE INDEX community_events_series_idx ON public.community_events (series_id);
CREATE TRIGGER update_community_events_updated_at BEFORE UPDATE ON public.community_events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Event hosts (before the policies that use it) --------------------------------
CREATE TABLE public.event_hosts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  granted_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.event_hosts TO authenticated;
GRANT ALL ON public.event_hosts TO service_role;
ALTER TABLE public.event_hosts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see event hosts" ON public.event_hosts FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins give and remove hosting rights" ON public.event_hosts FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.can_host_events(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_user_id, 'admin') OR EXISTS (SELECT 1 FROM public.event_hosts WHERE user_id = _user_id)
$$;

CREATE POLICY "Hosts create events" ON public.community_events FOR INSERT TO authenticated
  WITH CHECK (public.can_host_events(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "Hosts change their own events" ON public.community_events FOR UPDATE TO authenticated
  USING (created_by = auth.uid() AND public.can_host_events(auth.uid()))
  WITH CHECK (created_by = auth.uid() AND public.can_host_events(auth.uid()));
CREATE POLICY "Hosts remove their own events" ON public.community_events FOR DELETE TO authenticated
  USING (created_by = auth.uid() AND public.can_host_events(auth.uid()));

-- 2. RSVPs ------------------------------------------------------------------------
ALTER TABLE public.community_event_attendees
  ADD COLUMN status text NOT NULL DEFAULT 'going' CHECK (status IN ('going', 'maybe', 'no')),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
GRANT UPDATE (status, updated_at) ON public.community_event_attendees TO authenticated;
CREATE POLICY "Members change their own answer" ON public.community_event_attendees FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Seats: refuse a new "going" once the event is full. Guests who accepted take seats too.
CREATE OR REPLACE FUNCTION public.check_event_seats()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _cap int; _taken int;
BEGIN
  NEW.updated_at := now();
  IF NEW.status <> 'going' OR (TG_OP = 'UPDATE' AND OLD.status = 'going') THEN RETURN NEW; END IF;
  SELECT capacity INTO _cap FROM community_events WHERE id = NEW.event_id FOR UPDATE;
  IF _cap IS NULL THEN RETURN NEW; END IF;
  SELECT (SELECT count(*) FROM community_event_attendees WHERE event_id = NEW.event_id AND status = 'going')
       + (SELECT count(*) FROM event_guests WHERE event_id = NEW.event_id AND status = 'accepted')
    INTO _taken;
  IF _taken >= _cap THEN RAISE EXCEPTION 'event_full'; END IF;
  RETURN NEW;
END $$;

-- 4. Event conversation -----------------------------------------------------------
CREATE TABLE public.event_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.community_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_comments_event_idx ON public.event_comments (event_id, created_at);
GRANT SELECT, INSERT, DELETE ON public.event_comments TO authenticated;
GRANT ALL ON public.event_comments TO service_role;
ALTER TABLE public.event_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read event comments" ON public.event_comments FOR SELECT TO authenticated USING (true);
CREATE POLICY "Members comment as themselves" ON public.event_comments FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "Authors and admins remove comments" ON public.event_comments FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 5. Notifications ----------------------------------------------------------------
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL CHECK (char_length(title) <= 200),
  body text CHECK (char_length(body) <= 500),
  link text CHECK (link ~ '^/'),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX notifications_user_idx ON public.notifications (user_id, created_at DESC);
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their notifications" ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "Members mark their notifications read" ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;

-- Server-side helper; not callable by members.
CREATE OR REPLACE FUNCTION public.notify(_user_id uuid, _kind text, _title text, _body text, _link text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO notifications (user_id, kind, title, body, link)
  VALUES (_user_id, _kind, left(_title, 200), left(_body, 500), _link)
$$;
REVOKE EXECUTE ON FUNCTION public.notify(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- Reminder log: one row per event, recipient and reminder, so nobody gets one twice.
CREATE TABLE public.event_reminders_sent (
  event_id uuid NOT NULL REFERENCES public.community_events(id) ON DELETE CASCADE,
  recipient text NOT NULL,          -- 'u:<user id>' or 'g:<guest id>'
  kind text NOT NULL CHECK (kind IN ('1d', '2h')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  email_error text,
  PRIMARY KEY (event_id, recipient, kind)
);
GRANT ALL ON public.event_reminders_sent TO service_role;
ALTER TABLE public.event_reminders_sent ENABLE ROW LEVEL SECURITY;

-- 6. Guest invitations --------------------------------------------------------------
CREATE TABLE public.event_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.community_events(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  email text NOT NULL CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  note text CHECK (char_length(note) <= 300),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  UNIQUE (event_id, email)
);
CREATE INDEX event_guests_inviter_idx ON public.event_guests (invited_by, created_at);
GRANT SELECT ON public.event_guests TO authenticated;
GRANT ALL ON public.event_guests TO service_role;
ALTER TABLE public.event_guests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Inviters, hosts and admins see guests" ON public.event_guests FOR SELECT TO authenticated
  USING (invited_by = auth.uid() OR public.has_role(auth.uid(), 'admin')
         OR EXISTS (SELECT 1 FROM community_events e WHERE e.id = event_id AND e.created_by = auth.uid()));

CREATE TRIGGER check_event_seats BEFORE INSERT OR UPDATE OF status ON public.community_event_attendees
  FOR EACH ROW EXECUTE FUNCTION public.check_event_seats();

-- 7. Work group invitations ------------------------------------------------------------
CREATE TABLE public.work_group_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.community_teams(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  email text NOT NULL CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  note text CHECK (char_length(note) <= 300),
  token_hash text UNIQUE,           -- null when the person was already a member and was added directly
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'joined', 'added', 'declined')),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz
);
CREATE INDEX work_group_invitations_team_idx ON public.work_group_invitations (team_id, created_at DESC);
CREATE INDEX work_group_invitations_inviter_idx ON public.work_group_invitations (invited_by, created_at);
GRANT SELECT ON public.work_group_invitations TO authenticated;
GRANT ALL ON public.work_group_invitations TO service_role;
ALTER TABLE public.work_group_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Leads and admins see their group's invitations" ON public.work_group_invitations FOR SELECT TO authenticated
  USING (invited_by = auth.uid() OR public.is_work_group_lead(team_id, auth.uid()) OR public.has_role(auth.uid(), 'admin'));

-- Joins a signed-in member to a work group from an invitation (used by hub-mail
-- with the service role, after it checked the token).
CREATE OR REPLACE FUNCTION public.accept_work_group_invitation(_invitation_id uuid, _user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _inv work_group_invitations;
BEGIN
  SELECT * INTO _inv FROM work_group_invitations WHERE id = _invitation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _inv.status IN ('joined', 'added') THEN RETURN _inv.team_id; END IF;
  INSERT INTO community_team_members (team_id, user_id) VALUES (_inv.team_id, _user_id) ON CONFLICT DO NOTHING;
  DELETE FROM work_group_join_requests WHERE team_id = _inv.team_id AND user_id = _user_id;
  UPDATE work_group_invitations SET status = 'joined', user_id = _user_id, responded_at = now() WHERE id = _invitation_id;
  PERFORM notify(_inv.invited_by, 'group_invite_joined',
    coalesce((SELECT nullif(first_name, '') FROM profiles WHERE user_id = _user_id), _inv.name)
      || ' joined ' || (SELECT name FROM community_teams WHERE id = _inv.team_id),
    'They accepted your invitation.', '/hub#groups');
  RETURN _inv.team_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.accept_work_group_invitation(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Reminders that are due now: members going and accepted guests of events starting
-- within 24 hours (1d) or 2 hours (2h). Records them as sent, writes the in-app
-- notification for members, and returns the list for hub-mail to email.
CREATE OR REPLACE FUNCTION public.claim_due_reminders()
RETURNS TABLE (event_id uuid, kind text, recipient text, user_id uuid, guest_id uuid, email text, name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT e.id AS event_id, k.kind
    FROM community_events e
    CROSS JOIN LATERAL (VALUES ('2h', e.remind_2h, interval '2 hours'), ('1d', e.remind_1d, interval '24 hours')) AS k(kind, wanted, lead)
    WHERE k.wanted AND e.starts_at > now() AND e.starts_at <= now() + k.lead
  ), people AS (
    SELECT d.event_id, d.kind, 'u:' || a.user_id AS recipient, a.user_id, NULL::uuid AS guest_id,
           coalesce(nullif(p.email, ''), u.email) AS email, coalesce(nullif(p.first_name, ''), p.full_name) AS name
    FROM due d
    JOIN community_event_attendees a ON a.event_id = d.event_id AND a.status = 'going'
    JOIN auth.users u ON u.id = a.user_id
    LEFT JOIN profiles p ON p.user_id = a.user_id
    UNION ALL
    SELECT d.event_id, d.kind, 'g:' || g.id, NULL::uuid, g.id, g.email, g.name
    FROM due d JOIN event_guests g ON g.event_id = d.event_id AND g.status = 'accepted'
  ), fresh AS (
    -- A 1-day reminder is pointless once the 2-hour one is due: send only the nearest.
    SELECT pp.* FROM people pp
    WHERE NOT EXISTS (SELECT 1 FROM event_reminders_sent s
                      WHERE s.event_id = pp.event_id AND s.recipient = pp.recipient
                        AND (s.kind = pp.kind OR s.kind = '2h'))
      AND NOT (pp.kind = '1d' AND EXISTS (SELECT 1 FROM due d2 WHERE d2.event_id = pp.event_id AND d2.kind = '2h'))
  ), ins AS (
    INSERT INTO event_reminders_sent (event_id, recipient, kind)
    SELECT f.event_id, f.recipient, f.kind FROM fresh f
    ON CONFLICT DO NOTHING
    RETURNING event_reminders_sent.event_id, event_reminders_sent.recipient, event_reminders_sent.kind
  )
  SELECT f.event_id, f.kind, f.recipient, f.user_id, f.guest_id, f.email, f.name
  FROM fresh f JOIN ins USING (event_id, recipient, kind);

  -- In-app reminders for members (cheap to recompute from the log written just now).
  INSERT INTO notifications (user_id, kind, title, body, link)
  SELECT a.user_id, 'event_reminder',
         CASE s.kind WHEN '2h' THEN e.title || ' starts in 2 hours' ELSE e.title || ' is tomorrow' END,
         'You said you are going.', '/events/' || e.id
  FROM event_reminders_sent s
  JOIN community_events e ON e.id = s.event_id
  JOIN community_event_attendees a ON 'u:' || a.user_id = s.recipient AND a.event_id = s.event_id
  WHERE s.sent_at = now();  -- rows written by this call (same transaction)
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_due_reminders() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.can_host_events(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_host_events(uuid) TO authenticated;

-- Server-side lookup of a member by email (hub-mail uses it to add existing members
-- directly instead of emailing them an invitation).
CREATE OR REPLACE FUNCTION public.user_id_by_email(_email text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT id FROM auth.users WHERE lower(email) = lower(btrim(_email)) LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION public.user_id_by_email(text) FROM PUBLIC, anon, authenticated;

-- Members can't read other people's guests, but the event page shows how many accepted.
CREATE OR REPLACE FUNCTION public.event_guest_seats(_event_id uuid)
RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::int FROM event_guests WHERE event_id = _event_id AND status = 'accepted'
$$;
REVOKE EXECUTE ON FUNCTION public.event_guest_seats(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.event_guest_seats(uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.notify(uuid, text, text, text, text),
  public.accept_work_group_invitation(uuid, uuid), public.claim_due_reminders(),
  public.user_id_by_email(text) TO service_role;
