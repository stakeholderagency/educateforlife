import type { Enums } from '@/integrations/supabase/types';

export type ApplicationStatus = Enums<'builder_application_status'>;

export const statusLabels: Record<ApplicationStatus, string> = {
  submitted: 'Submitted',
  in_review: 'In review',
  accepted: 'Accepted',
  declined: 'Not accepted this time',
  withdrawn: 'Withdrawn',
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
  if (message.includes('check constraint')) return 'Please check the required fields: each needs at least 10 characters.';
  return message;
};
