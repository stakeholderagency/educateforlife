import { Loader2 } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useContributeActivities } from '@/hooks/useContributeActivities';
import { CONTRIBUTE_NOTE_MAX, CONTRIBUTE_QUESTION } from '@/lib/welcome';
import { formatSeeds } from '@/lib/seeds';

/** Last step of profile setup: how a member would like to contribute, in words and as ticked Seeds activities. */
const ContributeFields = ({ note, onNote, chosen, onChosen, legacy = false }: {
  note: string; onNote: (v: string) => void; chosen: string[]; onChosen: (v: string[]) => void;
  /** Legacy members can offer the same things, but don't earn Seeds. */
  legacy?: boolean;
}) => {
  const { activities, failed, reload } = useContributeActivities();
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="contribute-note" className="font-display text-lg font-semibold">{CONTRIBUTE_QUESTION}</Label>
        <p className="text-sm text-muted-foreground">
          Every member has something to give. Tell us in your own words, tick any of the ideas below, or both.
        </p>
        <Textarea id="contribute-note" rows={3} maxLength={CONTRIBUTE_NOTE_MAX} value={note} onChange={(e) => onNote(e.target.value)}
          placeholder="e.g. I would love to host a conversation about learning outdoors" />
      </div>

      {failed ? (
        <p className="text-sm text-muted-foreground">
          The ideas could not be loaded.{' '}
          <button type="button" onClick={reload} className="text-primary hover:underline">Try again</button>
        </p>
      ) : activities === null ? (
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : activities.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">{legacy ? 'Ways to help' : 'Ways to help, and earn Seeds'}</legend>
          <p className="pb-1 text-[13px] text-muted-foreground">
            Tick as many as you like. This is not a commitment: it tells us who to ask.{!legacy && ' You earn the Seeds once you have done it.'}
          </p>
          {activities.map((a) => {
            const on = chosen.includes(a.id);
            return (
              <label key={a.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${on ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'}`}>
                <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]" checked={on}
                  onChange={() => onChosen(on ? chosen.filter((x) => x !== a.id) : [...chosen, a.id])} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{a.title}</span>
                  {a.description && <span className="block text-[13px] text-muted-foreground">{a.description}</span>}
                </span>
                {!legacy && a.seeds !== null && <span className="shrink-0 font-bold text-warm">+{formatSeeds(a.seeds)}</span>}
              </label>
            );
          })}
        </fieldset>
      )}
      <p className="text-xs text-muted-foreground">Only you and the admins see these answers. You can change them any time.</p>
    </div>
  );
};

export default ContributeFields;
