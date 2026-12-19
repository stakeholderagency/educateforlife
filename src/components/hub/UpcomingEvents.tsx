import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, Check, ExternalLink, MapPin, Video } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { eventDay, eventKindLabel, eventMonth, eventWhen, isHappeningNow, type HubEvent } from '@/lib/hub';
import { placeOf } from '@/lib/events';

type Props = {
  userId: string;
  events: HubEvent[];
  /** Admins, event hosts and work group leads can create events. */
  canCreate: boolean;
  onChanged: () => void;
};

const UpcomingEvents = ({ userId, events, canCreate, onChanged }: Props) => {
  const [busy, setBusy] = useState<string | null>(null);

  const toggleGoing = async (e: HubEvent) => {
    setBusy(e.id);
    const table = supabase.from('community_event_attendees');
    const { error } = e.imGoing
      ? await table.update({ status: 'no' }).eq('event_id', e.id).eq('user_id', userId)
      : e.myStatus
        ? await table.update({ status: 'going' }).eq('event_id', e.id).eq('user_id', userId)
        : await table.insert({ event_id: e.id, status: 'going' });
    setBusy(null);
    if (error) toast.error(/event_full/.test(error.message) ? 'Sorry, this event is full.' : 'Could not save that. Please try again.');
    else onChanged();
  };

  return (
    <section id="coming-up" aria-label="Coming up" className="scroll-mt-28">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
        <h2 className="font-display text-xl font-semibold">Coming up</h2>
        {canCreate && (
          <Button variant="outline" size="sm" asChild>
            <Link to="/events/new"><CalendarPlus className="w-4 h-4 mr-1.5" /> Create an event</Link>
          </Button>
        )}
      </div>

      {!events.length && (
        <div className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          Nothing is planned yet. The Townhall is always open, so you can{' '}
          <Link to="/townhall" className="text-primary hover:underline">drop in</Link> any time
          {canCreate ? ', or create the first event.' : '.'}
        </div>
      )}

      <div className="space-y-2.5">
        {events.map((e) => {
          const live = isHappeningNow(e.starts_at, e.ends_at);
          const place = placeOf(e);
          return (
            <div key={e.id} className={`flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4 ${live ? 'border-primary/60' : 'border-border'}`}>
              <Link to={`/events/${e.id}`} className="w-14 shrink-0 rounded-lg bg-secondary py-1.5 text-center" aria-hidden="true" tabIndex={-1}>
                <div className="text-xs uppercase text-primary">{eventMonth(e.starts_at)}</div>
                <div className="font-display text-xl font-bold leading-tight">{eventDay(e.starts_at)}</div>
              </Link>
              <div className="min-w-0 flex-1 basis-56">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/events/${e.id}`} className="font-semibold hover:text-primary">{e.title}</Link>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{eventKindLabel(e.kind)}</span>
                  {live && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">Happening now</span>}
                </div>
                <p className="text-sm text-muted-foreground">
                  {eventWhen(e.starts_at)} · {e.going === 1 ? '1 going' : `${e.going} going`}
                  {' · '}
                  {place.href && place.external ? (
                    <a href={place.href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">
                      {place.label} <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : place.href ? (
                    <Link to={place.href} className="text-primary hover:underline inline-flex items-center gap-1">
                      <Video className="w-3 h-3" /> {place.label}
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {place.label}</span>
                  )}
                </p>
                {e.description && <p className="mt-1 text-sm text-foreground/80 line-clamp-2">{e.description}</p>}
              </div>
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
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default UpcomingEvents;
