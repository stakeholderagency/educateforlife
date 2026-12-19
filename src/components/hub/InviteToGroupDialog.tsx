import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';

type Row = { name: string; email: string };
type Sent = { name: string; email: string; status: string; created_at: string };

const STATUS: Record<string, string> = {
  invited: 'Invited', joined: 'Joined', added: 'Already a member, added', declined: 'Declined',
  already_in: 'Already in the group', already_invited: 'Already invited', unsubscribed: "Doesn't want our emails",
  bad_email: 'Email looks wrong', error: 'Could not send',
};

/** A work group's lead invites people by name and email. New people get an email; members are added directly. */
const InviteToGroupDialog = ({ groupId, groupName, onClose, onChanged }: {
  groupId: string; groupName: string; onClose: () => void; onChanged: () => void;
}) => {
  const [rows, setRows] = useState<Row[]>([{ name: '', email: '' }]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent[]>([]);

  const loadSent = async () => {
    const { data } = await supabase.from('work_group_invitations')
      .select('name, email, status, created_at').eq('team_id', groupId).order('created_at', { ascending: false }).limit(30);
    setSent(data ?? []);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadSent(); }, [groupId]);

  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const filled = rows.filter((r) => r.name.trim() || r.email.trim());

  const send = async () => {
    if (!filled.length) return toast.error('Add at least one person.');
    if (filled.some((r) => !r.name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email.trim()))) {
      return toast.error('Each person needs a name and a valid email.');
    }
    setSending(true);
    const { data, error } = await supabase.functions.invoke('hub-mail', {
      body: { action: 'invite_group', team_id: groupId, people: filled, note },
    });
    setSending(false);
    if (error) {
      let msg = 'Could not send the invitations.';
      if (error instanceof FunctionsHttpError) { try { msg = (await error.context.json())?.error ?? msg; } catch { /* keep */ } }
      return toast.error(msg);
    }
    const results = (data?.results ?? []) as { email: string; status: string }[];
    const invited = results.filter((r) => r.status === 'invited').length;
    const added = results.filter((r) => r.status === 'added').length;
    const other = results.filter((r) => !['invited', 'added'].includes(r.status));
    if (invited || added) {
      toast.success([invited && `${invited} ${invited === 1 ? 'invitation' : 'invitations'} sent`, added && `${added} ${added === 1 ? 'member' : 'members'} added`].filter(Boolean).join(', '));
    }
    other.forEach((r) => toast.message(`${r.email}: ${STATUS[r.status] ?? r.status}`));
    setRows([{ name: '', email: '' }]);
    loadSent();
    onChanged();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invite people to {groupName}</DialogTitle>
          <DialogDescription>
            Each one gets an email invitation. When they accept, they join Educatefor.Life and this group in one go.
            People who are already members are added to the group and told in the app.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1.3fr_auto] gap-2 items-end">
                <div className="space-y-1">
                  {i === 0 && <Label htmlFor={`inv-n-${i}`}>Name</Label>}
                  <Input id={`inv-n-${i}`} aria-label="Name" value={r.name} maxLength={80} onChange={(e) => set(i, { name: e.target.value })} />
                </div>
                <div className="space-y-1">
                  {i === 0 && <Label htmlFor={`inv-e-${i}`}>Email</Label>}
                  <Input id={`inv-e-${i}`} aria-label="Email" type="email" value={r.email} maxLength={254} onChange={(e) => set(i, { email: e.target.value })} />
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label="Remove this person" disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}><X className="w-4 h-4" /></Button>
              </div>
            ))}
            {rows.length < 10 && (
              <button type="button" className="inline-flex items-center gap-1 text-sm text-primary hover:underline" onClick={() => setRows([...rows, { name: '', email: '' }])}>
                <Plus className="w-4 h-4" /> Add another person
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-note">Personal note (optional)</Label>
            <Textarea id="inv-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className="resize-none"
              placeholder="Why you'd love them in the group" />
          </div>
          <p className="text-xs text-muted-foreground">Up to 20 invitations a day. Each link works for 30 days.</p>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Done</Button>
            <Button type="submit" disabled={sending}>
              {sending ? 'Sending…' : `Send ${filled.length > 1 ? `${filled.length} invitations` : 'invitation'}`}
            </Button>
          </DialogFooter>
        </form>
        {sent.length > 0 && (
          <div className="border-t border-border pt-3">
            <h3 className="text-sm font-semibold mb-1">Sent</h3>
            <ul className="text-sm divide-y divide-border">
              {sent.map((s) => (
                <li key={`${s.email}-${s.created_at}`} className="flex justify-between gap-3 py-1.5">
                  <span className="truncate">{s.name}</span>
                  <span className={s.status === 'joined' || s.status === 'added' ? 'text-primary' : 'text-muted-foreground'}>{STATUS[s.status] ?? s.status}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default InviteToGroupDialog;
