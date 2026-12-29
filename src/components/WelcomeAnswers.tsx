import { Link } from 'react-router-dom';
import { Pencil } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { helpWayLabel, hereForLabel } from '@/lib/chat';
import { WELCOME_QUESTIONS as Q } from '@/lib/welcome';
import type { Tables } from '@/integrations/supabase/types';

type Answers = Pick<Tables<'profiles'>, 'here_for' | 'goals' | 'growing_skills' | 'help_ways' | 'seeking' | 'offers'
  | 'matching_opt_in' | 'welcome_answered_at'>;

const Answer = ({ n, question, items }: { n: number; question: string; items: string[] }) => (
  <div className="border-t border-border/60 pt-4">
    <dt className="text-sm text-muted-foreground"><span className="font-semibold text-primary">{n}.</span> {question}</dt>
    <dd className="mt-2 flex flex-wrap gap-1.5">
      {items.length
        ? items.map((x) => <Badge key={x} variant="secondary" className="whitespace-normal text-xs">{x}</Badge>)
        : <span className="text-sm italic text-muted-foreground">Not answered</span>}
    </dd>
  </div>
);

/** The onboarding (welcome) questions with a member's answers: shown to the member and to admins. */
const WelcomeAnswers = ({ answers: a, own, editTo, className = '' }: {
  answers: Answers; own: boolean; editTo: string; className?: string;
}) => (
  <section aria-labelledby="answers-title" className={`rounded-xl border border-border bg-card p-6 ${className}`}>
    <div className="mb-4 flex flex-col items-start gap-3 sm:flex-row sm:justify-between sm:gap-4">
      <div>
        <h2 id="answers-title" className="font-display text-lg font-semibold">{own ? 'Your onboarding answers' : 'Onboarding answers'}</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {a.welcome_answered_at
            ? `Last answered ${new Date(a.welcome_answered_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.`
            : own ? 'You have not answered the questions yet.' : 'This member has not answered the questions yet.'}{' '}
          {own
            ? 'Only you and admins see this overview. Fellow members see parts of it on your profile, such as your goals and what you offer.'
            : 'Only the member and admins see this overview.'}
        </p>
      </div>
      <Button asChild variant="outline" size="sm" className="shrink-0">
        <Link to={editTo}><Pencil className="mr-1.5 h-3.5 w-3.5" /> {own ? 'Change answers' : 'Edit'}</Link>
      </Button>
    </div>
    <dl className="space-y-4">
      <Answer n={1} question={Q.hereFor} items={(a.here_for ?? []).map(hereForLabel)} />
      <Answer n={2} question={Q.goals} items={a.goals ?? []} />
      <Answer n={3} question={Q.growing} items={a.growing_skills ?? []} />
      <Answer n={4} question={Q.help} items={[...(a.help_ways ?? []).map(helpWayLabel), ...(a.seeking ?? [])]} />
      <Answer n={5} question={Q.offers} items={a.offers ?? []} />
      <Answer n={6} question={Q.matching} items={a.matching_opt_in ? ['Yes'] : a.welcome_answered_at ? ['Not now'] : []} />
    </dl>
  </section>
);

export default WelcomeAnswers;
