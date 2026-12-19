-- Activity hub (/hub): upcoming activities, Townhall recordings, member-run
-- work groups, and "since your last visit" counts.

-- 1. Work groups are community_teams rows with kind = 'workgroup'. Any member
--    can see an active work group's name and description and start one.
ALTER TABLE public.community_teams
  ADD COLUMN IF NOT EXISTS join_mode text NOT NULL DEFAULT 'open' CHECK (join_mode IN ('open', 'request')),
  ADD COLUMN IF NOT EXISTS skills text[] NOT NULL DEFAULT '{}';

CREATE POLICY "Members see active work groups" ON public.community_teams FOR SELECT TO authenticated
  USING (kind = 'workgroup' AND archived_at IS NULL);

CREATE TABLE public.work_group_join_requests (
  team_id uuid NOT NULL REFERENCES public.community_teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);
GRANT SELECT ON public.work_group_join_requests TO authenticated;
GRANT ALL ON public.work_group_join_requests TO service_role;
ALTER TABLE public.work_group_join_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own requests, or the group's for leads and admins" ON public.work_group_join_requests
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'admin')
    OR EXISTS (SELECT 1 FROM public.community_team_members m
               WHERE m.team_id = work_group_join_requests.team_id AND m.user_id = auth.uid() AND m.role = 'lead')
  );

CREATE OR REPLACE FUNCTION public.is_work_group_lead(_team_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.community_team_members
                 WHERE team_id = _team_id AND user_id = _user_id AND role = 'lead')
$$;

