import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Users, BookOpen, Calendar, ArrowRight, Video, Compass, Hammer, ClipboardList, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import Navbar from '@/components/Navbar';
import { supabase } from '@/integrations/supabase/client';
import { statusLabels, type ApplicationStatus } from '@/lib/builders';
import MatchingCard from '@/components/MatchingCard';

const Dashboard = () => {
  const { user, profile, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) navigate('/auth');
    if (!loading && user && profile && !profile.onboarding_completed) navigate('/profile/setup');
  }, [user, profile, loading, navigate]);

  const [applicationStatus, setApplicationStatus] = useState<ApplicationStatus | null>(null);
  const [openApplications, setOpenApplications] = useState<number | null>(null);
  const [upcoming, setUpcoming] = useState<{ id: string; title: string; starts_at: string }[] | null>(null);

  useEffect(() => {
    if (!user) return;
    supabase
      .from('community_events')
      .select('id, title, starts_at')
      .gte('starts_at', new Date().toISOString())
      .order('starts_at')
      .limit(3)
      .then(({ data }) => setUpcoming(data ?? []));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [{ data: mine }, { data: roles }] = await Promise.all([
        supabase
          .from('builder_applications')
          .select('status')
          .eq('user_id', user.id)
          .order('submitted_at', { ascending: false })
          .limit(1),
        supabase.from('user_roles').select('role').eq('user_id', user.id),
      ]);
      setApplicationStatus(mine?.[0]?.status ?? null);
      if ((roles ?? []).some((r) => r.role === 'admin')) {
        const { count } = await supabase
          .from('builder_applications')
          .select('id', { count: 'exact', head: true })
          .in('status', ['submitted', 'in_review']);
        setOpenApplications(count ?? 0);
      }
    })();
  }, [user]);

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="max-w-6xl mx-auto px-6 pt-28 pb-16">
          <div className="animate-pulse space-y-6">
            <div className="h-8 bg-muted rounded w-64" />
            <div className="h-4 bg-muted rounded w-96" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-8">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-48 bg-muted rounded-xl" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const displayName = profile.display_name || profile.full_name || 'Member';
  const isBuilder = profile.membership_tier === 'builders';

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="max-w-6xl mx-auto px-6 pt-28 pb-16">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          {/* Welcome Header */}
          <div className="mb-10">
            <h1 className="font-display text-3xl md:text-4xl font-bold text-foreground">
              Welcome back, {displayName}
            </h1>
            <p className="text-muted-foreground mt-2">
              Your community hub — explore, connect, and grow.
            </p>
          </div>

          {/* The Hub: where members go for everything happening right now */}
          <Link
            to="/hub"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-primary/45 bg-primary/10 px-5 py-4 mb-6 hover:border-primary transition-colors"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-primary animate-pulse motion-reduce:animate-none" />
            <span className="flex-[1_1_280px] text-foreground">
              <b>Happening now:</b> the Townhall, live chat, upcoming activities and work groups, all in the Hub.
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-primary">
              Go to the Hub <ArrowRight className="w-4 h-4" />
            </span>
          </Link>

          {/* Quick Actions */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
            <Link to="/members/directory" className="group">
              <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
                <Users className="w-8 h-8 text-primary mb-4" />
                <h3 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
                  Member Directory
                </h3>
                <p className="text-sm text-muted-foreground mt-2">
                  Browse and connect with community members worldwide.
                </p>
                <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
                  Explore <ArrowRight className="w-4 h-4" />
                </span>
              </div>
            </Link>

            <Link to="/library" className="group">
              <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
                <BookOpen className="w-8 h-8 text-primary mb-4" />
                <h3 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
                  Library
                </h3>
                <p className="text-sm text-muted-foreground mt-2">
                  Access shared resources, readings, and learning materials.
                </p>
                <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
                  Browse <ArrowRight className="w-4 h-4" />
                </span>
              </div>
            </Link>

            <Link to="/townhall" className="group">
              <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
                <Video className="w-8 h-8 text-primary mb-4" />
                <h3 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
                  Townhall
                </h3>
                <p className="text-sm text-muted-foreground mt-2">
                  Jump into a live video call with fellow members.
                </p>
                <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
                  Join <ArrowRight className="w-4 h-4" />
                </span>
              </div>
            </Link>
          </div>

          {/* Timeline: looking back (history) and looking ahead (upcoming activities) */}
          <section aria-label="Timeline" className="flex flex-wrap bg-card border border-border rounded-xl overflow-hidden mb-12">
            <div className="flex-[1_1_320px] p-6 border-b md:border-b-0 md:border-r border-border">
              <p className="text-xs uppercase tracking-widest text-muted-foreground mb-1.5">Timeline · looking back</p>
              <h2 className="font-display text-lg font-semibold text-foreground flex items-center gap-2">
                <History className="w-5 h-5 text-primary" /> Our history
              </h2>
              <p className="text-sm text-muted-foreground mt-2">
                How the community grew, from the first conversations in 2018 to the sprints, festivals and tribe of today.
              </p>
              <Link to="/timeline" className="inline-flex items-center gap-1 text-sm text-primary mt-4 hover:underline">
                View the history timeline <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="flex-[1_1_380px] p-6">
              <p className="text-xs uppercase tracking-widest text-primary mb-1.5">Timeline · looking ahead</p>
              <h2 className="font-display text-lg font-semibold text-foreground flex items-center gap-2">
                <Calendar className="w-5 h-5 text-primary" /> Coming up
              </h2>
              {upcoming === null ? (
                <div className="h-16 mt-3 bg-muted rounded animate-pulse" />
              ) : upcoming.length ? (
                <ul className="mt-3 space-y-2">
                  {upcoming.map((e) => (
                    <li key={e.id} className="flex gap-3 text-sm">
                      <span className="w-28 shrink-0 font-semibold text-primary">
                        {new Date(e.starts_at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}
                      </span>
                      <span className="text-foreground">
                        {e.title} · {new Date(e.starts_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground mt-2">
                  Nothing is planned yet. The Townhall is always open for a chat.
                </p>
              )}
              <Link to="/hub#coming-up" className="inline-flex items-center gap-1 text-sm text-primary mt-4 hover:underline">
                See all upcoming activities in the Hub <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </section>

          {/* Membership */}
          <div className="bg-card border border-border rounded-xl p-6 mb-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                {isBuilder ? (
                  <Hammer className="w-6 h-6 text-warm mt-0.5" />
                ) : (
                  <Compass className="w-6 h-6 text-primary mt-0.5" />
                )}
                <div>
                  <h2 className="font-display text-lg font-semibold text-foreground">
                    {isBuilder ? 'Builders member' : 'Pathways member'}
                  </h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    {isBuilder
                      ? 'You are building a microbusiness with the community.'
                      : applicationStatus
                        ? `Builders application: ${statusLabels[applicationStatus].toLowerCase()}.`
                        : 'Ready to build something that helps others? Apply to Builders.'}
                  </p>
                </div>
              </div>
              {!isBuilder && (
                <Button variant="outline" size="sm" asChild>
                  <Link to={applicationStatus ? '/builders/apply' : '/programs#builders'}>
                    {applicationStatus ? 'View application' : 'About Builders'}
                  </Link>
                </Button>
              )}
            </div>
          </div>

          {openApplications !== null && (
            <div className="bg-card border border-border rounded-xl p-6 mb-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <ClipboardList className="w-6 h-6 text-primary mt-0.5" />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-foreground">Builders applications</h2>
                    <p className="text-sm text-muted-foreground mt-1">
                      {openApplications === 1 ? '1 application is waiting for review.' : `${openApplications} applications are waiting for review.`}
                    </p>
                  </div>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <Link to="/admin/applications">Review</Link>
                </Button>
              </div>
            </div>
          )}

          {/* Matching choice (opt-in) and Pathways answers */}
          <MatchingCard className="mb-6" />

          {/* Profile Summary */}
          <div className="bg-card border border-border rounded-xl p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-foreground">Your Profile</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {profile.headline || 'Add a headline to let others know what you do.'}
                </p>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link to={`/members/${profile.user_id}`}>View Profile</Link>
              </Button>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default Dashboard;
