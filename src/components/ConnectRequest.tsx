import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Handshake, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import ReasonChips from '@/components/chat/ReasonChips';

type Request = { id: string; status: string; note: string | null; reasons: string[]; chat_rooms: { slug: string } | null };

/**
 * On a member's profile: their open invitation to connect, with Accept and Decline.
 * The invitation email links here with ?invite=1, which also explains an invitation
 * that has been answered or withdrawn since. Declining does not notify the sender.
 */
const ConnectRequest = ({ fromUserId, userId, name }: { fromUserId: string; userId: string; name: string }) => {
  const [params] = useSearchParams();
  const fromEmail = params.has('invite');
  const [request, setRequest] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const first = name.split(' ')[0];

  useEffect(() => {
    let current = true;
    setRequest(null);
    supabase.from('chat_invites').select('id, status, note, reasons, chat_rooms(slug)')
      .eq('kind', 'connect').eq('from_user', fromUserId).eq('to_user', userId)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => { if (current) setRequest(data as unknown as Request | null); });
    return () => { current = false; };
  }, [fromUserId, userId]);

  const answer = async (accept: boolean) => {
    if (!request) return;
    setBusy(true);
    const { error } = await supabase.rpc('respond_chat_invite', { _invite_id: request.id, _accept: accept });
    setBusy(false);
    if (error) {
      toast.error(/already answered/.test(error.message) ? 'This invitation was already answered or withdrawn.' : 'That did not work. Please try again.');
      return;
    }
    setRequest({ ...request, status: accept ? 'accepted' : 'declined' });
    toast.success(accept ? `You and ${first} are now connected` : 'Invitation declined');
  };

  if (!request || (request.status !== 'pending' && !fromEmail)) return null;

  const pending = request.status === 'pending';
  return (
    <section aria-label="Invitation to connect" className="mb-6 rounded-xl border border-primary/40 bg-primary/5 p-5">
      <div className="flex items-start gap-3">
        <Handshake className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-semibold leading-snug">
            {pending ? `${name} would like to connect with you`
              : request.status === 'accepted' ? `You and ${first} are connected`
              : request.status === 'declined' ? 'You declined this invitation'
              : `${first} withdrew this invitation`}
          </h2>
          {pending && (
            <>
              {request.note && <p className="mt-2 text-sm italic text-foreground/90">"{request.note}"</p>}
              {request.reasons.length > 0 && <div className="mt-2"><ReasonChips reasons={request.reasons} max={4} /></div>}
              <p className="mt-2 text-sm text-muted-foreground">Have a look at their profile below, then decide. If you decline, {first} is not notified.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button onClick={() => answer(true)} disabled={busy}><Check className="mr-1.5 h-4 w-4" /> Accept</Button>
                <Button variant="outline" onClick={() => answer(false)} disabled={busy}>Decline</Button>
              </div>
            </>
          )}
          {request.status === 'accepted' && request.chat_rooms && (
            <Button size="sm" className="mt-3" asChild>
              <Link to={`/chat/${request.chat_rooms.slug}`}><MessageCircle className="mr-1.5 h-4 w-4" /> Write to {first}</Link>
            </Button>
          )}
        </div>
      </div>
    </section>
  );
};

export default ConnectRequest;
