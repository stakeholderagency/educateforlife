import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Mails } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { MEMBER_EMAIL_COLUMNS, emailStatusLabel, emailStatusTone, formatSentAt, type MemberEmail } from '@/lib/memberEmails';

interface Batch {
  id: string;
  subject: string;
  recipient_count: number;
  created_at: string;
}

interface Invitation {
  id: string;
  accepted_at: string | null;
  declined_at: string | null;
}

const FAILED = ['hard_bounce', 'invalid_email', 'blocked', 'spam', 'error'];

/** Admin: results of each "send to everyone selected" batch, and every invite sent one by one. */
const AdminEmails = () => {
  const { user, loading, isAdmin, profile } = useAuth();
  const navigate = useNavigate();
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [emails, setEmails] = useState<MemberEmail[]>([]);
  const [invites, setInvites] = useState<Record<string, Invitation>>({});
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) navigate('/auth', { replace: true });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!isAdmin) return;
    (async () => {
      const [b, e, i] = await Promise.all([
        supabase.from('email_batches' as any).select('id, subject, recipient_count, created_at').order('created_at', { ascending: false }),
        supabase.from('member_emails' as any).select(MEMBER_EMAIL_COLUMNS).order('sent_at', { ascending: false }).limit(5000),
        supabase.from('legacy_invitations' as any).select('id, accepted_at, declined_at').limit(5000),
      ]);
      setBatches((b.data || []) as any);
      setEmails((e.data || []) as any);
      setInvites(Object.fromEntries(((i.data || []) as any[]).map((x) => [x.id, x])));
    })();
  }, [isAdmin]);

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-28 pb-24 px-6 md:px-12">
        <div className="max-w-5xl mx-auto">{children}</div>
      </main>
      <Footer />
    </div>
  );

  if (loading || (user && !profile) || (isAdmin && batches === null)) {
    return shell(<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>);
  }
  if (!isAdmin) {
    return shell(
      <div className="text-center py-24">
        <h1 className="text-2xl font-display font-bold mb-2">Admins only</h1>
        <p className="text-muted-foreground">This area is for Educatefor.Life admins.</p>
      </div>,
    );
  }

  const summarise = (rows: MemberEmail[]) => ({
    sent: rows.length,
    delivered: rows.filter((r) => ['delivered', 'opened', 'clicked'].includes(r.status)).length,
    opened: rows.filter((r) => ['opened', 'clicked'].includes(r.status)).length,
    failed: rows.filter((r) => FAILED.includes(r.status)).length,
    unsubscribed: rows.filter((r) => r.status === 'unsubscribed').length,
    activated: rows.filter((r) => r.invitation_id && invites[r.invitation_id]?.accepted_at).length,
    declined: rows.filter((r) => r.invitation_id && invites[r.invitation_id]?.declined_at).length,
  });

  const groups: { id: string; title: string; when: string; planned: number; rows: MemberEmail[] }[] = [
    ...(batches || []).map((b) => ({
      id: b.id, title: b.subject, when: b.created_at, planned: b.recipient_count,
      rows: emails.filter((e) => e.batch_id === b.id),
    })),
  ];
  const singles = emails.filter((e) => !e.batch_id);
  if (singles.length) {
    groups.push({ id: 'singles', title: 'Invites sent one by one', when: singles[0].sent_at, planned: singles.length, rows: singles });
  }

  return shell(
    <>
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6">
        <ArrowLeft className="w-4 h-4" /> Admin
      </Link>
      <header className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <Mails className="w-7 h-7 text-warm" />
          <h1 className="text-3xl font-display font-bold">Legacy invite emails</h1>
        </div>
        <p className="text-muted-foreground">
          How each batch is doing. To send a new batch, go to the{' '}
          <Link to="/members/directory" className="text-primary hover:underline">members directory</Link>, choose
          "Select members to email", and pick who should get it.
        </p>
      </header>

      {groups.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center">No invites have been sent yet.</p>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const s = summarise(g.rows);
            return (
              <div key={g.id} className="bg-card border border-border rounded-xl">
                <button type="button" className="w-full text-left p-5" onClick={() => setOpen(open === g.id ? null : g.id)}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display font-semibold text-foreground">{g.title}</h2>
                    <span className="text-xs text-muted-foreground">{formatSentAt(g.when)}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-sm">
                    <span className="text-foreground">{s.sent} sent{g.planned > s.sent ? ` of ${g.planned}` : ''}</span>
                    <span className="text-muted-foreground">{s.delivered} delivered</span>
                    <span className="text-emerald-500">{s.opened} opened</span>
                    <span className="text-emerald-500 font-medium">{s.activated} activated</span>
                    {s.declined > 0 && <span className="text-muted-foreground">{s.declined} declined</span>}
                    {s.failed > 0 && <span className="text-destructive">{s.failed} bounced or blocked</span>}
                    {s.unsubscribed > 0 && <span className="text-destructive">{s.unsubscribed} unsubscribed</span>}
                  </div>
                </button>
                {open === g.id && (
                  <ul className="border-t border-border divide-y divide-border text-sm">
                    {g.rows.map((r) => {
                      const inv = r.invitation_id ? invites[r.invitation_id] : undefined;
                      return (
                        <li key={r.id} className="px-5 py-2.5 flex flex-wrap justify-between gap-2">
                          <span className="text-foreground">
                            {r.legacy_member_id ? (
                              <Link to={`/members/legacy/${r.legacy_member_id}`} className="hover:underline">{r.member_name || r.email}</Link>
                            ) : r.user_id ? (
                              <Link to={`/members/${r.user_id}`} className="hover:underline">{r.member_name || r.email}</Link>
                            ) : (r.member_name || r.email)}
                            <span className="text-muted-foreground ml-2">{r.email}</span>
                          </span>
                          <span className="text-xs">
                            {inv?.accepted_at ? <span className="text-emerald-500 font-medium">Activated</span>
                              : inv?.declined_at ? <span className="text-muted-foreground">Declined</span>
                                : <span className={emailStatusTone(r.status)}>{emailStatusLabel[r.status] ?? r.status}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>,
  );
};

export default AdminEmails;
