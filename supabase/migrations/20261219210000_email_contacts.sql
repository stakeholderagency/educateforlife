-- Email status per address, kept in Supabase as the record and mirrored to Brevo.
--
-- Written only by edge functions (service role):
--   legacy-invite   -> legacy_status invited / activated (and pushes the same to Brevo)
--   brevo-webhook   -> unsubscribes, bounces, spam complaints and other email events from Brevo
-- Admins can read it (directory shows unsubscribed / invited status).

CREATE TABLE public.email_contacts (
  email text PRIMARY KEY CHECK (email = lower(email)),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  legacy_member_id uuid,            -- no FK: the legacy row is deleted on activation
  brevo_contact_id bigint,
  legacy_status text CHECK (legacy_status IN ('invited', 'activated')),
  invited_at timestamptz,
  activated_at timestamptz,
  unsubscribed_at timestamptz,      -- set from Brevo; invites are refused while set
  hard_bounced_at timestamptz,
  spam_reported_at timestamptz,
  last_event text,                  -- e.g. delivered, opened, click, soft_bounce
  last_event_at timestamptz,
  brevo_synced_at timestamptz,
  brevo_sync_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_contacts_legacy_idx ON public.email_contacts (legacy_member_id);
CREATE INDEX email_contacts_user_idx ON public.email_contacts (user_id);

CREATE TRIGGER update_email_contacts_updated_at
  BEFORE UPDATE ON public.email_contacts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.email_contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view email contacts"
  ON public.email_contacts FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

REVOKE ALL ON public.email_contacts FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.email_contacts FROM authenticated;
