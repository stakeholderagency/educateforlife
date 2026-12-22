import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { MEMBER_EMAIL_COLUMNS, emailStatusLabel, emailStatusTone, formatSentAt, type MemberEmail } from '@/lib/memberEmails';

/** Admin-only: emails sent to one member ("Subject" sent on date and time, with Brevo status). */
const MemberEmailActivity = ({ legacyId, userId }: { legacyId?: string; userId?: string }) => {
  const [rows, setRows] = useState<MemberEmail[] | null>(null);

  useEffect(() => {
    if (!legacyId && !userId) return;
    let q = supabase.from('member_emails' as any).select(MEMBER_EMAIL_COLUMNS).order('sent_at', { ascending: false }).limit(50);
    q = legacyId ? q.eq('legacy_member_id', legacyId) : q.eq('user_id', userId!);
    q.then(({ data }) => setRows((data || []) as any));
  }, [legacyId, userId]);

  return (
    <div className="bg-card border border-border rounded-xl p-6 mb-6">
      <h2 className="font-display text-lg font-semibold text-foreground mb-1">Email activity</h2>
      <p className="text-xs text-muted-foreground mb-4">Only admins see this. Status comes from Brevo.</p>
      {rows === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No emails sent yet.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3">
              <Mail className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <p className="text-sm text-foreground">
                  "{r.subject}" sent on {formatSentAt(r.sent_at)}
                </p>
                <p className={`text-xs ${emailStatusTone(r.status)}`}>
                  {emailStatusLabel[r.status] ?? r.status}
                  {r.status !== 'sent' && ` · ${formatSentAt(r.status_at)}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default MemberEmailActivity;
