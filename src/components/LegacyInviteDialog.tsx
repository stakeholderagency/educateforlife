import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

export const LINK_MARK = '{{activation_link}}';
export const NAME_MARK = '{{first_name}}';

export const defaultInviteSubject = 'Your Legacy membership at Educatefor.Life is ready to activate';

export const defaultInviteBody = (firstName: string) => `Dear ${firstName || 'friend'},

You were one of the early members of the Educatefor.Life community, and we have not forgotten. We have now moved to our own custom-built community platform at educatefor.life, and we would love to have you with us.

As a Legacy member, your account comes with lifelong privileges, as our thank-you for being part of the community from the start.

Your profile is already waiting for you. Click the link below to activate your Legacy account. You can then review and update your details, such as your email address, photo and bio, or simply keep what we already have on file.

${LINK_MARK}

This link is personal to you, so please do not forward it. It stays valid for 60 days.

Warm regards,
The Educatefor.Life team`;

interface Props {
  legacyId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: (legacyId: string, sentAt: string) => void;
}

/** Admin-only: edit and send the Legacy activation invite for one legacy member. */
const LegacyInviteDialog = ({ legacyId, open, onOpenChange, onSent }: Props) => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [recipient, setRecipient] = useState<{ name: string; email: string | null } | null>(null);
  const [subject, setSubject] = useState(defaultInviteSubject);
  const [body, setBody] = useState('');

  useEffect(() => {
    if (!open || !legacyId) return;
    setLoading(true);
    setRecipient(null);
    // Admins can read legacy_members (RLS "Admins can manage legacy members").
    supabase
      .from('legacy_members')
      .select('email, first_name, last_name, display_name')
      .eq('id', legacyId)
      .maybeSingle()
      .then(({ data }) => {
        const l = data as any;
        const name = l?.display_name || [l?.first_name, l?.last_name].filter(Boolean).join(' ') || 'Legacy member';
        setRecipient({ name, email: l?.email ?? null });
        setSubject(defaultInviteSubject);
        setBody(defaultInviteBody(l?.first_name || ''));
        setLoading(false);
      });
  }, [open, legacyId]);

  const send = async () => {
    if (!legacyId) return;
    setSending(true);
    const { data, error } = await supabase.functions.invoke('legacy-invite', {
      body: { action: 'send', legacy_member_id: legacyId, subject, body },
    });
    setSending(false);
    if (error || !data?.ok) {
      let message = 'The invite could not be sent.';
      try {
        const detail = await (error as any)?.context?.json();
        if (detail?.error) message = detail.error;
      } catch { /* keep the generic message */ }
      toast({ title: 'Invite not sent', description: message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Invite sent', description: `Sent to ${recipient?.email}.` });
    onSent(legacyId, data.sent_at);
    onOpenChange(false);
  };

  const missingLink = !body.includes(LINK_MARK);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invite to activate Legacy account</DialogTitle>
          <DialogDescription>
            Edit the email below, then send it. It goes out through Brevo with a personal activation link.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <Label>To</Label>
              <p className="text-sm text-foreground">
                {recipient?.name}{' '}
                <span className="text-muted-foreground">&lt;{recipient?.email || 'no email on file'}&gt;</span>
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-subject">Subject</Label>
              <Input id="invite-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-body">Message</Label>
              <Textarea id="invite-body" value={body} onChange={(e) => setBody(e.target.value)} rows={16} className="font-mono text-xs" />
              <p className="text-xs text-muted-foreground">
                <code>{LINK_MARK}</code> on its own line becomes an "Activate my Legacy account" button with the member's personal link.
                {missingLink && ' It is missing, so the button will be added at the end.'}
              </p>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={sending}>Cancel</Button>
          <Button
            variant="hero"
            onClick={send}
            disabled={loading || sending || !recipient?.email || subject.trim().length < 3 || body.trim().length < 10}
          >
            {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
            Send invite
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default LegacyInviteDialog;
