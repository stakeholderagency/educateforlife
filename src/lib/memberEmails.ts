/** Admin-only email log (public.member_emails) and its status labels. */

export interface MemberEmail {
  id: string;
  batch_id: string | null;
  email: string;
  member_name: string | null;
  legacy_member_id: string | null;
  user_id: string | null;
  invitation_id: string | null;
  subject: string;
  sent_at: string;
  status: string;
  status_at: string;
}

export const MEMBER_EMAIL_COLUMNS =
  'id, batch_id, email, member_name, legacy_member_id, user_id, invitation_id, subject, sent_at, status, status_at';

export const emailStatusLabel: Record<string, string> = {
  sent: 'Sent',
  deferred: 'Delayed',
  delivered: 'Delivered',
  opened: 'Opened',
  clicked: 'Clicked the link',
  soft_bounce: 'Temporary bounce',
  hard_bounce: 'Bounced',
  invalid_email: 'Invalid address',
  blocked: 'Blocked by Brevo',
  spam: 'Marked as spam',
  unsubscribed: 'Unsubscribed',
  error: 'Error',
};

/** Colour class for a status: green when read, red when it failed, muted otherwise. */
export const emailStatusTone = (status: string) =>
  ['opened', 'clicked'].includes(status)
    ? 'text-emerald-500'
    : ['hard_bounce', 'invalid_email', 'blocked', 'spam', 'unsubscribed', 'error'].includes(status)
      ? 'text-destructive'
      : status === 'soft_bounce' || status === 'deferred'
        ? 'text-warm'
        : 'text-muted-foreground';

export const formatSentAt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Brevo free plan: 300 emails a day. The function stops bulk invites at this number (UTC day). */
export const DAILY_INVITE_LIMIT = 250;
