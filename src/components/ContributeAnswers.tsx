import { Link } from 'react-router-dom';
import { Pencil } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useContributeActivities } from '@/hooks/useContributeActivities';
import { CONTRIBUTE_QUESTION } from '@/lib/welcome';
import type { Tables } from '@/integrations/supabase/types';

/** How a member wants to contribute (last step of profile setup): shown to the member and to admins. */
const ContributeAnswers = ({ answers: a, own, isAdmin, editTo, className = '' }: {
  answers: Pick<Tables<'profiles'>, 'contribute_activities' | 'contribute_note'>;
  own: boolean; isAdmin: boolean; editTo: string; className?: string;
}) => {
  const { activities, failed } = useContributeActivities(isAdmin);
  const ids = a.contribute_activities ?? [];
  const chosen = (activities ?? []).filter((x) => ids.includes(x.id));
  const note = a.contribute_note?.trim();
  return (
    <section aria-labelledby="contribute-title" className={`rounded-xl border border-border bg-card p-6 ${className}`}>
      <div className="mb-4 flex flex-col items-start gap-3 sm:flex-row sm:justify-between sm:gap-4">
        <div>
          <h2 id="contribute-title" className="font-display text-lg font-semibold">{own ? CONTRIBUTE_QUESTION : 'How they would like to contribute'}</h2>
          <p className="mt-1 text-xs text-muted-foreground">Only {own ? 'you' : 'the member'} and admins see this.</p>
        </div>
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <Link to={editTo}><Pencil className="mr-1.5 h-3.5 w-3.5" /> {own ? 'Change' : 'Edit'}</Link>
        </Button>
      </div>
      {note && <p className="mb-3 whitespace-pre-line break-words text-foreground/80">{note}</p>}
      {chosen.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chosen.map((x) => <Badge key={x.id} variant="secondary" className="whitespace-normal text-xs">{x.title}</Badge>)}
        </div>
      )}
      {failed && ids.length > 0 && <p className="text-sm text-muted-foreground">The chosen activities could not be loaded.</p>}
      {!note && !ids.length && <p className="text-sm italic text-muted-foreground">Not answered</p>}
    </section>
  );
};

export default ContributeAnswers;
