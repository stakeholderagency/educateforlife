-- Context-aware community chat. No AI anywhere: every suggestion below is plain
-- rules and scoring on data members chose to put in their profile.
--
--  1. Rooms know their context: community rooms (as before), one room per event
--     (Townhalls and other activities), one per work group, and private
--     one-to-one rooms for invitations and "say hi".
--  2. Threads, reactions, mentions, read markers ("while you were away", jump to
--     first unread) and notifications for mentions, replies and direct messages.
--  3. Safety: message reports for admins, and blocking in one-to-one rooms.
--  4. Double opt-in invitations sent as chat messages: join a work group, or connect.
--  5. Richer profiles (goals, what I offer, what I am looking for, what I am here for)
--     and an opt-out from being suggested.
--  6. Explainable matching: every suggestion carries its reasons. Used for work
--     group invites, the People page, "say hi" and "who can help with this?".
--  7. Thanks and help given, recorded for Seeds later.
--
-- Privacy rule kept: other members' names are always First name + last initial.

-- 0. Helpers ------------------------------------------------------------------------

-- "Anna K." for a member. Server-side only, used in notifications and reasons.
CREATE OR REPLACE FUNCTION public.member_short_name(_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    nullif(btrim(coalesce(p.first_name, '') ||
      CASE WHEN coalesce(p.last_name, '') <> '' THEN ' ' || left(p.last_name, 1) || '.' ELSE '' END), ''),
    nullif(p.display_name, ''), 'A member')
  FROM profiles p WHERE p.user_id = _user_id
$$;

-- Lower-cased, trimmed, distinct, non-empty tags.
CREATE OR REPLACE FUNCTION public.norm_tags(_tags text[])
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(array_agg(DISTINCT t), '{}')
  FROM (SELECT lower(btrim(x)) AS t FROM unnest(coalesce(_tags, '{}')) x) s
  WHERE t <> ''
$$;

-- Meaningful words (4+ letters, no common filler words) for simple topic matching.
CREATE OR REPLACE FUNCTION public.text_tokens(_text text)
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(array_agg(DISTINCT w), '{}')
  FROM regexp_split_to_table(lower(coalesce(_text, '')), '[^[:alnum:]]+') w
  WHERE char_length(w) >= 4
    AND w NOT IN ('about','after','again','also','anyone','been','before','being','could','does','doing',
                  'done','each','even','from','have','help','here','into','just','know','knows','like',
                  'looking','make','many','more','most','much','need','needs','only','other','over',
                  'some','someone','such','than','that','their','them','then','there','these','they',
                  'thing','things','this','those','very','want','wants','what','when','where','which',
                  'while','will','with','would','your','yours','please','thanks','anybody','should',
                  'work','group','community','people','member','members')
$$;

-- 1. Rooms with context ------------------------------------------------------------
ALTER TABLE public.chat_rooms
  ADD COLUMN kind text NOT NULL DEFAULT 'community' CHECK (kind IN ('community', 'event', 'workgroup', 'direct')),
  ADD COLUMN event_id uuid UNIQUE REFERENCES public.community_events(id) ON DELETE CASCADE,
  ADD COLUMN team_id uuid UNIQUE REFERENCES public.community_teams(id) ON DELETE CASCADE,
  ADD COLUMN direct_key text UNIQUE,
  ADD COLUMN archived_at timestamptz,
  ADD CONSTRAINT chat_rooms_context_check CHECK (
    (kind = 'event') = (event_id IS NOT NULL)
    AND (kind = 'workgroup') = (team_id IS NOT NULL)
    AND (kind = 'direct') = (direct_key IS NOT NULL));

