import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Hammer, Loader2, Mail } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { skills } from '@/data/skills';
import { type ApplicationStatus, type BuilderPath, builderPathLabels, crewStatuses, labelFor, pathCost, statusLabels, ventureStages } from '@/lib/builders';
import type { BuilderTermsVersion } from '@/lib/builderTerms';

type Application = Tables<'builder_applications'>;
type Applicant = Pick<
  Tables<'public_profiles'>,
  'user_id' | 'display_name' | 'full_name' | 'avatar_url' | 'headline' | 'location_city' | 'location_country' | 'join_date'
> & { is_legacy_member?: boolean };

const filters: { key: 'open' | ApplicationStatus | 'all'; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'declined', label: 'Declined' },
  { key: 'withdrawn', label: 'Withdrawn' },
  { key: 'all', label: 'All' },
];

const skillName = new Map(skills.map((s) => [s.slug, s.name]));
const fmt = (d: string | null) =>
  d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';

const Detail = ({ label, value }: { label: string; value: React.ReactNode }) =>
  value ? (
    <div>
      <dt className="text-xs font-medium uppercase tracking-widest text-muted-foreground mb-1">{label}</dt>
      <dd className="text-foreground/90 whitespace-pre-line break-words">{value}</dd>
    </div>
  ) : null;

