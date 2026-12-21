import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Send, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { initialsOf } from '@/lib/hub';
import type { Match } from '@/lib/chat';
import ReasonChips from './ReasonChips';

/**
 * Members who fit a work group, each with the reasons why. Inviting sends a chat
 * message with a card; the person accepts or says "Not this time" (double opt-in).
 */
const SuggestedPeople = ({ teamId, groupName, limit = 6 }: { teamId: string; groupName: string; limit?: number }) => {
  const [people, setPeople] = useState<Match[] | null>(null);
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('match_members', { _purpose: 'group', _team_id: teamId, _limit: limit });
    setPeople((data ?? []) as Match[]);
  }, [teamId, limit]);
  useEffect(() => { load(); }, [load]);

  const invite = async (p: Match) => {
    setBusy(p.user_id);
    const { error } = await supabase.rpc('send_chat_invite', {
      _kind: 'group', _to: p.user_id, _team_id: teamId, _reasons: p.reasons.filter((r) => !r.startsWith('Active')).slice(0, 3),
      _note: note.trim() || null,
    });
    setBusy(null);
    if (error) {
      const m = error.message;
      return toast.error(/25 invitations/.test(m) ? 'You can send at most 25 invitations a day.'
        : /only the lead/.test(m) ? 'Only the group lead can invite to this group.'
        : /already/.test(m) ? 'They are already invited or in the group.' : 'Could not send the invitation.');
    }
    setSent((s) => ({ ...s, [p.user_id]: true }));
    toast.success(`Invitation sent to ${p.name}. They decide whether to join.`);
  };

  if (people === null) return <p className="text-sm text-muted-foreground">Looking for good matches…</p>;

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
        Suggested from what members share in their profiles (skills, offers, goals, interests). Members can turn this off.
      </p>
      {!people.length ? (
        <p className="text-sm text-muted-foreground">
          No clear matches yet. Add skills to the group, or <Link to="/people" className="text-primary hover:underline">browse people</Link>.
        </p>
      ) : (
        <>
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300}
            placeholder={`A short note for your invitations to ${groupName} (optional)`} />
          <ul className="space-y-2">
            {people.map((p) => (
              <li key={p.user_id} className="flex items-start gap-3 rounded-xl bg-secondary/50 p-3">
                <Link to={`/members/${p.user_id}`}>
                  <Avatar className="h-10 w-10 border border-primary/25">
                    <AvatarImage src={p.avatar_url || undefined} alt="" />
                    <AvatarFallback className="text-xs bg-primary/20 text-primary">{initialsOf(p.name)}</AvatarFallback>
                  </Avatar>
                </Link>
                <div className="min-w-0 flex-1">
                  <Link to={`/members/${p.user_id}`} className="font-medium hover:underline">{p.name}</Link>
                  {p.headline && <p className="truncate text-xs text-muted-foreground">{p.headline}</p>}
                  <div className="mt-1"><ReasonChips reasons={p.reasons} /></div>
                </div>
                {sent[p.user_id] ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-sm text-primary"><Check className="h-4 w-4" /> Invited</span>
                ) : (
                  <Button size="sm" className="shrink-0" disabled={busy === p.user_id} onClick={() => invite(p)}>
                    <Send className="mr-1.5 h-3.5 w-3.5" /> Invite
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};

export default SuggestedPeople;