-- Who is in a one-to-one room.
CREATE TABLE public.chat_room_members (
  room_id uuid NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX chat_room_members_user_idx ON public.chat_room_members (user_id);
GRANT SELECT ON public.chat_room_members TO authenticated;
GRANT ALL ON public.chat_room_members TO service_role;
ALTER TABLE public.chat_room_members ENABLE ROW LEVEL SECURITY;

-- Blocking: a blocked member can't open a one-to-one room with you, write to you there,
-- invite you, or be suggested to you.
CREATE TABLE public.chat_blocks (
  blocker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  blocked_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
GRANT SELECT, INSERT, DELETE ON public.chat_blocks TO authenticated;
GRANT ALL ON public.chat_blocks TO service_role;
ALTER TABLE public.chat_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their blocks" ON public.chat_blocks FOR SELECT TO authenticated USING (blocker_id = auth.uid());
CREATE POLICY "Members block" ON public.chat_blocks FOR INSERT TO authenticated WITH CHECK (blocker_id = auth.uid());
CREATE POLICY "Members unblock" ON public.chat_blocks FOR DELETE TO authenticated USING (blocker_id = auth.uid());

CREATE OR REPLACE FUNCTION public.is_blocked_pair(_a uuid, _b uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM chat_blocks
                 WHERE (blocker_id = _a AND blocked_id = _b) OR (blocker_id = _b AND blocked_id = _a))
$$;

-- Community and event rooms: every member. Work group rooms: the group (and admins).
-- One-to-one rooms: only the two people (admins too see reports, not the room).
CREATE OR REPLACE FUNCTION public.can_read_chat_room(_room_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM chat_rooms r WHERE r.id = _room_id AND (
      r.kind IN ('community', 'event')
      OR (r.kind = 'workgroup' AND (is_community_team_member(r.team_id, _user_id) OR has_role(_user_id, 'admin')))
      OR (r.kind = 'direct' AND EXISTS (SELECT 1 FROM chat_room_members m WHERE m.room_id = r.id AND m.user_id = _user_id))))
$$;

CREATE OR REPLACE FUNCTION public.can_post_chat_room(_room_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT can_read_chat_room(_room_id, _user_id)
    AND EXISTS (SELECT 1 FROM chat_rooms r WHERE r.id = _room_id AND r.archived_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM chat_room_members m
                    WHERE m.room_id = _room_id AND m.user_id <> _user_id AND is_blocked_pair(m.user_id, _user_id))
$$;

CREATE POLICY "Members see their one-to-one rooms" ON public.chat_room_members FOR SELECT TO authenticated
  USING (public.can_read_chat_room(room_id, auth.uid()));

DROP POLICY IF EXISTS "Authenticated members can view chat rooms" ON public.chat_rooms;
CREATE POLICY "Members see the rooms they may read" ON public.chat_rooms FOR SELECT TO authenticated
  USING (public.can_read_chat_room(id, auth.uid()));

-- Every event outside a work group gets its own room; every work group gets one.
CREATE OR REPLACE FUNCTION public.chat_slug(_prefix text, _id uuid)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT _prefix || '-' || left(replace(_id::text, '-', ''), 12)
$$;

CREATE OR REPLACE FUNCTION public.sync_event_chat_room()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.team_id IS NOT NULL THEN RETURN NEW; END IF;  -- group events talk in the group's room
  INSERT INTO chat_rooms (slug, name, description, icon, sort_order, kind, event_id)
  VALUES (chat_slug('event', NEW.id), left(NEW.title, 120), 'Chat for this activity', 'CalendarDays', 100, 'event', NEW.id)
  ON CONFLICT (event_id) DO UPDATE SET name = excluded.name;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_event_chat_room AFTER INSERT OR UPDATE OF title, team_id ON public.community_events
  FOR EACH ROW EXECUTE FUNCTION public.sync_event_chat_room();

CREATE OR REPLACE FUNCTION public.sync_group_chat_room()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.kind <> 'workgroup' THEN RETURN NEW; END IF;
  INSERT INTO chat_rooms (slug, name, description, icon, sort_order, kind, team_id, archived_at)
  VALUES (chat_slug('group', NEW.id), left(NEW.name, 120), left(NEW.description, 300), 'Users', 200, 'workgroup', NEW.id, NEW.archived_at)
  ON CONFLICT (team_id) DO UPDATE
    SET name = excluded.name, description = excluded.description, archived_at = excluded.archived_at;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_group_chat_room AFTER INSERT OR UPDATE OF name, description, archived_at, kind ON public.community_teams
  FOR EACH ROW EXECUTE FUNCTION public.sync_group_chat_room();

-- Backfill rooms for what exists today.
INSERT INTO public.chat_rooms (slug, name, description, icon, sort_order, kind, event_id)
SELECT public.chat_slug('event', e.id), left(e.title, 120), 'Chat for this activity', 'CalendarDays', 100, 'event', e.id
FROM public.community_events e WHERE e.team_id IS NULL
ON CONFLICT DO NOTHING;
INSERT INTO public.chat_rooms (slug, name, description, icon, sort_order, kind, team_id, archived_at)
SELECT public.chat_slug('group', t.id), left(t.name, 120), left(t.description, 300), 'Users', 200, 'workgroup', t.id, t.archived_at
FROM public.community_teams t WHERE t.kind = 'workgroup'
ON CONFLICT DO NOTHING;

-- 2. Messages: threads, kinds, mentions, questions ----------------------------------
ALTER TABLE public.chat_messages
  ADD COLUMN parent_id uuid REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  ADD COLUMN kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'invite', 'system', 'thanks')),
  ADD COLUMN invite_id uuid,
  ADD COLUMN mentions uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN is_question boolean NOT NULL DEFAULT false,
  ADD COLUMN reply_count int NOT NULL DEFAULT 0,
  ADD COLUMN last_reply_at timestamptz;
CREATE INDEX chat_messages_parent_idx ON public.chat_messages (parent_id, created_at) WHERE parent_id IS NOT NULL;

-- Earlier event comments move into the event's room (the chat now lives on the event page).
INSERT INTO public.chat_messages (room_id, user_id, body, created_at)
SELECT r.id, c.user_id, c.body, c.created_at
FROM public.event_comments c JOIN public.chat_rooms r ON r.event_id = c.event_id
WHERE c.created_at > now() - interval '30 days';

DROP POLICY IF EXISTS "Authenticated members can read chat messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Members can post their own chat messages" ON public.chat_messages;
CREATE POLICY "Members read rooms they may read" ON public.chat_messages FOR SELECT TO authenticated
  USING (public.can_read_chat_room(room_id, auth.uid()));
CREATE POLICY "Members post in rooms they may post in" ON public.chat_messages FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND kind = 'text' AND invite_id IS NULL AND reply_count = 0
              AND length(btrim(body)) BETWEEN 1 AND 2000
              AND public.can_post_chat_room(room_id, auth.uid()));
-- Members can't edit messages; counters are kept by the triggers below.
REVOKE UPDATE ON public.chat_messages FROM authenticated;

CREATE OR REPLACE FUNCTION public.chat_message_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _parent chat_messages;
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    SELECT * INTO _parent FROM chat_messages WHERE id = NEW.parent_id;
    IF NOT FOUND OR _parent.room_id <> NEW.room_id THEN RAISE EXCEPTION 'reply must be in the same room'; END IF;
    IF _parent.parent_id IS NOT NULL THEN NEW.parent_id := _parent.parent_id; END IF; -- threads are one level deep
  END IF;
  -- Mentions: distinct, at most 10, never yourself.
  NEW.mentions := coalesce((SELECT array_agg(DISTINCT m) FROM unnest(NEW.mentions) m WHERE m IS NOT NULL AND m <> NEW.user_id), '{}');
  NEW.mentions := NEW.mentions[1:10];
  NEW.is_question := NEW.parent_id IS NULL AND NEW.kind = 'text'
    AND (NEW.is_question OR btrim(NEW.body) ~ '\?\s*$');
  NEW.reply_count := 0;
  NEW.last_reply_at := NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER chat_message_before_insert BEFORE INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.chat_message_before_insert();

-- 7. Thanks and help given (before the trigger that writes to it) --------------------
CREATE TABLE public.contribution_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,       -- who is credited
  from_user uuid REFERENCES auth.users(id) ON DELETE SET NULL,             -- who thanked (or asked)
  kind text NOT NULL CHECK (kind IN ('thanks', 'helped')),
  value text NOT NULL CHECK (value IN ('Generous with knowledge', 'Lifts others up', 'Listens deeply',
                                       'Builds together', 'Shows up', 'Brave and curious')),
  note text CHECK (char_length(note) <= 300),
  ref_message_id uuid,   -- the question or the thank-you message (kept when the message is purged)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX contribution_events_helped_once ON public.contribution_events (user_id, ref_message_id) WHERE kind = 'helped';
CREATE INDEX contribution_events_user_idx ON public.contribution_events (user_id, created_at DESC);
GRANT SELECT ON public.contribution_events TO authenticated;
GRANT ALL ON public.contribution_events TO service_role;
ALTER TABLE public.contribution_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see thanks they gave or got" ON public.contribution_events FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR from_user = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.chat_message_after_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _room chat_rooms;
  _parent chat_messages;
  _author text := member_short_name(NEW.user_id);
  _link text;
  _uid uuid;
  _excerpt text := left(regexp_replace(NEW.body, '\s+', ' ', 'g'), 140);
