import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, CalendarPlus, Check, Download, ExternalLink, Loader2, MapPin, Pencil, Send, Trash2, UserPlus, Video,
} from 'lucide-react';
import { toast } from 'sonner';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { eventKindLabel, initialsOf, isHappeningNow, shortName } from '@/lib/hub';
import {
  EVENT_SELECT, downloadIcs, endOf, googleCalendarUrl, longDay, myTimeZone, placeOf, timeRange,
  type EventRow, type Rsvp,
} from '@/lib/events';

type Person = { user_id: string; name: string; avatar: string | null };
type Attendee = Person & { status: Rsvp };
type Comment = { id: string; user_id: string; body: string; created_at: string };
type Guest = { id: string; name: string; status: string };

const RSVP_OPTIONS: { value: Rsvp; label: string }[] = [
  { value: 'going', label: 'Going' },
  { value: 'maybe', label: 'Maybe' },
  { value: 'no', label: "Can't go" },
];

const EventPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading, isAdmin } = useAuth();
  const [event, setEvent] = useState<EventRow | null>(null);
  const [missing, setMissing] = useState(false);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [acceptedGuests, setAcceptedGuests] = useState(0);
  const [comments, setComments] = useState<Comment[]>([]);
  const [myGuests, setMyGuests] = useState<Guest[]>([]);
  const [hostName, setHostName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [guest, setGuest] = useState({ name: '', email: '', note: '' });
  const [inviting, setInviting] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth', { replace: true });
  }, [authLoading, user, navigate]);

  const hydrate = useCallback(async (ids: string[]) => {
    const need = Array.from(new Set(ids)).filter(Boolean);
    if (!need.length) return {};
    const { data } = await supabase.from('profiles')
      .select('user_id, first_name, last_name, display_name, full_name, avatar_url').in('user_id', need);
    const map: Record<string, Person> = {};
    (data ?? []).forEach((p) => {
      map[p.user_id] = { user_id: p.user_id, name: shortName(p.first_name, p.last_name, p.display_name || p.full_name), avatar: p.avatar_url };
    });
    setPeople((prev) => ({ ...prev, ...map }));
    return map;
  }, []);

  const load = useCallback(async () => {
    if (!id || !user) return;
    const { data: e } = await supabase.from('community_events').select(EVENT_SELECT).eq('id', id).maybeSingle();
    if (!e) { setMissing(true); return; }
    setEvent(e as EventRow);
    const [{ data: a }, { data: c }, { data: g }, { data: seats }] = await Promise.all([
      supabase.from('community_event_attendees').select('user_id, status').eq('event_id', id),
      supabase.from('event_comments').select('id, user_id, body, created_at').eq('event_id', id).order('created_at').limit(200),
      supabase.from('event_guests').select('id, name, status').eq('event_id', id).eq('invited_by', user.id).order('created_at'),
      supabase.rpc('event_guest_seats', { _event_id: id }),
    ]);
    setComments((c ?? []) as Comment[]);
    setMyGuests((g ?? []) as Guest[]);
    setAcceptedGuests(Number(seats ?? 0));
    const map = await hydrate([...(a ?? []).map((x) => x.user_id), ...(c ?? []).map((x) => x.user_id), e.created_by ?? '']);
    setAttendees((a ?? []).map((x) => ({
      ...(map[x.user_id] ?? { user_id: x.user_id, name: 'Member', avatar: null }), status: x.status as Rsvp,
    })));
    if (e.created_by) setHostName(map[e.created_by]?.name ?? null);
  }, [id, user, hydrate]);

  useEffect(() => { load(); }, [load]);

  const mine = attendees.find((a) => a.user_id === user?.id)?.status ?? null;
  const going = attendees.filter((a) => a.status === 'going');
  const maybe = attendees.filter((a) => a.status === 'maybe');
  const taken = going.length + acceptedGuests;
  const full = !!event?.capacity && taken >= event.capacity && mine !== 'going';
  const over = event ? endOf(event).getTime() < Date.now() : false;
  const live = event ? isHappeningNow(event.starts_at, event.ends_at) : false;
  const canEdit = !!event && !!user && (isAdmin || event.created_by === user.id);
  const place = event ? placeOf(event) : null;
  const guestsLeft = event ? event.guests_per_member - myGuests.length : 0;

  const answer = async (status: Rsvp) => {
    if (!event || !user || busy) return;
    setBusy(true);
    const { error } = mine
      ? await supabase.from('community_event_attendees').update({ status }).eq('event_id', event.id).eq('user_id', user.id)
      : await supabase.from('community_event_attendees').insert({ event_id: event.id, status });
    setBusy(false);
    if (error) toast.error(/event_full/.test(error.message) ? 'Sorry, this event is full.' : 'Could not save your answer.');
    else load();
  };

  const post = async () => {
    const body = draft.trim();
    if (!body || !event) return;
    const { error } = await supabase.from('event_comments').insert({ event_id: event.id, body });
    if (error) toast.error('Could not post that.');
    else { setDraft(''); load(); }
  };

  const removeComment = async (c: Comment) => {
    const { error } = await supabase.from('event_comments').delete().eq('id', c.id);
    if (!error) setComments((prev) => prev.filter((x) => x.id !== c.id));
  };

  const invite = async () => {
    if (!event) return;
    if (!guest.name.trim() || !guest.email.trim()) return toast.error("Add your guest's name and email.");
    setInviting(true);
    const { data, error } = await supabase.functions.invoke('hub-mail', {
      body: { action: 'invite_guest', event_id: event.id, ...guest },
    });
    setInviting(false);
    if (error) {
      let msg = 'Could not send the invitation.';
      try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* keep default */ }
      return toast.error(msg);
    }
    toast.success(data?.status === 'member_notified'
      ? `${guest.name.split(' ')[0]} is already a member. We let them know in the app.`
      : `Invitation sent to ${guest.name.split(' ')[0]}.`);
    setGuest({ name: '', email: '', note: '' });
    load();
  };

  const remove = async () => {
    if (!event) return;
    const others = event.series_id ? ' Only this date is removed; other dates in the series stay.' : '';
    if (!window.confirm(`Remove "${event.title}"? People who said they're going will no longer see it.${others}`)) return;
    const { error } = await supabase.from('community_events').delete().eq('id', event.id);
    if (error) toast.error('Could not remove the event.');
    else { toast.success('Event removed'); navigate('/hub#coming-up'); }
  };

  const avatars = useMemo(() => going.slice(0, 8), [going]);

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-24 md:pt-28 pb-20 px-4 md:px-8">
        <div className="max-w-6xl mx-auto">{children}</div>
      </main>
      <Footer />
    </div>
  );

  if (missing) {
    return shell(
      <div className="text-center py-24">
        <h1 className="font-display text-2xl font-bold mb-2">This event isn't here</h1>
        <p className="text-muted-foreground mb-6">It may have been removed.</p>
        <Button asChild><Link to="/hub">Back to the Hub</Link></Button>
      </div>,
    );
  }
  if (!event || !place) {
    return shell(<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>);
  }

  return shell(
    <>
      <Link to="/hub#coming-up" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
        <ArrowLeft className="w-4 h-4" /> Back to the Hub
      </Link>

      <div className="mt-5 flex flex-wrap gap-8 items-start">
        <div className="min-w-0 flex-[999_1_560px] space-y-6">
          <div className="rounded-2xl bg-gradient-to-br from-primary/25 via-card to-warm/20 border border-border p-6 md:p-8 min-h-[180px] flex flex-col justify-end">
            <div className="flex flex-wrap gap-2 mb-3">
              <span className="rounded-full bg-warm/20 text-warm px-3 py-1 text-xs font-semibold">{eventKindLabel(event.kind)}</span>
              {live && <span className="rounded-full bg-primary/20 text-primary px-3 py-1 text-xs font-semibold">Happening now</span>}
              {over && <span className="rounded-full bg-secondary px-3 py-1 text-xs">This event is over</span>}
            </div>
            <h1 className="font-display text-3xl md:text-4xl font-bold leading-tight">{event.title}</h1>
            {hostName && <p className="text-muted-foreground mt-2">Hosted by {hostName}</p>}
          </div>

          {event.description && (
            <section className="rounded-2xl border border-border bg-card p-6">
              <h2 className="font-display text-lg font-semibold mb-2">About this event</h2>
              <p className="whitespace-pre-line text-foreground/90">{event.description}</p>
            </section>
          )}

          <section className="rounded-2xl border border-border bg-card p-6" aria-label="Conversation">
            <div className="flex items-baseline justify-between mb-4">
              <h2 className="font-display text-lg font-semibold">Conversation</h2>
              <span className="text-sm text-muted-foreground">{comments.length === 1 ? '1 message' : `${comments.length} messages`}</span>
            </div>
            <div className="space-y-4 mb-4">
              {!comments.length && <p className="text-sm text-muted-foreground">Ask a question or say you're looking forward to it.</p>}
              {comments.map((c) => {
                const p = people[c.user_id];
                return (
                  <div key={c.id} className="flex gap-3">
                    <Avatar className="w-8 h-8"><AvatarImage src={p?.avatar ?? undefined} /><AvatarFallback className="text-xs">{initialsOf(p?.name ?? '?')}</AvatarFallback></Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm"><b>{p?.name ?? 'Member'}</b>{' '}
                        <span className="text-muted-foreground">{new Date(c.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <p className="text-sm whitespace-pre-line break-words">{c.body}</p>
                    </div>
                    {(c.user_id === user?.id || isAdmin) && (
                      <button className="text-muted-foreground hover:text-destructive self-start" aria-label="Delete message" onClick={() => removeComment(c)}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); post(); }}>
              <Input value={draft} maxLength={1000} onChange={(e) => setDraft(e.target.value)} placeholder="Write something to the people going…" aria-label="Message" />
              <Button type="submit" size="icon" aria-label="Send" disabled={!draft.trim()}><Send className="w-4 h-4" /></Button>
            </form>
          </section>
        </div>

        <aside className="min-w-0 flex-[1_1_320px] space-y-5">
          <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div>
              <div className="font-display text-xl font-bold">{longDay(event.starts_at)}</div>
              <div className="text-muted-foreground">{timeRange(event)}</div>
              <div className="text-xs text-muted-foreground">Shown in your time zone ({myTimeZone()})</div>
            </div>
            <div className="flex gap-2.5 text-sm">
              {event.location_kind === 'in_person' ? <MapPin className="w-5 h-5 text-warm shrink-0" /> : <Video className="w-5 h-5 text-warm shrink-0" />}
              <div>
                {place.href && place.external ? (
                  <a href={place.href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">{place.label} <ExternalLink className="w-3 h-3" /></a>
                ) : place.href ? (
                  <Link to={place.href} className="text-primary hover:underline">{place.label}</Link>
                ) : <span>{place.label}</span>}
                {event.location_kind === 'townhall' && <div className="text-muted-foreground">The room opens 10 minutes before the start.</div>}
              </div>
            </div>

            {live && place.href && !place.external && (
              <Button asChild className="w-full"><Link to={place.href}><Video className="w-4 h-4 mr-1.5" /> Join now</Link></Button>
            )}

            {!over && (
              <>
                <div role="group" aria-label="Are you going?" className="grid grid-cols-3 gap-2">
                  {RSVP_OPTIONS.map((o) => (
                    <Button key={o.value} variant={mine === o.value ? 'default' : 'outline'} aria-pressed={mine === o.value}
                      disabled={busy || (o.value === 'going' && full)} onClick={() => answer(o.value)} className="px-2">
                      {mine === o.value && <Check className="w-4 h-4 mr-1" />}{o.label}
                    </Button>
                  ))}
                </div>
                {full && <p className="text-sm text-muted-foreground">This event is full. You can still say maybe.</p>}
                {mine === 'going' && (event.remind_1d || event.remind_2h) && (
                  <p className="rounded-lg bg-primary/10 px-3 py-2.5 text-sm">
                    You're going. We'll remind you {[event.remind_1d && '1 day', event.remind_2h && '2 hours'].filter(Boolean).join(' and ')} before, by email and in the app.
                  </p>
                )}
              </>
            )}

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild>
                <a href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer"><CalendarPlus className="w-4 h-4 mr-1.5" /> Google Calendar</a>
              </Button>
              <Button variant="outline" size="sm" onClick={() => downloadIcs(event)}><Download className="w-4 h-4 mr-1.5" /> .ics file</Button>
            </div>

            {canEdit && (
              <div className="flex gap-2 border-t border-border pt-4">
                <Button variant="outline" size="sm" asChild><Link to={`/events/${event.id}/edit`}><Pencil className="w-4 h-4 mr-1.5" /> Edit</Link></Button>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={remove}><Trash2 className="w-4 h-4 mr-1.5" /> Remove</Button>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display font-semibold">
                {going.length} going{maybe.length ? ` · ${maybe.length} maybe` : ''}{acceptedGuests ? ` · ${acceptedGuests} ${acceptedGuests === 1 ? 'guest' : 'guests'}` : ''}
              </h2>
              {event.capacity && <span className="text-sm text-muted-foreground">{Math.max(0, event.capacity - taken)} of {event.capacity} seats left</span>}
            </div>
            {avatars.length > 0 ? (
              <div className="mt-3 flex items-center gap-3">
                <div className="flex -space-x-2">
                  {avatars.map((a) => (
                    <Avatar key={a.user_id} className="w-8 h-8 border-2 border-card"><AvatarImage src={a.avatar ?? undefined} /><AvatarFallback className="text-[10px]">{initialsOf(a.name)}</AvatarFallback></Avatar>
                  ))}
                </div>
                <span className="text-sm text-muted-foreground">
                  {going.slice(0, 2).map((a) => a.name.split(' ')[0]).join(', ')}{going.length > 2 ? ` and ${going.length - 2} others` : ''}
                </span>
              </div>
            ) : <p className="text-sm text-muted-foreground mt-2">Be the first to say you're going.</p>}
          </section>

          {!over && event.guests_per_member > 0 && (
            <section className="rounded-2xl border border-primary/40 bg-card p-6">
              <h2 className="font-display font-semibold flex items-center gap-2"><UserPlus className="w-4 h-4 text-primary" /> Invite a guest</h2>
              <p className="text-sm text-muted-foreground mt-1 mb-4">
                Bring someone who would enjoy this. They get an email with a link to this event only
                {event.location_kind === 'townhall' ? ', which lets them into the Townhall room for this session' : ''}.
                You can invite {event.guests_per_member} {event.guests_per_member === 1 ? 'guest' : 'guests'}.
              </p>
              {guestsLeft > 0 ? (
                <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); invite(); }}>
                  <div className="space-y-1.5"><Label htmlFor="g-name">Guest's name</Label>
                    <Input id="g-name" value={guest.name} maxLength={80} onChange={(e) => setGuest({ ...guest, name: e.target.value })} /></div>
                  <div className="space-y-1.5"><Label htmlFor="g-email">Guest's email</Label>
                    <Input id="g-email" type="email" value={guest.email} maxLength={254} onChange={(e) => setGuest({ ...guest, email: e.target.value })} /></div>
                  <div className="space-y-1.5"><Label htmlFor="g-note">Personal note (optional)</Label>
                    <Input id="g-note" value={guest.note} maxLength={300} placeholder="Thought you'd like this one" onChange={(e) => setGuest({ ...guest, note: e.target.value })} /></div>
                  <Button type="submit" className="w-full" disabled={inviting}>{inviting ? 'Sending…' : 'Send invitation'}</Button>
                </form>
              ) : <p className="text-sm">You've used your guest invitations for this event.</p>}
              {myGuests.length > 0 && (
                <p className="text-sm text-muted-foreground mt-3">
                  Invited: {myGuests.map((g) => `${g.name} (${g.status === 'invited' ? 'no answer yet' : g.status})`).join(', ')}
                </p>
              )}
            </section>
          )}
        </aside>
      </div>
    </>,
  );
};

export default EventPage;
