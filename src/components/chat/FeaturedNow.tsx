import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CalendarClock, Radio, Sparkles, Users } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type { PresentMember } from '@/hooks/useChatPresence';
import { pickFeatured, roomTitle, type OverviewRoom } from '@/lib/chat';

const TONE = {
  live: { icon: Radio, cls: 'border-accent/60 bg-accent/10', label: 'text-accent' },
  soon: { icon: CalendarClock, cls: 'border-primary/60 bg-primary/10', label: 'text-primary' },
  group: { icon: Users, cls: 'border-primary/40 bg-card', label: 'text-primary' },
  news: { icon: Bell, cls: 'border-primary/40 bg-card', label: 'text-primary' },
  calm: { icon: Sparkles, cls: 'border-border bg-card', label: 'text-muted-foreground' },
} as const;

/**
 * "Featured now": the one conversation that matters most at this moment (live
 * Townhall, an event of yours about to start, your work group, a new announcement).
 */
const FeaturedNow = ({ rooms, townhallPeople, activeSlug, onPick, compact = false }: {
  rooms: OverviewRoom[];
  townhallPeople?: PresentMember[];
  activeSlug?: string;
  onPick?: (slug: string) => void;
  compact?: boolean;
}) => {
  const [announcement, setAnnouncement] = useState<{ id: string; title: string; body: string; created_at: string } | null>(null);
  useEffect(() => {
    supabase.from('hub_announcements').select('id, title, body, created_at').order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => setAnnouncement(data?.[0] ?? null));
  }, []);
  const f = useMemo(() => pickFeatured(rooms, { townhallPeople, announcement }), [rooms, townhallPeople, announcement]);
  if (!f.room && !f.announcement) return null;
  const tone = TONE[f.tone];
  const Icon = tone.icon;
  const title = f.room ? roomTitle(f.room) : f.announcement?.title;
  const active = f.room && f.room.slug === activeSlug;

  const inner = (
    <>
      <span className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider ${tone.label}`}>
        <Icon className={`h-3.5 w-3.5 ${f.tone === 'live' ? 'animate-pulse motion-reduce:animate-none' : ''}`} /> {f.label}
      </span>
      <span className={`mt-1 block font-display font-semibold ${compact ? 'text-base' : 'text-lg'} leading-snug`}>{title}</span>
      <span className="mt-0.5 block text-sm text-muted-foreground">{f.why}</span>
    </>
  );
  const cls = `block w-full rounded-xl border p-3.5 text-left transition-colors hover:border-primary ${tone.cls} ${active ? 'ring-2 ring-primary/50' : ''}`;

  if (f.announcement) return <Link to="/hub#announcements" className={cls} aria-label="Featured now">{inner}</Link>;
  if (onPick && f.room) return <button className={cls} onClick={() => onPick(f.room!.slug)} aria-label="Featured now">{inner}</button>;
  return <Link to={`/chat/${f.room!.slug}`} className={cls} aria-label="Featured now">{inner}</Link>;
};

export default FeaturedNow;
