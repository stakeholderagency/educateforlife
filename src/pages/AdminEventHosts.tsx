import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CalendarPlus, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { initialsOf } from '@/lib/hub';

type Member = { user_id: string; name: string; avatar: string | null };
type Host = Member & { granted_at: string; granted_by_name: string | null };

const nameOf = (p: { first_name: string | null; last_name: string | null; display_name: string | null; full_name: string | null }) =>
  [p.first_name, p.last_name].filter(Boolean).join(' ') || p.display_name || p.full_name || 'Member';

/** Admins give named members the right to create events. */
const AdminEventHosts = () => {
  const { user, loading, isAdmin, profile } = useAuth();
  const navigate = useNavigate();
  const [hosts, setHosts] = useState<Host[] | null>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Member[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) navigate('/auth', { replace: true });
  }, [loading, user, navigate]);

  const load = useCallback(async () => {
    const { data } = await supabase.from('event_hosts').select('user_id, granted_by, granted_at').order('granted_at', { ascending: false });
    const ids = Array.from(new Set((data ?? []).flatMap((h) => [h.user_id, h.granted_by].filter(Boolean) as string[])));
    const { data: profiles } = ids.length
      ? await supabase.from('profiles').select('user_id, first_name, last_name, display_name, full_name, avatar_url').in('user_id', ids)
      : { data: [] };
    const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
    setHosts((data ?? []).map((h) => {
      const p = byId.get(h.user_id);
      const g = h.granted_by ? byId.get(h.granted_by) : null;
      return {
        user_id: h.user_id, name: p ? nameOf(p) : 'Member', avatar: p?.avatar_url ?? null,
        granted_at: h.granted_at, granted_by_name: g ? nameOf(g).split(' ')[0] : null,
      };
    }));
  }, []);

  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setMatches([]); return; }
    const t = setTimeout(async () => {
      const like = `%${q.replace(/[%_,()]/g, '')}%`;
      const { data } = await supabase.from('profiles')
        .select('user_id, first_name, last_name, display_name, full_name, avatar_url')
        .or(`first_name.ilike.${like},last_name.ilike.${like},display_name.ilike.${like},full_name.ilike.${like}`)
        .limit(8);
      setMatches((data ?? []).map((p) => ({ user_id: p.user_id, name: nameOf(p), avatar: p.avatar_url })));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const grant = async (m: Member) => {
    setBusy(m.user_id);
    const { error } = await supabase.from('event_hosts').insert({ user_id: m.user_id });
    setBusy(null);
    if (error) return toast.error(error.code === '23505' ? `${m.name} can already create events.` : 'Could not give the right.');
    toast.success(`${m.name} can now create events.`);
    setQuery(''); setMatches([]); load();
  };

  const revoke = async (h: Host) => {
    if (!window.confirm(`Remove ${h.name}'s right to create events? Events they already made stay.`)) return;
    setBusy(h.user_id);
    const { error } = await supabase.from('event_hosts').delete().eq('user_id', h.user_id);
    setBusy(null);
    if (error) toast.error('Could not remove the right.');
    else load();
  };

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-28 pb-24 px-4 md:px-12"><div className="max-w-3xl mx-auto">{children}</div></main>
      <Footer />
    </div>
  );

  if (loading || (user && !profile)) {
    return shell(<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>);
  }
  if (!isAdmin) {
    return shell(<div className="text-center py-24"><h1 className="text-2xl font-display font-bold mb-2">Admins only</h1></div>);
  }

  const hostIds = new Set((hosts ?? []).map((h) => h.user_id));

  return shell(
    <>
      <Link to="/admin" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline mb-6"><ArrowLeft className="w-4 h-4" /> Admin</Link>
      <header className="mb-8">
        <h1 className="text-3xl font-display font-bold flex items-center gap-3"><CalendarPlus className="w-7 h-7 text-primary" /> Event hosts</h1>
        <p className="text-muted-foreground mt-2">
          Admins can always create events. Give named members the right to create them too.
          Work group leads can already add meetups for their own group.
        </p>
      </header>

      <section className="rounded-2xl border border-border bg-card p-6 mb-6">
        <Label htmlFor="host-search">Give a member hosting rights</Label>
        <div className="relative mt-2">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input id="host-search" className="h-11 pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" autoComplete="off" />
        </div>
        {matches.length > 0 && (
          <ul className="mt-2 rounded-lg border border-border divide-y divide-border">
            {matches.map((m) => (
              <li key={m.user_id} className="flex items-center gap-3 p-2.5">
                <Avatar className="w-8 h-8"><AvatarImage src={m.avatar ?? undefined} /><AvatarFallback className="text-xs">{initialsOf(m.name)}</AvatarFallback></Avatar>
                <span className="flex-1 min-w-0 truncate">{m.name}</span>
                {hostIds.has(m.user_id)
                  ? <span className="text-sm text-muted-foreground">Already a host</span>
                  : <Button size="sm" disabled={busy === m.user_id} onClick={() => grant(m)}>Give right</Button>}
              </li>
            ))}
          </ul>
        )}
        {query.trim().length >= 2 && !matches.length && <p className="text-sm text-muted-foreground mt-2">No member matches that name.</p>}
      </section>

      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="font-display text-lg font-semibold mb-3">
          {hosts === null ? 'Members who can create events' : hosts.length === 1 ? '1 member can create events' : `${hosts.length} members can create events`}
        </h2>
        {hosts === null ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /> : !hosts.length ? (
          <p className="text-sm text-muted-foreground">No one yet besides admins.</p>
        ) : (
          <ul className="divide-y divide-border">
            {hosts.map((h) => (
              <li key={h.user_id} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar className="w-9 h-9"><AvatarImage src={h.avatar ?? undefined} /><AvatarFallback className="text-xs">{initialsOf(h.name)}</AvatarFallback></Avatar>
                <div className="flex-1 min-w-0">
                  <Link to={`/members/${h.user_id}`} className="font-medium hover:text-primary">{h.name}</Link>
                  <div className="text-sm text-muted-foreground">
                    Since {new Date(h.granted_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}
                    {h.granted_by_name ? `, given by ${h.granted_by_name}` : ''}
                  </div>
                </div>
                <Button variant="outline" size="sm" disabled={busy === h.user_id} onClick={() => revoke(h)}>Remove right</Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>,
  );
};

export default AdminEventHosts;
