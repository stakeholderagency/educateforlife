-- Email for connect invitations (Lazi, 2026-12-22): the member who is invited gets an
-- email whose button opens the sender's profile, where they accept or decline.
--
--  * A new connect invitation wakes the hub-mail edge function (pg_net, after commit).
--    hub-mail's 10-minute reminder run also picks up anything that is still waiting.
--  * claim_connect_invite_emails() hands out each invitation once. A failed send is
--    tried again every 2 hours, at most 12 times, while the invitation is still open.
--  * One email per sender and receiver in 7 days, so withdrawing and inviting again
--    does not send another one. (The in-app notice still arrives.)
--  * The log is its own table, not columns on chat_invites: both members can read
--    chat_invites, and the sender must not learn that the other has unsubscribed.

CREATE TABLE public.connect_invite_emails (
  invite_id uuid PRIMARY KEY REFERENCES public.chat_invites(id) ON DELETE CASCADE,
  attempts int NOT NULL DEFAULT 1,
  next_try_at timestamptz,          -- null = nothing more to do
  sent_at timestamptz,
  result text,                      -- sent | suppressed | recent | before_launch | the last error
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.connect_invite_emails TO service_role;
REVOKE ALL ON public.connect_invite_emails FROM anon, authenticated;
ALTER TABLE public.connect_invite_emails ENABLE ROW LEVEL SECURITY;

-- Invitations from before this change are not emailed.
INSERT INTO public.connect_invite_emails (invite_id, attempts, result)
SELECT id, 0, 'before_launch' FROM public.chat_invites WHERE kind = 'connect';

CREATE OR REPLACE FUNCTION public.claim_connect_invite_emails()
RETURNS TABLE (invite_id uuid, from_user uuid, to_user uuid, email text, to_first text,
               from_name text, from_headline text, note text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
#variable_conflict use_column
BEGIN
  -- Already emailed about this sender in the last 7 days: log it and leave it.
  INSERT INTO connect_invite_emails (invite_id, attempts, result)
  SELECT i.id, 0, 'recent' FROM chat_invites i
  WHERE i.kind = 'connect' AND i.status = 'pending'
    AND EXISTS (SELECT 1 FROM chat_invites o JOIN connect_invite_emails e ON e.invite_id = o.id
                WHERE o.from_user = i.from_user AND o.to_user = i.to_user AND o.id <> i.id
                  AND e.sent_at > now() - interval '7 days')
  ON CONFLICT DO NOTHING;

  RETURN QUERY
  WITH claimed AS (
    INSERT INTO connect_invite_emails AS c (invite_id, next_try_at)
    SELECT i.id, now() + interval '2 hours' FROM chat_invites i
    LEFT JOIN connect_invite_emails e ON e.invite_id = i.id
    WHERE i.kind = 'connect' AND i.status = 'pending'
      AND (e.invite_id IS NULL OR (e.next_try_at <= now() AND e.attempts < 12))
      AND is_active_member(i.from_user) AND is_active_member(i.to_user)
      AND NOT is_blocked_pair(i.from_user, i.to_user)
    ORDER BY i.created_at
    LIMIT 20
    ON CONFLICT (invite_id) DO UPDATE SET attempts = c.attempts + 1, next_try_at = now() + interval '2 hours'
      WHERE c.next_try_at <= now()
    RETURNING c.invite_id
  )
  SELECT i.id, i.from_user, i.to_user, lower(u.email)::text,
    coalesce(nullif(btrim(t.first_name), ''), split_part(member_short_name(i.to_user), ' ', 1)),
    member_short_name(i.from_user), nullif(btrim(coalesce(f.headline, '')), ''), i.note
  FROM claimed
  JOIN chat_invites i ON i.id = claimed.invite_id
  JOIN auth.users u ON u.id = i.to_user
  JOIN profiles f ON f.user_id = i.from_user
  JOIN profiles t ON t.user_id = i.to_user;
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_connect_invite_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_connect_invite_emails() TO service_role;

-- Ask hub-mail to send now. Never lets an email problem stop the invitation itself.
CREATE OR REPLACE FUNCTION public.connect_invite_wake_mail()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM net.http_post(
    url := 'https://xrqjoivtqxkrwwwkllgc.supabase.co/functions/v1/hub-mail',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"action": "connect_invites"}'::jsonb,
    timeout_milliseconds := 20000);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'connect invite email not queued: %', SQLERRM;
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.connect_invite_wake_mail() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER connect_invite_wake_mail AFTER INSERT ON public.chat_invites
  FOR EACH ROW WHEN (NEW.kind = 'connect') EXECUTE FUNCTION public.connect_invite_wake_mail();
