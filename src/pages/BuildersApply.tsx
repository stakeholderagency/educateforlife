import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, CheckCircle2, Hammer, Loader2, X } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { isLegacyMember } from '@/lib/legacy';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { skills, categoryOrder } from '@/data/skills';
import {
  type BuilderPath,
  MAX_FOCUS_SKILLS,
  applicationErrorMessage,
  builderPathLabels,
  crewStatuses,
  pathCost,
  statusLabels,
  ventureStages,
} from '@/lib/builders';
import { type BuilderTerms, loadCurrentBuilderTerms } from '@/lib/builderTerms';

type Application = Tables<'builder_applications'>;

type CurrentTerms = (BuilderTerms & { id: number }) | null;

const pathSummaries: Record<BuilderPath, string> = {
  co_creator: 'Your business adds value to the Educatefor.Life ecosystem and fits naturally within it.',
  independent:
    'Your business stays fully independent, with access to the Educatefor.Life Sprint, our services, community activities and programs for business professionals.',
};

type FormState = {
  path: BuilderPath | null;
  who_you_serve: string;
  problem: string;
  listening_so_far: string;
  first_offer: string;
  venture_stage: string;
  strengths: string;
  crew_needs: string;
  crew_status: string;
  crew_members: string;
  focus_skills: string[];
  hours_per_week: string;
  will_teach: boolean;
  teach_topic: string;
  links: string;
  /** Agreement to the chosen path's cost. Cleared when the path or the amounts change. */
  cost_ack: boolean;
};

const emptyForm: FormState = {
  path: null,
  who_you_serve: '',
  problem: '',
  listening_so_far: '',
  first_offer: '',
  venture_stage: 'idea',
  strengths: '',
  crew_needs: '',
  crew_status: 'match_me',
  crew_members: '',
  focus_skills: [],
  hours_per_week: '',
  will_teach: false,
  teach_topic: '',
  links: '',
  cost_ack: false,
};

const fromApplication = (a: Application): FormState => ({
  path: a.path as BuilderPath,
  who_you_serve: a.who_you_serve,
  problem: a.problem,
  listening_so_far: a.listening_so_far ?? '',
  first_offer: a.first_offer ?? '',
  venture_stage: a.venture_stage,
  strengths: a.strengths,
  crew_needs: a.crew_needs ?? '',
  crew_status: a.crew_status,
  crew_members: a.crew_members ?? '',
  focus_skills: a.focus_skills ?? [],
  hours_per_week: a.hours_per_week ? String(a.hours_per_week) : '',
  will_teach: a.will_teach,
  teach_topic: a.teach_topic ?? '',
  links: a.links ?? '',
  cost_ack: a.path === 'independent' ? a.membership_fee_ack : a.revenue_share_ack,
});

const MIN = 10;
const nullIfBlank = (s: string) => (s.trim() ? s.trim() : null);

