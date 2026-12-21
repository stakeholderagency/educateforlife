import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { OverviewRoom } from '@/lib/chat';

/**
 * Every room the member may read, with unread counts, kept fresh: reloads (at most
 * every few seconds) when a message arrives anywhere the member can read.
 */
export const useChatOverview = (userId: string | null | undefined) => {
  const [rooms, setRooms] = useState<OverviewRoom[]>([]);
  const [loaded, setLoaded] = useState(false);
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data } = await supabase.rpc('chat_overview');
    setRooms((data ?? []) as OverviewRoom[]);
    setLoaded(true);
  }, [userId]);

  const soon = useCallback(() => {
    if (timer.current) return;
    timer.current = window.setTimeout(() => { timer.current = null; load(); }, 2500);
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    load();
    const channel = supabase
      .channel(`chat-overview-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, soon)
      .subscribe();
    const t = window.setInterval(load, 120_000);
    return () => {
      supabase.removeChannel(channel);
      window.clearInterval(t);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
    };
  }, [userId, load, soon]);

  /** Marks a room read now (locally at once, then on the server). */
  const markRead = useCallback(async (roomId: string) => {
    setRooms((prev) => prev.map((r) => (r.id === roomId
      ? { ...r, unread: 0, unread_mentions: 0, unread_authors: [], first_unread_id: null, last_read_at: new Date().toISOString() }
      : r)));
    await supabase.rpc('mark_chat_read', { _room_id: roomId });
  }, []);

  return { rooms, loaded, reload: load, markRead };
};
