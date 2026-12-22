import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Calendar } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { eventWhen, isHappeningNow } from '@/lib/hub';

type BarEvent = { id: string; title: string; starts_at: string; ends_at: string | null };

/**
 * The bar at the top of the Dashboard: a community event that is on right now,
 * otherwise the next one, otherwise nothing. Work group events are left out,
 * because the bar speaks to every member.
 */
const EventBar = () => {
  const [events, setEvents] = useState<BarEvent[]>([]);
  const [, setTick] = useState(0);

  useEffect(() => {
    const now = new Date().toISOString();
    const twoHoursAgo = new Date(Date.now() - 2 * 3600_000).toISOString();
    supabase
      .from('community_events')
      .select('id, title, starts_at, ends_at')
      .is('team_id', null)
      .or(`ends_at.gte.${now},and(ends_at.is.null,starts_at.gte.${twoHoursAgo})`)
      .order('starts_at')
      .limit(20)
      .then(({ data }) => setEvents(data ?? []));
    // Re-check the clock, so the bar changes when an event starts or ends.
    const timer = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Sorted by start, so the last live event is the one that started most recently.
  const live = events.filter((e) => isHappeningNow(e.starts_at, e.ends_at)).pop();
  const event = live ?? events.find((e) => new Date(e.starts_at).getTime() > Date.now());
  if (!event) return null;

  return (
    <Link
      to={`/events/${event.id}`}
      className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-primary/45 bg-primary/10 px-5 py-4 mb-6 hover:border-primary transition-colors"
    >
      {live ? (
        <span className="h-2.5 w-2.5 rounded-full bg-primary animate-pulse motion-reduce:animate-none" />
      ) : (
        <Calendar className="w-5 h-5 text-primary" />
      )}
      <span className="flex-[1_1_280px] text-foreground">
        <b>{live ? 'Happening now:' : 'Next event:'}</b> {event.title}
        {!live && <span className="text-muted-foreground"> · {eventWhen(event.starts_at)}</span>}
      </span>
      <span className="inline-flex items-center gap-1 font-semibold text-primary">
        {live ? 'Join in' : 'See the event'} <ArrowRight className="w-4 h-4" />
      </span>
    </Link>
  );
};

export default EventBar;
