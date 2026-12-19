import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

type Note = { id: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
};

/** The bell in the header: reminders, invitations and other news for the signed-in member, live. */
const NotificationBell = () => {
  const { user } = useAuth();
  const [notes, setNotes] = useState<Note[]>([]);

  const load = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from('notifications')
      .select('id, title, body, link, created_at, read_at')
      .eq('user_id', user.id).order('created_at', { ascending: false }).limit(20);
    setNotes(data ?? []);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    load();
    const channel = supabase
      .channel(`notifications-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, load]);

  const unread = notes.filter((n) => !n.read_at).length;

  const markAllRead = async () => {
    if (!user || !unread) return;
    const now = new Date().toISOString();
    setNotes((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: now })));
    await supabase.from('notifications').update({ read_at: now }).eq('user_id', user.id).is('read_at', null);
  };

  if (!user) return null;

  return (
    <DropdownMenu onOpenChange={(open) => { if (!open) markAllRead(); }}>
      <DropdownMenuTrigger asChild>
        <button className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}>
          <Bell className="w-5 h-5" />
          {unread > 0 && (
            <span className="absolute top-1 right-1 min-w-[18px] h-[18px] rounded-full bg-warm px-1 text-[11px] font-bold leading-[18px] text-background text-center">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-0">
        <div className="px-4 py-3 border-b border-border font-display font-semibold">Notifications</div>
        {!notes.length && <p className="px-4 py-6 text-sm text-muted-foreground">Nothing yet. Reminders for events you're going to show up here.</p>}
        <div className="max-h-[60vh] overflow-y-auto">
          {notes.map((n) => (
            <DropdownMenuItem key={n.id} asChild className="rounded-none px-4 py-3 focus:bg-secondary">
              <Link to={n.link || '/hub'} className="flex gap-3 items-start">
                <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${n.read_at ? 'bg-transparent' : 'bg-primary'}`} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-snug">{n.title}</span>
                  {n.body && <span className="block text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.body}</span>}
                </span>
                <span className="text-xs text-muted-foreground shrink-0">{ago(n.created_at)}</span>
              </Link>
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default NotificationBell;
