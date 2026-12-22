import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Handshake, Users } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import ReasonChips from './ReasonChips';

export type Invite = {
  id: string;
  kind: string;
  from_user: string;
  to_user: string;
  team_id: string | null;
  reasons: string[];
  note: string | null;
  status: string;
  community_teams?: { name: string } | null;
};

/**
 * A double opt-in invitation, shown as a card in the one-to-one chat. The receiver
 * accepts or says "Not this time" (the sender is not notified of a no).
 */
const InviteCard = ({ invite, userId, fromName, toName, onChanged }: {
  invite: Invite; userId: string; fromName: string; toName: string; onChanged: (status: string) => void;
}) => {
  const [busy, setBusy] = useState(false);
  const mineToAnswer = invite.to_user === userId && invite.status === 'pending';
  const iSent = invite.from_user === userId;
  const group = invite.kind === 'group';
  const groupName = invite.community_teams?.name ?? 'a work group';

  const answer = async (accept: boolean) => {
    setBusy(true);
    const { error } = await supabase.rpc('respond_chat_invite', { _invite_id: invite.id, _accept: accept });
    setBusy(false);
    if (error) return toast.error(error.message.includes('closed') ? 'This work group has closed.' : 'That did not work. Please try again.');
    onChanged(accept ? 'accepted' : 'declined');
    if (accept) toast.success(group ? `Welcome to ${groupName}` : `You and ${fromName} are now connected`);
  };

  const withdraw = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('withdraw_chat_invite', { _invite_id: invite.id });
    setBusy(false);
    if (error) return toast.error('Could not withdraw it.');
    onChanged('withdrawn');
  };

  const Icon = group ? Users : Handshake;
  return (
    <div className="mt-1.5 max-w-md rounded-xl border border-primary/40 bg-primary/5 p-3.5">
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">
            {group ? <>Invitation to join <span className="text-primary">{groupName}</span></> : 'Invitation to connect'}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {iSent ? `You invited ${toName}` : `${fromName} invited you`}
            {invite.reasons.length > 0 && ' because:'}
          </p>
          {invite.reasons.length > 0 && <div className="mt-1.5"><ReasonChips reasons={invite.reasons} max={4} /></div>}
          {invite.note && <p className="mt-2 text-sm italic text-foreground/90">"{invite.note}"</p>}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {mineToAnswer && (
              <>
                <Button size="sm" disabled={busy} onClick={() => answer(true)}>
                  <Check className="mr-1.5 h-4 w-4" /> {group ? 'Join the group' : 'Accept'}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => answer(false)}>Not this time</Button>
                {!group && <Link to={`/members/${invite.from_user}`} className="text-xs text-primary hover:underline">View profile</Link>}
              </>
            )}
            {iSent && invite.status === 'pending' && (
              <>
                <span className="text-xs text-muted-foreground">Waiting for {toName} to answer</span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={withdraw}>Withdraw</Button>
              </>
            )}
            {invite.status === 'accepted' && (
              <span className="inline-flex items-center gap-1 text-sm text-primary">
                <Check className="h-4 w-4" /> Accepted
                {group && invite.team_id && <Link to={`/groups/${invite.team_id}`} className="ml-2 underline">Open the group</Link>}
              </span>
            )}
            {invite.status === 'declined' && <span className="text-sm text-muted-foreground">Not this time</span>}
            {invite.status === 'withdrawn' && <span className="text-sm text-muted-foreground">Withdrawn</span>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default InviteCard;
