import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import SeedsIcon from '@/components/SeedsIcon';
import SeedsDialog from '@/components/hub/SeedsDialog';
import { Button } from '@/components/ui/button';
import { formatSeeds, seedRpc, type SeedClaimToConfirm } from '@/lib/seeds';

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * Seeds above a live video call. The facilitator asks, and everyone in the same call sees
 * the question right here. Only the request's id travels between browsers; what is shown
 * and who may confirm comes from the database.
 */
const SessionSeeds = ({ roomKey, userId }: { roomKey: string; userId: string }) => {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<{ id: string; claim: SeedClaimToConfirm } | null>(null);
  const [busy, setBusy] = useState(false);
  const channel = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    const ch = supabase.channel(`session-seeds:${roomKey}`)
      .on('broadcast', { event: 'ask' }, async ({ payload }) => {
        const id = payload?.claimId;
        if (typeof id !== 'string' || !UUID.test(id)) return;
        const { data } = await seedRpc('seed_claim_to_confirm', { _claim_id: id });
        const claim = (data as SeedClaimToConfirm[] | null)?.[0];
        if (claim && claim.confirm_by === 'audience' && !claim.is_mine && !claim.confirmed && claim.status === 'pending') setAsked({ id, claim });
      })
      .subscribe();
    channel.current = ch;
    return () => { channel.current = null; supabase.removeChannel(ch); };
  }, [roomKey]);

  const ask = useCallback((claimId: string) => {
    channel.current?.send({ type: 'broadcast', event: 'ask', payload: { claimId } });
  }, []);

  const confirm = async () => {
    if (!asked) return;
    setBusy(true);
    const { error } = await seedRpc('answer_seed_claim', { _claim_id: asked.id, _confirm: true });
    setBusy(false);
    if (error && !error.message.includes('not_open')) return toast.error('Could not save your answer. Please try again.');
    toast.success('Thank you. You confirmed this session.');
    setAsked(null);
  };

  return (
    <>
      {asked && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-warm/40 bg-warm/10 p-4">
          <SeedsIcon className="h-8 w-8 shrink-0" />
          <p className="min-w-0 flex-1 basis-60">
            <span className="block font-semibold">Was this session valuable to you?</span>
            <span className="block text-sm text-muted-foreground">
              {asked.claim.claimant_name} asks for {formatSeeds(asked.claim.seeds)} Seeds: {asked.claim.activity_title}
            </span>
          </p>
          <Button size="sm" disabled={busy} onClick={confirm}>Yes, it was valuable</Button>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setAsked(null)}><X className="h-4 w-4" /></Button>
        </div>
      )}
      <Button variant="outline" size="sm" className="gap-2" onClick={() => setOpen(true)}>
        <SeedsIcon className="h-4 w-4" /> I led this session
      </Button>
      {open && <SeedsDialog userId={userId} audienceOnly onAudienceClaim={ask} onClose={() => setOpen(false)} />}
    </>
  );
};

export default SessionSeeds;
