import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Sparkles, Sprout, Users } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { helpWayLabel } from '@/lib/chat';

/**
 * The member's own matching choice: opt in or out of being suggested to fellow members,
 * and a short summary of what matching uses (goals, skills to grow, how others can help).
 * Shown on the Dashboard and on your own profile.
 */
const MatchingCard = ({ className = '' }: { className?: string }) => {
  const { user, profile, refreshProfile } = useAuth();
  const [saving, setSaving] = useState(false);
  if (!user || !profile) return null;

  const on = !!profile.matching_opt_in;
  const answered = !!profile.welcome_answered_at;
  const goals = profile.goals ?? [];
  const growing = profile.growing_skills ?? [];
  const help = profile.help_ways ?? [];

  const setChoice = async (next: boolean) => {
    setSaving(true);
    const { error } = await supabase.from('profiles').update({ matching_opt_in: next }).eq('user_id', user.id);
    if (!error) await refreshProfile();
    setSaving(false);
    if (error) toast.error('Could not save your choice. Please try again.');
    else toast.success(next ? 'You can now be suggested to fellow members.' : 'You will no longer be suggested to other members.');
  };

  const Line = ({ label, items }: { label: string; items: string[] }) => (
    <p className="text-sm"><span className="text-muted-foreground">{label}: </span>
      {items.length ? <span className="text-foreground">{items.join(', ')}</span> : <span className="italic text-muted-foreground">not shared yet</span>}
    </p>
  );

  return (
    <section className={`rounded-xl border bg-card p-6 ${on ? 'border-primary/40' : 'border-border'} ${className}`} aria-labelledby="matching-title">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h2 id="matching-title" className="flex items-center gap-2 font-display text-lg font-semibold">
            <Sparkles className="h-5 w-5 text-primary" /> Matching with fellow members
          </h2>
          <p className="mt-1 text-sm text-muted-foreground max-w-xl">
            {on
              ? 'You are matched with members whose goals and skills fit yours. They see why you were suggested, and we only use what you share on your profile.'
              : 'Turn this on to be suggested to members who can help you, or whom you can help, based on what you share on your profile. Every suggestion shows why.'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className={`text-sm font-semibold ${on ? 'text-primary' : 'text-muted-foreground'}`}>{on ? 'On' : 'Off'}</span>
          <button type="button" role="switch" aria-checked={on} aria-label="Match me with fellow members" disabled={saving}
            onClick={() => setChoice(!on)}
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors disabled:opacity-60 ${on ? 'bg-primary' : 'bg-muted'}`}>
            <span className={`inline-block h-5 w-5 rounded-full bg-background shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
          {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
      </div>

      {answered ? (
        <div className="mt-4 space-y-1 border-t border-border pt-4">
          <Line label="Working to achieve" items={goals} />
          <Line label="Skills I want to grow" items={growing} />
          <Line label="Fellow members can help me with" items={help.map(helpWayLabel)} />
        </div>
      ) : (
        <div className="mt-4 flex items-start gap-3 rounded-lg bg-primary/10 p-4 text-sm">
          <Sprout className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <p>Answer a few quick Pathways questions (about two minutes) so fellow members know what you are working on and how they can best help you.</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Link to="/welcome"><Button size="sm" variant={answered ? 'outline' : 'hero'}>{answered ? 'Edit my answers' : 'Answer the questions'}</Button></Link>
        {on && <Link to="/people"><Button size="sm" variant="ghost"><Users className="mr-1 h-4 w-4" /> See who fits you</Button></Link>}
      </div>
    </section>
  );
};

export default MatchingCard;
