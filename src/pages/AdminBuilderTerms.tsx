import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, Coins, Handshake, Loader2, Sprout } from 'lucide-react';
import { toast } from 'sonner';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { type BuilderTermsVersion, currencies, feeInSeeds, formatMoney } from '@/lib/builderTerms';

type Form = { share: string; fee: string; currency: string; seeds: string; show: boolean };

const emptyForm: Form = { share: '', fee: '', currency: 'EUR', seeds: '', show: false };
const text = (n: number | null) => (n === null ? '' : String(n));

/** Reads "12.5" or "12,5". Blank is null (not decided); anything else invalid is NaN. */
const parse = (s: string) => {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
};

const decimals = (s: string) => s.trim().split(/[.,]/)[1]?.length ?? 0;

const problem = (s: string, max: number, places: number, positive = false) => {
  const n = parse(s);
  if (n === null) return null;
  if (Number.isNaN(n)) return 'Use a number, such as 10 or 12.5.';
  if (positive && n === 0) return 'Must be more than 0.';
  if (n > max) return `Must be ${max.toLocaleString('en-GB')} or less.`;
  if (decimals(s) > places) return `Use at most ${places} decimals.`;
  return null;
};

/** Admins set what Path A and Path B cost and what a Seed is worth. Every save is kept as a version. */
const AdminBuilderTerms = () => {
  const { user, loading, isAdmin, profile } = useAuth();
  const navigate = useNavigate();
  const [versions, setVersions] = useState<BuilderTermsVersion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [form, setForm] = useState<Form>(emptyForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loading && !user) navigate('/auth', { replace: true });
  }, [loading, user, navigate]);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('builder_terms' as any)
      .select('*')
      .order('id', { ascending: false })
      .limit(20);
    if (error) {
      setFailed(true);
      return;
    }
    const rows = (data ?? []) as unknown as BuilderTermsVersion[];
    setFailed(false);
    setVersions(rows);
    const now = rows[0];
    if (now) {
      setForm({
        share: text(now.revenue_share_percent),
        fee: text(now.monthly_fee),
        currency: now.currency,
        seeds: text(now.seeds_per_unit),
        show: now.show_on_site,
      });
    }
    const ids = Array.from(new Set(rows.map((r) => r.created_by).filter(Boolean) as string[]));
    if (ids.length) {
      const { data: people } = await supabase.from('profiles').select('user_id, display_name, full_name').in('user_id', ids);
      setNames(new Map((people ?? []).map((p) => [p.user_id, p.display_name || p.full_name || 'Admin'])));
    }
  }, []);

  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const errors = {
    share: problem(form.share, 100, 2),
    fee: problem(form.fee, 1_000_000, 2),
    seeds: problem(form.seeds, 1_000_000, 4, true),
  };
  const invalid = !!(errors.share || errors.fee || errors.seeds);
  const current = versions?.[0];
  const changed = current
    ? parse(form.share) !== current.revenue_share_percent ||
      parse(form.fee) !== current.monthly_fee ||
      form.currency !== current.currency ||
      parse(form.seeds) !== current.seeds_per_unit ||
      form.show !== current.show_on_site
    : !!(form.share.trim() || form.fee.trim() || form.seeds.trim());

  const fee = errors.fee ? null : parse(form.fee);
  const rate = errors.seeds ? null : parse(form.seeds);
  const seedsFee = feeInSeeds({ monthly_fee: fee, seeds_per_unit: rate });
  const currencyChanged = !!current && form.currency !== current.currency;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid || !changed) return;
    setSaving(true);
    const { error } = await supabase.rpc('save_builder_terms' as any, {
      _revenue_share_percent: parse(form.share),
      _monthly_fee: parse(form.fee),
      _currency: form.currency,
      _seeds_per_unit: parse(form.seeds),
      _show_on_site: form.show,
    } as any);
    setSaving(false);
    if (error) {
      toast.error('Could not save the terms. Nothing was changed.');
      return;
    }
    toast.success(form.show ? 'Saved. The programs page shows these amounts.' : 'Saved. The amounts are not shown on the site.');
    load();
  };

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-28 pb-24 px-4 md:px-12">
        <div className="max-w-3xl mx-auto">{children}</div>
      </main>
      <Footer />
    </div>
  );

  if (loading || (user && !profile)) {
    return shell(
      <div className="flex justify-center py-24">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>,
    );
  }

  if (!isAdmin) {
    return shell(
      <div className="text-center py-24">
        <h1 className="text-2xl font-display font-bold mb-2">Admins only</h1>
        <p className="text-muted-foreground">This page is for Educatefor.Life admins.</p>
      </div>,
    );
  }

  const field = (id: 'share' | 'fee' | 'seeds', label: string, unit: string) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-3">
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="Not set"
          className="max-w-[10rem]"
          value={form[id]}
          aria-invalid={!!errors[id]}
          aria-describedby={errors[id] ? `${id}-error` : undefined}
          onChange={(e) => set(id, e.target.value)}
        />
        <span className="text-muted-foreground">{unit}</span>
      </div>
      {errors[id] && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {errors[id]}
        </p>
      )}
    </div>
  );

  return shell(
    <>
      <header className="mb-8">
        <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
          <ArrowLeft className="w-4 h-4" /> Admin
        </Link>
        <div className="flex items-center gap-3 mb-2">
          <Coins className="w-6 h-6 text-warm" />
          <h1 className="text-3xl font-display font-bold">Builders terms</h1>
        </div>
        <p className="text-muted-foreground">
          What Path A and Path B cost, and what a Seed is worth. Leave a field empty if it is not decided yet.
        </p>
      </header>

      {failed ? (
        <div className="bg-card border border-border rounded-2xl p-6">
          <p className="mb-4">The terms could not be loaded.</p>
          <Button variant="outline" onClick={load}>
            Try again
          </Button>
        </div>
      ) : versions === null ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <form onSubmit={save} className="space-y-6">
            <section className="bg-card border border-border rounded-2xl p-6">
              <h2 className="flex items-center gap-2 text-lg font-display font-semibold mb-1">
                <Handshake className="w-5 h-5 text-warm" /> Path A · Co-creator
              </h2>
              <p className="text-sm text-muted-foreground mb-5">Free until the business earns, then a share of its revenue.</p>
              {field('share', 'Revenue share', '% of revenue')}
            </section>

            <section className="bg-card border border-border rounded-2xl p-6">
              <h2 className="flex items-center gap-2 text-lg font-display font-semibold mb-1">
                <Building2 className="w-5 h-5 text-warm" /> Path B · Independent
              </h2>
              <p className="text-sm text-muted-foreground mb-5">A membership fee every month.</p>
              <div className="flex flex-wrap gap-6">
                {field('fee', 'Monthly fee', `${form.currency} per month`)}
                <div className="space-y-2">
                  <Label htmlFor="currency">Currency</Label>
                  <Select value={form.currency} onValueChange={(v) => set('currency', v)}>
                    <SelectTrigger id="currency" className="w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from(new Set([...currencies, form.currency])).map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {currencyChanged && (
                <p className="mt-4 text-sm text-warm">
                  Changing the currency does not convert the fee or the Seeds rate. Check both amounts.
                </p>
              )}
            </section>

            <section className="bg-card border border-border rounded-2xl p-6">
              <h2 className="flex items-center gap-2 text-lg font-display font-semibold mb-1">
                <Sprout className="w-5 h-5 text-warm" /> Seeds
              </h2>
              <p className="text-sm text-muted-foreground mb-5">The rate used when a Builder pays the Path B fee with Seeds.</p>
              {field('seeds', `1 ${form.currency} equals`, 'Seeds')}
              <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
                {seedsFee !== null && fee !== null
                  ? `The monthly fee of ${formatMoney(fee, form.currency)} is ${seedsFee.toLocaleString('en-GB')} Seeds.`
                  : 'Set the monthly fee and the rate to see the fee in Seeds.'}
              </p>
            </section>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
                checked={form.show}
                onChange={(e) => set('show', e.target.checked)}
              />
              <span>
                Show these amounts on the programs page
                <span className="block text-sm text-muted-foreground">
                  When off, the page says "small revenue share" and "monthly membership fee" without numbers.
                </span>
              </span>
            </label>

            <Button type="submit" variant="hero" size="lg" disabled={saving || invalid || !changed}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Save terms
            </Button>
          </form>

          {versions.length > 0 && (
            <section className="mt-12">
              <h2 className="text-lg font-display font-semibold mb-4">Saved versions</h2>
              <ul className="divide-y divide-border border-y border-border">
                {versions.map((v, i) => (
                  <li key={v.id} className="py-3 text-sm">
                    <p>
                      {[
                        v.revenue_share_percent === null ? 'No share set' : `${v.revenue_share_percent}% share`,
                        v.monthly_fee === null ? 'no fee set' : `${formatMoney(v.monthly_fee, v.currency)} per month`,
                        v.seeds_per_unit === null ? 'no Seeds rate' : `1 ${v.currency} = ${v.seeds_per_unit} Seeds`,
                        v.show_on_site ? 'shown on the site' : 'not shown',
                      ].join(' · ')}
                    </p>
                    <p className="text-muted-foreground">
                      {i === 0 && 'Current. '}
                      {new Date(v.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                      {v.created_by && names.get(v.created_by) ? ` by ${names.get(v.created_by)}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>,
  );
};

export default AdminBuilderTerms;
