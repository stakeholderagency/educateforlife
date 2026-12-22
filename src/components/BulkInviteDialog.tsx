import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CheckCircle2, FlaskConical, Loader2, Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { LINK_MARK, NAME_MARK, defaultInviteBody, defaultInviteSubject } from '@/components/LegacyInviteDialog';
import { DAILY_INVITE_LIMIT } from '@/lib/memberEmails';

export interface BulkRecipient {
  id: string;
  name: string;
  first_name: string | null;
  email: string;
  invitedAt?: string;
}

interface Result {
  legacy_member_id: string;
  result: 'sent' | 'skipped' | 'failed';
  sent_at?: string;
  message?: string;
}

interface Props {
  recipients: BulkRecipient[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the members that were sent an invite, so the directory can update. */
  onSent: (sent: { id: string; sentAt: string }[]) => void;
}

const CHUNK = 10;

const errorMessage = async (error: any, fallback: string) => {
  try {
    const detail = await error?.context?.json();
    if (detail?.error) return String(detail.error);
  } catch { /* keep fallback */ }
  return fallback;
};

/** Admin-only: write one Legacy invitation and send it, personalised, to every selected member. */
const BulkInviteDialog = ({ recipients, open, onOpenChange, onSent }: Props) => {
  const { toast } = useToast();
  const [subject, setSubject] = useState(defaultInviteSubject);
  const [body, setBody] = useState(defaultInviteBody(NAME_MARK));
  const [sentToday, setSentToday] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!open) return;
    setResults(null);
    setShowAll(false);
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    supabase
      .from('member_emails' as any)
      .select('id', { count: 'exact', head: true })
      .gte('sent_at', dayStart.toISOString())
      .then(({ count }) => setSentToday(count ?? 0));
  }, [open]);

  const first = recipients[0];
  const preview = useMemo(
    () => body.split(NAME_MARK).join((first?.first_name || '').trim() || 'friend'),
    [body, first],
  );
  const alreadyInvited = recipients.filter((r) => r.invitedAt).length;
  const leftToday = sentToday === null ? null : Math.max(0, DAILY_INVITE_LIMIT - sentToday);
  const valid = subject.trim().length >= 3 && body.trim().length >= 10;
  const byId = useMemo(() => new Map(recipients.map((r) => [r.id, r])), [recipients]);

  const sendTest = async () => {
    setTesting(true);
    const { data, error } = await supabase.functions.invoke('legacy-invite', {
      body: { action: 'send_test', subject, body },
    });
    setTesting(false);
    if (error || !data?.ok) {
      toast({ title: 'Test not sent', description: await errorMessage(error, 'The test email could not be sent.'), variant: 'destructive' });
      return;
    }
    toast({ title: 'Test sent', description: `Check ${data.sent_to}. Its links do not activate anything.` });
  };

  const sendAll = async () => {
    setSending(true);
    const all: Result[] = [];
    setResults([]);
    let batchId: string | null = null;
    for (let i = 0; i < recipients.length; i += CHUNK) {
      const ids = recipients.slice(i, i + CHUNK).map((r) => r.id);
      const { data, error } = await supabase.functions.invoke('legacy-invite', {
        body: { action: 'send_bulk', legacy_member_ids: ids, subject, body, batch_id: batchId, total_count: recipients.length },
      });
      if (error || !data?.ok) {
        const message = await errorMessage(error, 'Sending stopped because of an error.');
        ids.forEach((id) => all.push({ legacy_member_id: id, result: 'failed', message }));
        // Stop here: the rest stays unsent and can be selected again.
        recipients.slice(i + CHUNK).forEach((r) => all.push({ legacy_member_id: r.id, result: 'skipped', message: 'Not sent: sending stopped' }));
        setResults([...all]);
        break;
      }
      batchId = data.batch_id;
      all.push(...(data.results as Result[]));
      setResults([...all]);
    }
    setSending(false);
    const sent = all.filter((r) => r.result === 'sent');
    onSent(sent.map((r) => ({ id: r.legacy_member_id, sentAt: r.sent_at || new Date().toISOString() })));
    toast({
      title: `${sent.length} of ${recipients.length} invites sent`,
      description: sent.length === recipients.length ? 'Delivery status appears in the directory as Brevo reports it.' : 'See the list for the ones not sent.',
    });
  };

  const done = results !== null && !sending;
  const counts = {
    sent: results?.filter((r) => r.result === 'sent').length ?? 0,
    skipped: results?.filter((r) => r.result === 'skipped').length ?? 0,
    failed: results?.filter((r) => r.result === 'failed').length ?? 0,
  };
  const notSent = results?.filter((r) => r.result !== 'sent') ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!sending) onOpenChange(o); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invite {recipients.length} selected {recipients.length === 1 ? 'member' : 'members'} to activate their Legacy account</DialogTitle>
          <DialogDescription>
            Write the email once. Each person gets their own copy through Brevo, with their first name, a personal activation link and a decline link.
          </DialogDescription>
        </DialogHeader>

        {results === null ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <Label>To</Label>
              <p className="text-sm text-foreground">
                {(showAll ? recipients : recipients.slice(0, 6)).map((r) => r.name).join(', ')}
                {!showAll && recipients.length > 6 && (
                  <button type="button" className="text-primary hover:underline ml-1" onClick={() => setShowAll(true)}>
                    and {recipients.length - 6} more
                  </button>
                )}
              </p>
              {alreadyInvited > 0 && (
                <p className="text-xs text-muted-foreground">
                  {alreadyInvited} of them were invited before. They get a new link, and their old link stops working.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="bulk-subject">Subject</Label>
              <Input id="bulk-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="bulk-body">Message</Label>
                <Textarea id="bulk-body" value={body} onChange={(e) => setBody(e.target.value)} rows={18} className="font-mono text-xs" />
                <p className="text-xs text-muted-foreground">
                  <code>{NAME_MARK}</code> becomes each person's first name. <code>{LINK_MARK}</code> on its own line becomes the
                  "Activate my Legacy account" button.
                  {!body.includes(LINK_MARK) && ' It is missing, so the button will be added at the end.'}
                </p>
              </div>
              <div className="space-y-2">
                <Label>Preview for {first?.name}</Label>
                <div className="rounded-md border border-border bg-secondary/30 p-3 text-xs whitespace-pre-wrap leading-relaxed h-[calc(18*1.5rem)] overflow-y-auto">
                  {preview.split(LINK_MARK).map((part, i, arr) => (
                    <span key={i}>
                      {part}
                      {i < arr.length - 1 && (
                        <span className="inline-block my-1 rounded-md bg-primary px-3 py-1.5 font-semibold text-primary-foreground">
                          Activate my Legacy account
                        </span>
                      )}
                    </span>
                  ))}
                  {'\n\n'}
                  <span className="text-muted-foreground">Not interested? Decline this invitation and we will remove you from our member directory.</span>
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Brevo's free plan sends up to 300 emails a day, so the site stops at {DAILY_INVITE_LIMIT} invites a day.
              {leftToday !== null && ` ${leftToday} left today.`}
              {leftToday !== null && recipients.length > leftToday && ` The last ${recipients.length - leftToday} will not be sent today.`}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              {sending ? <Loader2 className="w-5 h-5 animate-spin text-primary" /> : <CheckCircle2 className="w-5 h-5 text-emerald-500" />}
              <p className="text-sm text-foreground">
                {sending ? `Sending… ${results.length} of ${recipients.length} done` : `Done: ${counts.sent} sent`}
                {counts.skipped > 0 && `, ${counts.skipped} skipped`}
                {counts.failed > 0 && `, ${counts.failed} failed`}
              </p>
            </div>
            <div className="h-2 rounded-full bg-secondary overflow-hidden">
              <div className="h-full bg-primary transition-all" style={{ width: `${(results.length / Math.max(recipients.length, 1)) * 100}%` }} />
            </div>
            {done && notSent.length > 0 && (
              <div className="rounded-md border border-border">
                <p className="px-3 py-2 text-xs font-semibold text-foreground border-b border-border">Not sent</p>
                <ul className="max-h-60 overflow-y-auto divide-y divide-border text-xs">
                  {notSent.map((r) => (
                    <li key={r.legacy_member_id} className="px-3 py-2 flex justify-between gap-4">
                      <span className="text-foreground">{byId.get(r.legacy_member_id)?.name ?? r.legacy_member_id}</span>
                      <span className="text-muted-foreground text-right">{r.message}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {results === null ? (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button variant="outline" onClick={sendTest} disabled={!valid || testing}>
                {testing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FlaskConical className="w-4 h-4 mr-2" />}
                Send a test to me
              </Button>
              <Button variant="hero" onClick={sendAll} disabled={!valid || recipients.length === 0}>
                <Send className="w-4 h-4 mr-2" />
                Send to {recipients.length} {recipients.length === 1 ? 'member' : 'members'}
              </Button>
            </>
          ) : (
            <Button onClick={() => onOpenChange(false)} disabled={sending}>Close</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default BulkInviteDialog;