-- Every active work group with its member count and the caller's place in it.
CREATE OR REPLACE FUNCTION public.list_work_groups()
RETURNS TABLE (id uuid, name text, description text, join_mode text, skills text[], created_at timestamptz,
               member_count integer, my_role text, my_request boolean, pending_requests integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, t.name, t.description, t.join_mode, t.skills, t.created_at,
    (SELECT count(*)::int FROM community_team_members m WHERE m.team_id = t.id),
    (SELECT m.role FROM community_team_members m WHERE m.team_id = t.id AND m.user_id = auth.uid()),
    EXISTS (SELECT 1 FROM work_group_join_requests r WHERE r.team_id = t.id AND r.user_id = auth.uid()),
    CASE WHEN is_work_group_lead(t.id, auth.uid()) OR has_role(auth.uid(), 'admin')
      THEN (SELECT count(*)::int FROM work_group_join_requests r WHERE r.team_id = t.id) ELSE 0 END
  FROM community_teams t
  WHERE t.kind = 'workgroup' AND t.archived_at IS NULL AND auth.uid() IS NOT NULL
  ORDER BY t.created_at DESC
$$;

CREATE OR REPLACE FUNCTION public.create_work_group(_name text, _description text, _join_mode text, _skills text[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  _name := btrim(coalesce(_name, ''));
  _description := btrim(coalesce(_description, ''));
  IF char_length(_name) < 3 OR char_length(_name) > 60 THEN RAISE EXCEPTION 'name must be 3 to 60 characters'; END IF;
  IF char_length(_description) < 10 OR char_length(_description) > 160 THEN RAISE EXCEPTION 'description must be 10 to 160 characters'; END IF;
  IF _join_mode NOT IN ('open', 'request') THEN RAISE EXCEPTION 'bad join mode'; END IF;
  IF (SELECT count(*) FROM community_teams WHERE created_by = auth.uid() AND kind = 'workgroup'
      AND created_at > now() - interval '1 day') >= 3 THEN
    RAISE EXCEPTION 'you can start at most 3 work groups a day';
  END IF;
  INSERT INTO community_teams (name, description, kind, created_by, join_mode, skills)
  VALUES (_name, _description, 'workgroup', auth.uid(), _join_mode, coalesce(_skills[1:5], '{}'))
  RETURNING community_teams.id INTO _id;
  INSERT INTO community_team_members (team_id, user_id, role) VALUES (_id, auth.uid(), 'lead');
  RETURN _id;
END $$;

-- Open groups: join at once. Ask-to-join groups: leave a request. Returns 'joined' or 'requested'.
CREATE OR REPLACE FUNCTION public.join_work_group(_team_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _mode text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  SELECT join_mode INTO _mode FROM community_teams WHERE id = _team_id AND kind = 'workgroup' AND archived_at IS NULL;
  IF _mode IS NULL THEN RAISE EXCEPTION 'work group not found'; END IF;
  IF _mode = 'open' THEN
    INSERT INTO community_team_members (team_id, user_id) VALUES (_team_id, auth.uid()) ON CONFLICT DO NOTHING;
    RETURN 'joined';
  END IF;
  IF NOT is_community_team_member(_team_id, auth.uid()) THEN
    INSERT INTO work_group_join_requests (team_id, user_id) VALUES (_team_id, auth.uid()) ON CONFLICT DO NOTHING;
  END IF;
  RETURN 'requested';
END $$;

-- Leave a group or withdraw a request. A group whose last lead leaves is archived when nobody is left.
CREATE OR REPLACE FUNCTION public.leave_work_group(_team_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  DELETE FROM work_group_join_requests WHERE team_id = _team_id AND user_id = auth.uid();
  DELETE FROM community_team_members WHERE team_id = _team_id AND user_id = auth.uid();
  IF NOT EXISTS (SELECT 1 FROM community_team_members WHERE team_id = _team_id) THEN
    UPDATE community_teams SET archived_at = now() WHERE id = _team_id AND kind = 'workgroup';
  ELSIF NOT EXISTS (SELECT 1 FROM community_team_members WHERE team_id = _team_id AND role = 'lead') THEN
    -- Hand the lead to the longest-standing member.
    UPDATE community_team_members SET role = 'lead'
    WHERE (team_id, user_id) = (SELECT team_id, user_id FROM community_team_members
                                WHERE team_id = _team_id ORDER BY created_at LIMIT 1);
  END IF;
END $$;

-- Pending requests for a group the caller leads, with the requester's name.
CREATE OR REPLACE FUNCTION public.work_group_requests(_team_id uuid)
RETURNS TABLE (user_id uuid, name text, avatar_url text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.user_id,
    coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(left(p.last_name, 1) || '.', '')), ''),
             p.display_name, 'Community member'),
    p.avatar_url, r.created_at
  FROM work_group_join_requests r
  LEFT JOIN profiles p ON p.user_id = r.user_id
  WHERE r.team_id = _team_id
    AND (is_work_group_lead(_team_id, auth.uid()) OR has_role(auth.uid(), 'admin'))
  ORDER BY r.created_at
$$;

CREATE OR REPLACE FUNCTION public.decide_work_group_request(_team_id uuid, _user_id uuid, _approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (is_work_group_lead(_team_id, auth.uid()) OR has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'only the group lead can decide';
  END IF;
  DELETE FROM work_group_join_requests WHERE team_id = _team_id AND user_id = _user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'request not found'; END IF;
  IF _approve THEN
    INSERT INTO community_team_members (team_id, user_id) VALUES (_team_id, _user_id) ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- 2. Upcoming activities. Admins add any; work group leads add their group's.
CREATE TABLE public.community_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  description text CHECK (char_length(description) <= 500),
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('townhall', 'workshop', 'workgroup', 'sprint', 'other')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  location_url text,  -- empty = the Townhall room (or the work group's room)
  team_id uuid REFERENCES public.community_teams(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX community_events_starts_idx ON public.community_events (starts_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_events TO authenticated;
GRANT ALL ON public.community_events TO service_role;
ALTER TABLE public.community_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see events" ON public.community_events FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins manage events" ON public.community_events FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Leads manage their group's events" ON public.community_events FOR ALL TO authenticated
  USING (team_id IS NOT NULL AND public.is_work_group_lead(team_id, auth.uid()))
  WITH CHECK (team_id IS NOT NULL AND kind = 'workgroup' AND public.is_work_group_lead(team_id, auth.uid()));

CREATE TABLE public.community_event_attendees (
  event_id uuid NOT NULL REFERENCES public.community_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
GRANT SELECT, INSERT, DELETE ON public.community_event_attendees TO authenticated;
GRANT ALL ON public.community_event_attendees TO service_role;
ALTER TABLE public.community_event_attendees ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see who is going" ON public.community_event_attendees FOR SELECT TO authenticated USING (true);
CREATE POLICY "Members mark themselves going" ON public.community_event_attendees FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "Members unmark themselves" ON public.community_event_attendees FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- 3. Townhall recordings: links to videos (YouTube, Vimeo, Loom, ...) added by admins.
CREATE TABLE public.community_recordings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  video_url text NOT NULL CHECK (video_url ~* '^https://'),
  recorded_on date NOT NULL DEFAULT current_date,
  duration_label text CHECK (char_length(duration_label) <= 12),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_recordings TO authenticated;
GRANT ALL ON public.community_recordings TO service_role;
ALTER TABLE public.community_recordings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see recordings" ON public.community_recordings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins manage recordings" ON public.community_recordings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 4. "Since your last visit". The hub reads the counts, then stamps the visit.
-- Kept apart from profiles so a visit does not touch the profile's updated_at.
CREATE TABLE public.hub_visits (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_visit_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.hub_visits TO authenticated;
GRANT ALL ON public.hub_visits TO service_role;
ALTER TABLE public.hub_visits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their own visit" ON public.hub_visits FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.hub_since(_since timestamptz)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE json_build_object(
    'messages',   (SELECT count(*) FROM chat_messages WHERE created_at > _since AND user_id <> auth.uid()),
    'members',    (SELECT count(*) FROM profiles WHERE created_at > _since AND onboarding_completed),
    'recordings', (SELECT count(*) FROM community_recordings WHERE created_at > _since),
    'events',     (SELECT count(*) FROM community_events WHERE created_at > _since AND starts_at > now()),
    'work_groups',(SELECT count(*) FROM community_teams WHERE kind = 'workgroup' AND archived_at IS NULL AND created_at > _since)
  ) END
$$;

CREATE OR REPLACE FUNCTION public.mark_hub_visit()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO hub_visits (user_id, last_visit_at) VALUES (auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE SET last_visit_at = excluded.last_visit_at
$$;

REVOKE EXECUTE ON FUNCTION public.list_work_groups(), public.create_work_group(text, text, text, text[]),
  public.join_work_group(uuid), public.leave_work_group(uuid), public.work_group_requests(uuid),
  public.decide_work_group_request(uuid, uuid, boolean), public.hub_since(timestamptz), public.mark_hub_visit(),
  public.is_work_group_lead(uuid, uuid)
  FROM anon, public;
GRANT EXECUTE ON FUNCTION public.list_work_groups(), public.create_work_group(text, text, text, text[]),
  public.join_work_group(uuid), public.leave_work_group(uuid), public.work_group_requests(uuid),
  public.decide_work_group_request(uuid, uuid, boolean), public.hub_since(timestamptz), public.mark_hub_visit(),
  public.is_work_group_lead(uuid, uuid)
  TO authenticated;
