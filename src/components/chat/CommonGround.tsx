import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Handshake, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { sayHiOpener } from '@/lib/chat';
import ReasonChips from './ReasonChips';

/**
 * "What you have in common" with one member, plus one-click chat and connect.
 * Opens on hover (computer) or tap (phone). Reasons come from the profiles only.
 */
const CommonGround = ({ userId, name, children, opener = false }: {
  userId: string; name: string; children: React.ReactNode; opener?: boolean;
}) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [reasons, setReasons] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const first = name.split(' ')[0];

  const load = async () => {
    if (reasons !== null) return;
    const { data } = await supabase.rpc('match_members', { _purpose: 'pair', _other: userId, _limit: 1 });
    setReasons(data?.[0]?.reasons ?? []);
  };

  const chat = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('open_direct_chat', { _other: userId });
    setBusy(false);
    if (error || !data) return toast.error(/20 new/.test(error?.message ?? '') ? 'You can start at most 20 new conversations a day.' : 'Could not open a conversation.');
    const text = opener ? sayHiOpener(first, reasons ?? []) : '';
    navigate(`/chat/${data}${text ? `?draft=${encodeURIComponent(text)}` : ''}`);
  };

  const connect = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('send_chat_invite', {
      _kind: 'connect', _to: userId, _reasons: (reasons ?? []).filter((r) => !r.startsWith('Active')).slice(0, 3), _note: null,
    });
    setBusy(false);
    if (error) return toast.error(/already connected/.test(error.message) ? `You are already connected with ${first}.`
      : /already invited/.test(error.message) ? 'There is already an invitation waiting.' : 'Could not send the invitation.');
    toast.success(`Invitation sent. ${first} decides whether to connect.`);
    navigate(`/chat/${data}`);
  };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) load(); }}>
      <PopoverPrimitive.Trigger asChild
        onMouseEnter={() => { if (window.matchMedia('(hover: hover)').matches) { setOpen(true); load(); } }}>
        {children}
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content sideOffset={6} collisionPadding={12}
          onMouseLeave={() => { if (window.matchMedia('(hover: hover)').matches) setOpen(false); }}
          className="z-50 w-72 rounded-xl border border-border bg-popover p-4 text-sm shadow-xl">
          <p className="font-display font-semibold">{name}</p>
          <p className="mt-2 text-xs uppercase tracking-wide text-muted-foreground">What you have in common</p>
          <div className="mt-1.5">
            {reasons === null ? <span className="text-muted-foreground">Looking…</span>
              : reasons.length ? <ReasonChips reasons={reasons} max={4} />
              : <span className="text-muted-foreground">Nothing obvious yet. A great reason to say hi!</span>}
          </div>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={chat} disabled={busy}><MessageCircle className="mr-1.5 h-4 w-4" /> {opener ? 'Say hi' : 'Chat'}</Button>
            <Button size="sm" variant="outline" onClick={connect} disabled={busy}><Handshake className="mr-1.5 h-4 w-4" /> Connect</Button>
          </div>
          <button className="mt-3 text-xs text-primary hover:underline" onClick={() => navigate(`/members/${userId}`)}>View profile</button>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
};

export default CommonGround;
