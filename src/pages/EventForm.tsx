import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { EVENT_KINDS } from '@/lib/hub';
import { isLegacyMember } from '@/lib/legacy';
import { formatSeeds, loadEventActivities, type SeedActivity } from '@/lib/seeds';
import {
  EVENT_SELECT, LOCATION_KINDS, REPEATS, monthlyLabel, myTimeZone, seriesStarts,
  type EventRow, type LocationKind, type Repeat,
} from '@/lib/events';

const selectClass =
  'flex h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

type Group = { id: string; name: string };

/** Create or edit an event. Admins and event hosts create any event; work group leads add their group's meetups. */
const EventForm = () => {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const { user, profile, loading: authLoading, isAdmin } = useAuth();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [canHost, setCanHost] = useState(false);
  const [ledGroups, setLedGroups] = useState<Group[]>([]);
  const [allGroups, setAllGroups] = useState<Group[]>([]);
  const [saving, setSaving] = useState(false);
  const [original, setOriginal] = useState<EventRow | null>(null);

  const [searchParams] = useSearchParams();
  const teamParam = searchParams.get('team');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('townhall');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('18:00');
  const [end, setEnd] = useState('19:30');
  const [repeat, setRepeat] = useState<Repeat>('none');
  const [where, setWhere] = useState<LocationKind>('townhall');
  const [teamId, setTeamId] = useState('');
  const [link, setLink] = useState('');
  const [address, setAddress] = useState('');
  const [capacity, setCapacity] = useState('');
  const [guests, setGuests] = useState('2');
  const [remind1d, setRemind1d] = useState(true);
  const [remind2h, setRemind2h] = useState(true);
  const [activities, setActivities] = useState<SeedActivity[] | null>(null);
  const [organiserLegacy, setOrganiserLegacy] = useState(false); // of an event being edited
  const [requestSeeds, setRequestSeeds] = useState(false);
  const [activityId, setActivityId] = useState('');

  useEffect(() => { loadEventActivities().then(setActivities); }, []);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth', { replace: true });
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [{ data: host }, { data: groups }] = await Promise.all([
        supabase.rpc('can_host_events', { _user_id: user.id }),
        supabase.rpc('list_work_groups'),
      ]);
      const led = (groups ?? []).filter((g: { my_role: string | null }) => g.my_role === 'lead');
      setCanHost(Boolean(host));
      setLedGroups(led);
      setAllGroups(groups ?? []);
      if (!host && led.length) { setKind('workgroup'); setWhere('group'); setTeamId(led[0].id); }
      // From a work group's page: plan a session for that group.
      if (!id && teamParam && led.some((g: Group) => g.id === teamParam)) { setKind('workgroup'); setWhere('group'); setTeamId(teamParam); }

      if (id) {
        const { data: e } = await supabase.from('community_events').select(EVENT_SELECT).eq('id', id).maybeSingle();
        if (!e) { setAllowed(false); return; }
        const ev = e as EventRow;
        setOriginal(ev);
        const s = new Date(ev.starts_at);
        setTitle(ev.title); setKind(ev.kind); setDescription(ev.description ?? '');
        setDate(localDate(s)); setStart(localTime(s)); setEnd(ev.ends_at ? localTime(new Date(ev.ends_at)) : '');
        setWhere(ev.location_kind); setTeamId(ev.team_id ?? ''); setLink(ev.location_url ?? ''); setAddress(ev.address ?? '');
        setCapacity(ev.capacity ? String(ev.capacity) : ''); setGuests(String(ev.guests_per_member));
        setRemind1d(ev.remind_1d); setRemind2h(ev.remind_2h);
        setRequestSeeds(!!ev.seed_activity_id); setActivityId(ev.seed_activity_id ?? '');
        if (ev.created_by) {
          const { data: organiser } = await supabase.from('public_profiles' as any).select('is_legacy_member').eq('user_id', ev.created_by).maybeSingle();
          setOrganiserLegacy(isLegacyMember(organiser));
        }
        const leadsIt = !!ev.team_id && led.some((g: Group) => g.id === ev.team_id);
        setAllowed(isAdmin || (Boolean(host) && ev.created_by === user.id) || leadsIt);
      } else {
        setAllowed(Boolean(host) || led.length > 0);
      }
    })();
  }, [user, id, isAdmin, teamParam]);

  // Legacy members host for free and don't earn Seeds (the database enforces it too).
  const noSeeds = editing ? organiserLegacy : isLegacyMember(profile);
  const hostOrAdmin = canHost || isAdmin;
  const kinds = hostOrAdmin ? EVENT_KINDS : EVENT_KINDS.filter((k) => k.value === 'workgroup');
  const groupsForRoom = hostOrAdmin ? allGroups : ledGroups;
  const places = hostOrAdmin ? LOCATION_KINDS : LOCATION_KINDS.filter((l) => l.value !== 'townhall');
  // Until the organiser picks one: the activity that fits the type of event.
  const fitting = { workshop: /workshop/i, workgroup: /work group/i }[kind] ?? /session/i;
  const activity = activities?.find((a) => a.id === activityId) ?? activities?.find((a) => fitting.test(a.title)) ?? activities?.[0];
  const monthly = useMemo(() => (date ? monthlyLabel(new Date(`${date}T${start || '12:00'}`)) : null), [date, start]);

  const save = async () => {
    if (title.trim().length < 3) return toast.error('Give the event a title of at least 3 characters.');
    if (!date || !start) return toast.error('Pick a date and a start time.');
    const startsAt = new Date(`${date}T${start}`);
    if (Number.isNaN(startsAt.getTime())) return toast.error('That date does not look right.');
    let endsAt: Date | null = null;
    if (end) {
      endsAt = new Date(`${date}T${end}`);
      if (endsAt <= startsAt) endsAt.setDate(endsAt.getDate() + 1); // ends after midnight
    }
    if (!editing && startsAt.getTime() < Date.now() - 5 * 60_000) return toast.error('Pick a time in the future.');
    if (where === 'link' && !/^https:\/\/\S+$/i.test(link.trim())) return toast.error('The link must start with https://');
    if (where === 'group' && !teamId) return toast.error('Pick the work group.');
    if (kind === 'workgroup' && !hostOrAdmin && !teamId) return toast.error('Pick the work group.');
    const cap = capacity.trim() ? Number(capacity) : null;
    if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 10000)) return toast.error('Seats must be a whole number, 1 or more.');

    if (requestSeeds && !noSeeds && !activity && !activityId) return toast.error('The Seeds activities could not be loaded. Try again in a moment.');

    const row = {
      title: title.trim(),
      kind,
      description: description.trim() || null,
      location_kind: where,
      location_url: where === 'link' ? link.trim() : null,
      address: where === 'in_person' ? address.trim() || null : null,
      team_id: where === 'group' || kind === 'workgroup' ? teamId || null : null,
      capacity: cap,
      guests_per_member: Number(guests),
      remind_1d: remind1d,
      remind_2h: remind2h,
      // Keep an activity that is switched off for now, so saving other changes doesn't drop the choice.
      seed_activity_id: requestSeeds && !noSeeds ? activity?.id ?? (activityId || null) : null,
    };
    const length = endsAt ? endsAt.getTime() - startsAt.getTime() : null;

    setSaving(true);
    if (editing && original) {
      const { error } = await supabase.from('community_events').update({
        ...row, starts_at: startsAt.toISOString(), ends_at: endsAt ? endsAt.toISOString() : null,
      }).eq('id', original.id);
      setSaving(false);
      if (error) return toast.error('Could not save the changes.');
      toast.success('Event updated');
      return navigate(`/events/${original.id}`);
    }

    const starts = seriesStarts(startsAt, repeat);
    const seriesId = starts.length > 1 ? crypto.randomUUID() : null;
    const { data, error } = await supabase.from('community_events').insert(starts.map((s) => ({
      ...row,
      series_id: seriesId,
      starts_at: s.toISOString(),
      ends_at: length ? new Date(s.getTime() + length).toISOString() : null,
    }))).select('id, starts_at').order('starts_at');
    setSaving(false);
    if (error || !data?.length) return toast.error('Could not create the event.');
    toast.success(starts.length > 1 ? `Created ${starts.length} dates` : 'Event created');
    navigate(`/events/${data[0].id}`);
  };

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-24 md:pt-28 pb-20 px-4 md:px-8"><div className="max-w-2xl mx-auto">{children}</div></main>
      <Footer />
    </div>
  );

  if (allowed === null) {
    return shell(<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>);
  }
  if (!allowed) {
    return shell(
      <div className="text-center py-24">
        <h1 className="font-display text-2xl font-bold mb-2">You can't {editing ? 'edit this event' : 'create events'} yet</h1>
        <p className="text-muted-foreground mb-6">Admins and members with hosting rights create events. Work group leads can add meetups for their group.</p>
        <Button asChild><Link to="/hub">Back to the Hub</Link></Button>
      </div>,
    );
  }

  return shell(
    <form className="rounded-2xl border border-border bg-card p-6 md:p-8 space-y-6" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div>
        <h1 className="font-display text-2xl font-bold">{editing ? 'Edit event' : 'Create an event'}</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {editing ? 'Changes show on the Hub right away.' : 'It appears in Coming up on the Hub right away.'}
          {editing && original?.series_id ? ' This changes only this date of the series.' : ''}
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="ev-title">Title</Label>
        <Input id="ev-title" className="h-11" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Monthly Townhall" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ev-kind">Type</Label>
        <select id="ev-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
          {kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ev-desc">Description</Label>
        <Textarea id="ev-desc" rows={4} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)}
          placeholder="What happens, who it's for, what to bring." />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_1fr] gap-3">
        <div className="space-y-1.5"><Label htmlFor="ev-date">Date</Label>
          <Input id="ev-date" className="h-11" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="ev-start">Starts</Label>
          <Input id="ev-start" className="h-11" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="ev-end">Ends</Label>
          <Input id="ev-end" className="h-11" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
      </div>
      <p className="text-xs text-muted-foreground -mt-4">Times are in your time zone ({myTimeZone()}). Members see their own.</p>

      {!editing && (
        <div className="space-y-1.5">
          <Label htmlFor="ev-repeat">Repeats</Label>
          <select id="ev-repeat" className={selectClass} value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
            {REPEATS.map((r) => <option key={r.value} value={r.value}>{r.value === 'monthly' && monthly ? monthly : r.label}</option>)}
          </select>
        </div>
      )}

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium mb-2">Where</legend>
        {places.map((p) => (
          <label key={p.value} className="flex items-start gap-3 text-sm cursor-pointer">
            <input type="radio" name="where" className="mt-1 accent-primary" checked={where === p.value} onChange={() => setWhere(p.value)} />
            <span><b>{p.label}</b> <span className="text-muted-foreground">{p.hint}</span></span>
          </label>
        ))}
      </fieldset>
      {(where === 'group' || kind === 'workgroup') && (
        <div className="space-y-1.5">
          <Label htmlFor="ev-group">Work group</Label>
          <select id="ev-group" className={selectClass} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">Pick a group</option>
            {groupsForRoom.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
      )}
      {where === 'link' && (
        <div className="space-y-1.5"><Label htmlFor="ev-link">Link</Label>
          <Input id="ev-link" className="h-11" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></div>
      )}
      {where === 'in_person' && (
        <div className="space-y-1.5"><Label htmlFor="ev-address">Address</Label>
          <Input id="ev-address" className="h-11" value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} /></div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label htmlFor="ev-cap">Seats (optional)</Label>
          <Input id="ev-cap" className="h-11" type="number" min={1} max={10000} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="No limit" /></div>
        <div className="space-y-1.5"><Label htmlFor="ev-guests">Guests per member</Label>
          <select id="ev-guests" className={selectClass} value={guests} onChange={(e) => setGuests(e.target.value)}>
            {[0, 1, 2, 3, 5].map((n) => <option key={n} value={n}>{n === 0 ? 'None' : n}</option>)}
          </select></div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium mb-2">Reminders to people going (email and in the app)</legend>
        <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="accent-primary" checked={remind1d} onChange={(e) => setRemind1d(e.target.checked)} /> 1 day before</label>
        <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="accent-primary" checked={remind2h} onChange={(e) => setRemind2h(e.target.checked)} /> 2 hours before</label>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Seeds</legend>
        {noSeeds ? (
          <p className="text-sm text-muted-foreground">
            {!editing || original?.created_by === user?.id ? 'You are a Legacy member, so your activities do' : 'The organiser is a Legacy member, so this activity does'} not request Seeds.
          </p>
        ) : activities && activities.length === 0 && !requestSeeds ? (
          <p className="text-sm text-muted-foreground">No activity earns Seeds yet. An admin sets this.</p>
        ) : (
          <>
            <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="accent-primary" checked={requestSeeds} onChange={(e) => setRequestSeeds(e.target.checked)} /> Request Seeds for this activity</label>
            {requestSeeds && activities && activities.length > 0 && (
              <select aria-label="What earns the Seeds" className={selectClass} value={activity?.id ?? ''} onChange={(e) => setActivityId(e.target.value)}>
                {activities.map((a) => <option key={a.id} value={a.id}>{a.title}: {formatSeeds(a.seeds ?? 0)} Seeds</option>)}
              </select>
            )}
            <p className="text-xs text-muted-foreground">
              {requestSeeds
                ? 'Just before the end, everyone who took part is asked if it was valuable. The organiser gets the Seeds when enough of them say yes.'
                : 'Off: nobody is asked, and no Seeds are earned.'}
            </p>
          </>
        )}
      </fieldset>

      <div className="flex justify-end gap-3">
        <Button type="button" variant="ghost" onClick={() => navigate(-1)}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create event'}</Button>
      </div>
    </form>,
  );
};

export default EventForm;
