-- Builders Path B is free for Legacy members (Lazi, 2026-12-30). The status is personal: people
-- they invite join as ordinary new members and pay as everyone else.
--
-- As before, except that the price is 0 for a member with Legacy access. Paying then stops with
-- 'no_price' in pay_builder_fee_with_seeds(), so no Seeds are ever taken from them.
CREATE OR REPLACE FUNCTION public.my_builder_fee()
RETURNS TABLE (monthly_fee numeric, currency text, seeds integer, paid_until date, next_start date, next_end date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH app AS (
    SELECT a.path, a.terms_id FROM builder_applications a JOIN profiles p ON p.user_id = a.user_id
     WHERE a.user_id = auth.uid() AND a.status = 'accepted' AND p.membership_tier = 'builders'
     ORDER BY a.reviewed_at DESC NULLS LAST LIMIT 1
  ), cur AS (SELECT * FROM builder_terms ORDER BY id DESC LIMIT 1
  ), fee AS (
    SELECT CASE WHEN t.monthly_fee IS NOT NULL THEN t.monthly_fee ELSE cur.monthly_fee END AS amount,
           CASE WHEN t.monthly_fee IS NOT NULL THEN t.currency ELSE cur.currency END AS currency,
           CASE WHEN t.monthly_fee IS NOT NULL AND t.currency <> cur.currency THEN t.seeds_per_unit ELSE cur.seeds_per_unit END AS rate,
           has_legacy_access(auth.uid()) AS free
      FROM app LEFT JOIN builder_terms t ON t.id = app.terms_id LEFT JOIN cur ON true
     WHERE app.path = 'independent'
  ), paid AS (SELECT max(period_end) AS until FROM builder_fee_payments WHERE user_id = auth.uid())
  SELECT CASE WHEN fee.free THEN 0 ELSE fee.amount END, fee.currency,
         CASE WHEN fee.free THEN 0 ELSE ceil(fee.amount * fee.rate)::integer END, paid.until,
         greatest(paid.until, current_date),
         (greatest(paid.until, current_date) + interval '1 month')::date
    FROM fee, paid
$$;
