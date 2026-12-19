import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, Users } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import logo from '/logo.png';

type Info = {
  status: 'valid' | 'expired' | 'joined' | 'added' | 'declined' | 'invalid';
  name: string; email: string; inviter: string; note: string | null;
  group: { id: string; name: string; description: string | null; members: number };
};

/** Landing page for a work group invitation (/invite?token=...). Accepting creates the account and joins the group. */
const GroupInvite = () => {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'declined' | 'sign_in'>('loading');
  const [name, setName] = useState('');
  const [coc, setCoc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const call = (body: Record<string, unknown>) => supabase.functions.invoke('hub-mail', { body: { ...body, token } });

  useEffect(() => {
    if (!token) { setInfo({ status: 'invalid' } as Info); setState('ready'); return; }
    (async () => {
      if (params.get('answer') === 'decline') {
        await call({ action: 'group_decline' });
        setState('declined');
        return;
      }
      const { data, error } = await call({ action: 'group_lookup' });
      if (error || !data?.status) { setState('error'); return; }
      setInfo(data); setName(data.name ?? ''); setState('ready');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const accept = async () => {
    setProblem(null);
    if (!user && !coc) return setProblem('Please agree to the Code of Conduct to join.');
    setBusy(true);
    const { data, error } = await call({ action: 'group_accept', name: name.trim(), coc });
    if (error || !data?.status) { setBusy(false); return setProblem('Something went wrong. Please try again.'); }
    if (data.status === 'joined') { navigate('/hub#groups', { replace: true }); return; }
    if (data.status === 'sign_in') { setBusy(false); setState('sign_in'); return; }
    if (data.status === 'joined_new') {
      const { error: otpError } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' });
      if (otpError) { setBusy(false); setState('sign_in'); return; }
      navigate('/profile/setup', { replace: true });
      return;
    }
    setBusy(false);
    setInfo((i) => (i ? { ...i, status: data.status } : i));
  };

  const decline = async () => {
    setBusy(true);
    await call({ action: 'group_decline' });
    setBusy(false);
    setState('declined');
  };

  const page = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background px-4 py-10">
      <div className="max-w-lg mx-auto">
        <Link to="/" className="inline-flex mb-8"><img src={logo} alt="Educatefor.Life" className="w-10 h-10" /></Link>
        {children}
      </div>
    </div>
  );
  const note = (title: string, body: string, action?: React.ReactNode) => page(
    <div className="text-center py-12">
      <h1 className="font-display text-2xl font-bold mb-2">{title}</h1>
      <p className="text-muted-foreground mb-6">{body}</p>
      {action}
    </div>,
  );

  if (state === 'loading' || authLoading) return page(<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>);
  if (state === 'error') return note('Something went wrong', 'Please reload the page.');
  if (state === 'declined') return note('Thanks for letting us know', "You won't get more emails about this invitation.");
  if (state === 'sign_in') {
    return note('You already have an account', `Sign in with ${info?.email ?? 'your email'}, then open the invitation link again to join the group.`,
      <Button asChild><Link to="/auth">Sign in</Link></Button>);
  }
  if (!info || info.status === 'invalid') return note("This invitation link doesn't work", 'Ask the person who invited you to send it again.');
  if (info.status === 'expired') return note('This invitation has expired', `Ask ${info.inviter} to invite you again.`);
  if (info.status === 'declined') return note('You declined this invitation', `Changed your mind? Ask ${info.inviter} to invite you again.`);
  if (info.status === 'joined' || info.status === 'added') {
    return note(`You're in ${info.group.name}`, 'This invitation has been used.', <Button asChild><Link to={user ? '/hub#groups' : '/auth'}>{user ? 'Go to the Hub' : 'Sign in'}</Link></Button>);
  }

  return page(
    <div className="rounded-2xl border border-border bg-card p-6 md:p-8 space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-primary/15 flex items-center justify-center"><Users className="w-5 h-5 text-primary" /></div>
        <div>
          <div className="text-sm text-muted-foreground">{info.inviter} invited you to</div>
          <h1 className="font-display text-2xl font-bold leading-tight">{info.group.name}</h1>
        </div>
      </div>
      {info.group.description && <p>{info.group.description} <span className="text-muted-foreground">{info.group.members} {info.group.members === 1 ? 'member' : 'members'}.</span></p>}
      {info.note && <p className="border-l-4 border-primary bg-primary/10 px-4 py-3 rounded-r-lg">"{info.note}" – {info.inviter}</p>}

      {user ? (
        <Button className="w-full h-11" disabled={busy} onClick={accept}>{busy ? 'Joining…' : `Join ${info.group.name}`}</Button>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); accept(); }}>
          <p className="text-sm text-muted-foreground">Create your free Educatefor.Life account to join the group. It takes a minute.</p>
          <div className="space-y-1.5"><Label htmlFor="inv-name">Your name</Label>
            <Input id="inv-name" className="h-11" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="inv-email">Email</Label>
            <Input id="inv-email" className="h-11" value={info.email} readOnly /></div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1 accent-primary" checked={coc} onChange={(e) => setCoc(e.target.checked)} />
            <span>I agree to follow the <Link to="/code-of-conduct" target="_blank" className="text-primary hover:underline">Code of Conduct</Link></span>
          </label>
          <Button type="submit" className="w-full h-11" disabled={busy}>{busy ? 'Creating your account…' : 'Create account and join'}</Button>
          <p className="text-xs text-muted-foreground text-center">Next: a short profile setup. You can set a password later from your profile.</p>
        </form>
      )}
      {problem && <p className="text-sm text-destructive">{problem}</p>}
      <div className="text-center"><button className="text-sm text-muted-foreground hover:underline" disabled={busy} onClick={decline}>Not interested</button></div>
    </div>,
  );
};

export default GroupInvite;
