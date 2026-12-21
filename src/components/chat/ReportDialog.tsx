import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { REPORT_REASONS } from '@/lib/chat';

/** Report a message to the admins. The author is not told who reported it. */
const ReportDialog = ({ messageId, onClose }: { messageId: string; onClose: () => void }) => {
  const [reason, setReason] = useState<string>('harassment');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('report_chat_message', { _message_id: messageId, _reason: reason, _note: note || null });
    setBusy(false);
    if (error) return toast.error('Could not send the report.');
    toast.success('Thank you. An admin will look at it.');
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Report this message</DialogTitle>
          <DialogDescription>Admins see the message and your reason. The author is not told who reported it.</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          {REPORT_REASONS.map((r) => (
            <label key={r.value} className="flex items-center gap-2.5 text-sm">
              <input type="radio" name="report-reason" className="accent-primary" checked={reason === r.value} onChange={() => setReason(r.value)} />
              {r.label}
            </label>
          ))}
        </fieldset>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} placeholder="Anything admins should know (optional)" />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={send} disabled={busy}>Send report</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ReportDialog;
