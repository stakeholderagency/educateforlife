import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardList, Compass, History, Sparkles, User, Users, type LucideIcon } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useMatchingChoice } from '@/hooks/useMatchingChoice';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import MatchingSwitch from '@/components/MatchingSwitch';
import BuilderFee from '@/components/hub/BuilderFee';
import SeedsBalance from '@/components/hub/SeedsBalance';
import { initialsOf } from '@/lib/hub';
import { isLegacyMember } from '@/lib/legacy';
import { statusLabels, type ApplicationStatus } from '@/lib/builders';

const ROW = 'group flex min-h-[52px] items-center gap-3 border-t border-border/70 py-2';

const Row = ({ to, icon: Icon, title, sub, count }: { to: string; icon: LucideIcon; title: string; sub: string; count?: number }) => (
  <Link to={to} className={ROW}>
    <Icon className={`h-[18px] w-[18px] shrink-0 ${count === undefined ? 'text-primary' : 'text-accent'}`} />
    <span className="min-w-0 flex-1">
      <span className="block font-medium group-hover:text-primary">{title}</span>
      <span className="block text-[13px] text-muted-foreground">{sub}</span>
    </span>
    {count === undefined
      ? <ArrowRight className="h-4 w-4 shrink-0 text-primary" />
      : <span className="rounded-full bg-accent px-2 py-0.5 text-[13px] font-bold text-accent-foreground">{count}</span>}
  </Link>
);

/**
 * Everything personal in one card: profile, membership, matching and shortcuts.
 * Top of the Hub's right column on wide screens, and the whole of the "Me" page on phones.
 */
const MemberCard = ({ className = '' }: { className?: string }) => {
  const { user, profile, isAdmin } = useAuth();
  const matching = useMatchingChoice();
  // undefined = still loading, null = never applied
  const [application, setApplication] = useState<ApplicationStatus | null | undefined>(undefined);
  // Counts fee payments made here, so the balance above is read again.
  const [payments, setPayments] = useState(0);
  const [toReview, setToReview] = useState<number | null>(null);

  useEffect(() => {
    if (!user) return;
    supabase.from('builder_applications').select('status').eq('user_id', user.id)
      .order('submitted_at', { ascending: false }).limit(1)
      .then(({ data, error }) => { if (!error) setApplication(data?.[0]?.status ?? null); });
  }, [user]);

  useEffect(() => {
    if (!isAdmin) { setToReview(null); return; }
    supabase.from('builder_applications').select('id', { count: 'exact', head: true })
      .in('status', ['submitted', 'in_review'])
      .then(({ count, error }) => { if (!error) setToReview(count ?? 0); });
  }, [isAdmin]);

  if (!user || !profile) return null;
  const name = profile.display_name || profile.full_name || 'Member';
  const isBuilder = profile.membership_tier === 'builders';

  return (
    <section aria-label="You" className={`rounded-2xl border border-primary/40 bg-card px-5 pb-2 pt-5 ${className}`}>
      <div className="flex items-center gap-3.5 pb-4">
        <Avatar className="h-12 w-12">
          <AvatarImage src={profile.avatar_url || undefined} alt="" />
          <AvatarFallback className="bg-primary/20 text-primary">{initialsOf(name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold break-words">{name}</h2>
          <p className={`text-sm ${isBuilder ? 'text-warm' : 'text-muted-foreground'}`}>{isBuilder ? 'Builders member' : 'Pathways member'}</p>
        </div>
      </div>

      <SeedsBalance key={payments} userId={user.id} legacy={isLegacyMember(profile)} />
      {isBuilder && <BuilderFee legacy={isLegacyMember(profile)} onPaid={() => setPayments((n) => n + 1)} />}

      <Row to={`/members/${user.id}`} icon={User} title="My profile" sub="View or edit what members see" />
      {!isBuilder && application !== undefined && (application
        ? <Row to="/builders/apply" icon={Compass} title="Builders application" sub={statusLabels[application]} />
        : <Row to="/programs#builders" icon={Compass} title="Builders program" sub="Build something with the community" />)}
      <div className={ROW}>
        <Sparkles className="h-[18px] w-[18px] shrink-0 text-primary" />
        <Link to="/welcome" className="min-w-0 flex-1">
          <span className="block font-medium group-hover:text-primary">Matching</span>
          <span className="block text-[13px] text-muted-foreground">
            {matching.on ? 'On. Members who fit you can find you' : 'Off. Turn on to be suggested'}
          </span>
        </Link>
        <MatchingSwitch on={matching.on} saving={matching.saving} onChange={matching.setChoice} />
      </div>
      <Row to="/members/directory" icon={Users} title="Member directory" sub="Find and message members" />
      <Row to="/timeline" icon={History} title="Our history" sub="From 2018 to today" />
      {toReview !== null && (
        <Row to="/admin/applications" icon={ClipboardList} title="Applications to review" sub="Only admins see this" count={toReview} />
      )}
    </section>
  );
};

export default MemberCard;