const Field = ({
  id,
  label,
  hint,
  required,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) => (
  <div className="space-y-2">
    <Label htmlFor={id}>
      {label}
      {required && <span className="text-primary"> *</span>}
    </Label>
    {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    {children}
  </div>
);

const BuildersApply = () => {
  const { user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [applications, setApplications] = useState<Application[] | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editing, setEditing] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [skillToAdd, setSkillToAdd] = useState('');
  const [params] = useSearchParams();
  // undefined while loading, 'failed' if the amounts could not be read
  const [terms, setTerms] = useState<CurrentTerms | undefined | 'failed'>(undefined);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth', { replace: true });
  }, [authLoading, user, navigate]);

  const load = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from('builder_applications')
      .select('*')
      .eq('user_id', user.id)
      .order('submitted_at', { ascending: false });
    if (error) {
      toast({ title: 'Could not load your application', description: error.message, variant: 'destructive' });
      setApplications([]);
      return;
    }
    setApplications(data ?? []);
  };

  useEffect(() => {
    load();
  }, [user]);

  const loadTerms = async () => {
    try {
      setTerms(await loadCurrentBuilderTerms());
    } catch {
      setTerms('failed');
    }
  };

  useEffect(() => {
    if (user) loadTerms();
  }, [user]);

  // "Apply for Path B" on the programs page arrives with that path chosen.
  useEffect(() => {
    const wanted = { a: 'co_creator', b: 'independent' }[params.get('path') ?? ''] as BuilderPath | undefined;
    if (wanted) setForm((f) => (f.path ? f : { ...f, path: wanted }));
  }, [params]);

  const legacy = isLegacyMember(profile);
  const termsReady = terms !== undefined && terms !== 'failed';
  const shownTerms = termsReady ? (terms as CurrentTerms) : null;

  const latest = applications?.[0] ?? null;
  const open = latest && (latest.status === 'submitted' || latest.status === 'in_review') ? latest : null;
  // A first application shows the form straight away; after a decision or a
  // withdrawal the member presses "Start a new application" first.
  const showForm = editing || drafting || !latest;
  const canStartNew = !!latest && !open && latest.status !== 'accepted' && !drafting;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const skillName = useMemo(() => new Map(skills.map((s) => [s.slug, s.name])), []);

  const missing = [
    !form.path && 'your path',
    form.who_you_serve.trim().length < MIN && 'who you want to help',
    form.problem.trim().length < MIN && 'their problem',
    form.strengths.trim().length < MIN && 'your strengths',
    !!form.path && !form.cost_ack && 'your agreement to the cost',
  ].filter(Boolean) as string[];

  const payload = () => ({
    path: form.path ?? undefined,
    terms_id: shownTerms?.id ?? null,
    who_you_serve: form.who_you_serve.trim(),
    problem: form.problem.trim(),
    listening_so_far: nullIfBlank(form.listening_so_far),
    first_offer: nullIfBlank(form.first_offer),
    venture_stage: form.venture_stage,
    strengths: form.strengths.trim(),
    crew_needs: nullIfBlank(form.crew_needs),
    crew_status: form.crew_status,
    crew_members: form.crew_status === 'match_me' ? null : nullIfBlank(form.crew_members),
    focus_skills: form.focus_skills,
    hours_per_week: form.hours_per_week ? Math.min(80, Math.max(1, parseInt(form.hours_per_week, 10) || 1)) : null,
    will_teach: form.will_teach,
    teach_topic: form.will_teach ? nullIfBlank(form.teach_topic) : null,
    links: nullIfBlank(form.links),
    revenue_share_ack: form.path === 'co_creator' && form.cost_ack,
    membership_fee_ack: form.path === 'independent' && form.cost_ack,
  });

  const submit = async () => {
    if (!user || missing.length || !termsReady) return;
    setSaving(true);
    const { error } =
      editing && open
        ? await supabase.from('builder_applications').update(payload()).eq('id', open.id)
        : await supabase.from('builder_applications').insert({ ...payload(), user_id: user.id });
    setSaving(false);
    if (error) {
      if (error.message.includes('terms_changed')) {
        set('cost_ack', false);
        loadTerms();
      }
      toast({ title: 'Could not send your application', description: applicationErrorMessage(error.message), variant: 'destructive' });
      return;
    }
    toast({ title: editing ? 'Application updated' : 'Application sent', description: 'We will be in touch.' });
    setEditing(false);
    setDrafting(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    load();
  };

  const withdraw = async () => {
    if (!open) return;
    setSaving(true);
    const { error } = await supabase.from('builder_applications').update({ status: 'withdrawn' }).eq('id', open.id);
    setSaving(false);
    if (error) {
      toast({ title: 'Could not withdraw', description: applicationErrorMessage(error.message), variant: 'destructive' });
      return;
    }
    toast({ title: 'Application withdrawn' });
    load();
  };

  const startEdit = () => {
    if (!open) return;
    const saved = fromApplication(open);
    // Amounts changed since they applied: they need to agree to the new ones.
    setForm({ ...saved, cost_ack: saved.cost_ack && open.terms_id === (shownTerms?.id ?? null) });
    setEditing(true);
  };

  const startNew = () => {
    setForm(latest ? { ...fromApplication(latest), cost_ack: false } : emptyForm);
    setEditing(false);
    setDrafting(true);
  };

  /* ---------------- render ---------------- */

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-28 pb-24 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <Link to="/programs#builders" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6">
            <ArrowLeft className="w-4 h-4" /> Builders program
          </Link>
          {children}
        </div>
      </main>
      <Footer />
    </div>
  );

  if (authLoading || !user || applications === null || !profile) {
    return shell(
      <div className="flex justify-center py-24">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>,
    );
  }

  const header = (
    <motion.header initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mb-10">
      <div className="flex items-center gap-3 mb-3">
        <Hammer className="w-6 h-6 text-warm" />
        <span className="text-sm font-medium text-warm tracking-widest uppercase">Tier 2 · Builders</span>
      </div>
      <h1 className="text-3xl md:text-4xl font-display font-bold leading-tight mb-4">Apply to Builders</h1>
      <p className="text-muted-foreground leading-relaxed">
        Builders start outside-in: with the people you want to help and the problem they live with every day. Tell us
        about them, about what you bring to a Crew, and how you would like to build. There are no wrong answers, and an
        idea that is still forming is welcome.
      </p>
    </motion.header>
  );

  if (profile.membership_tier === 'builders') {
    return shell(
      <div className="bg-card border border-border rounded-2xl p-8 text-center">
        <CheckCircle2 className="w-10 h-10 text-primary mx-auto mb-4" />
        <h1 className="text-2xl font-display font-bold mb-2">You are a Builder</h1>
        <p className="text-muted-foreground mb-6">
          {latest?.decision_message || 'Welcome to Builders. We will be in touch about forming your Crew.'}
        </p>
        <Button variant="hero" asChild>
          <Link to="/hub">Go to the Hub</Link>
        </Button>
      </div>,
    );
  }

  if (!profile.onboarding_completed) {
    return shell(
      <>
        {header}
        <div className="bg-card border border-border rounded-2xl p-8">
          <p className="text-foreground mb-4">
            Builders is open to Pathways members. Please complete your member profile first, so we can get to know you.
          </p>
          <Button variant="hero" asChild>
            <Link to="/profile/setup">Complete your profile</Link>
          </Button>
        </div>
      </>,
    );
  }

  const statusCard = latest && !editing && !drafting && (
    <div className="bg-card border border-border rounded-2xl p-6 md:p-8 mb-10">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h2 className="text-xl font-display font-semibold">Your application</h2>
        <Badge variant={latest.status === 'declined' || latest.status === 'withdrawn' ? 'secondary' : 'default'}>
          {statusLabels[latest.status]}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Sent {new Date(latest.submitted_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
        {latest.reviewed_at &&
          ` · decided ${new Date(latest.reviewed_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`}
      </p>
      <p className="mb-4">{builderPathLabels[latest.path as BuilderPath]}</p>
      {latest.status === 'submitted' && (
        <p className="text-muted-foreground mb-6">
          Thank you. Your application is waiting for review. You can still change it until a reviewer picks it up.
        </p>
      )}
      {latest.status === 'in_review' && (
        <p className="text-muted-foreground mb-6">A reviewer is reading your application now.</p>
      )}
      {latest.decision_message && (
        <div className="rounded-lg bg-muted/50 p-4 mb-6 text-foreground/90 whitespace-pre-line">{latest.decision_message}</div>
      )}
      {latest.status === 'declined' && (
        <p className="text-muted-foreground mb-6">Keep growing in Pathways. You are welcome to apply again when you are ready.</p>
      )}
      <div className="flex flex-wrap gap-3">
        {latest.status === 'submitted' && (
          <>
            <Button variant="outline" onClick={startEdit} disabled={saving || !termsReady}>
              Edit application
            </Button>
            <Button variant="ghost" onClick={withdraw} disabled={saving}>
              Withdraw
            </Button>
          </>
        )}
      </div>
    </div>
  );

  const availableSkills = skills.filter((s) => !form.focus_skills.includes(s.slug));

  const formView = (
    <form
      className="space-y-10"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {drafting && (
        <p className="text-sm text-muted-foreground">We have filled in your last application to save you time. Change anything you like.</p>
      )}

      <fieldset>
        <legend className="text-xl font-display font-semibold mb-2">
          Choose your path<span className="text-primary"> *</span>
        </legend>
        <p className="text-sm text-muted-foreground mb-4">You can change this until a reviewer picks up your application.</p>
        {terms === 'failed' ? (
          <div className="rounded-xl border border-border bg-card p-6">
            <p className="mb-4">The costs could not be loaded, so you cannot send the application yet.</p>
            <Button type="button" variant="outline" onClick={loadTerms}>
              Try again
            </Button>
          </div>
        ) : terms === undefined ? (
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {(Object.keys(builderPathLabels) as BuilderPath[]).map((path) => {
              const cost = pathCost(path, terms, legacy);
              const chosen = form.path === path;
              return (
                <label
                  key={path}
                  className={`flex gap-3 cursor-pointer rounded-xl border p-5 transition-colors ${
                    chosen ? 'border-primary bg-primary/5' : 'border-border bg-card hover:border-primary/40'
                  }`}
                >
                  <input
                    type="radio"
                    name="path"
                    className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
                    checked={chosen}
                    onChange={() => setForm((f) => ({ ...f, path, cost_ack: false }))}
                  />
                  <span>
                    <span className="block font-display font-semibold">{builderPathLabels[path]}</span>
                    <span className="block text-sm text-muted-foreground mt-1 mb-4">{pathSummaries[path]}</span>
                    <span className="block text-lg font-display font-semibold">{cost.price}</span>
                    <span className="block text-sm text-muted-foreground">{cost.note}</span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </fieldset>

      <section className="space-y-6">
        <h2 className="text-xl font-display font-semibold">1. The people you want to help</h2>
        <Field id="who_you_serve" label="Who do you want to help?" hint="The people or types of organisations you want to serve." required>
          <Textarea id="who_you_serve" rows={3} maxLength={2000} value={form.who_you_serve} onChange={(e) => set('who_you_serve', e.target.value)} />
        </Field>
        <Field id="problem" label="What problem do they struggle with?" hint="The pain they would gladly pay, or give their time, to solve." required>
          <Textarea id="problem" rows={3} maxLength={2000} value={form.problem} onChange={(e) => set('problem', e.target.value)} />
        </Field>
        <Field id="listening_so_far" label="Who have you listened to so far?" hint="Conversations you have had with these people or organisations, if any.">
          <Textarea id="listening_so_far" rows={3} maxLength={2000} value={form.listening_so_far} onChange={(e) => set('listening_so_far', e.target.value)} />
        </Field>
        <Field id="first_offer" label="What is the smallest helpful thing you could build?" hint="A session, a service or a simple tool. Leave it blank if you don't know yet.">
          <Textarea id="first_offer" rows={3} maxLength={2000} value={form.first_offer} onChange={(e) => set('first_offer', e.target.value)} />
        </Field>
        <Field id="venture_stage" label="Where are you today?">
          <Select value={form.venture_stage} onValueChange={(v) => set('venture_stage', v)}>
            <SelectTrigger id="venture_stage">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ventureStages.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </section>

      <section className="space-y-6">
        <h2 className="text-xl font-display font-semibold">2. You and your Crew</h2>
        <Field id="strengths" label="What strengths do you bring to a Crew?" hint="What you are good at, and what you love doing." required>
          <Textarea id="strengths" rows={3} maxLength={2000} value={form.strengths} onChange={(e) => set('strengths', e.target.value)} />
        </Field>
        <Field id="crew_needs" label="What strengths would complete you?" hint="The skills or perspectives you would want in your Crew.">
          <Textarea id="crew_needs" rows={3} maxLength={2000} value={form.crew_needs} onChange={(e) => set('crew_needs', e.target.value)} />
        </Field>
        <Field id="crew_status" label="Do you have a Crew already?">
          <Select value={form.crew_status} onValueChange={(v) => set('crew_status', v)}>
            <SelectTrigger id="crew_status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {crewStatuses.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {form.crew_status !== 'match_me' && (
          <Field id="crew_members" label="Who is in your Crew so far?" hint="Names, and whether they are Educatefor.Life members.">
            <Textarea id="crew_members" rows={2} maxLength={1000} value={form.crew_members} onChange={(e) => set('crew_members', e.target.value)} />
          </Field>
        )}
        <Field
          id="focus_skills"
          label="Which human skills are you growing for this?"
          hint={`Choose up to ${MAX_FOCUS_SKILLS} from the skills framework.`}
        >
          {form.focus_skills.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {form.focus_skills.map((slug) => (
                <Badge key={slug} variant="secondary" className="gap-1 pr-1">
                  {skillName.get(slug) ?? slug}
                  <button
                    type="button"
                    aria-label={`Remove ${skillName.get(slug) ?? slug}`}
                    onClick={() => set('focus_skills', form.focus_skills.filter((s) => s !== slug))}
                    className="ml-1 hover:text-destructive"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          {form.focus_skills.length < MAX_FOCUS_SKILLS && (
            <Select
              value={skillToAdd}
              onValueChange={(v) => {
                set('focus_skills', [...form.focus_skills, v]);
                setSkillToAdd('');
              }}
            >
              <SelectTrigger id="focus_skills">
                <SelectValue placeholder="Add a skill" />
              </SelectTrigger>
              <SelectContent>
                {categoryOrder.map((cat) =>
                  availableSkills
                    .filter((s) => s.category === cat)
                    .map((s) => (
                      <SelectItem key={s.slug} value={s.slug}>
                        {s.name} <span className="text-muted-foreground">· {cat}</span>
                      </SelectItem>
                    )),
                )}
              </SelectContent>
            </Select>
          )}
        </Field>
      </section>

      <section className="space-y-6">
        <h2 className="text-xl font-display font-semibold">3. How you will build</h2>
        <Field id="hours_per_week" label="Hours per week you can give it">
          <Input
            id="hours_per_week"
            type="number"
            min={1}
            max={80}
            inputMode="numeric"
            className="max-w-[10rem]"
            value={form.hours_per_week}
            onChange={(e) => set('hours_per_week', e.target.value)}
          />
        </Field>
        <div className="space-y-3">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
              checked={form.will_teach}
              onChange={(e) => set('will_teach', e.target.checked)}
            />
            <span>I would like to run a community workshop to share what I know.</span>
          </label>
          {form.will_teach && (
            <Field id="teach_topic" label="What could you teach?">
              <Input id="teach_topic" maxLength={500} value={form.teach_topic} onChange={(e) => set('teach_topic', e.target.value)} />
            </Field>
          )}
        </div>
        <Field id="links" label="Links" hint="A website, a pitch, a video, anything that helps us understand. Optional.">
          <Textarea id="links" rows={2} maxLength={1000} value={form.links} onChange={(e) => set('links', e.target.value)} />
        </Field>
      </section>

      {form.path && termsReady && (
        <section className="rounded-xl border border-warm/30 bg-warm/5 p-6 space-y-3">
          <h2 className="text-lg font-display font-semibold">What you agree to</h2>
          <p className="text-muted-foreground leading-relaxed">
            {builderPathLabels[form.path]}: {pathCost(form.path, shownTerms, legacy).price}. {pathCost(form.path, shownTerms, legacy).note}
          </p>
          <p className="text-muted-foreground leading-relaxed">
            {form.path === 'co_creator'
              ? 'You share revenue only for as long as you are a Builder.'
              : legacy
                ? 'This is personal. People you invite join as new members, with the usual costs.'
                : 'You pay nothing when you apply.'}
          </p>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
              checked={form.cost_ack}
              onChange={(e) => set('cost_ack', e.target.checked)}
            />
            <span>
              {form.path === 'co_creator'
                ? 'I understand and agree to the revenue share.'
                : legacy
                  ? 'I understand that Path B is free for me as a Legacy member.'
                  : 'I understand and agree to the monthly membership fee.'}{' '}
              <span className="text-primary">*</span>
            </span>
          </label>
        </section>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <Button type="submit" variant="hero" size="lg" disabled={saving || missing.length > 0 || !termsReady}>
          {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
          {editing ? 'Save changes' : 'Send application'}
        </Button>
        {(editing || drafting) && (
          <Button type="button" variant="ghost" onClick={() => { setEditing(false); setDrafting(false); }} disabled={saving}>
            Cancel
          </Button>
        )}
        {missing.length > 0 && <p className="text-sm text-muted-foreground">Still needed: {missing.join(', ')}.</p>}
      </div>
    </form>
  );

  return shell(
    <>
      {header}
      {statusCard}
      {canStartNew && (
        <Button variant="outline" className="mb-10" onClick={startNew}>
          Start a new application
        </Button>
      )}
      {showForm && formView}
    </>,
  );
};

export default BuildersApply;
