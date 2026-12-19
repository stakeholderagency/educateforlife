import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';

type Status = 'loading' | 'ask' | 'declined' | 'activated' | 'invalid' | 'error';

/**
 * "Decline this invitation" link in a Legacy invite email (/legacy/decline?token=...).
 * Asks once; declining removes the member from the directory and lists them for admins.
 */
const LegacyDecline = () => {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [status, setStatus] = useState<Status>('loading');
  const [firstName, setFirstName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) { setStatus('invalid'); return; }
    supabase.functions
      .invoke('legacy-invite', { body: { action: 'lookup', token } })
      .then(({ data, error }) => {
        if (error || !data?.status) { setStatus('error'); return; }
        setFirstName(data.first_name ?? null);
        if (data.status === 'declined' || data.status === 'activated' || data.status === 'invalid') setStatus(data.status);
        else setStatus('ask'); // valid, expired or replaced links can all decline
      });
  }, [token]);

  const decline = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('legacy-invite', { body: { action: 'decline', token } });
    setBusy(false);
    if (error || !data?.status) { setStatus('error'); return; }
    setStatus(data.status === 'activated' ? 'activated' : 'declined');
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-6 py-12">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-lg text-center">
        <a href="/" className="inline-block mb-6">
          <img src="/logo.png" alt="Educatefor.Life" className="w-16 h-16 mx-auto" />
        </a>
        <div className="bg-card border border-border rounded-xl p-8 glow-border">
          {status === 'loading' && <Loader2 className="w-6 h-6 mx-auto animate-spin text-muted-foreground" />}
          {status === 'ask' && (
            <>
              <h1 className="font-display text-2xl font-bold text-foreground">
                Decline your Legacy invitation{firstName ? `, ${firstName}` : ''}?
              </h1>
              <p className="text-muted-foreground mt-3">
                We will not activate your Legacy account, and we will remove you from our member directory.
                If you change your mind later, just contact us.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center mt-6">
                <Button variant="destructive" onClick={decline} disabled={busy}>
                  {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  Decline the invitation
                </Button>
                <Button variant="outline" asChild>
                  <Link to={`/legacy/activate?token=${encodeURIComponent(token)}`}>Activate my account instead</Link>
                </Button>
              </div>
            </>
          )}
          {status === 'declined' && (
            <>
              <h1 className="font-display text-2xl font-bold text-foreground">Thank you for letting us know</h1>
              <p className="text-muted-foreground mt-3">
                You have declined the invitation and are no longer listed in our member directory.
              </p>
            </>
          )}
          {status === 'activated' && (
            <>
              <h1 className="font-display text-2xl font-bold text-foreground">Your account is already active</h1>
              <p className="text-muted-foreground mt-3">
                This invitation was used to activate your account. To leave, sign in and delete your account from your profile.
              </p>
              <Button variant="outline" className="mt-6" asChild><Link to="/auth?mode=login">Go to sign in</Link></Button>
            </>
          )}
          {(status === 'invalid' || status === 'error') && (
            <>
              <h1 className="font-display text-2xl font-bold text-foreground">
                {status === 'invalid' ? 'This link is not valid' : 'Something went wrong'}
              </h1>
              <p className="text-muted-foreground mt-3">
                {status === 'invalid'
                  ? 'Please check that you used the full link from your invitation email.'
                  : 'Please try again in a moment.'}
              </p>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default LegacyDecline;
