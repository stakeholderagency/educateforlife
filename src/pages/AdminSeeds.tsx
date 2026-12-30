import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useMemberNames } from '@/hooks/useMemberNames';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import SeedsIcon from '@/components/SeedsIcon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { confirmByLabels, formatSeeds, seedDate, seedRpc, seedTable, type ConfirmBy, type SeedActivity, type SeedClaim, type SeedSettings } from '@/lib/seeds';

/** One row of the activities table while it is being edited. New rows have no id yet. */
type Draft = { key: string; id: string | null; title: string; description: string; seeds: string; confirmBy: ConfirmBy; active: boolean };

const toDraft = (a: SeedActivity): Draft => ({
  key: a.id, id: a.id, title: a.title, description: a.description, seeds: a.seeds === null ? '' : String(a.seeds), confirmBy: a.confirm_by, active: a.active,
});
const same = (d: Draft, a: SeedActivity | undefined) =>
  !!a && d.title.trim() === a.title && d.description.trim() === a.description && d.seeds.trim() === (a.seeds === null ? '' : String(a.seeds)) && d.confirmBy === a.confirm_by && d.active === a.active;
const problem = (d: Draft) => {
  if (d.title.trim().length < 3) return 'Give it a name of at least 3 characters.';
  if (d.seeds.trim() && (!/^\d+$/.test(d.seeds.trim()) || +d.seeds < 1 || +d.seeds > 100000)) return 'Seeds must be a whole number from 1 to 100,000.';
  return null;
};

const validSettings = (s: { confirmations: string; days: string }) =>
  /^\d+$/.test(s.confirmations.trim()) && +s.confirmations >= 1 && +s.confirmations <= 100 &&
  /^\d+$/.test(s.days.trim()) && +s.days >= 1 && +s.days <= 90;

