import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, UserMinus } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';

interface Removed {
  id: string;
  reason: 'unsubscribed' | 'spam_report' | 'declined_invitation' | 'account_deleted' | 'deleted_by_admin' | 'merged';
  name: string | null;
  email: string | null;
  removed_at: string;
  merged_into_user_id: string | null;
  merged_into_legacy_id: string | null;
}

const reasonLabel: Record<Removed['reason'], string> = {
  unsubscribed: 'Unsubscribed',
  spam_report: 'Marked our email as spam',
  declined_invitation: 'Declined Legacy invitation',
  account_deleted: 'Deleted their account',
  deleted_by_admin: 'Deleted by an admin',
  merged: 'Merged duplicate',
};

/** Admin list of members removed from the directory, for any reason. */
const AdminRemoved = () => {
  const { user, loading, isAdmin, profile } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Removed[] | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!loading && !user) navigate('/auth', { replace: true });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!isAdmin) return;
    supabase
      .from('removed_members' as any)
      .select('id, reason, name, email, removed_at, merged_into_user_id, merged_into_legacy_id')
      .order('removed_at', { ascending: false })
      .then(({ data }) => setRows((data || []) as any));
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

  if (loading || (user && !profile) || (isAdmin && rows === null)) {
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

  const q = search.trim().toLowerCase();
  const shown = (rows || []).filter((r) => !q || (r.name || '').toLowerCase().includes(q) || (r.email || '').toLowerCase().includes(q));

  return shell(
    <>
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6">
        <ArrowLeft className="w-4 h-4" /> Admin
      </Link>
      <header className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <UserMinus className="w-7 h-7 text-warm" />
          <h1 className="text-3xl font-display font-bold">Removed members</h1>
        </div>
        <p className="text-muted-foreground">
          People who left the member directory: they unsubscribed, declined their Legacy invitation, or deleted their account.
          Records an admin deleted or merged into another one are listed here too.
        </p>
      </header>

      <Input placeholder="Search by name or email..." value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm mb-6" />

      {shown.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center">{rows?.length ? 'No matches.' : 'Nobody has been removed yet.'}</p>
      ) : (
        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-sm">
            <thead className="bg-secondary/40 text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Reason</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-4 py-3 text-foreground">{r.name || '—'}</td>
                  <td className="px-4 py-3">{r.email ? <a href={`mailto:${r.email}`} className="text-primary hover:underline">{r.email}</a> : '—'}</td>
                  <td className="px-4 py-3"><Badge variant="secondary">{reasonLabel[r.reason] ?? r.reason}</Badge>
                    {(r.merged_into_user_id || r.merged_into_legacy_id) && (
                      <Link
                        to={r.merged_into_user_id ? `/members/${r.merged_into_user_id}` : `/members/legacy/${r.merged_into_legacy_id}`}
                        className="ml-2 text-primary hover:underline"
                      >
                        See the record kept
                      </Link>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{new Date(r.removed_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
};

export default AdminRemoved;
