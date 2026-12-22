import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, History, Video } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useChatPresence } from '@/hooks/useChatPresence';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import HubChat from '@/components/hub/HubChat';
import UpcomingEvents from '@/components/hub/UpcomingEvents';
import Recordings, { type Recording } from '@/components/hub/Recordings';
import WorkGroups from '@/components/hub/WorkGroups';
import ForYou, { type ForYouLink } from '@/components/hub/ForYou';
import NewMembers from '@/components/hub/NewMembers';
import Announcements from '@/components/hub/Announcements';
import LibraryShowcase from '@/components/hub/LibraryShowcase';
import { skills as skillCatalogue } from '@/data/skills';
import { initialsOf, shortName, type HubEvent, type WorkGroup } from '@/lib/hub';
import { statusLabels, type ApplicationStatus } from '@/lib/builders';

type Since = { messages: number; members: number; recordings: number; events: number; work_groups: number };

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The Hub: the members' home base. Everything happening right now in one
 * place: the Townhall, the chat, what is coming up, recordings, work groups
 * and links picked for this member.
 */
const Hub = () => {
  const { user, profile, isAdmin, loading } = useAuth();
  const navigate = useNavigate();
  const { hash } = useLocation();

  const [lastVisit, setLastVisit] = useState<string | null | undefined>(undefined);
  const [since, setSince] = useState<Since | null>(null);
  const [events, setEvents] = useState<HubEvent[]>([]);
  const [canHost, setCanHost] = useState(false);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [groups, setGroups] = useState<WorkGroup[]>([]);
  const [application, setApplication] = useState<ApplicationStatus | null>(null);
  const [openApplications, setOpenApplications] = useState(0);
  const [latestTopic, setLatestTopic] = useState<{ title: string; at: string } | null>(null);

  useEffect(() => {
    if (!loading && !user) navigate('/auth');
    if (!loading && user && profile && !profile.onboarding_completed) navigate('/profile/setup');
  }, [user, profile, loading, navigate]);

  const me = useMemo(() => (user ? {
    userId: user.id,
    name: shortName(profile?.first_name, profile?.last_name, profile?.display_name || profile?.full_name),
    avatarUrl: profile?.avatar_url ?? null,
  } : null), [user, profile]);
  const online = useChatPresence(me, null);
  const inTownhall = online.filter((o) => o.room === 'townhall');

  const loadEvents = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from('community_events')
      .select('*, community_event_attendees(user_id, status)')
      .gte('starts_at', new Date(Date.now() - 3 * 3600_000).toISOString())
      .order('starts_at')
      .limit(12);
    const now = Date.now();
    setEvents((data ?? [])
      .filter((e) => new Date(e.ends_at ?? new Date(e.starts_at).getTime() + 2 * 3600_000).getTime() > now)
      .slice(0, 6)
      .map((e) => {
        const attendees = (e.community_event_attendees ?? []) as { user_id: string; status: string }[];
        const mine = attendees.find((a) => a.user_id === user.id)?.status ?? null;
        return {
          id: e.id, title: e.title, description: e.description, kind: e.kind, starts_at: e.starts_at,
          ends_at: e.ends_at, location_url: e.location_url, team_id: e.team_id,
          location_kind: e.location_kind as HubEvent['location_kind'], address: e.address,
          going: attendees.filter((a) => a.status === 'going').length, imGoing: mine === 'going', myStatus: mine,
        };
      }));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    supabase.rpc('can_host_events', { _user_id: user.id }).then(({ data }) => setCanHost(Boolean(data)));
  }, [user]);

  const loadRecordings = useCallback(async () => {
    const { data } = await supabase
      .from('community_recordings')
      .select('id, title, video_url, recorded_on, duration_label, created_at')
      .order('recorded_on', { ascending: false })
      .limit(6);
    setRecordings(data ?? []);
  }, []);

  const loadGroups = useCallback(async () => {
    const { data } = await supabase.rpc('list_work_groups');
    setGroups(data ?? []);
  }, []);

  // First the "since your last visit" counts, then stamp this visit.
  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data: visit } = await supabase.from('hub_visits').select('last_visit_at').eq('user_id', user.id).maybeSingle();
      const last = visit?.last_visit_at ?? null;
      setLastVisit(last);
      if (last) {
        const { data } = await supabase.rpc('hub_since', { _since: last });
        setSince((data as Since | null) ?? null);
      }
      await supabase.rpc('mark_hub_visit');
    })();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    loadEvents();
    loadRecordings();
    loadGroups();
    (async () => {
      const [{ data: apps }, { data: topics }] = await Promise.all([
        supabase.from('builder_applications').select('status').eq('user_id', user.id)
          .order('submitted_at', { ascending: false }).limit(1),
        supabase.from('library_topics').select('title, last_activity_at, created_at')
          .order('last_activity_at', { ascending: false, nullsFirst: false }).limit(1),
      ]);
      setApplication(apps?.[0]?.status ?? null);
      const t = topics?.[0];
      if (t) setLatestTopic({ title: t.title, at: t.last_activity_at ?? t.created_at });
    })();
  }, [user, loadEvents, loadRecordings, loadGroups]);

  useEffect(() => {
    if (!isAdmin) return;
    supabase.from('builder_applications').select('id', { count: 'exact', head: true })
      .in('status', ['submitted', 'in_review'])
      .then(({ count }) => setOpenApplications(count ?? 0));
  }, [isAdmin]);

  // Links like /hub#coming-up: scroll there once the page has drawn.
  const ready = !loading && !!profile;
  useEffect(() => {
    if (!ready || !hash) return;
    const t = window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }), 300);
    return () => window.clearTimeout(t);
  }, [ready, hash]);

  // Refresh the live parts now and then, so a tab left open stays current.
  useEffect(() => {
    const t = window.setInterval(() => { loadEvents(); loadGroups(); }, 120_000);
    return () => window.clearInterval(t);
  }, [loadEvents, loadGroups]);

  const forYou = useMemo<ForYouLink[]>(() => {
    if (!profile) return [];
    const links: ForYouLink[] = [];
    if (isAdmin && openApplications > 0) {
      links.push({ to: '/admin/applications', title: `${plural(openApplications, 'Builders application', 'Builders applications')} to review`, why: 'Admin', warm: true });
    }
    if (!profile.headline || !profile.avatar_url) {
      links.push({ to: '/profile/setup', title: 'Finish your profile', why: !profile.avatar_url ? 'Add a photo so members recognise you' : 'Add a headline about what you do', warm: true });
    }
    if (!profile.skills?.length) {
      links.push({ to: '/profile/setup', title: 'Add your skills to your profile', why: 'So work groups can find you', warm: true });
    }
    if (profile.membership_tier !== 'builders') {
      if (application === 'submitted' || application === 'in_review') {
        links.push({ to: '/builders/apply', title: 'Your Builders application', why: statusLabels[application] });
      } else if (!application) {
        links.push({ to: '/programs#builders', title: 'Build something with the community', why: 'About the Builders program' });
      }
    }
    const mySkills = (profile.skills ?? []).map((s) => s.toLowerCase());
    const matched = skillCatalogue.filter((s) => mySkills.includes(s.name.toLowerCase())).slice(0, 2);
    matched.forEach((s) => links.push({ to: `/skills/${s.slug}`, title: `Skill: ${s.name}`, why: 'One of your skills' }));
    if (!matched.length) links.push({ to: '/skills', title: 'Explore the skills catalogue', why: 'Find the skills you want to grow' });
    if (latestTopic) {
      const fresh = lastVisit && latestTopic.at > lastVisit;
      links.push({ to: '/library', title: `Library: ${latestTopic.title}`, why: fresh ? 'New since your last visit' : 'Latest in the Library' });
    }
    if (groups.length && !groups.some((g) => g.my_role)) {
      links.push({ to: '#groups', title: 'Find a work group', why: 'Work on something together' });
    }
    return links.slice(0, 6);
  }, [profile, isAdmin, openApplications, application, latestTopic, lastVisit, groups]);

  if (loading || !profile || !user) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="max-w-7xl mx-auto px-6 pt-28 pb-16 animate-pulse space-y-6">
          <div className="h-10 bg-muted rounded w-72" />
          <div className="h-14 bg-muted rounded" />
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 h-96 bg-muted rounded-2xl" />
            <div className="h-96 bg-muted rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  const firstName = profile.first_name || profile.display_name || 'there';
  const ledGroups = groups.filter((g) => g.my_role === 'lead');
  const sinceItems = since ? [
    since.messages > 0 && { href: '#chat', text: plural(since.messages, 'new message', 'new messages'), n: since.messages },
    since.members > 0 && { href: '/members/directory', text: plural(since.members, 'new member', 'new members'), n: since.members },
    since.events > 0 && { href: '#coming-up', text: plural(since.events, 'new activity', 'new activities'), n: since.events },
    since.recordings > 0 && { href: '#recordings', text: plural(since.recordings, 'new recording', 'new recordings'), n: since.recordings },
    since.work_groups > 0 && { href: '#groups', text: plural(since.work_groups, 'new work group', 'new work groups'), n: since.work_groups },
  ].filter(Boolean) as { href: string; text: string }[] : [];

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="max-w-7xl mx-auto px-4 md:px-8 pt-24 md:pt-28 pb-16">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <div className="flex flex-wrap items-end justify-between gap-5 mb-6">
            <div>
              <p className="text-xs uppercase tracking-widest text-primary mb-1.5">The Educatefor.Life Hub</p>
              <h1 className="font-display text-3xl md:text-4xl font-bold">{greeting()}, {firstName}</h1>
              <p className="text-muted-foreground mt-2">Everything happening in the community right now, in one place.</p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <span className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3.5 py-2 text-sm text-primary">
                <span className="h-2 w-2 rounded-full bg-primary animate-pulse motion-reduce:animate-none" />
                {online.length <= 1 ? 'Just you online right now' : `${online.length} members online`}
              </span>
              {inTownhall.length > 0 && (
                <Link to="/townhall" className="inline-flex items-center rounded-full bg-accent/10 px-3.5 py-2 text-sm text-accent">
                  {plural(inTownhall.length, 'member', 'members')} in the Townhall
                </Link>
              )}
            </div>
          </div>

          {lastVisit !== undefined && (
            <section aria-label="Since your last visit" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-primary/35 bg-card px-5 py-4 mb-8">
              {lastVisit === null ? (
                <span><strong className="font-display">Welcome to the Hub.</strong> <span className="text-muted-foreground">Come back any time: this bar shows what is new since your last visit.</span></span>
              ) : (
                <>
                  <strong className="font-display">
                    Since your last visit ({new Date(lastVisit).toLocaleDateString([], { weekday: 'long' })})
                  </strong>
                  {sinceItems.length ? sinceItems.map((s) => (
                    s.href.startsWith('#')
                      ? <a key={s.text} href={s.href} className="text-sm text-foreground hover:text-primary">{s.text}</a>
                      : <Link key={s.text} to={s.href} className="text-sm text-foreground hover:text-primary">{s.text}</Link>
                  )) : <span className="text-sm text-muted-foreground">Quiet so far. Why not start a conversation?</span>}
                </>
              )}
            </section>
          )}

          <div className="flex flex-wrap items-start gap-7">
            <div className="min-w-0 flex-[999_1_600px] space-y-7">
              <Announcements userId={user.id} canPost={canHost} isAdmin={isAdmin} since={lastVisit ?? null} />

              <section aria-label="Townhall" className="flex flex-wrap items-center gap-6 rounded-2xl border border-border bg-gradient-to-br from-card to-secondary/40 p-6">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/15">
                  <Video className="w-8 h-8 text-accent" />
                </div>
                <div className="min-w-0 flex-1 basis-64">
                  <h2 className="font-display text-xl font-semibold">The Townhall is always open</h2>
                  <p className="text-muted-foreground mt-1">
                    {inTownhall.length
                      ? `${plural(inTownhall.length, 'member is', 'members are')} in the room. Drop in and say hello, no booking needed.`
                      : 'Nobody is in the room yet. Step in and others will see you are there.'}
                  </p>
                  {inTownhall.length > 0 && (
                    <div className="flex -space-x-1.5 mt-3">
                      {inTownhall.slice(0, 8).map((m) => (
                        <Avatar key={m.userId} className="w-8 h-8 border-2 border-card" title={m.name}>
                          <AvatarImage src={m.avatarUrl || undefined} alt={m.name} />
                          <AvatarFallback className="text-[10px] bg-primary/20 text-primary">{initialsOf(m.name)}</AvatarFallback>
                        </Avatar>
                      ))}
                    </div>
                  )}
                </div>
                <Button asChild size="lg" className="bg-accent text-accent-foreground hover:bg-accent/90 font-semibold">
                  <Link to="/townhall">Join the Townhall</Link>
                </Button>
              </section>

              <NewMembers userId={user.id} since={lastVisit ?? null} />

              <HubChat userId={user.id} online={online} />

              <UpcomingEvents userId={user.id} events={events} canCreate={canHost || ledGroups.length > 0} onChanged={loadEvents} />

              <LibraryShowcase />

              <Recordings recordings={recordings} isAdmin={isAdmin} since={lastVisit ?? null} onChanged={loadRecordings} />
            </div>

            <aside className="min-w-0 flex-[1_1_320px] space-y-7">
              <ForYou links={forYou} />
              <WorkGroups groups={groups} since={lastVisit ?? null} onChanged={() => { loadGroups(); loadEvents(); }} />
              <section aria-label="Our history" className="rounded-2xl border border-border bg-card p-5">
                <h2 className="font-display text-lg font-semibold flex items-center gap-2"><History className="w-4 h-4 text-primary" /> Our story so far</h2>
                <p className="mt-1.5 mb-3 text-sm text-muted-foreground">
                  From the first conversations in 2018 to today's community. See how we got here.
                </p>
                <Link to="/timeline" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                  View the history timeline <ArrowRight className="w-4 h-4" />
                </Link>
              </section>
            </aside>
          </div>
        </motion.div>
      </main>
      <Footer />
    </div>
  );
};

export default Hub;
