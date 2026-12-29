import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import SeedsIcon from '@/components/SeedsIcon';
import SeedsShare from '@/components/hub/SeedsShare';
import { Button } from '@/components/ui/button';
import { rememberReturn } from '@/lib/returnTo';
import { confirmPath, formatSeeds, seedDate, seedRpc, type SeedClaimToConfirm } from '@/lib/seeds';

/** The people who benefited confirm what a member did for them. */
const ConfirmSeeds = () => {
  const { claimId = '' } = useParams();
  const { user, loading, profile } = useAuth();
  const navigate = useNavigate();
  // undefined = loading, null = nothing here for this member
  const [claim, setClaim] = useState<SeedClaimToConfirm | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading) return;
    // Come back here after signing in, or after a new member completes their profile.
    if (!user) { rememberReturn(confirmPath(claimId)); navigate('/auth', { replace: true }); }
    else if (profile && !profile.onboarding_completed) { rememberReturn(confirmPath(claimId)); navigate('/profile/setup', { replace: true }); }
  }, [loading, user, profile, navigate, claimId]);

  const load = useCallback(async () => {
    const { data } = await seedRpc('seed_claim_to_confirm', { _claim_id: claimId });
    setClaim((data as SeedClaimToConfirm[] | null)?.[0] ?? null);
  }, [claimId]);
  const ready = !!user && !!profile?.onboarding_completed;
  useEffect(() => { if (ready) load(); }, [ready, load]);

  const answer = async (yes: boolean) => {
    setBusy(true);
    const { error } = await seedRpc('answer_seed_claim', { _claim_id: claimId, _confirm: yes });
    await load();
    setBusy(false);
    if (error && !error.message.includes('not_open')) toast.error('Could not save your answer. Please try again.');
  };

  const body = () => {
    if (claim === undefined) return <Loader2 className="mx-auto my-16 h-6 w-6 animate-spin text-muted-foreground" />;
    if (claim === null) {
      return (
        <>
          <h1 className="mb-2 font-display text-2xl font-bold">Nothing to confirm here</h1>
          <p className="text-muted-foreground">The link may be incomplete, or the member withdrew their request.</p>
        </>
      );
    }
    const first = claim.claimant_name;
    const audience = claim.confirm_by === 'audience';
    return (
      <>
        <SeedsIcon className="mb-4 h-12 w-12" />
        <h1 className="mb-2 font-display text-2xl font-bold">
          {claim.is_mine ? 'Your request' : audience ? `Was ${first}'s activity valuable to you?` : `Did ${first} do this for you?`}
        </h1>
        <div className="my-5 rounded-xl border border-border p-4">
          <p className="font-semibold">{claim.activity_title}</p>
          <p className="text-sm text-muted-foreground">{claim.is_mine ? '' : `${first}, `}{seedDate(claim.happened_on)}</p>
          <p className="mt-3 whitespace-pre-line break-words">{claim.details}</p>
        </div>
        {claim.status === 'declined' ? <p>This request was not confirmed.</p>
          : claim.is_mine ? (
            claim.status === 'approved' ? <p>Confirmed. {formatSeeds(claim.seeds)} Seeds were added to your balance.</p>
              : audience ? <><p>Share this with the people who took part.</p><SeedsShare claimId={claimId} /></>
                : <p>Waiting for an answer.</p>
          )
            : claim.confirmed || (claim.status === 'approved' && !audience) ? <p className="font-semibold">Thank you. You confirmed this.</p>
              : claim.status === 'approved' ? <p>Enough people have confirmed this already. Thank you for coming here.</p>
                : (
                  <>
                    <p className="mb-5 text-muted-foreground">
                      {audience ? `If you took part and it was valuable, confirm it. It helps ${first} earn ${formatSeeds(claim.seeds)} Seeds.` : `If you confirm, ${first} gets ${formatSeeds(claim.seeds)} Seeds. It costs you nothing.`}
                    </p>
                    <div className="flex flex-wrap gap-3">
                      <Button disabled={busy} onClick={() => answer(true)}>{audience ? 'Yes, it was valuable' : 'Yes, confirm'}</Button>
                      {!audience && <Button variant="outline" disabled={busy} onClick={() => answer(false)}>No, this is not right</Button>}
                    </div>
                  </>
                )}
      </>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-lg px-4 pb-24 pt-28">
        <div className="rounded-2xl border border-border bg-card p-6 md:p-8">{body()}</div>
        <p className="mt-6 text-center text-sm"><Link to="/hub" className="text-primary hover:underline">Go to the Hub</Link></p>
      </main>
      <Footer />
    </div>
  );
};

export default ConfirmSeeds;
