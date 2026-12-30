import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import Navbar from '@/components/Navbar';
import TagField from '@/components/TagField';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { useContributeActivities } from '@/hooks/useContributeActivities';
import { skills as SKILLS } from '@/data/skills';
import { supabase } from '@/integrations/supabase/client';
import type { TablesUpdate } from '@/integrations/supabase/types';
import { HELP_WAYS, HERE_FOR } from '@/lib/chat';
import { isSafeUrl } from '@/lib/url-utils';
import { CONTRIBUTE_NOTE_MAX, WELCOME_QUESTIONS as Q } from '@/lib/welcome';

// Every value on the form is text or a list of texts, so changes are easy to compare.
type Form = Record<string, string | string[]>;
type Interest = { id?: string; interest: string; category: string };

const SHARED_TEXT = ['first_name', 'last_name', 'display_name', 'headline', 'bio', 'location_city', 'location_country',
  'join_date', 'referrer_name', 'referrer_email', 'avatar_url'];
const PROFILE_TEXT = [...SHARED_TEXT, 'phone', 'mission_statement', 'looking_for', 'offering', 'linkedin_url', 'website_url', 'contribute_note'];
// NOT NULL lists, and lists that may be empty (saved as null).
const PROFILE_LISTS = ['here_for', 'goals', 'growing_skills', 'help_ways', 'seeking', 'offers', 'contribute_activities'];
const NULLABLE_LISTS = ['member_type', 'skills'];
const WORK_TEXT = ['work_type', 'organization_name', 'organization_domain', 'role_title', 'description'];

const MEMBER_TYPES = [
  { value: 'entrepreneur', label: 'Entrepreneur / Startup Founder' },
  { value: 'academic', label: 'Academic / Researcher' },
  { value: 'learner', label: 'Lifelong Learner' },
  { value: 'professional', label: 'Professional / Practitioner' },
];
const WORK_TYPES = [
  { value: 'startup', label: 'Startup' },
  { value: 'academic_institution', label: 'Academic Institution' },
  { value: 'organization', label: 'Organization / Company' },
  { value: 'independent', label: 'Independent / Freelance' },
  { value: 'other', label: 'Other' },
];
const INTEREST_TYPES = ['passion', 'learning', 'expertise', 'seeking'];
const SELECT = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';

const pick = (row: Record<string, unknown> | null, texts: string[], lists: string[] = []): Form => ({
  ...Object.fromEntries(texts.map((k) => [k, (row?.[k] as string | null) ?? ''])),
  ...Object.fromEntries(lists.map((k) => [k, (row?.[k] as string[] | null) ?? []])),
});

/** Only what the admin changed, so an edit the member makes meanwhile is not overwritten. */
const changes = (before: Form, after: Form) => Object.fromEntries(
  Object.entries(after)
    .filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k]))
    .map(([k, v]) => {
      if (Array.isArray(v)) return [k, v.length || !NULLABLE_LISTS.includes(k) ? v : null];
      return [k, v.trim() || null];
    }),
);

const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section className="space-y-4 rounded-xl border border-border bg-card p-6">
    <div>
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
    {children}
  </section>
);