/** Admins decide on requests nobody answered, overrule decisions, and set how many Seeds each activity earns. */
const AdminSeeds = () => {
  const { user, loading, isAdmin, profile } = useAuth();
  const navigate = useNavigate();
  const [activities, setActivities] = useState<SeedActivity[] | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [claims, setClaims] = useState<SeedClaim[]>([]);
  const [decided, setDecided] = useState<SeedClaim[]>([]);
  const [settings, setSettings] = useState<SeedSettings | null>(null);
  const [rules, setRules] = useState({ confirmations: '', days: '' });
  const { names, need } = useMemberNames();
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) navigate('/auth', { replace: true });
  }, [loading, user, navigate]);

  const loadActivities = useCallback(async () => {
    const { data, error } = await seedTable('seed_activities').select('*').order('sort').order('title');
    if (error) return setFailed(true);
    setFailed(false);
    setActivities(data ?? []);
    setDrafts((data ?? []).map(toDraft));
  }, []);

  const loadSettings = useCallback(async () => {
    const { data, error } = await seedTable('seed_settings').select('audience_confirmations, admin_after_days').maybeSingle();
    if (error || !data) return setFailed(true);
    setSettings(data);
    setRules({ confirmations: String(data.audience_confirmations), days: String(data.admin_after_days) });
  }, []);

  const loadClaims = useCallback(async () => {
    const [open, done] = await Promise.all([
      seedTable('seed_claims').select('*').eq('status', 'pending').order('admin_due_at').limit(200),
      seedTable('seed_claims').select('*').in('status', ['approved', 'declined']).order('reviewed_at', { ascending: false }).limit(20),
    ]);
    if (open.error || done.error) return setFailed(true);
    setClaims(open.data ?? []);
    setDecided(done.data ?? []);
    need([...(open.data ?? []), ...(done.data ?? [])].flatMap((c: SeedClaim) => [c.user_id, c.beneficiary_id, c.reviewer_id]));
  }, [need]);

  useEffect(() => {
    if (isAdmin) { loadActivities(); loadClaims(); loadSettings(); }
  }, [isAdmin, loadActivities, loadClaims, loadSettings]);

  const edit = (key: string, change: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...change } : d)));
  const changed = drafts.filter((d) => !same(d, activities?.find((a) => a.id === d.id)));
  const invalid = changed.some(problem);

  const save = async () => {
    setSaving(true);
    const nextSort = Math.max(0, ...(activities ?? []).map((a) => a.sort)) + 10;
    const results = await Promise.all(changed.map((d) => {
      const row = { title: d.title.trim(), description: d.description.trim(), seeds: d.seeds.trim() ? +d.seeds : null, confirm_by: d.confirmBy, active: d.active };
      return d.id
        ? seedTable('seed_activities').update(row).eq('id', d.id)
        : seedTable('seed_activities').insert({ ...row, sort: nextSort + drafts.indexOf(d) });
    }));
    setSaving(false);
    const bad = results.filter((r) => r.error).length;
    if (bad === results.length) return toast.error('Could not save. Nothing was changed.');
    if (bad) toast.error(`${bad} of ${results.length} activities could not be saved.`);
    else toast.success('Activities saved.');
    loadActivities();
  };

  const review = async (c: SeedClaim, approve: boolean) => {
    setReviewing(c.id);
    const { error } = await seedRpc('review_seed_claim', { _claim_id: c.id, _approve: approve, _message: messages[c.id] || null });
    setReviewing(null);
    if (error?.message.includes('legacy_member')) toast.error('Legacy members do not earn Seeds.');
    else if (error) toast.error(error.message.includes('not_open') ? 'This was already decided or withdrawn.' : 'Could not save that.');
    else toast.success(approve ? `${formatSeeds(c.seeds)} Seeds added.` : 'Declined. The member is told.');
    loadClaims();
  };

  const rulesChanged = !!settings && (rules.confirmations.trim() !== String(settings.audience_confirmations) || rules.days.trim() !== String(settings.admin_after_days));
  const saveRules = async () => {
    const next = { audience_confirmations: +rules.confirmations, admin_after_days: +rules.days };
    const { error } = await seedTable('seed_settings').update(next).eq('id', true);
    if (error) return toast.error('Could not save. Nothing was changed.');
    toast.success('Approval rules saved.');
    loadSettings();
  };

  const nameOf = (id: string | null) => (id && names[id]?.name) || 'a member';
  const now = new Date().toISOString();
  const due = claims.filter((c) => c.admin_due_at <= now);
  const waiting = claims.filter((c) => c.admin_due_at > now);

  const state = (c: SeedClaim) => {
    if (c.status === 'approved') return c.reviewer_id ? `Approved by ${nameOf(c.reviewer_id)}` : `Approved by ${c.confirmations} participants`;
    if (c.status === 'declined') return `Declined by ${nameOf(c.reviewer_id)}`;
    if (c.confirm_by === 'member') return `${nameOf(c.beneficiary_id)} has not answered yet`;
    if (c.confirm_by === 'audience') return `${c.confirmations} of ${c.confirmations_needed} confirmations, ${c.participants} took part`;
    return 'An admin confirms this activity';
  };

  const card = (c: SeedClaim) => (
    <li key={c.id} className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p><Link to={`/members/${c.user_id}`} className="font-semibold hover:text-primary">{names[c.user_id]?.name ?? 'Member'}</Link> · {c.activity_title}</p>
        <p className="font-bold text-warm">+{formatSeeds(c.seeds)} Seeds</p>
      </div>
      <p className="text-sm text-muted-foreground">{seedDate(c.happened_on)} · {state(c)}</p>
      <p className="my-3 whitespace-pre-line break-words">{c.details}</p>
      <Input aria-label="Message to the member" placeholder="Message to the member (optional)" maxLength={300} value={messages[c.id] ?? ''} onChange={(e) => setMessages((m) => ({ ...m, [c.id]: e.target.value }))} />
      <div className="mt-3 flex flex-wrap gap-2">
        {c.status !== 'approved' && <Button size="sm" disabled={reviewing !== null} onClick={() => review(c, true)}>Approve and add Seeds</Button>}
        {c.status !== 'declined' && <Button size="sm" variant="outline" disabled={reviewing !== null} onClick={() => review(c, false)}>{c.status === 'approved' ? 'Overrule and take Seeds back' : 'Decline'}</Button>}
      </div>
    </li>
  );

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-5xl px-4 pb-24 pt-28 md:px-8">{children}</main>
      <Footer />
    </div>
  );

  if (loading || (user && !profile)) return shell(<Loader2 className="mx-auto my-24 h-6 w-6 animate-spin text-muted-foreground" />);
  if (!isAdmin) {
    return shell(
      <div className="py-24 text-center">
        <h1 className="mb-2 font-display text-2xl font-bold">Admins only</h1>
        <p className="text-muted-foreground">This page is for Educatefor.Life admins.</p>
      </div>,
    );
  }

  return shell(
    <>
      <Link to="/admin" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Admin</Link>
      <h1 className="mb-2 flex items-center gap-3 font-display text-3xl font-bold"><SeedsIcon className="h-8 w-8" /> Seeds</h1>
      <p className="mb-10 text-muted-foreground">Members approve each other's Seeds. You decide when nobody answers, can overrule any decision, and set how many Seeds each activity earns.</p>

      {failed ? (
        <div className="rounded-2xl border border-border bg-card p-6">
          <p className="mb-4">Seeds could not be loaded.</p>
          <Button variant="outline" onClick={() => { loadActivities(); loadClaims(); loadSettings(); }}>Try again</Button>
        </div>
      ) : activities === null ? <Loader2 className="mx-auto my-16 h-6 w-6 animate-spin text-muted-foreground" /> : (
        <>
          <section className="mb-12">
            <h2 className="mb-4 font-display text-xl font-semibold">Needs your decision{due.length > 0 && ` (${due.length})`}</h2>
            {due.length === 0 ? <p className="text-muted-foreground">Nothing needs you right now.</p> : <ul className="space-y-3">{due.map(card)}</ul>}
          </section>

          {waiting.length > 0 && (
            <details className="mb-6">
              <summary className="cursor-pointer font-display text-lg font-semibold">Waiting for members ({waiting.length})</summary>
              <ul className="mt-4 space-y-3">{waiting.map(card)}</ul>
            </details>
          )}
          {decided.length > 0 && (
            <details className="mb-12">
              <summary className="cursor-pointer font-display text-lg font-semibold">Latest decisions ({decided.length})</summary>
              <ul className="mt-4 space-y-3">{decided.map(card)}</ul>
            </details>
          )}

          <section>
            <h2 className="mb-1 font-display text-xl font-semibold">Activities that earn Seeds</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              Members see an activity once it has a number of Seeds and is on. A change applies to new requests only.
            </p>
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <table className="block w-full md:table">
                <thead className="hidden text-left text-sm text-muted-foreground md:table-header-group">
                  <tr><th className="px-4 py-3 font-medium">Activity</th><th className="px-4 py-3 font-medium">Description</th><th className="w-28 px-4 py-3 font-medium">Seeds</th><th className="w-60 px-4 py-3 font-medium">Who approves</th><th className="w-16 px-4 py-3 font-medium">On</th></tr>
                </thead>
                <tbody className="block md:table-row-group">
                  {drafts.map((d) => {
                    const error = same(d, activities.find((a) => a.id === d.id)) ? null : problem(d);
                    const name = d.title.trim() || 'New activity';
                    return (
                      <tr key={d.key} className="block space-y-2 border-t border-border p-4 first:border-t-0 md:table-row md:p-0 md:first:border-t">
                        <td className="block align-top md:table-cell md:p-3">
                          <Input aria-label={`Name of ${name}`} placeholder="Name" maxLength={80} value={d.title} onChange={(e) => edit(d.key, { title: e.target.value })} />
                          {error && <p className="mt-1 text-[13px] text-destructive">{error}</p>}
                        </td>
                        <td className="block align-top md:table-cell md:p-3">
                          <textarea aria-label={`Description of ${name}`} placeholder="What the member did for others" rows={2} maxLength={300} value={d.description} onChange={(e) => edit(d.key, { description: e.target.value })}
                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                        </td>
                        <td className="block w-32 align-top md:table-cell md:w-28 md:p-3">
                          <Input aria-label={`Seeds for ${name}`} inputMode="numeric" placeholder="Not set" value={d.seeds} onChange={(e) => edit(d.key, { seeds: e.target.value })} />
                        </td>
                        <td className="block align-top md:table-cell md:p-3">
                          <select aria-label={`Who approves ${name}`} value={d.confirmBy} onChange={(e) => edit(d.key, { confirmBy: e.target.value as ConfirmBy })}
                            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {(Object.keys(confirmByLabels) as ConfirmBy[]).map((k) => <option key={k} value={k}>{confirmByLabels[k]}</option>)}
                          </select>
                        </td>
                        <td className="block align-top md:table-cell md:p-3">
                          <label className="flex h-10 items-center gap-2 text-sm">
                            <input type="checkbox" aria-label={`${name} is on`} className="h-4 w-4 accent-[hsl(var(--primary))]" checked={d.active} onChange={(e) => edit(d.key, { active: e.target.checked })} />
                            <span className="md:hidden">On</span>
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button disabled={saving || invalid || changed.length === 0} onClick={save}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save activities
              </Button>
              <Button variant="outline" onClick={() => setDrafts((ds) => [...ds, { key: crypto.randomUUID(), id: null, title: '', description: '', seeds: '', confirmBy: 'member', active: true }])}>
                <Plus className="mr-2 h-4 w-4" /> Add an activity
              </Button>
            </div>
          </section>

          <section className="mt-12">
            <h2 className="mb-1 font-display text-xl font-semibold">Approval rules</h2>
            <p className="mb-4 text-sm text-muted-foreground">In a small group, half of the participants is enough. A change applies to new requests only.</p>
            <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
              <label className="flex items-center gap-3">
                <Input aria-label="Confirmations a session needs" inputMode="numeric" className="w-20" value={rules.confirmations} onChange={(e) => setRules((r) => ({ ...r, confirmations: e.target.value }))} />
                <span>participants must confirm a session (1 to 100)</span>
              </label>
              <label className="flex items-center gap-3">
                <Input aria-label="Days until an admin decides" inputMode="numeric" className="w-20" value={rules.days} onChange={(e) => setRules((r) => ({ ...r, days: e.target.value }))} />
                <span>days without an answer, then an admin decides (1 to 90)</span>
              </label>
              <Button disabled={!rulesChanged || !validSettings(rules)} onClick={saveRules}>Save rules</Button>
            </div>
          </section>
        </>
      )}
    </>,
  );
};

export default AdminSeeds;
