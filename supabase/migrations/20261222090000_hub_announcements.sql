-- Hub announcements: news and important updates from community leaders.
-- Leaders = admins and event hosts (can_host_events). Every member can read.
-- Leaders post, edit and remove their own; admins can change or remove any.

CREATE TABLE public.hub_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  link_url text CHECK (link_url IS NULL OR link_url ~* '^(https://|/)'),
  link_label text CHECK (char_length(link_label) <= 40),
  pinned boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hub_announcements_recent_idx ON public.hub_announcements (pinned DESC, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hub_announcements TO authenticated;
GRANT ALL ON public.hub_announcements TO service_role;
ALTER TABLE public.hub_announcements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read announcements" ON public.hub_announcements FOR SELECT TO authenticated USING (true);
CREATE POLICY "Leaders post announcements" ON public.hub_announcements FOR INSERT TO authenticated
  WITH CHECK (public.can_host_events(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "Leaders change their own, admins any" ON public.hub_announcements FOR UPDATE TO authenticated
  USING ((created_by = auth.uid() AND public.can_host_events(auth.uid())) OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK ((created_by = auth.uid() AND public.can_host_events(auth.uid())) OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Leaders remove their own, admins any" ON public.hub_announcements FOR DELETE TO authenticated
  USING ((created_by = auth.uid() AND public.can_host_events(auth.uid())) OR public.has_role(auth.uid(), 'admin'));

-- The author can't be changed after posting.
REVOKE UPDATE ON public.hub_announcements FROM authenticated;
GRANT UPDATE (title, body, link_url, link_label, pinned, updated_at) ON public.hub_announcements TO authenticated;
