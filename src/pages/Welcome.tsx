import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Loader2, Search, Sprout } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import TagField from '@/components/TagField';
import { HELP_WAYS, HERE_FOR } from '@/lib/chat';
import { categoryOrder, skills as SKILLS } from '@/data/skills';
import { mustAnswerWelcome } from '@/components/WelcomeGuard';

const MAX_GROW = 5;

const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick}
    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm transition-colors ${
      on ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
    {on && <Check className="h-3.5 w-3.5" />}{children}
  </button>
);

const Question = ({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) => (
  <section className="rounded-2xl border border-border bg-card p-5 md:p-6">
    <p className="text-xs font-semibold uppercase tracking-widest text-primary">Question {n}</p>
    <h2 className="mt-1 font-display text-lg font-semibold">{title}</h2>
    {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    <div className="mt-4">{children}</div>
  </section>
);

/**
 * Welcome questions for Pathways (Tier 1): what you are here for, what you are working
 * to achieve, which skills you want to grow, how fellow members can best help you,
 * what you could offer, and whether you want to be matched. Asked after a new member
 * sets up their profile and when a legacy member activates; can be revisited any time.
 */
const Welcome = () => {
  const { user, profile, loading, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Every member must answer once (Lazi, 2026-12-22): no skipping, and questions 1 to 4 and 6 need an answer.
  const required = mustAnswerWelcome(profile);
  const isLegacy = !!(profile as { is_legacy_member?: boolean } | null)?.is_legacy_member;
  const fromLegacy = params.get('from') === 'legacy' || (required && isLegacy);
  const firstTime = !profile?.welcome_answered_at;

  const [hereFor, setHereFor] = useState<string[]>([]);
  const [goals, setGoals] = useState<string[]>([]);
  const [growing, setGrowing] = useState<string[]>([]);
  const [helpWays, setHelpWays] = useState<string[]>([]);
  const [seeking, setSeeking] = useState<string[]>([]);
  const [offers, setOffers] = useState<string[]>([]);
  const [optIn, setOptIn] = useState<boolean | null>(null);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!loading && !user) navigate('/auth', { replace: true }); }, [loading, user, navigate]);
  useEffect(() => {
    if (!loading && user && profile && !profile.onboarding_completed) navigate('/profile/setup', { replace: true });
  }, [loading, user, profile, navigate]);
  useEffect(() => {
    if (!profile) return;
    setHereFor(profile.here_for ?? []);
    setGoals(profile.goals ?? []);
    setGrowing(profile.growing_skills ?? []);
    setHelpWays(profile.help_ways ?? []);
    setSeeking(profile.seeking ?? []);
    setOffers(profile.offers ?? []);
    setOptIn(profile.welcome_answered_at ? !!profile.matching_opt_in : null);
  }, [profile]);

  const toggle = (list: string[], set: (v: string[]) => void, v: string, max = 99) =>
    set(list.includes(v) ? list.filter((x) => x !== v) : list.length >= max ? list : [...list, v]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categoryOrder.map((category) => ({
      category,
      list: SKILLS.filter((s) => s.category === category && (!q || s.name.toLowerCase().includes(q) || s.subCategory.toLowerCase().includes(q))),
    })).filter((g) => g.list.length);
  }, [query]);

  const save = async () => {
    if (!user) return;
    if (required) {
      const missing = [
        !hereFor.length && 1, !goals.length && 2, !growing.length && 3, !helpWays.length && 4, optIn === null && 6,
      ].filter(Boolean);
      if (missing.length) { toast.error(`Please answer question ${missing.join(', ')} to continue.`); return; }
    }
    if (optIn === null) { toast.error('Please answer the last question: may we suggest you to fellow members?'); return; }
    setSaving(true);
    const { error } = await supabase.from('profiles').update({
      here_for: hereFor, goals, growing_skills: growing, help_ways: helpWays, seeking, offers,
      matching_opt_in: optIn, welcome_answered_at: new Date().toISOString(),
    }).eq('user_id', user.id);
    setSaving(false);
    if (error) { toast.error('Could not save your answers. Please try again.'); return; }
    await refreshProfile();
    toast.success(firstTime ? 'Thank you! Welcome to Pathways.' : 'Saved');
    navigate(firstTime ? (optIn ? '/people' : '/hub') : '/hub');
  };

  if (loading || !profile) return <div className="min-h-screen bg-background" />;

  return (
    <div className="min-h-screen bg-background px-4 py-10 md:py-14">
      <div className="mx-auto w-full max-w-2xl space-y-5">
        <div className="text-center">
          <Link to="/" className="inline-block"><img src="/logo.png" alt="Educatefor.Life" className="mx-auto h-14 w-14" /></Link>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-primary">
            <Sprout className="h-4 w-4" /> Pathways
          </p>
          <h1 className="mt-1 font-display text-2xl md:text-3xl font-bold">
            {fromLegacy ? 'Welcome back! A few quick questions' : firstTime ? 'Welcome! A few quick questions' : 'What you share for matching'}
          </h1>
          {required && (
            <p className="mx-auto mt-3 max-w-lg rounded-lg bg-primary/10 px-4 py-3 text-sm">
              {isLegacy
                ? 'As a Legacy member, please answer these questions to continue. Your profile is several years old, and this is how fellow members learn what you are working on now.'
                : 'Please answer these questions to continue. Every member answers them once, so fellow members know how to help each other.'}{' '}
              Question 5 is optional.
            </p>
          )}
          <p className="mx-auto mt-2 max-w-lg text-muted-foreground">
            Your answers help fellow members see how they can help you, and help us suggest the right people,
            work groups and sessions. It takes about two minutes. You can change your answers any time.
          </p>
        </div>

        <Question n={1} title="What brings you to Educatefor.Life?" hint="Pick all that fit.">
          <div className="flex flex-wrap gap-2">
            {HERE_FOR.map((h) => <Chip key={h.value} on={hereFor.includes(h.value)} onClick={() => toggle(hereFor, setHereFor, h.value)}>{h.label}</Chip>)}
          </div>
        </Question>

        <Question n={2} title="What are you working to achieve?" hint="One to three goals for the next year or so, in your own words.">
          <TagField id="w-goals" label="My goals" max={6} maxChars={120} showCount value={goals} onChange={setGoals}
            placeholder="e.g. Become a confident facilitator who runs learning circles for young people" />
        </Question>

        <Question n={3} title={`Which skills do you want to grow? (up to ${MAX_GROW})`} hint="From the Pathways skills. Members who know them can offer help, and others growing the same skill can learn with you.">
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills" className="pl-9" aria-label="Search skills" />
          </div>
          {growing.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {growing.map((g) => <Chip key={g} on onClick={() => toggle(growing, setGrowing, g)}>{g}</Chip>)}
            </div>
          )}
          <div className="max-h-72 space-y-3 overflow-y-auto rounded-xl border border-border/60 p-3">
            {shown.map((g) => (
              <div key={g.category}>
                <p className="mb-1.5 text-xs uppercase tracking-wider text-muted-foreground">{g.category}</p>
                <div className="flex flex-wrap gap-1.5">
                  {g.list.map((s) => (
                    <Chip key={s.slug} on={growing.includes(s.name)} onClick={() => toggle(growing, setGrowing, s.name, MAX_GROW)}>{s.name}</Chip>
                  ))}
                </div>
              </div>
            ))}
            {!shown.length && <p className="text-sm text-muted-foreground">No skill matches that search.</p>}
          </div>
          <p className="mt-1.5 text-right text-[11px] text-muted-foreground">{growing.length} / {MAX_GROW}</p>
        </Question>

        <Question n={4} title="How can fellow members best help you?" hint="Pick the kinds of help you would welcome, and add anything specific.">
          <div className="flex flex-wrap gap-2">
            {HELP_WAYS.map((h) => <Chip key={h.value} on={helpWays.includes(h.value)} onClick={() => toggle(helpWays, setHelpWays, h.value)}>{h.label}</Chip>)}
          </div>
          <div className="mt-4">
            <TagField id="w-seeking" label="Something specific you are looking for (optional)" max={8} value={seeking} onChange={setSeeking}
              placeholder="e.g. Feedback on my podcast idea" suggestions={['A mentor', 'Collaborators', 'Feedback', 'Learning partners', 'A co-founder']} />
          </div>
        </Question>

        <Question n={5} title="What could you offer others?" hint="Help, experience or time you would be glad to give. Optional.">
          <TagField id="w-offers" label="I can offer" max={8} value={offers} onChange={setOffers}
            placeholder="e.g. Feedback on pitches" suggestions={['Mentoring', 'Feedback', 'Introductions', 'Facilitation', 'Workshops', 'Coaching']} />
        </Question>

        <Question n={6} title="May we suggest you to fellow members?"
          hint="If yes, members whose goals and skills fit yours may see you as a suggestion, always with the reasons why (for example “Can help you grow Storytelling”). Fellow members only ever see your first name and the first letter of your last name (for example “Anna K.”), in suggestions, chat and the member directory. We only use what you share on your profile, never your messages. You can change this in the Hub at any time.">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Chip on={optIn === true} onClick={() => setOptIn(true)}>Yes, match me with fellow members</Chip>
            <Chip on={optIn === false} onClick={() => setOptIn(false)}>Not now</Chip>
          </div>
        </Question>

        <div className="flex flex-col-reverse items-center gap-3 pt-2 sm:flex-row sm:justify-between">
          {required ? <span /> : (
            <Link to="/hub" className="text-sm text-muted-foreground hover:text-foreground">{firstTime ? 'Skip for now' : 'Cancel'}</Link>
          )}
          <Button variant="hero" size="lg" onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {firstTime ? 'Save and continue' : 'Save'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Welcome;