const Chips = ({ label, options, value, onChange }: {
  label: string; options: readonly { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void;
}) => (
  <fieldset>
    <legend className="mb-2 text-sm font-medium">{label}</legend>
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={o.value} type="button" aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
            className={`rounded-full border px-3 py-1 text-sm ${on ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  </fieldset>
);

/**
 * Admins edit any member: /admin/members/:userId (account) and /admin/members/legacy/:legacyId
 * (no account yet). The email goes through the member-account function, the rest straight to the
 * tables (RLS). The matching consent is the member's own and can't be changed here.
 */
const AdminEditMember = () => {
  const { userId, legacyId } = useParams();
  const isLegacy = !!legacyId;
  const { user, loading, isAdmin, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const back = isLegacy ? `/members/legacy/${legacyId}` : `/members/${userId}`;

  const { activities } = useContributeActivities(true);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  const [before, setBefore] = useState<Form>({});
  const [form, setForm] = useState<Form>({});
  const [workId, setWorkId] = useState<string | null>(null);
  const [workBefore, setWorkBefore] = useState<Form>({});
  const [work, setWork] = useState<Form>({});
  const [interestsBefore, setInterestsBefore] = useState<Interest[]>([]);
  const [interests, setInterests] = useState<Interest[]>([]);
  const [newInterest, setNewInterest] = useState('');
  const [interestType, setInterestType] = useState('passion');
  const [emailBefore, setEmailBefore] = useState('');
  const [email, setEmail] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!loading && !user) navigate('/auth', { replace: true }); }, [loading, user, navigate]);

  useEffect(() => {
    if (!isAdmin) return;
    let current = true;
    setState('loading');
    (async () => {
      if (legacyId) {
        const { data, error } = await supabase.from('legacy_members').select('*').eq('id', legacyId).maybeSingle();
        if (!current) return;
        if (error || !data) { setState(error ? 'failed' : 'missing'); return; }
        const f = pick(data, SHARED_TEXT, ['member_type']);
        setBefore(f); setForm(f);
        setEmailBefore((data.email ?? '').trim().toLowerCase()); setEmail(data.email ?? '');
        setState('ready');
        return;
      }
      const id = userId!;
      const [p, a, w, i] = await Promise.all([
        supabase.from('profiles').select('*').eq('user_id', id).maybeSingle(),
        supabase.rpc('admin_member_account', { _user_id: id }),
        // The same entry the member edits in their own profile form.
        supabase.from('member_work').select('*').eq('user_id', id)
          .order('is_current', { ascending: false }).order('created_at', { ascending: true }).limit(1),
        supabase.from('member_interests').select('id, interest, category').eq('user_id', id),
      ]);
      if (!current) return;
      if (p.error || a.error || w.error || i.error) { setState('failed'); return; }
      if (!p.data) { setState('missing'); return; }
      const f = pick(p.data, PROFILE_TEXT, [...PROFILE_LISTS, ...NULLABLE_LISTS]);
      setBefore(f); setForm(f);
      const entry = w.data?.[0] ?? null;
      const wf = { ...pick(entry, WORK_TEXT), work_type: entry?.work_type ?? 'startup' };
      setWorkId(entry?.id ?? null); setWorkBefore(wf); setWork(wf);
      setInterestsBefore(i.data ?? []); setInterests(i.data ?? []);
      const e = a.data?.[0]?.email ?? '';
      setEmailBefore(e.toLowerCase()); setEmail(e);
      setState('ready');
    })();
    return () => { current = false; };
  }, [isAdmin, userId, legacyId]);

  useEffect(() => {
    if (state === 'ready' && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [state, hash]);

  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const text = (k: string) => (form[k] as string) ?? '';
  const list = (k: string) => (form[k] as string[]) ?? [];
  const set = (k: string, v: string | string[]) => setForm((f) => ({ ...f, [k]: v }));
  const setW = (k: string, v: string) => setWork((f) => ({ ...f, [k]: v }));

  const field = (k: string, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-2">
      <Label htmlFor={`m-${k}`}>{label}</Label>
      <Input id={`m-${k}`} value={text(k)} onChange={(e) => set(k, e.target.value)} {...props} />
    </div>
  );
  const area = (k: string, label: string, rows = 3) => (
    <div className="space-y-2">
      <Label htmlFor={`m-${k}`}>{label}</Label>
      <Textarea id={`m-${k}`} rows={rows} value={text(k)} onChange={(e) => set(k, e.target.value)} />
    </div>
  );

  const nextEmail = email.trim().toLowerCase();
  const emailChanged = nextEmail !== emailBefore;

  const choosePhoto = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Please choose an image file.'); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error('Please choose an image under 5 MB.'); return; }
    setPhoto(file);
  };

  const addInterest = () => {
    const t = newInterest.trim();
    if (!t) return;
    setInterests([...interests, { interest: t, category: interestType }]);
    setNewInterest('');
  };

  const save = async () => {
    if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) { toast.error('Please enter a valid email address.'); return; }
    for (const [k, label] of [['linkedin_url', 'LinkedIn'], ['website_url', 'Website']]) {
      if (text(k).trim() && !isSafeUrl(text(k).trim())) { toast.error(`${label} must start with http:// or https://`); return; }
    }
    const workChanged = JSON.stringify(work) !== JSON.stringify(workBefore);
    const hasOrg = !!(work.organization_name as string | undefined)?.trim();
    if (!isLegacy && workChanged && !hasOrg && (work.role_title || work.description || work.organization_domain)) {
      toast.error('Please add the name of the organization, or clear all work fields.');
      return;
    }
    setSaving(true);
    try {
      // The email first: it is the one most likely to be refused (already in use).
      if (emailChanged) {
        const { error } = await supabase.functions.invoke('member-account', {
          body: { action: 'admin_set_email', email: nextEmail, ...(isLegacy ? { legacy_member_id: legacyId } : { user_id: userId }) },
        });
        if (error) {
          let message = 'The email address could not be changed. Nothing was saved.';
          try {
            const detail = await (error as { context?: Response }).context?.json();
            if (detail?.error) message = `${detail.error} Nothing was saved.`;
          } catch { /* keep the generic message */ }
          toast.error(message);
          return;
        }
        setEmailBefore(nextEmail);
      }

      const patch: Record<string, unknown> = changes(before, form);
      if (photo) {
        const ext = (photo.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `${isLegacy ? `legacy/${legacyId}` : userId}/admin-${Date.now()}.${ext}`;
        const { error } = await supabase.storage.from('avatars').upload(path, photo);
        if (error) { toast.error('The photo could not be uploaded. The other changes to the profile were not saved.'); return; }
        patch.avatar_url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
      }
      if (!isLegacy && ('first_name' in patch || 'last_name' in patch)) {
        patch.full_name = [text('first_name').trim(), text('last_name').trim()].filter(Boolean).join(' ') || null;
      }

      if (Object.keys(patch).length) {
        // select() because a row the policies hide is skipped without an error.
        const { data, error } = isLegacy
          ? await supabase.from('legacy_members').update(patch as TablesUpdate<'legacy_members'>).eq('id', legacyId!).select('id')
          : await supabase.from('profiles').update(patch as TablesUpdate<'profiles'>).eq('user_id', userId!).select('id');
        if (error || !data?.length) {
          toast.error(`${emailChanged ? 'The email address was changed, but the' : 'The'} other changes could not be saved. Please try again.`);
          return;
        }
      }

      const failed: string[] = [];
      if (!isLegacy) {
        if (workChanged) {
          const fields = {
            ...Object.fromEntries(WORK_TEXT.map((k) => [k, (work[k] as string).trim() || null])),
          } as { work_type: 'startup'; organization_name: string };
          const { error } = hasOrg
            ? workId
              ? await supabase.from('member_work').update(fields).eq('id', workId)
              : await supabase.from('member_work').insert({ user_id: userId!, ...fields })
            : workId
              ? await supabase.from('member_work').delete().eq('id', workId)
              : { error: null };
          if (error) failed.push('work');
        }
        const added = interests.filter((x) => !x.id);
        const removed = interestsBefore.filter((b) => !interests.some((x) => x.id === b.id)).map((b) => b.id!);
        if (added.length) {
          const { error } = await supabase.from('member_interests')
            .insert(added.map((x) => ({ user_id: userId!, interest: x.interest, category: x.category as 'passion' })));
          if (error) failed.push('interests');
        }
        if (removed.length) {
          const { error } = await supabase.from('member_interests').delete().in('id', removed);
          if (error && !failed.includes('interests')) failed.push('interests');
        }
      }

      if (userId === user?.id) await refreshProfile();
      if (failed.length) {
        toast.error(`Saved, except the ${failed.join(' and ')}. Please check the profile and try again.`);
      } else {
        toast.success('Member updated');
      }
      navigate(back);
    } finally {
      setSaving(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-3xl px-6 pb-24 pt-28">{children}</main>
    </div>
  );
  const notice = (title: string, body: string) => shell(
    <div className="py-24 text-center">
      <h1 className="mb-2 font-display text-2xl font-bold">{title}</h1>
      <p className="text-muted-foreground">{body}</p>
    </div>,
  );

  if (loading || (user && !profile) || (isAdmin && state === 'loading')) {
    return shell(<div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>);
  }
  if (!isAdmin) return notice('Admins only', 'This area is for Educatefor.Life admins.');
  if (state === 'missing') return notice('Member not found', 'They may have activated their account, or left the community.');
  if (state === 'failed') return notice('Could not load this member', 'Please reload the page to try again.');

  const name = text('display_name') || `${text('first_name')} ${text('last_name')}`.trim() || 'Member';

  return shell(
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div>
        <Link to={back} className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to profile
        </Link>
        <h1 className="font-display text-3xl font-bold">Edit {name}</h1>
        <p className="mt-1 text-muted-foreground">
          {isLegacy ? 'Legacy member, no account yet. These details move into their profile when they activate.' : 'You are editing this profile as an admin.'}
        </p>
      </div>

      <Section title="Email address">
        <div className="space-y-2">
          <Label htmlFor="m-email">Email</Label>
          <Input id="m-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          <p className="text-xs text-muted-foreground">
            {isLegacy
              ? 'Their Legacy invite goes to this address. If you change it, an invite you already sent stops working, so send a new one.'
              : 'They sign in with this address. A change works at once, without a confirmation email, so let the member know.'}
          </p>
        </div>
      </Section>

      <Section title="Profile">
        <div className="flex items-center gap-4">
          <Avatar className="h-20 w-20 border-2 border-primary/30">
            <AvatarImage src={preview || text('avatar_url') || '/default-avatar.svg'} alt="" />
            <AvatarFallback>{name.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="m-photo">Photo</Label>
            <Input id="m-photo" type="file" accept="image/*" onChange={(e) => choosePhoto(e.target.files?.[0])} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('first_name', 'First name')}
          {field('last_name', 'Last name')}
        </div>
        {field('display_name', 'Display name')}
        {field('headline', 'Headline')}
        {area('bio', 'Short bio')}
        <div className="grid gap-4 sm:grid-cols-2">
          {field('location_city', 'City')}
          {field('location_country', 'Country')}
        </div>
        <Chips label="Member type" options={MEMBER_TYPES} value={list('member_type')} onChange={(v) => set('member_type', v)} />
        <div className="grid gap-4 sm:grid-cols-2">
          {field('join_date', 'Joined', { type: 'date' })}
          {!isLegacy && field('phone', 'Phone', { type: 'tel' })}
          {field('referrer_name', 'Referred by')}
          {field('referrer_email', 'Referrer email', { type: 'email' })}
        </div>
      </Section>

      {!isLegacy && (
        <>
          <Section title="Current work">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="w-type">Type</Label>
                <select id="w-type" className={SELECT} value={work.work_type as string} onChange={(e) => setW('work_type', e.target.value)}>
                  {WORK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              {[['organization_name', 'Organization'], ['role_title', 'Role / title'], ['organization_domain', 'Website']].map(([k, label]) => (
                <div key={k} className="space-y-2">
                  <Label htmlFor={`w-${k}`}>{label}</Label>
                  <Input id={`w-${k}`} value={(work[k] as string) ?? ''} onChange={(e) => setW(k, e.target.value)} />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <Label htmlFor="w-description">Description</Label>
              <Textarea id="w-description" rows={3} value={(work.description as string) ?? ''} onChange={(e) => setW('description', e.target.value)} />
            </div>
          </Section>

          <Section title="Interests, skills and links">
            <div className="space-y-2">
              <Label htmlFor="m-interest">Interests</Label>
              <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                <Input id="m-interest" value={newInterest} placeholder="Add an interest" onChange={(e) => setNewInterest(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addInterest(); } }} />
                <select aria-label="Kind of interest" className={`${SELECT} sm:w-36`} value={interestType} onChange={(e) => setInterestType(e.target.value)}>
                  {INTEREST_TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
                </select>
                <Button type="button" variant="outline" onClick={addInterest}>Add</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {interests.map((x, i) => (
                  <span key={x.id ?? `new-${i}`} className="inline-flex items-center gap-1 rounded-xl bg-secondary px-2.5 py-0.5 text-xs">
                    <span className="opacity-60">{x.category}:</span> {x.interest}
                    <button type="button" aria-label={`Remove ${x.interest}`} className="px-1 hover:text-destructive"
                      onClick={() => setInterests(interests.filter((_, j) => j !== i))}>×</button>
                  </span>
                ))}
              </div>
            </div>
            <TagField id="m-skills" label="Skills" max={50} value={list('skills')} onChange={(v) => set('skills', v)} placeholder="Add a skill" />
            {area('mission_statement', 'Mission / purpose')}
            {area('looking_for', 'Looking for', 2)}
            {area('offering', 'Can offer', 2)}
            <div className="grid gap-4 sm:grid-cols-2">
              {field('linkedin_url', 'LinkedIn', { placeholder: 'https://' })}
              {field('website_url', 'Website', { placeholder: 'https://' })}
            </div>
          </Section>

          <div id="answers" className="scroll-mt-24">
            <Section title="Onboarding answers" hint="Whether they are suggested to fellow members (question 6) is the member's own consent, so only they can change it.">
              <Chips label={Q.hereFor} options={HERE_FOR} value={list('here_for')} onChange={(v) => set('here_for', v)} />
              <TagField id="m-goals" label={Q.goals} max={6} maxChars={120} value={list('goals')} onChange={(v) => set('goals', v)} placeholder="Add a goal" />
              <div className="space-y-2">
                <Label htmlFor="m-growing">{Q.growing} (up to 5)</Label>
                <select id="m-growing" className={SELECT} value="" disabled={list('growing_skills').length >= 5}
                  onChange={(e) => { if (e.target.value) set('growing_skills', [...list('growing_skills'), e.target.value]); }}>
                  <option value="">Choose a skill to add</option>
                  {SKILLS.filter((s) => !list('growing_skills').includes(s.name)).map((s) => <option key={s.slug} value={s.name}>{s.name}</option>)}
                </select>
                <div className="flex flex-wrap gap-2">
                  {list('growing_skills').map((s) => (
                    <span key={s} className="inline-flex items-center gap-1 rounded-xl bg-secondary px-2.5 py-0.5 text-xs">
                      {s}
                      <button type="button" aria-label={`Remove ${s}`} className="px-1 hover:text-destructive"
                        onClick={() => set('growing_skills', list('growing_skills').filter((x) => x !== s))}>×</button>
                    </span>
                  ))}
                </div>
              </div>
              <Chips label={Q.help} options={HELP_WAYS} value={list('help_ways')} onChange={(v) => set('help_ways', v)} />
              <TagField id="m-seeking" label="Something specific they are looking for" max={8} value={list('seeking')} onChange={(v) => set('seeking', v)} placeholder="Add something" />
              <TagField id="m-offers" label={Q.offers} max={8} value={list('offers')} onChange={(v) => set('offers', v)} placeholder="Add something" />
            </Section>
          </div>

          <div id="contribute" className="scroll-mt-24">
            <Section title="How they would like to contribute" hint="From the last step of profile setup. The activities are the ones that earn Seeds.">
              <Chips label="Activities" options={(activities ?? []).map((a) => ({ value: a.id, label: a.title }))}
                value={list('contribute_activities')} onChange={(v) => set('contribute_activities', v)} />
              <div className="space-y-2">
                <Label htmlFor="m-contribute_note">In their own words</Label>
                <Textarea id="m-contribute_note" rows={3} maxLength={CONTRIBUTE_NOTE_MAX} value={text('contribute_note')}
                  onChange={(e) => set('contribute_note', e.target.value)} />
              </div>
            </Section>
          </div>
        </>
      )}

      <div className="sticky bottom-20 flex justify-end gap-3 rounded-xl border border-border bg-background/95 p-3 md:bottom-4">
        <Button type="button" variant="ghost" disabled={saving} onClick={() => navigate(back)}>Cancel</Button>
        <Button type="submit" variant="hero" disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save changes
        </Button>
      </div>
    </form>,
  );
};

export default AdminEditMember;
