import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

const day = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

/** Admin-only: the account behind a profile (login email, last sign-in, membership, referrer). */
const AdminAccountDetails = ({ profile }: { profile: Tables<'profiles'> }) => {
  const [account, setAccount] = useState<{ email: string | null; last_sign_in_at: string | null } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    supabase.rpc('admin_member_account', { _user_id: profile.user_id }).then(({ data, error }) => {
      if (!current) return;
      setFailed(!!error);
      setAccount(data?.[0] ?? null);
    });
    return () => { current = false; };
  }, [profile.user_id]);

  const p = profile as Tables<'profiles'> & {
    is_legacy_member?: boolean; legacy_activated_at?: string | null; directory_removed_at?: string | null;
  };
  const rows: [string, string | null | undefined][] = [
    ['Email', failed ? 'Could not be loaded' : account ? account.email || 'None' : 'Loading…'],
    ['Last sign-in', failed || !account ? null : day(account.last_sign_in_at) ?? 'Never'],
    ['Full name', [p.first_name, p.last_name].filter(Boolean).join(' ') || p.full_name],
    ['Phone', p.phone],
    ['Membership', p.membership_tier === 'builders' ? `Builders${p.builder_since ? ` since ${day(p.builder_since)}` : ''}` : 'Pathways'],
    ['Legacy member', p.is_legacy_member ? (p.legacy_activated_at ? `Yes, activated ${day(p.legacy_activated_at)}` : 'Yes') : 'No'],
    ['Account created', day(p.created_at)],
    ['Profile set up', p.onboarding_completed ? 'Yes' : 'Not finished'],
    ['Referred by', p.referrer_name],
    ['Referrer email', p.referrer_email],
    ['Time zone', p.timezone],
    ['Languages', p.languages?.join(', ')],
    ['Removed from directory', day(p.directory_removed_at)],
  ];

  return (
    <section aria-labelledby="account-title" className="mb-6 rounded-xl border border-border bg-card p-6">
      <h2 id="account-title" className="font-display text-lg font-semibold">Account details</h2>
      <p className="mb-4 mt-1 text-xs text-muted-foreground">Only admins see this.</p>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {rows.filter(([, v]) => v).map(([label, v]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="break-words text-sm">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

export default AdminAccountDetails;
