import { useEffect, useState } from 'react';
import { Loader2, Merge } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { memberAdminAction, type MemberRef, type PickedMember } from '@/lib/memberDuplicates';

interface Row extends PickedMember {
  first_name: string | null; last_name: string | null; display_name: string | null;
  headline: string | null; bio: string | null; avatar_url: string | null;
  location_city: string | null; location_country: string | null; join_date: string | null;
}

const COLUMNS = 'first_name, last_name, display_name, headline, bio, avatar_url, location_city, location_country, join_date';
const isAccount = (r: { ref: MemberRef }) => r.ref.startsWith('user:');

// The details an admin chooses between when the records differ (admin_merge_members knows these names).
const DETAILS: { key: string; label: string; value: (r: Row) => string }[] = [
  {
    key: 'name', label: 'Name', value: (r) => {
      const full = [r.first_name, r.last_name].map((x) => x?.trim()).filter(Boolean).join(' ');
      const shown = r.display_name?.trim();
      return shown && shown !== full ? (full ? `${full} (shown as ${shown})` : shown) : full;
    },
  },
  { key: 'photo', label: 'Photo', value: (r) => r.avatar_url || '' },
  { key: 'headline', label: 'Headline', value: (r) => r.headline?.trim() || '' },
  { key: 'bio', label: 'Bio', value: (r) => r.bio?.trim() || '' },
  { key: 'location', label: 'Location', value: (r) => [r.location_city, r.location_country].map((x) => x?.trim()).filter(Boolean).join(', ') },
];

const Option = ({ name, checked, disabled, onChange, children }: {
  name: string; checked: boolean; disabled?: boolean; onChange: () => void; children: React.ReactNode;
}) => (
  <label className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${checked ? 'border-primary bg-primary/5' : 'border-border'} ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
    <input type="radio" name={name} className="mt-1 h-4 w-4 shrink-0 accent-primary" checked={checked} disabled={disabled} onChange={onChange} />
    <span className="min-w-0 flex-1 break-words">{children}</span>
  </label>
);

