-- Builders terms: what Path A and Path B cost, and what a Seed is worth.
--
-- Append-only. Every save adds a row and the newest row is the current terms, so
-- there is always a record of who changed a price and when, and a membership can
-- later point at the exact terms it started on. Nothing here takes a payment.

CREATE TABLE public.builder_terms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Path A: share of revenue, in percent. NULL = not decided yet.
  revenue_share_percent numeric(5, 2) CHECK (revenue_share_percent BETWEEN 0 AND 100),
  -- Path B: fee per month, in currency.
  monthly_fee numeric(10, 2) CHECK (monthly_fee >= 0),
  currency text NOT NULL DEFAULT 'EUR' CHECK (currency ~ '^[A-Z]{3}$'),
  -- How many Seeds equal 1.00 of the currency.
  seeds_per_unit numeric(12, 4) CHECK (seeds_per_unit > 0),
  -- Amounts appear on /programs only when an admin turns this on.
  show_on_site boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.builder_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.builder_terms FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.builder_terms TO authenticated;
GRANT ALL ON public.builder_terms TO service_role;

CREATE POLICY "Admins read all versions of the terms"
  ON public.builder_terms FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- The only way to change the terms.
CREATE OR REPLACE FUNCTION public.save_builder_terms(
  _revenue_share_percent numeric,
  _monthly_fee numeric,
  _currency text,
  _seeds_per_unit numeric,
  _show_on_site boolean
)
RETURNS public.builder_terms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  saved public.builder_terms;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.builder_terms
    (revenue_share_percent, monthly_fee, currency, seeds_per_unit, show_on_site, created_by)
  VALUES
    (_revenue_share_percent, _monthly_fee, upper(btrim(_currency)), _seeds_per_unit, COALESCE(_show_on_site, false), auth.uid())
  RETURNING * INTO saved;
  RETURN saved;
END;
$$;

REVOKE ALL ON FUNCTION public.save_builder_terms(numeric, numeric, text, numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_builder_terms(numeric, numeric, text, numeric, boolean) TO authenticated;

-- What a visitor may see: the current terms, only while they are switched on.
-- Never returns who saved them, nor earlier versions.
CREATE OR REPLACE FUNCTION public.public_builder_terms()
RETURNS TABLE (revenue_share_percent numeric, monthly_fee numeric, currency text, seeds_per_unit numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.revenue_share_percent, t.monthly_fee, t.currency, t.seeds_per_unit
    FROM (SELECT * FROM public.builder_terms ORDER BY id DESC LIMIT 1) t
   WHERE t.show_on_site;
$$;

REVOKE ALL ON FUNCTION public.public_builder_terms() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_builder_terms() TO anon, authenticated;
