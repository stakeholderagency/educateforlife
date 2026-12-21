import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapPin, Settings2, Sparkles, UserPlus, Users, Zap } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import CommonGround from '@/components/chat/CommonGround';
import ReasonChips from '@/components/chat/ReasonChips';
import { initialsOf } from '@/lib/hub';
import type { Match } from '@/lib/chat';

type Person = { user_id: string; name: string; avatar_url: string | null; headline: string | null; location: string | null; detail: string | null };

const Tile = ({ p, reasons, opener }: { p: { user_id: string; name: string; avatar_url: string | null; headline: string | null }; reasons?: string[]; opener?: boolean }) => (
  <CommonGround userId={p.user_id} name={p.name} opener={opener}>
    <button className="flex h-full w-full flex-col items-center rounded-2xl border border-border bg-card p-4 text-center transition-colors hover:border-primary focus-visible:border-primary">
      <Avatar className="h-16 w-16 border-2 border-primary/25">
        <AvatarImage src={p.avatar_url || undefined} alt="" className="object-cover" />
        <AvatarFallback className="bg-primary/20 text-primary">{initialsOf(p.name)}</AvatarFallback>
      </Avatar>
      <span className="mt-2 font-medium">{p.name}</span>
      {p.headline && <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{p.headline}</span>}
      {reasons && reasons.length > 0 && <span className="mt-2"><ReasonChips reasons={reasons} max={2} /></span>}
    </button>
  </CommonGround>
);

/**
 * People: members grouped the way people look for each other. Good matches (with
 * the reasons), near you, new, and most active. Hover or tap anyone to see what you
 * have in common, then chat or connect in one click.
 */
const People = () => {
  const { user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [near, setNear] = useState<Person[]>([]);
  const [fresh, setFresh] = useState<Person[]>([]);
  const [active, setActive] = useState<Person[]>([]);

  useEffect(() => { if (!loading && !user) navigate('/auth', { replace: true }); }, [loading, user, navigate]);
  useEffect(() => {
    if (!user) return;
    (async () => {
      const [m, n, f, a] = await Promise.all([
        supabase.rpc('match_members', { _purpose: 'people', _limit: 8 }),
        supabase.rpc('explore_members', { _section: 'near', _limit: 8 }),
        supabase.rpc('explore_members', { _section: 'new', _limit: 8 }),
        supabase.rpc('explore_members', { _section: 'active', _limit: 8 }),
      ]);
      setMatches((m.data ?? []) as Match[]);
      setNear(n.data ?? []);
      setFresh(f.data ?? []);
      setActive(a.data ?? []);
    })();
  }, [user]);

  const thinProfile = profile && !(profile.goals?.length || profile.offers?.length || profile.seeking?.length || profile.here_for?.length);
  const grid = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3';

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-6xl px-4 md:px-8 pt-20 md:pt-28 pb-24">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-1 text-xs uppercase tracking-widest text-primary">People</p>
            <h1 className="font-display text-3xl md:text-4xl font-bold">Find your people</h1>
            <p className="mt-2 max-w-2xl text-muted-foreground">
              Suggestions come only from what members share on their profile, and always say why. Hover or tap someone to see what you have in common.
            </p>
          </div>
          <Link to="/profile/setup#matching" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <Settings2 className="h-4 w-4" /> Your matching settings
          </Link>
        </div>

        {thinProfile && (
          <Link to="/profile/setup#matching" className="mb-8 flex items-start gap-3 rounded-xl border border-accent/50 bg-accent/10 p-4 hover:border-accent">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <span><strong>Get better matches.</strong> <span className="text-muted-foreground">Add your goals, what you offer, what you are looking for and what you are here for.</span></span>
          </Link>
        )}

        <section aria-label="Good matches for you" className="mb-10">
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-semibold"><Sparkles className="h-5 w-5 text-accent" /> Good matches for you</h2>
          {matches === null ? <p className="text-sm text-muted-foreground">Looking…</p>
            : matches.length ? <div className={grid}>{matches.map((m) => <Tile key={m.user_id} p={m} reasons={m.reasons} />)}</div>
            : <p className="text-sm text-muted-foreground">No clear matches yet. The more you share on your profile, the better this gets.</p>}
        </section>

        {near.length > 0 && (
          <section aria-label="Near you" className="mb-10">
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-semibold"><MapPin className="h-5 w-5 text-primary" /> Near you</h2>
            <div className={grid}>{near.map((p) => <Tile key={p.user_id} p={p} reasons={p.location ? [p.location] : []} />)}</div>
          </section>
        )}

        {fresh.length > 0 && (
          <section aria-label="New members" className="mb-10">
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-semibold"><UserPlus className="h-5 w-5 text-primary" /> New members, say hi</h2>
            <div className={grid}>{fresh.map((p) => <Tile key={p.user_id} p={p} reasons={p.detail ? [p.detail] : []} opener />)}</div>
          </section>
        )}

        {active.length > 0 && (
          <section aria-label="Most active" className="mb-10">
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-semibold"><Zap className="h-5 w-5 text-primary" /> Most active this month</h2>
            <div className={grid}>{active.map((p) => <Tile key={p.user_id} p={p} reasons={p.detail ? [p.detail] : []} />)}</div>
          </section>
        )}

        <Link to="/members/directory" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
          <Users className="h-4 w-4" /> Browse the full member directory
        </Link>
      </main>
      <Footer />
    </div>
  );
};

export default People;
