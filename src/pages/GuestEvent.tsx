import { createElement, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { CalendarPlus, Check, ExternalLink, Loader2, MapPin, PhoneOff, Video } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import CodeOfConductNotice from '@/components/CodeOfConductNotice';
import { longDay, myTimeZone, timeRange } from '@/lib/events';
import logo from '/logo.png';

type Info = {
  status: 'invited' | 'accepted' | 'declined' | 'over' | 'full' | 'invalid';
  guest_name: string;
  inviter: string;
  note: string | null;
  room_open: boolean;
  event: {
    title: string; description: string | null; kind: string; starts_at: string; ends_at: string | null;
    location_kind: string; address: string | null; location_url: string | null;
  };
};

async function errorText(error: unknown, fallback: string) {
  if (error instanceof FunctionsHttpError) {
    try { return (await error.context.json())?.error ?? fallback; } catch { /* fall through */ }
  }
  return fallback;
}

/** A guest's page for one event (/guest?token=...): answer, see the details and, for Townhall sessions, join the room. */
const GuestEvent = () => {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [room, setRoom] = useState<{ url: string; name: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const call = (body: Record<string, unknown>) => supabase.functions.invoke('hub-mail', { body: { ...body, token } });

  const load = async () => {
    const { data, error } = await call({ action: 'guest_lookup' });
    if (error || !data?.status) { setState('error'); return; }
    setInfo(data); setState('ready');
  };

  useEffect(() => {
    if (!token) { setState('ready'); setInfo({ status: 'invalid' } as Info); return; }
    (async () => {
      if (params.get('answer') === 'decline') await call({ action: 'guest_respond', answer: 'decline' });
      load();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // While someone waits on the page, check every minute whether the room has opened.
  useEffect(() => {
    if (info?.status !== 'accepted' || info.room_open || info.event.location_kind !== 'townhall') return;
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info?.status, info?.room_open]);

  const respond = async (answer: 'accept' | 'decline') => {
    setBusy(true);
    await call({ action: 'guest_respond', answer });
    await load();
    setBusy(false);
  };

  const join = async () => {
    setProblem(null);
    setBusy(true);
    const [{ data, error }] = await Promise.all([call({ action: 'guest_room' }), import('@whereby.com/browser-sdk/embed')]);
    setBusy(false);
    if (error || !data?.roomUrl) return setProblem(await errorText(error, 'The room could not be opened. Please try again.'));
    setRoom({ url: data.roomUrl, name: `${data.name} (guest)` });
  };

  const page = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background px-4 py-10">
      <div className="max-w-2xl mx-auto">
        <Link to="/" className="inline-flex items-center gap-2 mb-8"><img src={logo} alt="Educatefor.Life" className="w-10 h-10" /></Link>
        {children}
      </div>
    </div>
  );

  if (state === 'loading') return page(<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>);
  if (state === 'error' || !info) return page(<p className="text-muted-foreground">Something went wrong. Please reload the page.</p>);
  if (info.status === 'invalid') {
    return page(
      <div className="text-center py-16">
        <h1 className="font-display text-2xl font-bold mb-2">This invitation link doesn't work</h1>
        <p className="text-muted-foreground">Ask the person who invited you to send it again.</p>
      </div>,
    );
  }

  const e = info.event;
  if (room) {
    return (
      <div className="min-h-screen bg-background p-3 md:p-6 space-y-3">
        <div className="relative w-full overflow-hidden rounded-2xl border border-border bg-card" style={{ height: 'min(80vh, 760px)' }}>
          {createElement('whereby-embed', {
            room: room.url, displayName: room.name, logo: 'off', background: 'off', chat: 'on', people: 'on',
            screenshare: 'off', leaveButton: 'on', style: { display: 'block', position: 'absolute', inset: 0 },
            ref: (el: HTMLElement | null) => { el?.addEventListener('leave', () => setRoom(null), { once: true }); },
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CodeOfConductNotice />
          <Button variant="outline" size="sm" onClick={() => setRoom(null)}><PhoneOff className="h-4 w-4 mr-1.5" /> Leave</Button>
        </div>
      </div>
    );
  }

  return page(
    <div className="space-y-6">
      <div>
        <p className="text-sm text-primary mb-2">{info.inviter} invited you{info.guest_name ? `, ${info.guest_name.split(' ')[0]}` : ''}</p>
        <h1 className="font-display text-3xl md:text-4xl font-bold leading-tight">{e.title}</h1>
        {info.note && <p className="mt-4 border-l-4 border-primary bg-primary/10 px-4 py-3 rounded-r-lg">"{info.note}" – {info.inviter}</p>}
      </div>

      <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <div>
          <div className="font-display text-xl font-bold">{longDay(e.starts_at)}</div>
          <div className="text-muted-foreground">{timeRange(e)} <span className="text-xs">({myTimeZone()})</span></div>
        </div>
        <div className="flex gap-2.5 text-sm">
          {e.location_kind === 'in_person' ? <MapPin className="w-5 h-5 text-warm" /> : <Video className="w-5 h-5 text-warm" />}
          <span>
            {e.location_kind === 'townhall' && 'Online, in our Townhall video room. The room opens 10 minutes before the start.'}
            {e.location_kind === 'group' && "Online, in a work group's video room. The host will let you in."}
            {e.location_kind === 'in_person' && (e.address ? `In person: ${e.address}` : 'In person')}
            {e.location_kind === 'link' && (e.location_url
              ? <a href={e.location_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">Online link <ExternalLink className="w-3 h-3" /></a>
              : 'Online. The link shows here once you say you are coming.')}
          </span>
        </div>
        {e.description && <p className="whitespace-pre-line text-foreground/90">{e.description}</p>}

        {info.status === 'over' && <p className="rounded-lg bg-secondary px-3 py-2.5 text-sm">This event is over. Thanks for your interest!</p>}
        {info.status === 'full' && <p className="rounded-lg bg-secondary px-3 py-2.5 text-sm">Sorry, this event is full.</p>}

        {info.status === 'invited' && (
          <div className="flex flex-wrap gap-3">
            <Button disabled={busy} onClick={() => respond('accept')}><Check className="w-4 h-4 mr-1.5" /> I'll be there</Button>
            <Button variant="outline" disabled={busy} onClick={() => respond('decline')}>I can't make it</Button>
          </div>
        )}
        {info.status === 'declined' && (
          <div className="space-y-3">
            <p className="text-sm">You said you can't make it. We won't send you reminders.</p>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => respond('accept')}>Changed your mind? I'll be there</Button>
          </div>
        )}
        {info.status === 'accepted' && (
          <div className="space-y-3">
            <p className="rounded-lg bg-primary/10 px-3 py-2.5 text-sm">
              You're coming. We'll remind you by email 1 day and 2 hours before. Keep this link: it's your way in.
            </p>
            {e.location_kind === 'townhall' && (
              info.room_open
                ? <Button size="lg" disabled={busy} onClick={join}><Video className="w-4 h-4 mr-1.5" /> Join the room</Button>
                : <Button size="lg" disabled><CalendarPlus className="w-4 h-4 mr-1.5" /> The room opens 10 minutes before</Button>
            )}
            {problem && <p className="text-sm text-destructive">{problem}</p>}
            <button className="text-sm text-muted-foreground hover:underline" disabled={busy} onClick={() => respond('decline')}>I can't make it after all</button>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="font-display font-semibold">About Educatefor.Life</h2>
        <p className="text-sm text-muted-foreground mt-1 mb-3">A global community of people who care about learning. Membership is free.</p>
        <Button variant="outline" size="sm" asChild><Link to="/auth">Join the community</Link></Button>
      </section>
    </div>,
  );
};

export default GuestEvent;
