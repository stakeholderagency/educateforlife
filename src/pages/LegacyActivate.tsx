import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Loader2, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';

type Status = 'loading' | 'valid' | 'expired' | 'revoked' | 'activated' | 'invalid' | 'error';

/**
 * Landing page for the personal link in a Legacy invite email
 * (/legacy/activate?token=...). Pressing Activate creates or claims the account,
 * signs the member in and takes them to the profile review.
 */
const LegacyActivate = () => {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>('loading');
  const [firstName, setFirstName] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);

  useEffect(() => {
    if (!token) { setStatus('invalid'); return; }
    supabase.functions
      .invoke('legacy-invite', { body: { action: 'lookup', token } })
      .then(({ data, error }) => {
        if (error || !data?.status) { setStatus('error'); return; }
        setFirstName(data.first_name ?? null);
        setStatus(data.status);
      });
  }, [token]);

  const activate = async () => {
    setActivating(true);
    const { data, error } = await supabase.functions.invoke('legacy-invite', { body: { action: 'activate', token } });
    if (error || !data?.status) { setActivating(false); setStatus('error'); return; }
    if (data.status !== 'activated_now') { setActivating(false); setStatus(data.status); return; }
    const { error: otpError } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' });
    if (otpError) {
      // The account is active; only the automatic sign-in failed.
      setActivating(false);
      setStatus('activated');
      return;
    }
    navigate('/profile/setup?welcome=legacy', { replace: true });
  };

  const message: Record<Exclude<Status, 'loading' | 'valid'>, { title: string; body: string }> = {
    activated: {
      title: 'Your Legacy account is active',
      body: 'This invitation has already been used. Sign in with your email address to continue; you can ask for a magic link if you have no password yet.',
    },
    expired: {
      title: 'This invitation has expired',
      body: 'Please contact us and we will send you a new invitation.',
    },
    revoked: {
      title: 'This invitation has been replaced',
      body: 'A newer invitation was sent to you. Please use the link in the most recent email.',
    },
    invalid: {
      title: 'This link is not valid',
      body: 'Please check that you used the full link from your invitation email.',
    },
    error: {
      title: 'Something went wrong',
      body: 'We could not check your invitation just now. Please try again in a moment.',
    },
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-6 py-12">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-lg text-center">
        <a href="/" className="inline-block mb-6">
          <img src="/logo.png" alt="Educatefor.Life" className="w-16 h-16 mx-auto" />
        </a>
        <div className="bg-card border border-border rounded-xl p-8 glow-border">
          {status === 'loading' ? (
            <Loader2 className="w-6 h-6 mx-auto animate-spin text-muted-foreground" />
          ) : status === 'valid' ? (
            <>
              <Sparkles className="w-8 h-8 mx-auto text-primary mb-4" />
              <h1 className="font-display text-2xl font-bold text-foreground">
                Welcome back{firstName ? `, ${firstName}` : ''}!
              </h1>
              <p className="text-muted-foreground mt-3">
                Activate your Legacy account on our new community platform. Your lifelong Legacy privileges
                come with it. Next, you can review and update your profile, or keep the details we already have.
              </p>
              <Button variant="hero" className="mt-6" onClick={activate} disabled={activating}>
                {activating && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Activate my Legacy account
              </Button>
            </>
          ) : (
            <>
              <h1 className="font-display text-2xl font-bold text-foreground">{message[status].title}</h1>
              <p className="text-muted-foreground mt-3">{message[status].body}</p>
              <Button variant="outline" className="mt-6" asChild>
                <Link to="/auth?mode=login">Go to sign in</Link>
              </Button>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default LegacyActivate;
