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
 * Seeds above a live video call. In a scheduled event the organiser chose beforehand: the
 * question comes by itself just before the end, or never. In an unplanned call the facilitator
 * asks, and only the request's id travels between browsers. What is shown and who may confirm
 * always comes from the database. Legacy members confirm others but don't ask for Seeds themselves.
 */
const SessionSeeds = ({ teamId, userId, legacy }: { teamId: string | null; userId: string; legacy: boolean }) => {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<{ id: string; claim: SeedClaimToConfirm } | null>(null);
  const [busy, setBusy] = useState(false);
  const channel = useRef<RealtimeChannel | null>(null);
  // undefined = checking, null = no scheduled event in this room now
  const [eventId, setEventId] = useState<string | null | undefined>(undefined);
  const closed = useRef(new Set<string>());

  const show = useCallback(async (id: string) => {
    if (closed.current.has(id)) return;
    const { data } = await seedRpc('seed_claim_to_confirm', { _claim_id: id });
    const claim = (data as SeedClaimToConfirm[] | null)?.[0];
    if (claim && claim.confirm_by === 'audience' && !claim.is_mine && !claim.confirmed && claim.status === 'pending') setAsked({ id, claim });
  }, []);

  // Which event is this? Checked again every minute: one can start while the member is already here.
  useEffect(() => {
    let here = true;
    const check = async () => {
      const { data: event, error } = await seedRpc('join_event_call', { _team_id: teamId });
      if (!here) return;
      if (!error) setEventId((event as string | null) ?? null);
      if (!event) return;
      const { data: question } = await seedRpc('event_seed_question', { _event_id: event });
      if (here && question) show(question as string);
    };
    check();
    const timer = window.setInterval(check, 60_000);
    return () => { here = false; window.clearInterval(timer); };
  }, [teamId, show]);

  useEffect(() => {
    const ch = supabase.channel(`session-seeds:${teamId ?? 'townhall'}`)
      .on('broadcast', { event: 'ask' }, ({ payload }) => {
        const id = payload?.claimId;
        if (typeof id === 'string' && UUID.test(id)) show(id);
      })
      .subscribe();
    channel.current = ch;
    return () => { channel.current = null; supabase.removeChannel(ch); };
  }, [teamId, show]);

  const ask = useCallback((claimId: string) => {
    channel.current?.send({ type: 'broadcast', event: 'ask', payload: { claimId } });
  }, []);

  const close = () => {
    if (asked) closed.current.add(asked.id);
    setAsked(null);
  };

  const confirm = async () => {
    if (!asked) return;
    setBusy(true);
    const { error } = await seedRpc('answer_seed_claim', { _claim_id: asked.id, _confirm: true });
    setBusy(false);
    if (error && !error.message.includes('not_open')) return toast.error('Could not save your answer. Please try again.');
    toast.success('Thank you. You confirmed this session.');
    close();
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
          <Button size="icon" variant="ghost" aria-label="Close" onClick={close}><X className="h-4 w-4" /></Button>
        </div>
      )}
      {eventId === null && !legacy && (
        <Button variant="outline" size="sm" className="gap-2" onClick={() => setOpen(true)}>
          <SeedsIcon className="h-4 w-4" /> I led this session
        </Button>
      )}
      {open && <SeedsDialog userId={userId} audienceOnly onAudienceClaim={ask} onClose={() => setOpen(false)} />}
    </>
  );
};

export default SessionSeeds;
