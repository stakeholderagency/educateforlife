import { supabase } from '@/integrations/supabase/client';

/** What an admin sets at /admin/builder-terms. A null amount is not decided yet. */
export type BuilderTerms = {
  revenue_share_percent: number | null;
  monthly_fee: number | null;
  currency: string;
  seeds_per_unit: number | null;
};

export type BuilderTermsVersion = BuilderTerms & {
  id: number;
  show_on_site: boolean;
  created_by: string | null;
  created_at: string;
};

export const currencies = ['EUR', 'DKK', 'SEK', 'NOK', 'GBP', 'USD', 'CHF'];

export const formatMoney = (amount: number, currency: string) =>
  `${currency} ${amount.toLocaleString('en-GB', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** The monthly fee in whole Seeds, rounded up. Null until both amounts are set. */
export const feeInSeeds = (t: Pick<BuilderTerms, 'monthly_fee' | 'seeds_per_unit'>) => {
  if (t.monthly_fee === null || t.seeds_per_unit === null) return null;
  // Whole units first (cents x ten-thousandths), so 0.1-style rounding never adds a Seed.
  return Math.ceil((Math.round(t.monthly_fee * 100) * Math.round(t.seeds_per_unit * 10000)) / 1_000_000);
};

/** The current terms with their id, for a signed-in applicant. Null when nothing is set yet; throws if it cannot be read. */
export const loadCurrentBuilderTerms = async (): Promise<(BuilderTerms & { id: number }) | null> => {
  const { data, error } = await supabase.rpc('current_builder_terms' as any);
  if (error) throw error;
  return (data as unknown as (BuilderTerms & { id: number })[] | null)?.[0] ?? null;
};

/** The amounts shown on /programs, or null while an admin keeps them hidden. */
export const loadPublicBuilderTerms = async (): Promise<BuilderTerms | null> => {
  const { data } = await supabase.rpc('public_builder_terms' as any);
  return (data as unknown as BuilderTerms[] | null)?.[0] ?? null;
};
