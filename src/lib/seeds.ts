import { supabase } from '@/integrations/supabase/client';

/** Who confirms an activity: the member who was helped, the people who took part, or an admin. */
export type ConfirmBy = 'member' | 'audience' | 'admin';
export const confirmByLabels: Record<ConfirmBy, string> = {
  member: 'Member who was helped',
  audience: 'People who took part',
  admin: 'Admin',
};

export type SeedSettings = { audience_confirmations: number; admin_after_days: number };

export type SeedActivity = {
  id: string;
  title: string;
  description: string;
  /** Null = not decided yet; members don't see the activity. */
  seeds: number | null;
  confirm_by: ConfirmBy;
  active: boolean;
  sort: number;
};

export type SeedClaim = {
  id: string;
  user_id: string;
  activity_title: string;
  seeds: number;
  happened_on: string;
  details: string;
  confirm_by: ConfirmBy;
  beneficiary_id: string | null;
  participants: number | null;
  confirmations_needed: number | null;
  confirmations: number;
  /** From this moment an admin is asked to decide. */
  admin_due_at: string;
  reviewer_id: string | null;
  reviewed_at: string | null;
  status: 'pending' | 'approved' | 'declined' | 'withdrawn';
  decision_message: string | null;
  created_at: string;
};

export type SeedEntry = { id: number; amount: number; description: string; created_at: string };

/** The activities an organiser can request Seeds for: those the participants confirm. */
export const loadEventActivities = async (): Promise<SeedActivity[]> => {
  const { data } = await seedTable('seed_activities').select('*').eq('active', true).eq('confirm_by', 'audience').not('seeds', 'is', null).order('sort').order('title');
  return data ?? [];
};

/** The Path B fee of the signed-in member. A null amount is not set yet. */
export type BuilderFee = {
  monthly_fee: number | null;
  currency: string | null;
  seeds: number | null;
  paid_until: string | null;
  next_start: string;
  next_end: string;
};

/** What the confirm page may see of a claim. */
export type SeedClaimToConfirm = Pick<SeedClaim, 'activity_title' | 'details' | 'happened_on' | 'seeds' | 'status' | 'confirm_by'> & {
  claimant_id: string;
  claimant_name: string;
  is_mine: boolean;
  confirmed: boolean;
};

export const confirmPath = (claimId: string) => `/seeds/confirm/${claimId}`;

export const formatSeeds = (n: number) => n.toLocaleString('en-GB');

export const seedDate = (d: string) =>
  new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// The generated types don't know the Seeds tables yet.
export const seedTable = (name: 'seed_settings' | 'seed_activities' | 'seed_claims' | 'seed_entries') => supabase.from(name as any) as any;
export const seedRpc = (name: 'my_seed_balance' | 'claim_seeds' | 'withdraw_seed_claim' | 'review_seed_claim' | 'seed_claim_to_confirm' | 'answer_seed_claim'
  | 'join_event_call' | 'event_seed_question' | 'my_builder_fee' | 'pay_builder_fee_with_seeds', args?: Record<string, unknown>) =>
  supabase.rpc(name as any, args as any) as unknown as Promise<{ data: unknown; error: { message: string } | null }>;

export const claimErrorMessage = (message: string) => {
  if (message.includes('too_many_pending')) return 'You have 10 requests waiting. Please wait until some are confirmed.';
  if (message.includes('activity_unavailable')) return 'This activity no longer earns Seeds. Please choose another.';
  if (message.includes('bad_date')) return 'Choose a date within the last year.';
  if (message.includes('bad_beneficiary')) return 'Please choose another member. This one cannot confirm it.';
  if (message.includes('bad_participants')) return 'Enter how many people took part, as a whole number.';
  if (message.includes('scheduled_event')) return 'You scheduled an activity that day. Its Seeds follow the choice you made when you scheduled it.';
  if (message.includes('legacy_member')) return 'Legacy members have free access for life and do not earn Seeds.';
  if (message.includes('not_a_member')) return 'Complete your profile before you earn Seeds.';
  return 'Could not send this. Please try again.';
};
