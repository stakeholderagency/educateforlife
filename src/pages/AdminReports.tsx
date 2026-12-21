import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Flag } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { REPORT_REASONS } from '@/lib/chat';

type Report = {
  id: string; message_id: string | null; reporter_id: string; author_id: string | null; room_name: string | null;
  body_snapshot: string; reason: string; note: string | null; status: string; created_at: string;
};

/** Admins: reported chat messages. Remove the message, or dismiss the report. */
const AdminReports = () => {
  const { user, isAdmin, loading } = useAuth();
  const navigate = useNavigate();
  const [reports, setReports] = useState<Report[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);

  useEffect(() => { if (!loading && (!user || !isAdmin)) navigate('/', { replace: true }); }, [loading, user, isAdmin, navigate]);

  const load = useCallback(async () => {
    let q = supabase.from('chat_message_reports').select('*').order('created_at', { ascending: false }).limit(100);
    if (!showAll) q = q.eq('status', 'open');
    const { data } = await q;
    const list = (data ?? []) as Report[];
    setReports(list);
    const ids = Array.from(new Set(list.flatMap((r) => [r.reporter_id, r.author_id]).filter(Boolean) as string[]));
    if (ids.length) {
      const { data: n } = await supabase.rpc('member_names', { _ids: ids });
      setNames(Object.fromEntries((n ?? []).map((x) => [x.user_id, x.name])));
    }
  }, [showAll]);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  const resolve = async (r: Report, remove: boolean) => {
    if (remove && !window.confirm('Remove this message for everyone?')) return;
    const { error } = await supabase.rpc('resolve_chat_report', { _report_id: r.id, _remove: remove });
    if (error) return toast.error('Could not save that.');
    toast.success(remove ? 'Message removed' : 'Report dismissed');
    load();
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 md:px-8 pt-24 md:pt-28 pb-24">
        <Link to="/admin" className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"><ArrowLeft className="h-4 w-4" /> Admin</Link>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><Flag className="h-7 w-7 text-primary" /> Chat reports</h1>
          <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show open only' : 'Show handled too'}</Button>
        </div>
        {!reports.length && <p className="text-muted-foreground">No {showAll ? '' : 'open '}reports. All calm.</p>}
        <ul className="space-y-3">
          {reports.map((r) => (
            <li key={r.id} className="rounded-2xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span><strong>{REPORT_REASONS.find((x) => x.value === r.reason)?.label ?? r.reason}</strong> in {r.room_name ?? 'a room'}</span>
                <span className="text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
              </div>
              <blockquote className="mt-3 whitespace-pre-wrap rounded-lg bg-secondary/60 px-4 py-3 text-sm">{r.body_snapshot}</blockquote>
              <p className="mt-2 text-xs text-muted-foreground">
                Written by {r.author_id ? <Link className="text-primary hover:underline" to={`/members/${r.author_id}`}>{names[r.author_id] ?? 'a member'}</Link> : 'a former member'}
                {' · '}reported by {names[r.reporter_id] ?? 'a member'}
              </p>
              {r.note && <p className="mt-2 text-sm italic">"{r.note}"</p>}
              {r.status === 'open' ? (
                <div className="mt-4 flex gap-2">
                  <Button size="sm" variant="destructive" onClick={() => resolve(r, true)} disabled={!r.message_id}>Remove message</Button>
                  <Button size="sm" variant="outline" onClick={() => resolve(r, false)}>Dismiss</Button>
                  {!r.message_id && <span className="self-center text-xs text-muted-foreground">The message is already gone.</span>}
                </div>
              ) : <p className="mt-3 text-sm text-muted-foreground">{r.status === 'removed' ? 'Message removed' : 'Dismissed'}</p>}
            </li>
          ))}
        </ul>
      </main>
      <Footer />
    </div>
  );
};

export default AdminReports;
