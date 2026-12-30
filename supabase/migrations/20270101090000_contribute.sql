-- How members want to contribute (Lazi, 2026-12-30): asked as the last step of setting up a
-- profile. The options are the activities that earn Seeds (seed_activities), so names and Seeds
-- always match the "Earn Seeds" dialog. Ticking one records interest; it earns nothing by itself.
--
-- Only the member and admins read these columns: public_profiles does not include them.
-- Volunteers for an activity:
--   SELECT * FROM profiles WHERE contribute_activities @> ARRAY['<seed_activities.id>']::uuid[];

ALTER TABLE public.profiles
  ADD COLUMN contribute_activities uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(contribute_activities) <= 100),
  ADD COLUMN contribute_note text CHECK (char_length(contribute_note) <= 1000);

-- The descriptions now also introduce the activities to people who have not done them yet, so
-- they say what you do instead of what you did. A text an admin has changed is left alone.
UPDATE public.seed_activities a SET description = v.new
FROM (VALUES
  ('You led a Townhall session or another live conversation for members.', 'Lead a Townhall session or another live conversation for members.'),
  ('You gave another member your time and experience, one to one.', 'Give another member your time and experience, one to one.'),
  ('You read another member''s work and gave feedback they could use.', 'Read another member''s work and give feedback they can use.'),
  ('You taught members something you know.', 'Teach members something you know.'),
  ('You brought your work group together and moved its work forward.', 'Bring your work group together and move its work forward.'),
  ('You invited someone who joined, or helped a new member get started.', 'Invite someone who joins, or help a new member get started.'),
  ('You shared a recording, guide or tool that other members can use.', 'Share a recording, guide or tool that other members can use.')
) AS v(old, new)
WHERE a.description = v.old;

-- Merging duplicate members fills in these answers too when the kept record has none.
DO $$
DECLARE
  def text := pg_get_functiondef('public.admin_merge_members(text, text[], text, jsonb, uuid)'::regprocedure);
  patched text := replace(def, '''seeking'', ''offers'']', '''seeking'', ''offers'', ''contribute_activities'', ''contribute_note'']');
BEGIN
  IF patched = def THEN RAISE EXCEPTION 'admin_merge_members has changed: add the contribute columns by hand'; END IF;
  EXECUTE patched;
END $$;
