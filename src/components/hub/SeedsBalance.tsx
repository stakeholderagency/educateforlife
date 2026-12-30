import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SeedsIcon from '@/components/SeedsIcon';
import { Button } from '@/components/ui/button';
import LegacyStatus from '@/components/LegacyStatus';
import SeedsDialog from '@/components/hub/SeedsDialog';
import { confirmPath, formatSeeds, seedRpc, seedTable } from '@/lib/seeds';

/** The member's Seeds balance with a short description, inside MemberCard. Legacy members see their status instead. */
const SeedsBalance = ({ userId, legacy = false }: { userId: string; legacy?: boolean }) => {
  // undefined = loading, null = could not be read
  const [balance, setBalance] = useState<number | null | undefined>(undefined);
  const [waiting, setWaiting] = useState(0);
  const [toConfirm, setToConfirm] = useState<{ id: string; activity_title: string }[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const [b, w, t] = await Promise.all([
      seedRpc('my_seed_balance'),
      seedTable('seed_claims').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'pending'),
      seedTable('seed_claims').select('id, activity_title').eq('beneficiary_id', userId).eq('status', 'pending').order('created_at').limit(5),
    ]);
    setBalance(b.error ? null : Number(b.data ?? 0));
    setWaiting(w.count ?? 0);
    setToConfirm(t.data ?? []);
  }, [userId]);
  useEffect(() => { load(); }, [load]);

  const requests = toConfirm.map((c) => (
    <Link key={c.id} to={confirmPath(c.id)} className="mt-3 block rounded-lg border border-warm/40 px-3 py-2 text-sm hover:bg-warm/10">
      A member asks you to confirm: <span className="font-semibold">{c.activity_title}</span>
    </Link>
  ));

  if (legacy) {
    return (
      <LegacyStatus className="mb-4">
        {!!balance && balance > 0 && (
          <p className="mt-2 text-[13px] text-muted-foreground">You keep the {formatSeeds(balance)} {balance === 1 ? 'Seed' : 'Seeds'} you already have.</p>
        )}
        {requests}
      </LegacyStatus>
    );
  }

  return (
    <div className="mb-4 rounded-xl border border-warm/30 bg-warm/5 p-4">
      <div className="flex items-center gap-3">
        <SeedsIcon className="h-9 w-9 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-2xl font-bold leading-tight text-warm">
            {balance === undefined ? '…' : balance === null ? 'Seeds' : `${formatSeeds(balance)} ${balance === 1 ? 'Seed' : 'Seeds'}`}
          </p>
          {balance === null && <p className="text-[13px] text-muted-foreground">Your balance could not be loaded.</p>}
          {waiting > 0 && <p className="text-[13px] text-muted-foreground">{waiting} waiting for approval</p>}
        </div>
      </div>
      <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
        Seeds are our way to value what you do for others, such as facilitating a session or mentoring a member. They can
        also pay your monthly fee on Builders Path B.
      </p>
      {requests}
      <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => setOpen(true)}>Earn Seeds</Button>
      {open && <SeedsDialog userId={userId} onClose={() => setOpen(false)} onChanged={load} />}
    </div>
  );
};

export default SeedsBalance;
