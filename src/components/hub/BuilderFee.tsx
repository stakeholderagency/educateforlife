import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatMoney } from '@/lib/builderTerms';
import { formatSeeds, seedDate, seedRpc, type BuilderFee as Fee } from '@/lib/seeds';

const errorText = (message: string) => {
  if (message.includes('not_enough_seeds')) return "You don't have enough Seeds for this month.";
  if (message.includes('price_changed')) return 'The price in Seeds has just changed. Please check it again. Nothing was paid.';
  if (message.includes('paid_ahead')) return 'You have already paid the next month too.';
  return 'Could not pay. Nothing was taken from your balance.';
};

/** The Path B monthly fee and paying it with Seeds. Shows nothing for everyone else. */
const BuilderFee = ({ onPaid, legacy = false }: { onPaid: () => void; legacy?: boolean }) => {
  const [fee, setFee] = useState<Fee | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [f, b] = await Promise.all([seedRpc('my_builder_fee'), seedRpc('my_seed_balance')]);
    if (!f.error) setFee((f.data as Fee[] | null)?.[0] ?? null);
    setBalance(b.error ? null : Number(b.data ?? 0));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!fee) return null;
  if (legacy) {
    return (
      <div className="mb-4 rounded-xl border border-border p-4">
        <p className="font-medium">Builders Path B</p>
        <p className="text-[13px] text-muted-foreground">Free for life with your Legacy status. There is no monthly fee to pay.</p>
      </div>
    );
  }
  const today = new Date().toLocaleDateString('en-CA');
  const paid = !!fee.paid_until && fee.paid_until > today;
  // The current month and the next one can be paid, not further ahead.
  const ahead = (new Date(fee.next_start).getTime() - new Date(today).getTime()) / 86_400_000 > 31;
  const short = fee.seeds !== null && balance !== null ? fee.seeds - balance : 0;

  const pay = async () => {
    setBusy(true);
    const { data, error } = await seedRpc('pay_builder_fee_with_seeds', { _seeds: fee.seeds });
    setBusy(false);
    if (error) toast.error(errorText(error.message));
    else {
      toast.success(`Paid until ${seedDate(data as string)}.`);
      setOpen(false);
      onPaid();
    }
    load();
  };

  return (
    <div className="mb-4 rounded-xl border border-border p-4">
      <p className="font-medium">Path B monthly fee</p>
      <p className="text-[13px] text-muted-foreground">
        {fee.monthly_fee === null || !fee.currency ? 'The amount is not set yet.' : formatMoney(fee.monthly_fee, fee.currency)}
        {!!fee.seeds && ` or ${formatSeeds(fee.seeds)} Seeds`}
      </p>
      <p className={`mt-1 text-[13px] ${paid ? 'text-primary' : 'text-muted-foreground'}`}>
        {paid ? `Paid until ${seedDate(fee.paid_until!)}` : fee.paid_until ? `Your last month ended ${seedDate(fee.paid_until)}` : 'No month paid yet'}
      </p>
      {!!fee.seeds && !ahead && (short > 0
        ? <p className="mt-2 text-[13px] text-muted-foreground">You need {formatSeeds(short)} more Seeds to pay {paid ? 'the next month' : 'a month'}.</p>
        : balance !== null && <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => setOpen(true)}>{paid ? 'Pay the next month' : 'Pay'} with Seeds</Button>)}

      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pay one month with Seeds</DialogTitle>
            <DialogDescription>Builders Path B, {seedDate(fee.next_start)} to {seedDate(fee.next_end)}.</DialogDescription>
          </DialogHeader>
          <p>
            <span className="font-semibold text-warm">{formatSeeds(fee.seeds ?? 0)} Seeds</span> are taken from your balance.
            You keep {formatSeeds((balance ?? 0) - (fee.seeds ?? 0))}.
          </p>
          <p className="text-sm text-muted-foreground">This pays one month. It does not repeat by itself.</p>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy} onClick={pay}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Pay {formatSeeds(fee.seeds ?? 0)} Seeds</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default BuilderFee;
