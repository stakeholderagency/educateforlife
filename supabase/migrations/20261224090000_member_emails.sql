-- Bulk emails to selected members, and an email activity log per member.
--
--   email_batches  one row per "send to everyone selected" (subject + body written once)
--   member_emails  one row per email sent to one person: subject, sent time, and the
--                  delivery status that Brevo reports back (delivered, opened, bounced ...)
--
-- Written only by edge functions (service role):
--   legacy-invite  -> inserts batches and member_emails when it sends
--   brevo-webhook  -> updates member_emails status by Brevo message id
-- Admins can read both (directory status line, member activity, batch results).

CREATE TABLE public.email_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL DEFAULT 'legacy_invite',
  subject text NOT NULL,
  body text NOT NULL,
  sent_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recipient_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.member_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid REFERENCES public.email_batches(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'legacy_invite',
  email text NOT NULL CHECK (email = lower(email)),
  member_name text,
  legacy_member_id uuid,            -- no FK: the legacy row is deleted on activation
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  invitation_id uuid REFERENCES public.legacy_invitations(id) ON DELETE SET NULL,
  subject text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  sent_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  brevo_message_id text,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN (
    'sent', 'delivered', 'opened', 'clicked', 'deferred', 'soft_bounce',
    'hard_bounce', 'invalid_email', 'blocked', 'spam', 'unsubscribed', 'error')),
  status_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz
);

CREATE INDEX member_emails_legacy_idx ON public.member_emails (legacy_member_id, sent_at DESC);
CREATE INDEX member_emails_user_idx ON public.member_emails (user_id, sent_at DESC);
CREATE INDEX member_emails_batch_idx ON public.member_emails (batch_id);
CREATE INDEX member_emails_message_idx ON public.member_emails (brevo_message_id);
CREATE INDEX member_emails_email_idx ON public.member_emails (email);

ALTER TABLE public.email_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_emails ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view email batches"
  ON public.email_batches FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can view member emails"
  ON public.member_emails FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

REVOKE ALL ON public.email_batches FROM anon;
REVOKE ALL ON public.member_emails FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.email_batches FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.member_emails FROM authenticated;

-- Invites sent before this change go into the activity log too.
INSERT INTO public.member_emails
  (kind, email, member_name, legacy_member_id, user_id, invitation_id, subject, sent_at, sent_by, brevo_message_id, status, status_at)
SELECT 'legacy_invite', lower(trim(i.email)), i.member_name, i.legacy_member_id, i.accepted_user_id, i.id,
       i.subject, i.sent_at, i.sent_by, i.brevo_message_id,
       CASE WHEN c.last_event IN ('delivered', 'opened', 'click') AND c.last_event_at >= i.sent_at
            THEN CASE c.last_event WHEN 'click' THEN 'clicked' ELSE c.last_event END
            ELSE 'sent' END,
       i.sent_at
FROM public.legacy_invitations i
LEFT JOIN public.email_contacts c ON c.email = lower(trim(i.email));