BEGIN
  SELECT * INTO _room FROM chat_rooms WHERE id = NEW.room_id;
  _link := '/chat/' || _room.slug || '?m=' || coalesce(NEW.parent_id, NEW.id);

  IF NEW.parent_id IS NOT NULL THEN
    UPDATE chat_messages SET reply_count = reply_count + 1, last_reply_at = NEW.created_at
    WHERE id = NEW.parent_id RETURNING * INTO _parent;
    -- The person who started the thread hears about replies (unless mentioned anyway).
    IF _parent.user_id <> NEW.user_id AND NOT (_parent.user_id = ANY (NEW.mentions)) AND NEW.kind = 'text' THEN
      PERFORM notify(_parent.user_id, 'chat_reply', _author || ' replied in ' || _room.name, _excerpt, _link);
    END IF;
    -- Someone tagged on a question who answers it has helped: recorded for Seeds.
    IF _parent.is_question AND NEW.user_id = ANY (_parent.mentions) AND NEW.kind = 'text' THEN
      INSERT INTO contribution_events (user_id, from_user, kind, value, ref_message_id)
      VALUES (NEW.user_id, _parent.user_id, 'helped', 'Generous with knowledge', _parent.id)
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  FOREACH _uid IN ARRAY NEW.mentions LOOP
    IF can_read_chat_room(NEW.room_id, _uid) AND NOT is_blocked_pair(_uid, NEW.user_id) THEN
      PERFORM notify(_uid, 'chat_mention',
        CASE NEW.kind WHEN 'thanks' THEN _author || ' thanked you in ' || _room.name
                      ELSE _author || ' mentioned you in ' || _room.name END,
        _excerpt, _link);
    END IF;
  END LOOP;

  -- One-to-one rooms: the other person gets one unread notice per conversation at a time.
  IF _room.kind = 'direct' AND NEW.kind IN ('text', 'invite') THEN
    FOR _uid IN SELECT m.user_id FROM chat_room_members m WHERE m.room_id = NEW.room_id AND m.user_id <> NEW.user_id LOOP
      IF NEW.kind = 'invite' THEN
        PERFORM notify(_uid, 'chat_invite', _author || ' sent you an invitation', _excerpt, '/chat/' || _room.slug);
      ELSIF NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = _uid AND n.kind = 'chat_dm'
                          AND n.link = '/chat/' || _room.slug AND n.read_at IS NULL) THEN
        PERFORM notify(_uid, 'chat_dm', 'New message from ' || _author, _excerpt, '/chat/' || _room.slug);
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER chat_message_after_insert AFTER INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.chat_message_after_insert();

CREATE OR REPLACE FUNCTION public.chat_message_after_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.parent_id IS NOT NULL THEN
    UPDATE chat_messages SET reply_count = greatest(reply_count - 1, 0) WHERE id = OLD.parent_id;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER chat_message_after_delete AFTER DELETE ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.chat_message_after_delete();

-- Reactions: a short fixed set, so they stay warm and readable.
CREATE TABLE public.chat_reactions (
  message_id uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  emoji text NOT NULL CHECK (emoji IN ('👍', '❤️', '🎉', '🙏', '💡', '😂')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE INDEX chat_reactions_message_idx ON public.chat_reactions (message_id);
GRANT SELECT, INSERT, DELETE ON public.chat_reactions TO authenticated;
GRANT ALL ON public.chat_reactions TO service_role;
ALTER TABLE public.chat_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see reactions where they read" ON public.chat_reactions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = message_id AND public.can_read_chat_room(m.room_id, auth.uid())));
CREATE POLICY "Members react where they may post" ON public.chat_reactions FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.chat_messages m
              WHERE m.id = message_id AND public.can_post_chat_room(m.room_id, auth.uid())));
CREATE POLICY "Members take back their reactions" ON public.chat_reactions FOR DELETE TO authenticated
  USING (user_id = auth.uid());
ALTER TABLE public.chat_reactions REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_reactions;

-- Read markers per member and room.
CREATE TABLE public.chat_reads (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, room_id)
);
GRANT SELECT ON public.chat_reads TO authenticated;
GRANT ALL ON public.chat_reads TO service_role;
ALTER TABLE public.chat_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their read markers" ON public.chat_reads FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.mark_chat_read(_room_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO chat_reads (user_id, room_id, last_read_at)
  SELECT auth.uid(), _room_id, now() WHERE can_read_chat_room(_room_id, auth.uid())
  ON CONFLICT (user_id, room_id) DO UPDATE SET last_read_at = excluded.last_read_at;
  -- Opening a conversation clears its notices.
  UPDATE notifications SET read_at = now()
  WHERE user_id = auth.uid() AND read_at IS NULL AND kind IN ('chat_dm', 'chat_invite', 'chat_mention', 'chat_reply')
    AND link LIKE '/chat/' || (SELECT slug FROM chat_rooms WHERE id = _room_id) || '%';
$$;

