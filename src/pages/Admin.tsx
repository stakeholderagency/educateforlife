import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarPlus, ClipboardList, Coins, Flag, Loader2, Mails, Shield, UserMinus } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import SeedsIcon from '@/components/SeedsIcon';
import { seedTable } from '@/lib/seeds';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';

/** Admin home: one card per admin tool. Shown in the navbar only to members with the admin role. */
const Admin = () => {
  const { user, loading, isAdmin, profile } = useAuth();
  const navigate = useNavigate();
  const [openApplications, setOpenApplications] = useState<number | null>(null);
  const [removedCount, setRemovedCount] = useState<number | null>(null);
  const [seedClaims, setSeedClaims] = useState<number | null>(null);

  useEffect(() => {
    if (!loading && !user) navigate('/auth', { replace: true });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!isAdmin) return;
    supabase
      .from('builder_applications')
      .select('id', { count: 'exact', head: true })
      .in('status', ['submitted', 'in_review'])
      .then(({ count }) => setOpenApplications(count ?? 0));
    supabase
      .from('removed_members' as any)
      .select('id', { count: 'exact', head: true })
      .then(({ count }) => setRemovedCount(count ?? 0));
    seedTable('seed_claims')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .lte('admin_due_at', new Date().toISOString())
      .then(({ count }: { count: number | null }) => setSeedClaims(count ?? 0));
  }, [isAdmin]);

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-28 pb-24 px-6 md:px-12">
        <div className="max-w-5xl mx-auto">{children}</div>
      </main>
      <Footer />
    </div>
  );

  // The role is read with the profile, so wait for both before deciding.
  if (loading || (user && !profile)) {
    return shell(
      <div className="flex justify-center py-24">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>,
    );
  }

  if (!isAdmin) {
    return shell(
      <div className="text-center py-24">
        <h1 className="text-2xl font-display font-bold mb-2">Admins only</h1>
        <p className="text-muted-foreground">This area is for Educatefor.Life admins.</p>
      </div>,
    );
  }

  return shell(
    <>
      <header className="mb-10">
        <div className="flex items-center gap-3 mb-2">
          <Shield className="w-7 h-7 text-warm" />
          <h1 className="text-3xl md:text-4xl font-display font-bold">Admin</h1>
        </div>
        <p className="text-muted-foreground">Tools for running the community. Only admins can see this page.</p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        <Link to="/admin/applications" className="group">
          <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
            <ClipboardList className="w-8 h-8 text-primary mb-4" />
            <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
              Builders applications
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              {openApplications === null
                ? 'Review applications to the Builders program.'
                : openApplications === 1
                  ? '1 application is waiting for review.'
                  : openApplications + ' applications are waiting for review.'}
            </p>
            <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
              Review <ArrowRight className="w-4 h-4" />
            </span>
          </div>
        </Link>
        <Link to="/admin/builder-terms" className="group">
          <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
            <Coins className="w-8 h-8 text-primary mb-4" />
            <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
              Builders terms
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              Set the Path A revenue share, the Path B monthly fee and currency, and what a Seed is worth.
            </p>
            <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
              Set terms <ArrowRight className="w-4 h-4" />
            </span>
          </div>
        </Link>
        <Link to="/admin/seeds" className="group">
          <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
            <SeedsIcon className="w-8 h-8 mb-4" />
            <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
              Seeds
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              {!seedClaims
                ? 'Set how many Seeds each activity earns, and approve or overrule requests.'
                : seedClaims === 1
                  ? '1 request needs your decision.'
                  : seedClaims + ' requests need your decision.'}
            </p>
            <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
              Manage <ArrowRight className="w-4 h-4" />
            </span>
          </div>
        </Link>
        <Link to="/admin/emails" className="group">
          <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
            <Mails className="w-8 h-8 text-primary mb-4" />
            <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
              Legacy invite emails
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              Results per batch: delivered, opened, activated, bounced. Send new batches from the members directory.
            </p>
            <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
              View results <ArrowRight className="w-4 h-4" />
            </span>
          </div>
        </Link>
        <Link to="/admin/removed" className="group">
          <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
            <UserMinus className="w-8 h-8 text-primary mb-4" />
            <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
              Removed members
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              {removedCount === null
                ? 'People who unsubscribed, declined their invitation or deleted their account.'
                : removedCount === 1
                  ? '1 person has left the directory.'
                  : removedCount + ' people have left the directory.'}
            </p>
            <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
              View list <ArrowRight className="w-4 h-4" />
            </span>
          </div>
        </Link>
        <Link to="/admin/event-hosts" className="group">
          <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
            <CalendarPlus className="w-8 h-8 text-primary mb-4" />
            <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
              Event hosts
            </h2>
            <p className="text-sm text-muted-foreground mt-2">Give named members the right to create events.</p>
            <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
              Manage <ArrowRight className="w-4 h-4" />
            </span>
          </div>
        </Link>
        <Link to="/admin/reports" className="group">
          <div className="bg-card border border-border rounded-xl p-6 hover:border-primary/40 transition-colors h-full">
            <Flag className="w-8 h-8 text-primary mb-4" />
            <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
              Chat reports
            </h2>
            <p className="text-sm text-muted-foreground mt-2">Messages members reported. Remove them or dismiss the report.</p>
            <span className="inline-flex items-center gap-1 text-sm text-primary mt-4">
              Review <ArrowRight className="w-4 h-4" />
            </span>
          </div>
        </Link>
      </div>
    </>,
  );
};

export default Admin;
