import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MapPin, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { shortName } from '@/lib/hub';
import CommonGround from '@/components/chat/CommonGround';

type NewMember = {
  user_id: string;
  name: string;
  headline: string | null;
  place: string | null;
  avatar_url: string;
  created_at: string;
};

/** How many recent members (with a photo) the strip shows at most. */
const MAX_SHOWN = 12;
/** Auto-scroll speed in pixels per second. */
const SPEED = 28;

const joinedAgo = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return 'Joined today';
  if (days === 1) return 'Joined yesterday';
  if (days < 14) return `Joined ${days} days ago`;
  if (days < 60) return `Joined ${Math.floor(days / 7)} weeks ago`;
  return `Joined ${new Date(iso).toLocaleDateString([], { month: 'short', year: 'numeric' })}`;
};

const MemberTile = ({ m, since, copy, me }: { m: NewMember; since: string | null; copy?: boolean; me: string }) => {
  const isNew = since !== null && m.created_at > since;
  return (
    <li className="w-32 shrink-0" aria-hidden={copy || undefined}>
      <Link to={`/members/${m.user_id}`} className="group block" tabIndex={copy ? -1 : undefined}>
        <div className="relative aspect-square overflow-hidden rounded-2xl bg-secondary ring-1 ring-border">
          <img
            src={m.avatar_url}
            alt={copy ? '' : m.name}
            loading="lazy"
            draggable={false}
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
      {m.user_id !== me && (copy ? (
        <span className="mt-1.5 flex h-8 w-full items-center justify-center rounded-full border border-primary/50 text-xs font-medium text-primary">Say hi</span>
      ) : (
        <CommonGround userId={m.user_id} name={m.name} opener>
          <button className="mt-1.5 h-8 w-full rounded-full border border-primary/50 text-xs font-medium text-primary hover:bg-primary/10">
            Say hi
          </button>
        </CommonGround>
      ))}
    </li>
  );
};

/**
 * The latest members to join the platform, shown with their photo so the Hub
 * has faces on it. Only members who added a photo are shown.
 *
 * The frame hugs its content: with one member it is one tile wide, with two it
 * is two, and so on. When there are more members than fit, the row scrolls on
 * its own in a loop (it pauses on hover or touch, and members can still swipe
 * or scroll it by hand; it stays still for people who prefer reduced motion).
 */
const NewMembers = ({ userId, since }: { userId: string; since: string | null }) => {
  const [members, setMembers] = useState<NewMember[] | null>(null);
  const [looping, setLooping] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const paused = useRef(false);

  useEffect(() => {
    supabase
      .from('public_profiles' as any)
      .select('user_id, first_name, last_name, display_name, full_name, headline, location_city, location_country, avatar_url, created_at, directory_removed_at')
      .eq('onboarding_completed', true)
      .not('avatar_url', 'is', null)
      .neq('avatar_url', '')
      .order('created_at', { ascending: false })
      .limit(MAX_SHOWN + 10)
      .then(({ data }) => {
        const rows = ((data ?? []) as any[])
          .filter((p) => p.user_id && p.user_id !== userId && !p.directory_removed_at)
          .slice(0, MAX_SHOWN)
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

  // Loop only when one set of tiles is wider than the room the frame has.
  useEffect(() => {
    const el = listRef.current;
    if (!el || !members?.length) return;
    const check = () => {
      const first = el.children[0] as HTMLElement | undefined;
      const last = el.children[members.length - 1] as HTMLElement | undefined;
      if (!first || !last) return;
      const oneSet = last.offsetLeft + last.offsetWidth - first.offsetLeft;
      setLooping(oneSet > el.clientWidth + 1);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [members]);

  // Auto-scroll. The tiles are rendered twice; once the first set has scrolled
  // out of view, jump back by exactly one set so the loop is seamless.
  useEffect(() => {
    const el = listRef.current;
    if (!el || !looping || !members?.length) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let last = performance.now();
    let pos = el.scrollLeft;
    const step = (now: number) => {
      const dt = Math.min(now - last, 100) / 1000;
      last = now;
      const copyStart = el.children[members.length] as HTMLElement | undefined;
      const period = copyStart ? copyStart.offsetLeft - (el.children[0] as HTMLElement).offsetLeft : el.scrollWidth / 2;
      if (paused.current || document.hidden) {
        pos = el.scrollLeft;
      } else {
        pos += SPEED * dt;
      }
      if (pos >= period) pos -= period;
      el.scrollLeft = pos;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [looping, members]);

  if (!members?.length) return null;

  const pause = () => { paused.current = true; };
  const resume = () => { paused.current = false; };

  return (
    <section aria-label="Newest members" className="flex w-fit max-w-full flex-col gap-5 rounded-2xl border border-border bg-card p-5 sm:flex-row md:p-6">
      <div className="shrink-0 sm:w-52">
        <h2 className="font-display text-xl font-semibold leading-snug">
          <Sparkles className="mr-2 inline w-5 h-5 align-[-0.15em] text-accent" />Say hello to our newest {members.length === 1 ? 'member' : 'members'}
        </h2>
        <p className="text-sm text-muted-foreground mt-1.5">A warm welcome goes a long way. Send them a message in the chat.</p>
        <Link to="/members/directory" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          All members <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <ul
        ref={listRef}
        className={`flex min-w-0 gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          looping ? '[mask-image:linear-gradient(to_right,transparent,black_1.5rem,black_calc(100%-1.5rem),transparent)]' : ''
        }`}
        onMouseEnter={pause}
        onMouseLeave={resume}
        onFocus={pause}
        onBlur={resume}
        onTouchStart={pause}
        onTouchEnd={resume}
      >
        {members.map((m) => <MemberTile key={m.user_id} m={m} since={since} me={userId} />)}
        {looping && members.map((m) => <MemberTile key={`copy-${m.user_id}`} m={m} since={since} copy me={userId} />)}
      </ul>
    </section>
  );
};

export default NewMembers;
