import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MapPin, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { shortName } from '@/lib/hub';

type NewMember = {
  user_id: string;
  name: string;
  headline: string | null;
  place: string | null;
  avatar_url: string;
  created_at: string;
};

const joinedAgo = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return 'Joined today';
  if (days === 1) return 'Joined yesterday';
  if (days < 14) return `Joined ${days} days ago`;
  if (days < 60) return `Joined ${Math.floor(days / 7)} weeks ago`;
  return `Joined ${new Date(iso).toLocaleDateString([], { month: 'short', year: 'numeric' })}`;
};

/**
 * The latest members to join the platform, shown with their photo so the Hub
 * has faces on it. Only members who added a photo are shown.
 */
const NewMembers = ({ userId, since }: { userId: string; since: string | null }) => {
  const [members, setMembers] = useState<NewMember[] | null>(null);

  useEffect(() => {
    supabase
      .from('public_profiles' as any)
      .select('user_id, first_name, last_name, display_name, full_name, headline, location_city, location_country, avatar_url, created_at, directory_removed_at')
      .eq('onboarding_completed', true)
      .not('avatar_url', 'is', null)
      .neq('avatar_url', '')
      .order('created_at', { ascending: false })
      .limit(16)
      .then(({ data }) => {
        const rows = ((data ?? []) as any[])
          .filter((p) => p.user_id && p.user_id !== userId && !p.directory_removed_at)
          .slice(0, 6)
          .map((p) => ({
            user_id: p.user_id,
            name: shortName(p.first_name, p.last_name, p.display_name || p.full_name),
            headline: p.headline,
            place: [p.location_city, p.location_country].filter(Boolean).join(', ') || null,
            avatar_url: p.avatar_url,
            created_at: p.created_at,
          }));
        setMembers(rows);
      });
  }, [userId]);

  if (!members?.length) return null;

  return (
    <section aria-label="Newest members" className="rounded-2xl border border-border bg-card p-5 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-xl font-semibold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" /> Say hello to our newest members
          </h2>
          <p className="text-sm text-muted-foreground mt-1">A warm welcome goes a long way. Send them a message in the chat.</p>
        </div>
        <Link to="/members/directory" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          All members <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <ul className="grid grid-cols-3 gap-x-3 gap-y-5 md:grid-cols-6">
        {members.map((m) => {
          const isNew = since !== null && m.created_at > since;
          return (
            <li key={m.user_id} className="min-w-0">
              <Link to={`/members/${m.user_id}`} className="group block">
                <div className="relative aspect-square overflow-hidden rounded-2xl bg-secondary ring-1 ring-border">
                  <img
                    src={m.avatar_url}
                    alt={m.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-background/90 to-transparent px-2.5 pb-2 pt-8">
                    <div className="truncate text-sm font-semibold text-foreground">{m.name}</div>
                  </div>
                  {isNew && (
                    <span className="absolute left-2 top-2 rounded-full bg-accent px-2 text-[11px] font-bold text-accent-foreground">NEW</span>
                  )}
                </div>
                {m.headline && <p className="mt-2 line-clamp-2 text-xs text-foreground/90">{m.headline}</p>}
                {m.place && (
                  <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                    <MapPin className="w-3 h-3 shrink-0" /> {m.place}
                  </p>
                )}
                <p className="mt-0.5 text-[11px] text-muted-foreground">{joinedAgo(m.created_at)}</p>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default NewMembers;