/** Admin: merge 2 to 5 records of the same person into one. */
const MergeMembersDialog = ({ members, open, onOpenChange, onMerged }: {
  members: PickedMember[]; open: boolean; onOpenChange: (open: boolean) => void; onMerged: () => void;
}) => {
  const { toast } = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [keep, setKeep] = useState<MemberRef | null>(null);
  const [email, setEmail] = useState('');
  const [choices, setChoices] = useState<Record<string, MemberRef>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const chooseKeep = (r: Row, all: Row[]) => {
    setKeep(r.ref);
    setEmail(r.email || all.find((x) => x.email)?.email || '');
    setChoices({});
  };

  useEffect(() => {
    if (!open) return;
    let current = true;
    setRows(null); setLoadError(false); setError('');
    const ids = (kind: string) => members.filter((m) => m.ref.startsWith(kind)).map((m) => m.ref.split(':')[1]);
    (async () => {
      const [accounts, legacy, logins] = await Promise.all([
        supabase.from('profiles').select(`user_id, ${COLUMNS}`).in('user_id', ids('user:')),
        supabase.from('legacy_members').select(`id, email, ${COLUMNS}`).in('id', ids('legacy:')),
        supabase.rpc('admin_member_emails'),
      ]);
      if (!current) return;
      const found = members.flatMap((m): Row[] => {
        const id = m.ref.split(':')[1];
        const p = accounts.data?.find((x) => x.user_id === id);
        const l = legacy.data?.find((x) => x.id === id);
        const address = p ? logins.data?.find((x) => x.user_id === id)?.email : l?.email;
        const row = p ?? l;
        return row ? [{ ...m, ...row, email: address?.trim().toLowerCase() || undefined }] : [];
      });
      if (accounts.error || legacy.error || logins.error || found.length !== members.length) { setLoadError(true); return; }
      setRows(found);
      chooseKeep(found.find(isAccount) ?? found[0], found);
    })();
    return () => { current = false; };
    // The selection can't change while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const kept = rows?.find((r) => r.ref === keep);
  const ordered = rows && kept ? [kept, ...rows.filter((r) => r !== kept)] : [];
  const hasAccount = !!rows?.some(isAccount);
  const emails = [...new Set(ordered.map((r) => r.email).filter(Boolean) as string[])];
  // One option per different value; the kept record's own comes first and is the default.
  const differing = DETAILS.map((d) => {
    const options: { ref: MemberRef; text: string }[] = [];
    ordered.forEach((r) => {
      const text = d.value(r);
      if (text && !options.some((o) => o.text === text)) options.push({ ref: r.ref, text });
    });
    return { ...d, options };
  }).filter((d) => d.options.length > 1);
  const chosen = (d: { key: string; options: { ref: MemberRef }[] }) => choices[d.key] ?? d.options[0].ref;

  const run = async () => {
    if (!kept) return;
    setBusy(true); setError('');
    const res = await memberAdminAction({
      action: 'admin_merge', keep: kept.ref, others: ordered.slice(1).map((r) => r.ref), email,
      choices: Object.fromEntries(differing.map((d) => [d.key, chosen(d)])),
    });
    setBusy(false);
    if (res.error) { setError(res.error); return; }
    toast({ title: 'Members merged', description: res.warning ?? `One record is left, with ${email || 'no email address'}.` });
    onOpenChange(false);
    onMerged();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Merge {members.length} records into one</DialogTitle>
          <DialogDescription>
            For records of the same person. What the kept record lacks is filled in from the others, and the others are removed.
          </DialogDescription>
        </DialogHeader>

        {loadError ? (
          <p className="py-8 text-center text-sm text-muted-foreground">These records could not be loaded. Close this window, reload the page and try again.</p>
        ) : !rows || !kept ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-6">
            <fieldset className="space-y-2" disabled={busy}>
              <legend className="mb-2 font-display font-semibold">Which record stays?</legend>
              {hasAccount && rows.some((r) => !isAccount(r)) && (
                <p className="text-xs text-muted-foreground">A record with an account always stays, so the member can still sign in.</p>
              )}
              {rows.map((r) => (
                <Option key={r.ref} name="keep" checked={r.ref === keep} disabled={hasAccount && !isAccount(r)} onChange={() => chooseKeep(r, rows)}>
                  <span className="font-medium">{r.name}</span>
                  <span className="block text-muted-foreground">
                    {isAccount(r) ? 'Has an account' : 'Legacy, not active'} · {r.email || 'no email address'}
                    {r.join_date && ` · joined ${new Date(r.join_date).toLocaleDateString()}`}
                  </span>
                </Option>
              ))}
            </fieldset>

            {emails.length > 1 && (
              <fieldset className="space-y-2" disabled={busy}>
                <legend className="mb-2 font-display font-semibold">Which email address?</legend>
                {emails.map((e) => (
                  <Option key={e} name="email" checked={e === email} onChange={() => setEmail(e)}>{e}</Option>
                ))}
                {isAccount(kept) && kept.email !== email && (
                  <p className="text-xs text-muted-foreground">The member signs in with this address from now on. They are not notified, so let them know.</p>
                )}
              </fieldset>
            )}

            {differing.map((d) => (
              <fieldset key={d.key} className="space-y-2" disabled={busy}>
                <legend className="mb-2 font-display font-semibold">{d.label}</legend>
                {d.options.map((o) => (
                  <Option key={o.ref} name={d.key} checked={chosen(d) === o.ref} onChange={() => setChoices((c) => ({ ...c, [d.key]: o.ref }))}>
                    {d.key === 'photo' ? (
                      <Avatar className="h-14 w-14">
                        <AvatarImage src={o.text} alt={`Photo from ${rows.find((r) => r.ref === o.ref)?.email || 'this record'}`} />
                        <AvatarFallback>?</AvatarFallback>
                      </Avatar>
                    ) : <span className="line-clamp-4">{o.text}</span>}
                  </Option>
                ))}
              </fieldset>
            ))}

            <p className="text-sm text-muted-foreground">
              {hasAccount
                ? 'Chat messages, groups, events, applications and Seeds of the removed accounts move to the one that stays. '
                : ''}
              Legacy invites already sent to a removed record stop working. This can't be undone.
            </p>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="hero" disabled={!kept || busy} onClick={run}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Merge className="mr-2 h-4 w-4" />} Merge into one
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default MergeMembersDialog;