const AdminApplications = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [apps, setApps] = useState<Application[] | null>(null);
  const [people, setPeople] = useState<Map<string, Applicant>>(new Map());
  const [termsById, setTermsById] = useState<Map<number, BuilderTermsVersion>>(new Map());
  const [paidUntil, setPaidUntil] = useState<Map<string, string>>(new Map());
  const [filter, setFilter] = useState<(typeof filters)[number]['key']>('open');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decisionMessage, setDecisionMessage] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth', { replace: true });
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (!user) return;
    supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .then(({ data }) => setIsAdmin((data ?? []).some((r) => r.role === 'admin')));
  }, [user]);

  const load = async () => {
    const { data, error } = await supabase
      .from('builder_applications')
      .select('*')
      .order('submitted_at', { ascending: false });
    if (error) {
      toast({ title: 'Could not load applications', description: error.message, variant: 'destructive' });
      setApps([]);
      return;
    }
    setApps(data ?? []);
    const termIds = Array.from(new Set((data ?? []).map((a) => a.terms_id).filter((id): id is number => id !== null)));
    if (termIds.length) {
      const { data: versions } = await supabase.from('builder_terms' as any).select('*').in('id', termIds);
      setTermsById(new Map(((versions ?? []) as unknown as BuilderTermsVersion[]).map((t) => [t.id, t])));
    }
    const { data: payments } = await supabase.from('builder_fee_payments' as any).select('user_id, period_end').order('period_end');
    setPaidUntil(new Map(((payments ?? []) as unknown as { user_id: string; period_end: string }[]).map((p) => [p.user_id, p.period_end])));
    const ids = Array.from(new Set((data ?? []).map((a) => a.user_id)));
    if (ids.length) {
      const { data: profs } = await supabase
        .from('public_profiles')
        .select('user_id, is_legacy_member, display_name, full_name, avatar_url, headline, location_city, location_country, join_date')
        .in('user_id', ids);
      // The generated types don't know is_legacy_member yet.
      setPeople(new Map(((profs ?? []) as unknown as Applicant[]).filter((p) => p.user_id).map((p) => [p.user_id as string, p])));
    }
  };

  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin]);

  const visible = useMemo(() => {
    if (!apps) return [];
    if (filter === 'all') return apps;
    if (filter === 'open') return apps.filter((a) => a.status === 'submitted' || a.status === 'in_review');
    return apps.filter((a) => a.status === filter);
  }, [apps, filter]);

  const selected = visible.find((a) => a.id === selectedId) ?? visible[0] ?? null;

  useEffect(() => {
    setDecisionMessage(selected?.decision_message ?? '');
    setReviewNote(selected?.review_note ?? '');
  }, [selected?.id]);

  const openCount = apps?.filter((a) => a.status === 'submitted' || a.status === 'in_review').length ?? 0;

  const review = async (status: 'in_review' | 'accepted' | 'declined') => {
    if (!selected) return;
    setBusy(true);
    const { error } = await supabase.rpc('review_builder_application', {
      _application_id: selected.id,
      _status: status,
      _decision_message: decisionMessage.trim() || undefined,
      _review_note: reviewNote.trim() || undefined,
    });
    setBusy(false);
    if (error) {
      toast({ title: 'Could not save the review', description: error.message, variant: 'destructive' });
      return;
    }
    toast({
      title:
        status === 'accepted'
          ? 'Accepted. The member is now a Builder.'
          : status === 'declined'
            ? 'Application declined'
            : 'Marked as in review',
      description: status === 'in_review' ? undefined : 'No email is sent yet: let the applicant know yourself.',
    });
    await load();
  };

  /** The cost as the applicant saw it, which may differ from today's terms. */
  const agreedTo = (a: Application) => {
    if (a.path === 'independent' && people.get(a.user_id)?.is_legacy_member) return 'Path B, free as a Legacy member';
    if (a.terms_id === null) {
      return a.path === 'independent' ? 'A monthly fee, no amount shown' : 'A revenue share, no percentage shown';
    }
    const terms = termsById.get(a.terms_id);
    if (!terms) return 'The amounts could not be loaded';
    const cost = pathCost(a.path as BuilderPath, terms);
    return `${cost.price}. ${cost.note}`;
  };

  const nameOf = (id: string) => {
    const p = people.get(id);
    return p?.display_name || p?.full_name || 'Member';
  };

  /* ---------------- render ---------------- */

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-28 pb-24 px-6 md:px-12">
        <div className="max-w-6xl mx-auto">{children}</div>
      </main>
      <Footer />
    </div>
  );

  if (authLoading || isAdmin === null) {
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
        <p className="text-muted-foreground">This page is for the people who review Builders applications.</p>
      </div>,
    );
  }

  const person = selected ? people.get(selected.user_id) : undefined;
  const decided = selected && (selected.status === 'accepted' || selected.status === 'declined' || selected.status === 'withdrawn');

  return shell(
    <>
      <header className="mb-8">
        <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
          <ArrowLeft className="w-4 h-4" /> Admin
        </Link>
        <div className="flex items-center gap-3 mb-2">
          <Hammer className="w-6 h-6 text-warm" />
          <h1 className="text-3xl font-display font-bold">Builders applications</h1>
        </div>
        <p className="text-muted-foreground">
          {openCount === 1 ? '1 application is waiting.' : `${openCount} applications are waiting.`} Accepting one makes the
          member a Builder.
        </p>
      </header>

      <div className="flex flex-wrap gap-2 mb-6">
        {filters.map((f) => (
          <Button
            key={f.key}
            size="sm"
            variant={filter === f.key ? 'default' : 'outline'}
            onClick={() => {
              setFilter(f.key);
              setSelectedId(null);
            }}
          >
            {f.label}
            {f.key === 'open' && openCount > 0 && ` (${openCount})`}
          </Button>
        ))}
      </div>

      {apps === null ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : visible.length === 0 ? (
        <p className="text-muted-foreground py-16 text-center">No applications here.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <ul className="space-y-2">
            {visible.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(a.id)}
                  className={`w-full text-left rounded-lg border p-3 transition-colors ${
                    selected?.id === a.id ? 'border-primary bg-primary/5' : 'border-border bg-card hover:border-primary/40'
                  }`}
                >
                  <div className="font-medium">{nameOf(a.user_id)}</div>
                  <div className="text-xs text-muted-foreground flex items-center gap-2 mt-1">
                    <span>{fmt(a.submitted_at)}</span>
                    <span>·</span>
                    <span>{statusLabels[a.status]}</span>
                  </div>
                  <div className="text-xs text-warm mt-1">{builderPathLabels[a.path as BuilderPath]}</div>
                </button>
              </li>
            ))}
          </ul>

          {selected && (
            <article className="bg-card border border-border rounded-2xl p-6 md:p-8 space-y-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                  <Avatar className="w-14 h-14">
                    <AvatarImage src={person?.avatar_url ?? undefined} />
                    <AvatarFallback>{nameOf(selected.user_id).slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div>
                    <h2 className="text-xl font-display font-semibold">{nameOf(selected.user_id)}</h2>
                    {person?.headline && <p className="text-sm text-muted-foreground">{person.headline}</p>}
                    <p className="text-xs text-muted-foreground mt-1">
                      {[person?.location_city, person?.location_country].filter(Boolean).join(', ')}
                      {person?.join_date && ` · member since ${fmt(person.join_date)}`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <Badge>{statusLabels[selected.status]}</Badge>
                  <Link to={`/members/${selected.user_id}`} className="text-sm text-primary inline-flex items-center gap-1 hover:underline">
                    Profile <ExternalLink className="w-3 h-3" />
                  </Link>
                  {selected.contact_email && (
                    <a href={`mailto:${selected.contact_email}`} className="text-sm text-primary inline-flex items-center gap-1 hover:underline">
                      <Mail className="w-3 h-3" /> {selected.contact_email}
                    </a>
                  )}
                </div>
              </div>

              <dl className="grid gap-6 md:grid-cols-2">
                <Detail label="Path" value={builderPathLabels[selected.path as BuilderPath]} />
                <Detail label="Agreed to" value={agreedTo(selected)} />
                {selected.status === 'accepted' && selected.path === 'independent' && (
                  <Detail label="Monthly fee" value={people.get(selected.user_id)?.is_legacy_member ? 'Free: Legacy member' : paidUntil.has(selected.user_id) ? `Paid with Seeds until ${fmt(paidUntil.get(selected.user_id)!)}` : 'No month paid with Seeds yet'} />
                )}
                <Detail label="Who they want to help" value={selected.who_you_serve} />
                <Detail label="Their problem" value={selected.problem} />
                <Detail label="Listening so far" value={selected.listening_so_far} />
                <Detail label="Smallest helpful thing" value={selected.first_offer} />
                <Detail label="Stage" value={labelFor(ventureStages, selected.venture_stage)} />
                <Detail label="Hours per week" value={selected.hours_per_week} />
                <Detail label="Strengths they bring" value={selected.strengths} />
                <Detail label="Strengths that would complete them" value={selected.crew_needs} />
                <Detail label="Crew" value={labelFor(crewStatuses, selected.crew_status)} />
                <Detail label="Crew so far" value={selected.crew_members} />
                <Detail
                  label="Skills they are growing"
                  value={selected.focus_skills.length ? selected.focus_skills.map((s) => skillName.get(s) ?? s).join(', ') : null}
                />
                <Detail label="Would teach" value={selected.will_teach ? selected.teach_topic || 'Yes' : null} />
                <Detail label="Links" value={selected.links} />
              </dl>

              <div className="border-t border-border pt-6 space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="decision_message">Message to the applicant</Label>
                  <p className="text-sm text-muted-foreground">Shown on their application page.</p>
                  <Textarea
                    id="decision_message"
                    rows={3}
                    value={decisionMessage}
                    onChange={(e) => setDecisionMessage(e.target.value)}
                    disabled={!!decided || busy}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="review_note">Internal note</Label>
                  <p className="text-sm text-muted-foreground">Seen by admins only.</p>
                  <Textarea
                    id="review_note"
                    rows={2}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    disabled={!!decided || busy}
                  />
                </div>
                {decided ? (
                  <p className="text-sm text-muted-foreground">
                    {statusLabels[selected.status]}
                    {selected.reviewed_at && ` on ${fmt(selected.reviewed_at)}`}.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    <Button variant="hero" onClick={() => review('accepted')} disabled={busy}>
                      Accept as Builder
                    </Button>
                    <Button variant="outline" onClick={() => review('declined')} disabled={busy}>
                      Decline
                    </Button>
                    {selected.status === 'submitted' && (
                      <Button variant="ghost" onClick={() => review('in_review')} disabled={busy}>
                        Mark as in review
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </article>
          )}
        </div>
      )}
    </>,
  );
};

export default AdminApplications;
