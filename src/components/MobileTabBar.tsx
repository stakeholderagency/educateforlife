import { useCallback, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Home, MessagesSquare, UserRound, Users, Video } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

const TABS = [
  { to: '/hub', label: 'Hub', icon: Home },
  { to: '/chat', label: 'Chat', icon: MessagesSquare },
  { to: '/people', label: 'People', icon: Users },
  { to: '/townhall', label: 'Townhall', icon: Video },
  { to: '/dashboard', label: 'Me', icon: UserRound },
] as const;

/**
 * Phones: a bottom tab bar for signed-in members, so chat is always one tap away.
 * The Chat tab shows a dot while chat notices (mentions, replies, messages) are unread.
 */
const MobileTabBar = () => {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    if (!user) return;
    const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).is('read_at', null).like('kind', 'chat%');
    setUnread(count ?? 0);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    load();
    const channel = supabase.channel(`tabbar-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, load]);
  useEffect(() => { load(); }, [pathname, load]);

  if (!user) return null;
  return (
    <>
    <div className="h-16 md:hidden" aria-hidden="true" />
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <ul className="grid grid-cols-5">
        {TABS.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <NavLink to={to} className={({ isActive }) =>
              `relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] ${isActive ? 'text-primary' : 'text-muted-foreground'}`}>
              <Icon className="h-5 w-5" />
              {label}
              {to === '/chat' && unread > 0 && (
                <span className="absolute right-[calc(50%-18px)] top-2 h-2.5 w-2.5 rounded-full bg-accent" aria-label={`${unread} unread`} />
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
    </>
  );
};

export default MobileTabBar;
