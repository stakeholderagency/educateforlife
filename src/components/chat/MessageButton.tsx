import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';

/** Opens (or finds) the one-to-one conversation with a member. */
const MessageButton = ({ userId, label = 'Message' }: { userId: string; label?: string }) => {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('open_direct_chat', { _other: userId });
    setBusy(false);
    if (error || !data) {
      return toast.error(/blocked/.test(error?.message ?? '') ? 'You cannot message this member.'
        : /20 new/.test(error?.message ?? '') ? 'You can start at most 20 new conversations a day.' : 'Could not open a conversation.');
    }
    navigate(`/chat/${data}`);
  };
  return (
    <Button variant="outline" size="sm" onClick={open} disabled={busy}><MessageCircle className="w-4 h-4 mr-1" /> {label}</Button>
  );
};

export default MessageButton;
