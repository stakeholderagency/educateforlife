import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, Check, ExternalLink, Trash2, Video } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  EVENT_KINDS, eventDay, eventKindLabel, eventMonth, eventWhen, isHappeningNow,
  type HubEvent, type WorkGroup,
} from '@/lib/hub';

const selectClass =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

type Props = {
  userId: string;
  events: HubEvent[];
  isAdmin: boolean;
  /** Work groups the member leads: they may add activities for those. */
  ledGroups: WorkGroup[];
  onChanged: () => void;
};

/** Where an activity happens: its own link, its work group's room, or the Townhall. */
const placeOf = (e: HubEvent) => {
  if (e.location_url) return { href: e.location_url, external: true, label: 'Open link' };
  if (e.team_id) return { href: `/teams/${e.team_id}/room`, external: false, label: 'Group room' };
  return { href: '/townhall', external: false, label: 'Townhall' };
};

const UpcomingEvents = ({ userId, events, isAdmin, ledGroups, onChanged }: Props) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const canAdd = isAdmin || ledGroups.length > 0;

  const toggleGoing = async (e: HubEvent) => {
    setBusy(e.id);
    const { error } = e.imGoing
      ? await supabase.from('community_event_attendees').delete().eq('event_id', e.id).eq('user_id', userId)
      : await supabase.from('community_event_attendees').insert({ event_id: e.id });
    setBusy(null);
    if (error) toast.error('Could not save that. Please try again.');
    else onChanged();
  };

  const remove = async (e: HubEvent) => {
    if (!window.confirm(`Remove "${e.title}" from Coming up?`)) return;
    const { error } = await supabase.from('community_events').delete().eq('id', e.id);
    if (error) toast.error('Could not remove the activity.');
    else onChanged();
  };

  return (
    <section id="coming-up" aria-label="Coming up" className="scroll-mt-28">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
        <h2 className="font-display text-xl font-semibold">Coming up</h2>
        {canAdd && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <CalendarPlus className="w-4 h-4 mr-1.5" /> Add an activity
          </Button>
        )}
      </div>

      {!events.length && (
        <div className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          Nothing is planned yet. The Townhall is always open, so you can{' '}
          <Link to="/townhall" className="text-primary hover:underline">drop in</Link> any time
          {canAdd ? ', or add the first activity.' : '.'}
        </div>
      )}

      <div className="space-y-2.5">
        {events.map((e) => {
          const live = isHappeningNow(e.starts_at, e.ends_at);
          const place = placeOf(e);
          return (
            <div key={e.id} className={`flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4 ${live ? 'border-primary/60' : 'border-border'}`}>
              <div className="w-14 shrink-0 rounded-lg bg-secondary py-1.5 text-center">
                <div className="text-xs uppercase text-primary">{eventMonth(e.starts_at)}</div>
                <div className="font-display text-xl font-bold leading-tight">{eventDay(e.starts_at)}</div>
              </div>
              <div className="min-w-0 flex-1 basis-56">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{e.title}</span>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{eventKindLabel(e.kind)}</span>
                  {live && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">Happening now</span>}
                </div>
                <p className="text-sm text-muted-foreground">
                  {eventWhen(e.starts_at)} · {e.going === 1 ? '1 going' : `${e.going} going`}
                  {' · '}
                  {place.external ? (
                    <a href={place.href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">
                      {place.label} <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <Link to={place.href} className="text-primary hover:underline inline-flex items-center gap-1">
                      <Video className="w-3 h-3" /> {place.label}
                    </Link>
                  )}
                </p>
                {e.description && <p className="mt-1 text-sm text-foreground/80">{e.description}</p>}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant={e.imGoing ? 'default' : 'outline'}
                  size="sm"
                  disabled={busy === e.id}
                  aria-pressed={e.imGoing}
                  onClick={() => toggleGoing(e)}
                >
                  {e.imGoing && <Check className="w-4 h-4 mr-1" />}
                  {e.imGoing ? 'Going' : "I'm going"}
                </Button>
                {(isAdmin || (e.team_id && ledGroups.some((g) => g.id === e.team_id))) && (
                  <Button variant="ghost" size="icon" aria-label={`Remove ${e.title}`} onClick={() => remove(e)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {adding && (
        <AddEventDialog
          isAdmin={isAdmin}
          ledGroups={ledGroups}
          onClose={() => setAdding(false)}
          onSaved={() => { setAdding(false); onChanged(); }}
        />
      )}
    </section>
  );
};

const AddEventDialog = ({ isAdmin, ledGroups, onClose, onSaved }: {
  isAdmin: boolean; ledGroups: WorkGroup[]; onClose: () => void; onSaved: () => void;
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<string>(isAdmin ? 'townhall' : 'workgroup');
  const [teamId, setTeamId] = useState<string>(ledGroups[0]?.id ?? '');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('18:00');
  const [minutes, setMinutes] = useState('60');
  const [link, setLink] = useState('');
  const [saving, setSaving] = useState(false);

  const kinds = isAdmin ? EVENT_KINDS : EVENT_KINDS.filter((k) => k.value === 'workgroup');

  const save = async () => {
    if (title.trim().length < 3) return toast.error('Give the activity a title.');
    if (!date || !time) return toast.error('Pick a date and time.');
    if (link && !/^https:\/\//i.test(link.trim())) return toast.error('Links must start with https://');
    if (kind === 'workgroup' && !teamId) return toast.error('Pick the work group.');
    const start = new Date(`${date}T${time}`);
    if (Number.isNaN(start.getTime())) return toast.error('That date does not look right.');
    const mins = Math.max(15, Math.min(600, Number(minutes) || 60));
    setSaving(true);
    const { error } = await supabase.from('community_events').insert({
      title: title.trim(),
      description: description.trim() || null,
      kind,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + mins * 60_000).toISOString(),
      location_url: link.trim() || null,
      team_id: kind === 'workgroup' ? teamId : null,
    });
    setSaving(false);
    if (error) toast.error('Could not add the activity.');
    else { toast.success('Added to Coming up'); onSaved(); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add an activity</DialogTitle>
          <DialogDescription>It shows in Coming up for every member, in their own time zone.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ev-title">Title</Label>
            <Input id="ev-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Monthly Townhall" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ev-kind">Type</Label>
              <select id="ev-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
                {kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </div>
            {kind === 'workgroup' && (
              <div className="space-y-1.5">
                <Label htmlFor="ev-group">Work group</Label>
                <select id="ev-group" className={selectClass} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  {!ledGroups.length && <option value="">You lead no groups</option>}
                  {ledGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ev-date">Date</Label>
              <Input id="ev-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ev-time">Start</Label>
              <Input id="ev-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ev-mins">Minutes</Label>
              <Input id="ev-mins" type="number" min={15} max={600} step={15} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ev-link">Link (optional)</Label>
            <Input id="ev-link" value={link} inputMode="url" onChange={(e) => setLink(e.target.value)} placeholder="Leave empty to meet in the Townhall or the group's room" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ev-desc">Short description (optional)</Label>
            <Textarea id="ev-desc" value={description} maxLength={500} rows={2} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Adding…' : 'Add activity'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default UpcomingEvents;
