import type { Enums } from '@/integrations/supabase/types';
import { type BuilderTerms, formatMoney } from '@/lib/builderTerms';

export type ApplicationStatus = Enums<'builder_application_status'>;

export const statusLabels: Record<ApplicationStatus, string> = {
  submitted: 'Submitted',
  in_review: 'In review',
  accepted: 'Accepted',
  declined: 'Not accepted this time',
  withdrawn: 'Withdrawn',
};

export type BuilderPath = 'co_creator' | 'independent';

export const builderPathLabels: Record<BuilderPath, string> = {
  co_creator: 'Path A · Co-creator',
  independent: 'Path B · Independent',
};

/** What a path costs in words, from the amounts at /admin/builder-terms. Path B is free for Legacy members. */
export const pathCost = (path: BuilderPath, terms: BuilderTerms | null, legacy = false) => {
  if (path === 'independent') {
    if (legacy) return { price: 'Free for you', note: 'Your Legacy status covers the monthly fee, for life. No revenue share.' };
    return terms && terms.monthly_fee !== null
      ? { price: `${formatMoney(terms.monthly_fee, terms.currency)} per month`, note: 'No revenue share. What you earn is yours.' }
      : { price: 'Monthly membership fee', note: 'The amount is not set yet. We confirm it with you before you start. No revenue share.' };
  }
  return terms && terms.revenue_share_percent !== null
    ? { price: 'Free until you earn', note: `Then ${terms.revenue_share_percent}% of your revenue. No revenue, no share.` }
    : { price: 'Free until you earn', note: 'Then a small revenue share. The percentage is not set yet. We agree it with you before you start.' };
};

export const ventureStages = [
  { value: 'idea', label: 'An idea, not yet tested with anyone' },
  { value: 'listening', label: 'Talking to the people I want to help' },
  { value: 'piloting', label: 'Pilot users are trying something' },
  { value: 'paying_clients', label: 'I already have paying clients' },
] as const;

export const crewStatuses = [
  { value: 'match_me', label: 'Match me with a Crew' },
  { value: 'partial_crew', label: 'I have some people, and want to complete the Crew' },
  { value: 'full_crew', label: 'I already have a full Crew' },
] as const;

export const labelFor = (list: readonly { value: string; label: string }[], value: string | null | undefined) =>
  list.find((o) => o.value === value)?.label ?? value ?? '';

/** Version of the revenue-share principle the applicant agrees to (stored in user_consents). */
export const REVENUE_SHARE_VERSION = 'v0.1';

export const MAX_FOCUS_SKILLS = 5;

/** Turn a Postgres error from the application trigger into words for the member. */
export const applicationErrorMessage = (message: string | undefined) => {
  if (!message) return 'Something went wrong. Please try again.';
  if (message.includes('profile_incomplete')) return 'Please complete your profile before you apply.';
  if (message.includes('already_builder')) return 'You are already a Builder.';
  if (message.includes('builder_applications_one_open')) return 'You already have an open application.';
  if (message.includes('terms_changed')) return 'The amounts changed while you were filling in the form. Please check them and agree again.';
  if (message.includes('check constraint')) return 'Please check the required fields: each needs at least 10 characters.';
  return message;
};
