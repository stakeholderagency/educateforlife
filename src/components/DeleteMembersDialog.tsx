import { useEffect, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { memberAdminAction, type PickedMember } from '@/lib/memberDuplicates';

/** Admin: delete the selected member records, one by one, after a confirmation. */
const DeleteMembersDialog = ({ members, open, onOpenChange, onDeleted }: {
  members: PickedMember[]; open: boolean; onOpenChange: (open: boolean) => void; onDeleted: () => void;
}) => {
  const { toast } = useToast();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ name: string; error: string }[]>([]);
  useEffect(() => { if (open) { setSure(false); setFailed([]); } }, [open]);

  const accounts = members.filter((m) => m.ref.startsWith('user:')).length;
  const what = members.length === 1 ? '1 member' : `${members.length} members`;

  const run = async () => {
    setBusy(true);
    const problems: { name: string; error: string }[] = [];
    for (const m of members) {
      const { error } = await memberAdminAction({ action: 'admin_delete', member: m.ref });
      if (error) problems.push({ name: m.name, error });
    }
    setBusy(false);
    const done = members.length - problems.length;
    if (done) toast({ title: done === 1 ? '1 member deleted' : `${done} members deleted`, description: 'They are listed under Admin, Removed members.' });
    if (problems.length) setFailed(problems); else onOpenChange(false);
    if (done && !problems.length) onDeleted();
  };

  const close = () => {
    if (busy) return;
    onOpenChange(false);
    if (failed.length) onDeleted(); // some may be gone, so load the list again
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{failed.length ? 'Not everyone was deleted' : `Delete ${what}?`}</DialogTitle>
          <DialogDescription>
            {failed.length ? 'These records are still there:' : 'Their name and email stay on the list of removed members, which only admins see. They are not notified.'}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
          {failed.length ? failed.map((f, i) => (
            <li key={i} className="px-3 py-2"><span className="font-medium">{f.name}</span><span className="block text-muted-foreground">{f.error}</span></li>
          )) : members.map((m) => (
            <li key={m.ref} className="flex flex-wrap justify-between gap-x-4 px-3 py-2">
              <span>{m.name}<span className="ml-2 text-muted-foreground">{m.email || 'No email address'}</span></span>
              <span className="text-xs text-muted-foreground">{m.ref.startsWith('user:') ? 'Account' : 'Legacy, not active'}</span>
            </li>
          ))}
        </ul>
        {failed.length ? (
          <DialogFooter><Button onClick={close}>Close</Button></DialogFooter>
        ) : (
          <>
            {accounts > 0 && (
              <p className="text-sm">
                {accounts === 1 ? '1 of these has an account.' : `${accounts} of these have an account.`} Deleting an account also deletes the
                profile, chat messages, announcements, applications and Seeds of that member. If it is a duplicate, merge it instead.
              </p>
            )}
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={sure} disabled={busy} onChange={(e) => setSure(e.target.checked)} />
              I understand that this can't be undone.
            </label>
            <DialogFooter>
              <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
              <Button variant="destructive" disabled={!sure || busy} onClick={run}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />} Delete {what}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default DeleteMembersDialog;
