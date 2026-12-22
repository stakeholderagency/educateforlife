-- Pathways welcome questions and opt-in matching (Lazi, 2026-12-22).
--  * Matching is opt-in: members are suggested to others only after they say yes
--    (profiles.matching_opt_in). Everyone starts out not opted in.
--  * New welcome questions for Pathways (Tier 1): skills I want to grow, and how
--    fellow members can best help me. Asked of new members and of legacy members
--    when they activate; welcome_answered_at records that they have seen them.
--  * Matching also uses the skills members want to grow. Still no AI: plain rules,
--    every suggestion with its reasons.

ALTER TABLE public.profiles
  ADD COLUMN matching_opt_in boolean NOT NULL DEFAULT false,
  ADD COLUMN matching_opt_in_at timestamptz,
  ADD COLUMN growing_skills text[] NOT NULL DEFAULT '{}' CHECK (cardinality(growing_skills) <= 5),
  ADD COLUMN help_ways text[] NOT NULL DEFAULT '{}' CHECK (help_ways <@ ARRAY[
    'chat', 'feedback', 'learning_buddy', 'mentor', 'work_group', 'workshops', 'introductions']::text[]),
  ADD COLUMN welcome_answered_at timestamptz;

-- Keep the moment of consent.
CREATE OR REPLACE FUNCTION public.stamp_matching_opt_in()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.matching_opt_in AND NOT coalesce(OLD.matching_opt_in, false) THEN NEW.matching_opt_in_at := now(); END IF;
  IF NOT NEW.matching_opt_in THEN NEW.matching_opt_in_at := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_matching_opt_in BEFORE INSERT OR UPDATE OF matching_opt_in ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.stamp_matching_opt_in();

-- The opt-out from yesterday is replaced by the opt-in above.
ALTER TABLE public.profiles DROP COLUMN matching_opt_out;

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
  goals, offers, seeking, here_for,
  growing_skills, help_ways
FROM profiles
WHERE auth.uid() IS NOT NULL
  AND (directory_removed_at IS NULL OR user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));
ALTER VIEW public.public_profiles SET (security_invoker = off);
REVOKE SELECT ON public.public_profiles FROM anon;

-- Matching: only members who opted in; skills to grow count too.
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
  _my_skills text[]; _my_offers text[]; _my_seeking text[]; _my_goals text[]; _my_interests text[]; _my_growing text[];
  _g_skills text[]; _g_tokens text[]; _q_tokens text[];
BEGIN
  IF _me IS NULL THEN RETURN; END IF;
  _limit := least(greatest(coalesce(_limit, 8), 1), 24);
  SELECT * INTO _p FROM profiles WHERE profiles.user_id = _me;
  _my_skills := norm_tags(_p.skills);
  _my_offers := norm_tags(_p.offers);
  _my_seeking := norm_tags(_p.seeking);
  _my_goals := norm_tags(_p.goals);
  _my_growing := norm_tags(_p.growing_skills);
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
      coalesce(c.growing_skills, '{}') AS growing, coalesce(c.help_ways, '{}') AS help_ways,
      ARRAY(SELECT DISTINCT btrim(i.interest) FROM member_interests i WHERE i.user_id = c.user_id) AS interests,
      (EXISTS (SELECT 1 FROM chat_messages m WHERE m.user_id = c.user_id AND m.created_at > now() - interval '14 days')
        OR EXISTS (SELECT 1 FROM hub_visits v WHERE v.user_id = c.user_id AND v.last_visit_at > now() - interval '14 days')) AS active,
      (SELECT count(*) FROM community_team_members tm JOIN community_teams t ON t.id = tm.team_id
        WHERE tm.user_id = c.user_id AND t.kind = 'workgroup' AND t.archived_at IS NULL) AS group_count
    FROM profiles c
    WHERE c.user_id <> _me AND c.onboarding_completed AND c.directory_removed_at IS NULL AND c.matching_opt_in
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
      -- Pathways: someone who knows a skill you want to grow, or is growing the same one.
      UNION ALL SELECT 'Can help you grow ' || s, 3, 1 FROM unnest(cand.skills || cand.offers) s
        WHERE _purpose IN ('people', 'pair') AND lower(btrim(s)) = ANY (_my_growing)
          AND cand.here_for && ARRAY['mentor', 'share_knowledge', 'give_back', 'collaborate']
      UNION ALL SELECT 'Knows ' || s || ', which you want to grow', 2, 2 FROM unnest(cand.skills) s
        WHERE _purpose IN ('people', 'pair') AND lower(btrim(s)) = ANY (_my_growing)
          AND NOT (cand.here_for && ARRAY['mentor', 'share_knowledge', 'give_back', 'collaborate'])
      UNION ALL SELECT 'Wants to grow ' || s || ', which you know', 2, 2 FROM unnest(cand.growing) s
        WHERE _purpose IN ('people', 'pair') AND lower(btrim(s)) = ANY (_my_skills)
      UNION ALL SELECT 'Also growing ' || s, 1.5, 5 FROM unnest(cand.growing) s
        WHERE _purpose IN ('people', 'pair') AND lower(btrim(s)) = ANY (_my_growing)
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
      UNION ALL SELECT 'Interested in ' || t, 1.5, 3 FROM unnest(cand.goals || cand.interests || cand.seeking || cand.growing) t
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
