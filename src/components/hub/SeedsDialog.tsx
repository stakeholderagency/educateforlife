import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import MemberPicker, { type PickedMember } from '@/components/hub/MemberPicker';
import SeedsShare from '@/components/hub/SeedsShare';
import { useMemberNames } from '@/hooks/useMemberNames';
import { claimErrorMessage, formatSeeds, seedDate, seedRpc, seedTable, type SeedActivity, type SeedClaim, type SeedEntry, type SeedSettings } from '@/lib/seeds';

const localToday = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** Ways to earn Seeds, telling us about one, and the member's own history. */
const SeedsDialog = ({ userId, onClose, onChanged, audienceOnly = false, onAudienceClaim }: {
  userId: string;
  onClose: () => void;
  onChanged?: () => void;
  /** In a video call: only activities that the people in the call confirm. */
  audienceOnly?: boolean;
  onAudienceClaim?: (claimId: string) => void;
}) => {
  const [activities, setActivities] = useState<SeedActivity[] | null>(null);
  const [claims, setClaims] = useState<SeedClaim[]>([]);
  const [entries, setEntries] = useState<SeedEntry[]>([]);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [date, setDate] = useState(localToday);
  const [details, setDetails] = useState('');
  const [helped, setHelped] = useState<PickedMember | null>(null);
  const [participants, setParticipants] = useState('');
  const [settings, setSettings] = useState<SeedSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const { names, need } = useMemberNames();

  const load = useCallback(async () => {
    // Admins can read everyone's rows, so always ask for this member's own.
    const [a, c, e, s] = await Promise.all([
      seedTable('seed_activities').select('*').eq('active', true).not('seeds', 'is', null).order('sort').order('title'),
      seedTable('seed_claims').select('*').eq('user_id', userId).in('status', ['pending', 'declined']).order('created_at', { ascending: false }).limit(20),
      seedTable('seed_entries').select('id, amount, description, created_at').eq('user_id', userId).order('id', { ascending: false }).limit(30),
      seedTable('seed_settings').select('audience_confirmations, admin_after_days').maybeSingle(),
    ]);
    if (a.error || c.error || e.error || s.error) return setFailed(true);
    setFailed(false);
    setActivities((a.data ?? []).filter((x: SeedActivity) => !audienceOnly || x.confirm_by === 'audience'));
    setClaims(c.data ?? []);
    setEntries(e.data ?? []);
    setSettings(s.data);
    need((c.data ?? []).map((x: SeedClaim) => x.beneficiary_id));
  }, [userId, need, audienceOnly]);
  useEffect(() => { load(); }, [load]);

  const by = activities?.find((a) => a.id === chosen)?.confirm_by;
  const days = settings?.admin_after_days ?? 7;
  const ready = !!by && !!date && details.trim().length >= 10 &&
    (by !== 'member' || !!helped) && (by !== 'audience' || (/^\d+$/.test(participants.trim()) && +participants >= 1 && +participants <= 10000));

  const send = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!ready) return;
    setBusy(true);
    const { data, error } = await seedRpc('claim_seeds', { _activity_id: chosen, _happened_on: date, _details: details,
      _beneficiary_id: by === 'member' ? helped?.user_id : null, _participants: by === 'audience' ? +participants : null });
    setBusy(false);
    if (error) return toast.error(claimErrorMessage(error.message));
    if (by === 'audience') onAudienceClaim?.(data as string);
    toast.success(by === 'audience' && onAudienceClaim ? 'Everyone in this call can now confirm it above the video.' : by === 'audience' ? 'Now share the link with the people who took part.' : by === 'member' ? `Sent to ${helped?.name}.` : 'Sent to the admins.');
    setChosen(null);
    setDetails('');
    setHelped(null);
    setParticipants('');
    load();
    onChanged?.();
  };

  const withdraw = async (c: SeedClaim) => {
    const { error } = await seedRpc('withdraw_seed_claim', { _claim_id: c.id });
    if (error) toast.error('Could not withdraw this. It may already be reviewed.');
    load();
    onChanged?.();
  };

  const waitingFor = (c: SeedClaim) => {
    if (new Date(c.admin_due_at) <= new Date()) return 'Waiting for an admin';
    if (c.confirm_by === 'audience') return `${c.confirmations} of ${c.confirmations_needed} confirmations`;
    return `Waiting for ${(c.beneficiary_id && names[c.beneficiary_id]?.name) || 'the member'}`;
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Earn Seeds</DialogTitle>
          <DialogDescription>Tell us what you did for others. When the people who benefited confirm it, the Seeds are added to your balance.</DialogDescription>
        </DialogHeader>

        {failed ? (
          <div>
            <p className="mb-3">Seeds could not be loaded.</p>
            <Button variant="outline" onClick={load}>Try again</Button>
          </div>
        ) : activities === null ? (
          <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-muted-foreground" />
        ) : (
          <div className="space-y-7">
            {activities.length === 0 ? (
              <p className="text-muted-foreground">The ways to earn Seeds are being decided. Please come back soon.</p>
            ) : (
              <form onSubmit={send} className="space-y-5">
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-sm font-medium">What did you do?</legend>
                  {activities.map((a) => (
                    <label key={a.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${chosen === a.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'}`}>
                      <input type="radio" name="seed-activity" className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]" checked={chosen === a.id} onChange={() => setChosen(a.id)} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{a.title}</span>
                        {a.description && <span className="block text-[13px] text-muted-foreground">{a.description}</span>}
                      </span>
                      <span className="shrink-0 font-bold text-warm">+{formatSeeds(a.seeds ?? 0)}</span>
                    </label>
                  ))}
                </fieldset>
                {chosen && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="seed-date">When</Label>
                      <Input id="seed-date" type="date" className="w-44" max={localToday()} value={date} onChange={(e) => setDate(e.target.value)} />
                    </div>
                    {by === 'member' && <MemberPicker label="Who did you help?" value={helped} onChange={setHelped} />}
                    {by === 'audience' && (
                      <div className="space-y-1.5">
                        <Label htmlFor="seed-participants">How many people took part, besides you?</Label>
                        <Input id="seed-participants" inputMode="numeric" className="w-28" value={participants} onChange={(e) => setParticipants(e.target.value)} />
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="seed-details">Describe it briefly</Label>
                      <Textarea id="seed-details" rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
                      <p className="text-[13px] text-muted-foreground">At least 10 characters. The people who confirm it and the admins can read this.</p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {by === 'member' && `${helped?.name ?? 'The member you helped'} gets a notification and confirms. Without an answer in ${days} days, an admin decides.`}
                      {by === 'audience' && `${onAudienceClaim ? 'Everyone in this call is asked above the video, and you get a link for those who left.' : 'You get a link and a QR code to share with the people who took part.'} Once enough of them confirm, you get your Seeds. After ${days} days, an admin decides.`}
                      {by === 'admin' && 'An admin confirms this one.'}
                    </p>
                    <Button type="submit" disabled={!ready || busy}>
                      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {by === 'audience' ? (onAudienceClaim ? 'Ask everyone here' : 'Get the link to share') : 'Send for approval'}
                    </Button>
                  </>
                )}
              </form>
            )}

            {claims.length > 0 && (
              <section>
                <h3 className="mb-1 font-display font-semibold">Your requests</h3>
                <ul className="divide-y divide-border">
                  {claims.map((c) => (
                    <li key={c.id} className="py-2.5 text-sm">
                      <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block">{c.activity_title}, {seedDate(c.happened_on)}</span>
                        <span className="block text-[13px] text-muted-foreground">
                          {c.status === 'pending' ? `${waitingFor(c)} · ${formatSeeds(c.seeds)} Seeds` : `Not confirmed${c.decision_message ? `: ${c.decision_message}` : ''}`}
                        </span>
                      </span>
                      {c.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => withdraw(c)}>Withdraw</Button>}
                      </div>
                      {c.status === 'pending' && c.confirm_by === 'audience' && <SeedsShare claimId={c.id} />}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h3 className="mb-1 font-display font-semibold">History</h3>
              {entries.length === 0 ? <p className="text-sm text-muted-foreground">No Seeds yet.</p> : (
                <ul className="divide-y divide-border">
                  {entries.map((e) => (
                    <li key={e.id} className="flex items-baseline gap-3 py-2 text-sm">
                      <span className={`w-14 shrink-0 font-bold ${e.amount > 0 ? 'text-warm' : 'text-muted-foreground'}`}>{e.amount > 0 ? '+' : ''}{formatSeeds(e.amount)}</span>
                      <span className="min-w-0 flex-1">{e.description}</span>
                      <span className="shrink-0 text-[13px] text-muted-foreground">{seedDate(e.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default SeedsDialog;