-- Every room the member may read, with what is new for them. Event rooms show from a
-- week before until a day after the event; archived group rooms are left out.
CREATE OR REPLACE FUNCTION public.chat_overview()
RETURNS TABLE (
  id uuid, slug text, name text, description text, icon text, kind text, sort_order int,
  event_id uuid, team_id uuid, event_kind text, event_location text, starts_at timestamptz, ends_at timestamptz,
  i_am_going boolean, other_user_id uuid, other_name text, other_avatar text,
  last_message_at timestamptz, last_read_at timestamptz, unread int, unread_mentions int,
  unread_authors text[], first_unread_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (SELECT auth.uid() AS uid),
  rooms AS (
    SELECT r.* FROM chat_rooms r, me
    WHERE me.uid IS NOT NULL AND r.archived_at IS NULL AND can_read_chat_room(r.id, me.uid)
  ),
  marks AS (
    SELECT r.id AS room_id,
      coalesce((SELECT cr.last_read_at FROM chat_reads cr, me WHERE cr.user_id = me.uid AND cr.room_id = r.id),
               now() - interval '2 days') AS since
    FROM rooms r
  )
  SELECT r.id, r.slug, r.name, r.description, r.icon, r.kind, r.sort_order,
    r.event_id, r.team_id, e.kind, e.location_kind, e.starts_at, e.ends_at,
    EXISTS (SELECT 1 FROM community_event_attendees a, me WHERE a.event_id = r.event_id AND a.user_id = me.uid AND a.status = 'going'),
    o.user_id, CASE WHEN o.user_id IS NOT NULL THEN member_short_name(o.user_id) END,
    (SELECT p.avatar_url FROM profiles p WHERE p.user_id = o.user_id),
    (SELECT max(m.created_at) FROM chat_messages m WHERE m.room_id = r.id),
    (SELECT cr.last_read_at FROM chat_reads cr, me WHERE cr.user_id = me.uid AND cr.room_id = r.id),
    (SELECT count(*)::int FROM chat_messages m, me WHERE m.room_id = r.id AND m.created_at > k.since AND m.user_id <> me.uid),
    (SELECT count(*)::int FROM chat_messages m, me WHERE m.room_id = r.id AND m.created_at > k.since AND me.uid = ANY (m.mentions)),
    (SELECT coalesce(array_agg(member_short_name(x.user_id)), '{}') FROM (
       SELECT m.user_id, max(m.created_at) AS at FROM chat_messages m, me
       WHERE m.room_id = r.id AND m.created_at > k.since AND m.user_id <> me.uid
       GROUP BY m.user_id ORDER BY at DESC LIMIT 3) x),
    (SELECT m.id FROM chat_messages m, me WHERE m.room_id = r.id AND m.created_at > k.since AND m.user_id <> me.uid
       AND m.parent_id IS NULL ORDER BY m.created_at LIMIT 1)
  FROM rooms r
  JOIN marks k ON k.room_id = r.id
  LEFT JOIN community_events e ON e.id = r.event_id
  LEFT JOIN LATERAL (SELECT m.user_id FROM chat_room_members m, me WHERE m.room_id = r.id AND m.user_id <> me.uid LIMIT 1) o ON true
  WHERE r.kind <> 'event'
     OR (e.starts_at < now() + interval '7 days'
         AND coalesce(e.ends_at, e.starts_at + interval '2 hours') > now() - interval '1 day')
  ORDER BY r.sort_order, r.name
$$;

-- One-to-one rooms ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.direct_room_for(_a uuid, _b uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _key text := least(_a::text, _b::text) || ':' || greatest(_a::text, _b::text); _id uuid;
BEGIN
  SELECT id INTO _id FROM chat_rooms WHERE direct_key = _key;
  IF _id IS NULL THEN
    INSERT INTO chat_rooms (slug, name, description, icon, sort_order, kind, direct_key)
    VALUES ('dm-' || left(md5(_key), 14), 'Direct', NULL, 'MessageCircle', 300, 'direct', _key)
    ON CONFLICT (direct_key) DO NOTHING RETURNING id INTO _id;
    IF _id IS NULL THEN SELECT id INTO _id FROM chat_rooms WHERE direct_key = _key; END IF;
    INSERT INTO chat_room_members (room_id, user_id) VALUES (_id, _a), (_id, _b) ON CONFLICT DO NOTHING;
  END IF;
  RETURN _id;
END $$;
REVOKE EXECUTE ON FUNCTION public.direct_room_for(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_active_member(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE user_id = _user_id AND onboarding_completed AND directory_removed_at IS NULL)
$$;

-- Opens (or finds) the one-to-one room with another member. Returns its slug.
CREATE OR REPLACE FUNCTION public.open_direct_chat(_other uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _room uuid;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF _other IS NULL OR _other = _me OR NOT is_active_member(_other) THEN RAISE EXCEPTION 'member not found'; END IF;
  IF is_blocked_pair(_me, _other) THEN RAISE EXCEPTION 'blocked'; END IF;
  IF NOT EXISTS (SELECT 1 FROM chat_rooms WHERE direct_key = least(_me::text, _other::text) || ':' || greatest(_me::text, _other::text))
     AND (SELECT count(*) FROM chat_room_members m JOIN chat_rooms r ON r.id = m.room_id
          WHERE m.user_id = _me AND r.kind = 'direct' AND m.created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'you can start at most 20 new conversations a day';
  END IF;
  _room := direct_room_for(_me, _other);
  RETURN (SELECT slug FROM chat_rooms WHERE id = _room);
END $$;

-- 3. Reports ------------------------------------------------------------------------------
CREATE TABLE public.chat_message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  room_name text,
  body_snapshot text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('harassment', 'spam', 'guidelines', 'other')),
  note text CHECK (char_length(note) <= 500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'removed')),
  handled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX chat_message_reports_once ON public.chat_message_reports (message_id, reporter_id);
GRANT SELECT ON public.chat_message_reports TO authenticated;
GRANT ALL ON public.chat_message_reports TO service_role;
ALTER TABLE public.chat_message_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins see reports, members their own" ON public.chat_message_reports FOR SELECT TO authenticated
  USING (reporter_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.report_chat_message(_message_id uuid, _reason text, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _m chat_messages; _room text; _admin uuid;
BEGIN
  SELECT * INTO _m FROM chat_messages WHERE id = _message_id;
  IF NOT FOUND OR NOT can_read_chat_room(_m.room_id, auth.uid()) THEN RAISE EXCEPTION 'message not found'; END IF;
  IF _m.user_id = auth.uid() THEN RAISE EXCEPTION 'you cannot report your own message'; END IF;
  SELECT name INTO _room FROM chat_rooms WHERE id = _m.room_id;
  INSERT INTO chat_message_reports (message_id, reporter_id, author_id, room_name, body_snapshot, reason, note)
  VALUES (_m.id, auth.uid(), _m.user_id, CASE WHEN _room = 'Direct' THEN 'A one-to-one conversation' ELSE _room END,
          _m.body, _reason, nullif(btrim(coalesce(_note, '')), ''))
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    FOR _admin IN SELECT user_id FROM user_roles WHERE role = 'admin' LOOP
      PERFORM notify(_admin, 'chat_report', 'A chat message was reported', 'Reason: ' || _reason, '/admin/reports');
    END LOOP;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.resolve_chat_report(_report_id uuid, _remove boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _r chat_message_reports;
BEGIN
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only'; END IF;
  SELECT * INTO _r FROM chat_message_reports WHERE id = _report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'report not found'; END IF;
  IF _remove AND _r.message_id IS NOT NULL THEN DELETE FROM chat_messages WHERE id = _r.message_id; END IF;
  -- Close every report about the same message together.
  UPDATE chat_message_reports SET status = CASE WHEN _remove THEN 'removed' ELSE 'dismissed' END,
    handled_by = auth.uid(), handled_at = now()
  WHERE status = 'open' AND (id = _report_id OR (message_id IS NOT NULL AND message_id = _r.message_id));
END $$;

-- 5. Richer profiles --------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN goals text[] NOT NULL DEFAULT '{}' CHECK (cardinality(goals) <= 6),
  ADD COLUMN offers text[] NOT NULL DEFAULT '{}' CHECK (cardinality(offers) <= 8),
  ADD COLUMN seeking text[] NOT NULL DEFAULT '{}' CHECK (cardinality(seeking) <= 8),
  ADD COLUMN here_for text[] NOT NULL DEFAULT '{}' CHECK (here_for <@ ARRAY[
    'learn', 'share_knowledge', 'mentor', 'find_mentor', 'collaborate', 'start_project', 'join_project',
    'find_work', 'hire', 'network', 'give_back']::text[]),
  ADD COLUMN matching_opt_out boolean NOT NULL DEFAULT false;

-- Same view as before, with the new profile fields at the end.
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
  directory_removed_at,
  goals, offers, seeking, here_for
FROM profiles
WHERE auth.uid() IS NOT NULL
  AND (directory_removed_at IS NULL OR user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));
ALTER VIEW public.public_profiles SET (security_invoker = off);
REVOKE SELECT ON public.public_profiles FROM anon;

-- 4. Double opt-in invitations, sent as chat messages --------------------------------------
CREATE TABLE public.chat_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('group', 'connect')),
  from_user uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  to_user uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  team_id uuid REFERENCES public.community_teams(id) ON DELETE CASCADE,
  reasons text[] NOT NULL DEFAULT '{}',
  note text CHECK (char_length(note) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn')),
  room_id uuid REFERENCES public.chat_rooms(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK ((kind = 'group') = (team_id IS NOT NULL)),
  CHECK (from_user <> to_user)
);
CREATE UNIQUE INDEX chat_invites_one_pending_group ON public.chat_invites (to_user, team_id) WHERE kind = 'group' AND status = 'pending';
CREATE UNIQUE INDEX chat_invites_one_pending_connect ON public.chat_invites (from_user, to_user) WHERE kind = 'connect' AND status = 'pending';
CREATE INDEX chat_invites_from_idx ON public.chat_invites (from_user, created_at);
GRANT SELECT ON public.chat_invites TO authenticated;
GRANT ALL ON public.chat_invites TO service_role;
ALTER TABLE public.chat_invites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "The two people see an invitation" ON public.chat_invites FOR SELECT TO authenticated
  USING (from_user = auth.uid() OR to_user = auth.uid());
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_invite_fk
  FOREIGN KEY (invite_id) REFERENCES public.chat_invites(id) ON DELETE SET NULL;
ALTER TABLE public.chat_invites REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_invites;

CREATE OR REPLACE FUNCTION public.are_connected(_a uuid, _b uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM connection_requests WHERE status = 'accepted'
                 AND ((from_user_id = _a AND to_user_id = _b) OR (from_user_id = _b AND to_user_id = _a)))
$$;

-- Sends an invitation as a message in the one-to-one room. Returns the room's slug.
CREATE OR REPLACE FUNCTION public.send_chat_invite(_kind text, _to uuid, _team_id uuid, _reasons text[], _note text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _me uuid := auth.uid(); _room uuid; _invite uuid; _team community_teams; _body text;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF _to IS NULL OR _to = _me OR NOT is_active_member(_to) THEN RAISE EXCEPTION 'member not found'; END IF;
  IF is_blocked_pair(_me, _to) THEN RAISE EXCEPTION 'blocked'; END IF;
  IF (SELECT count(*) FROM chat_invites WHERE from_user = _me AND created_at > now() - interval '1 day') >= 25 THEN
    RAISE EXCEPTION 'you can send at most 25 invitations a day';
  END IF;
  _note := nullif(btrim(coalesce(_note, '')), '');
  _reasons := coalesce((SELECT array_agg(left(r, 80)) FROM unnest(_reasons) r WHERE btrim(r) <> ''), '{}');
  _reasons := _reasons[1:4];

  IF _kind = 'group' THEN
    SELECT * INTO _team FROM community_teams WHERE id = _team_id AND kind = 'workgroup' AND archived_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'work group not found'; END IF;
    IF NOT (is_community_team_member(_team_id, _me) OR has_role(_me, 'admin')) THEN RAISE EXCEPTION 'only group members can invite'; END IF;
    IF _team.join_mode = 'request' AND NOT (is_work_group_lead(_team_id, _me) OR has_role(_me, 'admin')) THEN
      RAISE EXCEPTION 'only the lead can invite to this group';
    END IF;
    IF is_community_team_member(_team_id, _to) THEN RAISE EXCEPTION 'already in the group'; END IF;
    IF EXISTS (SELECT 1 FROM chat_invites WHERE kind = 'group' AND team_id = _team_id AND to_user = _to AND status = 'pending') THEN
      RAISE EXCEPTION 'already invited';
    END IF;
    _body := 'Invitation to join the work group ' || _team.name;
  ELSIF _kind = 'connect' THEN
    IF are_connected(_me, _to) THEN RAISE EXCEPTION 'already connected'; END IF;
    IF EXISTS (SELECT 1 FROM chat_invites WHERE kind = 'connect' AND status = 'pending'
               AND ((from_user = _me AND to_user = _to) OR (from_user = _to AND to_user = _me))) THEN
      RAISE EXCEPTION 'already invited';
    END IF;
    _body := 'Invitation to connect';
  ELSE
    RAISE EXCEPTION 'bad invitation kind';
  END IF;
  IF _note IS NOT NULL THEN _body := _body || ': ' || left(_note, 300); END IF;

  _room := direct_room_for(_me, _to);
  INSERT INTO chat_invites (kind, from_user, to_user, team_id, reasons, note, room_id)
  VALUES (_kind, _me, _to, CASE WHEN _kind = 'group' THEN _team_id END, _reasons, left(_note, 300), _room)
  RETURNING id INTO _invite;
  INSERT INTO chat_messages (room_id, user_id, body, kind, invite_id) VALUES (_room, _me, _body, 'invite', _invite);
  RETURN (SELECT slug FROM chat_rooms WHERE id = _room);
END $$;

CREATE OR REPLACE FUNCTION public.respond_chat_invite(_invite_id uuid, _accept boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _i chat_invites; _me uuid := auth.uid(); _team text; _name text := member_short_name(auth.uid());
BEGIN
  SELECT * INTO _i FROM chat_invites WHERE id = _invite_id FOR UPDATE;
  IF NOT FOUND OR _i.to_user <> _me THEN RAISE EXCEPTION 'invitation not found'; END IF;
  IF _i.status <> 'pending' THEN RAISE EXCEPTION 'this invitation was already answered'; END IF;

  IF NOT _accept THEN
    -- Declining is quiet: no notice to the sender, the card just says "Not this time".
    UPDATE chat_invites SET status = 'declined', responded_at = now() WHERE id = _invite_id;
    RETURN;
  END IF;

  IF _i.kind = 'group' THEN
    SELECT name INTO _team FROM community_teams WHERE id = _i.team_id AND archived_at IS NULL;
    IF _team IS NULL THEN RAISE EXCEPTION 'this work group has closed'; END IF;
    INSERT INTO community_team_members (team_id, user_id) VALUES (_i.team_id, _me) ON CONFLICT DO NOTHING;
    DELETE FROM work_group_join_requests WHERE team_id = _i.team_id AND user_id = _me;
  ELSE
    UPDATE connection_requests SET status = 'accepted' WHERE status = 'pending'
      AND ((from_user_id = _i.from_user AND to_user_id = _me) OR (from_user_id = _me AND to_user_id = _i.from_user));
    IF NOT are_connected(_i.from_user, _me) THEN
      INSERT INTO connection_requests (from_user_id, to_user_id, message, status)
      VALUES (_i.from_user, _me, left(_i.note, 500), 'accepted');
    END IF;
  END IF;

  UPDATE chat_invites SET status = 'accepted', responded_at = now() WHERE id = _invite_id;
  IF _i.room_id IS NOT NULL THEN
    INSERT INTO chat_messages (room_id, user_id, body, kind)
    VALUES (_i.room_id, _me, CASE WHEN _i.kind = 'group' THEN _name || ' joined ' || _team ELSE 'You are now connected' END, 'system');
  END IF;
  PERFORM notify(_i.from_user, 'chat_invite_accepted',
    CASE WHEN _i.kind = 'group' THEN _name || ' joined ' || _team ELSE _name || ' accepted your invitation to connect' END,
    NULL, CASE WHEN _i.kind = 'group' THEN '/groups/' || _i.team_id ELSE '/members/' || _me END);
END $$;

CREATE OR REPLACE FUNCTION public.withdraw_chat_invite(_invite_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE chat_invites SET status = 'withdrawn', responded_at = now()
  WHERE id = _invite_id AND from_user = auth.uid() AND status = 'pending'
$$;

-- Thank a member in a room (the /thank shortcut). Recorded for Seeds later.
CREATE OR REPLACE FUNCTION public.thank_member(_room_id uuid, _to uuid, _value text, _note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _me uuid := auth.uid(); _msg uuid; _first text;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF _to IS NULL OR _to = _me OR NOT is_active_member(_to) THEN RAISE EXCEPTION 'member not found'; END IF;
  IF NOT can_post_chat_room(_room_id, _me) THEN RAISE EXCEPTION 'you cannot post here'; END IF;
  IF (SELECT count(*) FROM contribution_events WHERE from_user = _me AND kind = 'thanks' AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'you can thank at most 20 times a day';
  END IF;
  _note := nullif(btrim(coalesce(_note, '')), '');
  _first := coalesce((SELECT nullif(first_name, '') FROM profiles WHERE user_id = _to), member_short_name(_to));
  INSERT INTO chat_messages (room_id, user_id, body, kind, mentions)
  VALUES (_room_id, _me, 'Thank you @' || _first || ' · ' || _value || coalesce(' · ' || left(_note, 300), ''), 'thanks', ARRAY[_to])
  RETURNING id INTO _msg;
  INSERT INTO contribution_events (user_id, from_user, kind, value, note, ref_message_id)
  VALUES (_to, _me, 'thanks', _value, left(_note, 300), _msg);
  RETURN _msg;
END $$;

-- 6. Explainable matching ---------------------------------------------------------------
-- Candidates: onboarded, listed in the directory, not opted out, not blocked either way.
-- Every row returns the reasons it was picked; nobody is suggested without one.
CREATE OR REPLACE FUNCTION public.match_members(
  _purpose text,                 -- 'people' | 'pair' | 'group' | 'question'
  _team_id uuid DEFAULT NULL,
  _other uuid DEFAULT NULL,
  _text text DEFAULT NULL,
  _room_id uuid DEFAULT NULL,
  _limit int DEFAULT 8)
RETURNS TABLE (user_id uuid, name text, avatar_url text, headline text, score numeric, reasons text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _me uuid := auth.uid();
  _p profiles;
  _my_skills text[]; _my_offers text[]; _my_seeking text[]; _my_goals text[]; _my_interests text[];
  _g_skills text[]; _g_tokens text[]; _q_tokens text[];
BEGIN
  IF _me IS NULL THEN RETURN; END IF;
  _limit := least(greatest(coalesce(_limit, 8), 1), 24);
  SELECT * INTO _p FROM profiles WHERE profiles.user_id = _me;
  _my_skills := norm_tags(_p.skills);
  _my_offers := norm_tags(_p.offers);
  _my_seeking := norm_tags(_p.seeking);
  _my_goals := norm_tags(_p.goals);
  _my_interests := norm_tags(ARRAY(SELECT interest FROM member_interests WHERE member_interests.user_id = _me));

  IF _purpose = 'group' THEN
    IF NOT (is_community_team_member(_team_id, _me) OR has_role(_me, 'admin')) THEN RETURN; END IF;
    SELECT norm_tags(t.skills), text_tokens(t.name || ' ' || coalesce(t.description, '') || ' ' || array_to_string(t.skills, ' '))
      INTO _g_skills, _g_tokens FROM community_teams t WHERE t.id = _team_id;
  ELSIF _purpose = 'question' THEN
    -- Personal moments stay human: no suggestions on messages about struggles or conflict.
    IF coalesce(_text, '') ~* '(burn.?out|struggl|grief|griev|depress|anxi|lonel|conflict|harass|abuse|suicid|self.?harm|illness|divorce|panic|lost my job)' THEN
      RETURN;
    END IF;
    _q_tokens := text_tokens(_text);
    IF cardinality(_q_tokens) = 0 THEN RETURN; END IF;
  ELSIF _purpose NOT IN ('people', 'pair') THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH cand AS (
    SELECT c.user_id AS uid, c.avatar_url AS avatar, c.headline AS head, c.timezone AS tz,
      c.location_city AS city, c.location_country AS country,
      -- Tags keep the member's own spelling for display; comparisons use lower(btrim()).
      coalesce(c.skills, '{}') AS skills, coalesce(c.offers, '{}') AS offers, coalesce(c.seeking, '{}') AS seeking,
      coalesce(c.goals, '{}') AS goals, coalesce(c.here_for, '{}') AS here_for,
      ARRAY(SELECT DISTINCT btrim(i.interest) FROM member_interests i WHERE i.user_id = c.user_id) AS interests,
      (EXISTS (SELECT 1 FROM chat_messages m WHERE m.user_id = c.user_id AND m.created_at > now() - interval '14 days')
        OR EXISTS (SELECT 1 FROM hub_visits v WHERE v.user_id = c.user_id AND v.last_visit_at > now() - interval '14 days')) AS active,
      (SELECT count(*) FROM community_team_members tm JOIN community_teams t ON t.id = tm.team_id
        WHERE tm.user_id = c.user_id AND t.kind = 'workgroup' AND t.archived_at IS NULL) AS group_count
    FROM profiles c
    WHERE c.user_id <> _me AND c.onboarding_completed AND c.directory_removed_at IS NULL AND NOT c.matching_opt_out
      AND NOT is_blocked_pair(_me, c.user_id)
      AND (_purpose <> 'pair' OR c.user_id = _other)
      AND (_purpose <> 'group' OR (NOT is_community_team_member(_team_id, c.user_id)
           AND NOT EXISTS (SELECT 1 FROM chat_invites ci WHERE ci.kind = 'group' AND ci.team_id = _team_id
                           AND ci.to_user = c.user_id AND ci.status = 'pending')))
      AND (_purpose <> 'question' OR _room_id IS NULL OR can_read_chat_room(_room_id, c.user_id))
  ),
  found AS (
    SELECT cand.uid, x.txt, x.pts, x.ord
    FROM cand CROSS JOIN LATERAL (
      -- People and pair: what complements you, then what you share.
      SELECT 'Offers ' || o AS txt, 4::numeric AS pts, 1 AS ord FROM unnest(cand.offers) o
        WHERE _purpose IN ('people', 'pair') AND lower(btrim(o)) = ANY (_my_seeking)
      UNION ALL SELECT 'Looking for ' || s || ', which you offer', 3, 2 FROM unnest(cand.seeking) s
        WHERE _purpose IN ('people', 'pair') AND (lower(btrim(s)) = ANY (_my_offers) OR lower(btrim(s)) = ANY (_my_skills))
      UNION ALL SELECT 'Shares your goal: ' || g, 2, 3 FROM unnest(cand.goals) g
        WHERE _purpose IN ('people', 'pair') AND lower(btrim(g)) = ANY (_my_goals)
      UNION ALL SELECT 'Wants to mentor', 3, 4
        WHERE _purpose IN ('people', 'pair') AND 'mentor' = ANY (cand.here_for) AND 'find_mentor' = ANY (_p.here_for)
      UNION ALL SELECT 'Looking for a mentor', 2, 4
        WHERE _purpose IN ('people', 'pair') AND 'find_mentor' = ANY (cand.here_for) AND 'mentor' = ANY (_p.here_for)
      UNION ALL SELECT 'Wants to join a project', 2, 4
        WHERE _purpose IN ('people', 'pair') AND 'join_project' = ANY (cand.here_for) AND 'start_project' = ANY (_p.here_for)
      UNION ALL SELECT 'Also here to collaborate', 1, 5
        WHERE _purpose IN ('people', 'pair') AND 'collaborate' = ANY (cand.here_for) AND 'collaborate' = ANY (_p.here_for)
      UNION ALL SELECT 'Also knows ' || s, 1, 6 FROM unnest(cand.skills) s
        WHERE _purpose IN ('people', 'pair') AND lower(btrim(s)) = ANY (_my_skills)
      UNION ALL SELECT 'Also into ' || i, 1.5, 6 FROM unnest(cand.interests) i
        WHERE _purpose IN ('people', 'pair') AND lower(btrim(i)) = ANY (_my_interests)
      UNION ALL SELECT 'Near you (' || cand.city || ')', 1, 7
        WHERE _purpose IN ('people', 'pair') AND coalesce(cand.city, '') <> ''
          AND lower(cand.city) = lower(coalesce(_p.location_city, ''))
      UNION ALL SELECT 'Also in ' || cand.country, 0.5, 8
        WHERE _purpose IN ('people', 'pair') AND coalesce(cand.country, '') <> ''
          AND lower(cand.country) = lower(coalesce(_p.location_country, ''))
          AND lower(coalesce(cand.city, '')) <> lower(coalesce(_p.location_city, ''))
      UNION ALL (SELECT 'In ' || t.name || ' with you', 1, 8 FROM community_team_members a
        JOIN community_team_members b ON b.team_id = a.team_id AND b.user_id = cand.uid
        JOIN community_teams t ON t.id = a.team_id AND t.kind = 'workgroup' AND t.archived_at IS NULL
        WHERE _purpose IN ('people', 'pair') AND a.user_id = _me LIMIT 1)
      -- Work group: the skills and topics the group is about.
      UNION ALL SELECT 'Knows ' || s, 3, 1 FROM unnest(cand.skills) s
        WHERE _purpose = 'group' AND lower(btrim(s)) = ANY (_g_skills)
      UNION ALL SELECT 'Offers ' || o, 3, 1 FROM unnest(cand.offers) o
        WHERE _purpose = 'group' AND (lower(btrim(o)) = ANY (_g_skills) OR text_tokens(o) && _g_tokens)
      UNION ALL SELECT 'Knows ' || s, 2, 2 FROM unnest(cand.skills) s
        WHERE _purpose = 'group' AND NOT (lower(btrim(s)) = ANY (_g_skills)) AND text_tokens(s) && _g_tokens
      UNION ALL SELECT 'Interested in ' || t, 1.5, 3 FROM unnest(cand.goals || cand.interests || cand.seeking) t
        WHERE _purpose = 'group' AND text_tokens(t) && _g_tokens
      UNION ALL SELECT 'Wants to join a project', 2, 4
        WHERE _purpose = 'group' AND cand.here_for && ARRAY['join_project', 'collaborate']
      UNION ALL SELECT 'Same time zone', 0.5, 7
        WHERE _purpose = 'group' AND cand.tz IS NOT NULL AND cand.tz = _p.timezone
      -- Question: who knows about it.
      UNION ALL SELECT 'Knows ' || s, 3, 1 FROM unnest(cand.skills) s
        WHERE _purpose = 'question' AND text_tokens(s) && _q_tokens
      UNION ALL SELECT 'Offers ' || o, 3, 1 FROM unnest(cand.offers) o
        WHERE _purpose = 'question' AND text_tokens(o) && _q_tokens
      UNION ALL SELECT 'Interested in ' || t, 1, 3 FROM unnest(cand.goals || cand.interests) t
        WHERE _purpose = 'question' AND text_tokens(t) && _q_tokens
      -- Recently around: only ever adds to a real reason.
      UNION ALL SELECT 'Active in the last two weeks', 0.5, 9 WHERE cand.active
    ) x
  ),
  dedup AS (
    SELECT f.uid, f.txt, max(f.pts) AS pts, min(f.ord) AS ord FROM found f GROUP BY f.uid, f.txt
  ),
  agg AS (
    SELECT d.uid, sum(d.pts) AS pts, array_agg(d.txt ORDER BY d.ord, d.pts DESC, d.txt) AS why, bool_or(d.ord < 9) AS real_reason
    FROM dedup d GROUP BY d.uid
  )
  SELECT c.uid, member_short_name(c.uid), c.avatar, c.head,
    a.pts - CASE WHEN _purpose = 'group' AND c.group_count >= 3 THEN 1 ELSE 0 END,
    a.why[1:4]
  FROM agg a JOIN cand c ON c.uid = a.uid
  WHERE a.real_reason
  ORDER BY 5 DESC, c.active DESC, c.uid
  LIMIT CASE WHEN _purpose = 'question' THEN least(_limit, 3) ELSE _limit END;
END $$;

-- Earlier messages on the same topic, in rooms the member may read (last 30 days).
CREATE OR REPLACE FUNCTION public.related_messages(_text text, _exclude uuid DEFAULT NULL)
RETURNS TABLE (id uuid, room_slug text, room_name text, author text, excerpt text, created_at timestamptz, hits int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH q AS (SELECT text_tokens(_text) AS toks)
  SELECT m.id, r.slug, CASE WHEN r.kind = 'direct' THEN 'Your conversation' ELSE r.name END,
    member_short_name(m.user_id), left(regexp_replace(m.body, '\s+', ' ', 'g'), 160), m.created_at, h.hits
  FROM chat_messages m
  JOIN chat_rooms r ON r.id = m.room_id
  CROSS JOIN q
  CROSS JOIN LATERAL (SELECT count(*)::int AS hits FROM unnest(q.toks) t WHERE lower(m.body) LIKE '%' || t || '%') h
  WHERE auth.uid() IS NOT NULL AND cardinality(q.toks) > 0
    AND m.kind = 'text' AND m.id IS DISTINCT FROM _exclude AND m.parent_id IS NULL
    AND m.created_at > now() - interval '30 days'
    AND can_read_chat_room(m.room_id, auth.uid())
    AND h.hits >= least(2, cardinality(q.toks))
  ORDER BY h.hits DESC, m.reply_count DESC, m.created_at DESC
  LIMIT 3
$$;

-- People page sections: newest members, near you, most active this month.
CREATE OR REPLACE FUNCTION public.explore_members(_section text, _limit int DEFAULT 12)
RETURNS TABLE (user_id uuid, name text, avatar_url text, headline text, location text, detail text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (SELECT p.* FROM profiles p WHERE p.user_id = auth.uid())
  SELECT c.user_id, member_short_name(c.user_id), c.avatar_url, c.headline,
    nullif(concat_ws(', ', nullif(c.location_city, ''), nullif(c.location_country, '')), ''),
    CASE _section
      WHEN 'new' THEN 'Joined ' || to_char(c.created_at, 'DD Mon')
      WHEN 'active' THEN (SELECT count(*) FROM chat_messages m WHERE m.user_id = c.user_id AND m.created_at > now() - interval '30 days') || ' messages this month'
      ELSE NULL END
  FROM profiles c, me
  WHERE c.user_id <> me.user_id AND c.onboarding_completed AND c.directory_removed_at IS NULL
    AND NOT is_blocked_pair(me.user_id, c.user_id)
    AND (_section <> 'near' OR (coalesce(me.location_country, '') <> '' AND lower(c.location_country) = lower(me.location_country)))
    AND (_section <> 'active' OR EXISTS (SELECT 1 FROM chat_messages m WHERE m.user_id = c.user_id AND m.created_at > now() - interval '30 days'))
  ORDER BY
    CASE WHEN _section = 'near' AND lower(coalesce(c.location_city, '')) = lower(coalesce(me.location_city, '-')) THEN 0 ELSE 1 END,
    CASE WHEN _section = 'active' THEN (SELECT count(*) FROM chat_messages m WHERE m.user_id = c.user_id AND m.created_at > now() - interval '30 days') END DESC NULLS LAST,
    c.created_at DESC
  LIMIT least(greatest(coalesce(_limit, 12), 1), 30)
$$;

-- A work group's page: its details and roster (names as First L.).
CREATE OR REPLACE FUNCTION public.work_group_detail(_team_id uuid)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE (
    SELECT json_build_object(
      'id', t.id, 'name', t.name, 'description', t.description, 'join_mode', t.join_mode, 'skills', t.skills,
      'created_at', t.created_at,
      'my_role', (SELECT m.role FROM community_team_members m WHERE m.team_id = t.id AND m.user_id = auth.uid()),
      'my_request', EXISTS (SELECT 1 FROM work_group_join_requests r WHERE r.team_id = t.id AND r.user_id = auth.uid()),
      'room_slug', (SELECT r.slug FROM chat_rooms r WHERE r.team_id = t.id),
      'members', coalesce((SELECT json_agg(json_build_object('user_id', m.user_id, 'name', member_short_name(m.user_id),
          'avatar_url', p.avatar_url, 'role', m.role) ORDER BY m.role DESC, m.created_at)
        FROM community_team_members m LEFT JOIN profiles p ON p.user_id = m.user_id WHERE m.team_id = t.id), '[]'::json))
    FROM community_teams t WHERE t.id = _team_id AND t.kind = 'workgroup' AND t.archived_at IS NULL) END
$$;

-- Names for a set of members (First L.), for chat authors and mentions.
CREATE OR REPLACE FUNCTION public.member_names(_ids uuid[])
RETURNS TABLE (user_id uuid, name text, first_name text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.user_id, member_short_name(p.user_id), p.first_name, p.avatar_url
  FROM profiles p WHERE auth.uid() IS NOT NULL AND p.user_id = ANY (_ids[1:200])
$$;

-- @mention search: members whose first name starts with the typed text.
CREATE OR REPLACE FUNCTION public.mention_search(_q text, _room_id uuid DEFAULT NULL)
RETURNS TABLE (user_id uuid, name text, first_name text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.user_id, member_short_name(p.user_id), p.first_name, p.avatar_url
  FROM profiles p
  WHERE auth.uid() IS NOT NULL AND p.user_id <> auth.uid() AND p.onboarding_completed AND p.directory_removed_at IS NULL
    AND char_length(btrim(coalesce(_q, ''))) >= 1
    AND (p.first_name ILIKE btrim(_q) || '%' OR p.display_name ILIKE btrim(_q) || '%')
    AND (_room_id IS NULL OR can_read_chat_room(_room_id, p.user_id))
    AND NOT is_blocked_pair(auth.uid(), p.user_id)
  ORDER BY p.first_name
  LIMIT 6
$$;

-- Permissions ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION
  public.member_short_name(uuid), public.is_blocked_pair(uuid, uuid), public.can_read_chat_room(uuid, uuid),
  public.can_post_chat_room(uuid, uuid), public.mark_chat_read(uuid), public.chat_overview(),
  public.is_active_member(uuid), public.open_direct_chat(uuid), public.report_chat_message(uuid, text, text),
  public.resolve_chat_report(uuid, boolean), public.are_connected(uuid, uuid),
  public.send_chat_invite(text, uuid, uuid, text[], text), public.respond_chat_invite(uuid, boolean),
  public.withdraw_chat_invite(uuid), public.thank_member(uuid, uuid, text, text),
  public.match_members(text, uuid, uuid, text, uuid, int), public.related_messages(text, uuid),
  public.explore_members(text, int), public.work_group_detail(uuid), public.member_names(uuid[]),
  public.mention_search(text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.can_read_chat_room(uuid, uuid), public.can_post_chat_room(uuid, uuid),
  public.mark_chat_read(uuid), public.chat_overview(), public.open_direct_chat(uuid),
  public.report_chat_message(uuid, text, text), public.resolve_chat_report(uuid, boolean),
  public.send_chat_invite(text, uuid, uuid, text[], text), public.respond_chat_invite(uuid, boolean),
  public.withdraw_chat_invite(uuid), public.thank_member(uuid, uuid, text, text),
  public.match_members(text, uuid, uuid, text, uuid, int), public.related_messages(text, uuid),
  public.explore_members(text, int), public.work_group_detail(uuid), public.member_names(uuid[]),
  public.mention_search(text, uuid)
  TO authenticated;
-- Server-side helpers stay server-side.
REVOKE EXECUTE ON FUNCTION public.member_short_name(uuid), public.is_active_member(uuid), public.are_connected(uuid, uuid),
  public.is_blocked_pair(uuid, uuid)
  FROM authenticated;

-- "Since your last visit" now counts only messages in rooms the member may read.
CREATE OR REPLACE FUNCTION public.hub_since(_since timestamptz)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE json_build_object(
    'messages',   (SELECT count(*) FROM chat_messages WHERE created_at > _since AND user_id <> auth.uid()
                     AND can_read_chat_room(room_id, auth.uid())),
    'members',    (SELECT count(*) FROM profiles WHERE created_at > _since AND onboarding_completed),
    'recordings', (SELECT count(*) FROM community_recordings WHERE created_at > _since),
    'events',     (SELECT count(*) FROM community_events WHERE created_at > _since AND starts_at > now()),
    'work_groups',(SELECT count(*) FROM community_teams WHERE kind = 'workgroup' AND archived_at IS NULL AND created_at > _since)
  ) END
$$;
