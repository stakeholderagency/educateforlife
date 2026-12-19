import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Send } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import CodeOfConductNotice from '@/components/CodeOfConductNotice';
import type { PresentMember } from '@/hooks/useChatPresence';
import { initialsOf, shortName } from '@/lib/hub';

type Room = { id: string; slug: string; name: string };
type Message = { id: string; room_id: string; user_id: string; body: string; created_at: string };
type Author = { name: string; avatarUrl: string | null };

const timeLabel = (iso: string) => {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
};

/**
 * The community chat, built into the hub: room tabs, the latest messages live,
 * and a message box. The full chat page (/chat) still has the long history.
 */
const HubChat = ({ userId, online }: { userId: string; online: PresentMember[] }) => {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [authors, setAuthors] = useState<Record<string, Author>>({});
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const authorsRef = useRef(authors);
  authorsRef.current = authors;

  useEffect(() => {
    supabase.from('chat_rooms').select('id, slug, name').order('sort_order').then(({ data }) => {
      setRooms(data ?? []);
      if (data?.length) setRoomId((cur) => cur ?? data[0].id);
    });
  }, []);

  const hydrate = async (ids: string[]) => {
    const missing = Array.from(new Set(ids.filter((id) => id && !authorsRef.current[id])));
    if (!missing.length) return;
    const { data } = await supabase
      .from('profiles')
      .select('user_id, first_name, last_name, display_name, full_name, avatar_url')
      .in('user_id', missing);
    if (!data) return;
    setAuthors((prev) => {
      const next = { ...prev };
      data.forEach((p) => {
        next[p.user_id] = {
          name: shortName(p.first_name, p.last_name, p.display_name || p.full_name),
          avatarUrl: p.avatar_url,
        };
      });
      return next;
    });
  };

  useEffect(() => {
    if (!roomId) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      const { data } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('room_id', roomId)
        .order('created_at', { ascending: false })
        .limit(40);
      if (cancelled) return;
      const list = (data ?? []).reverse();
      setMessages(list);
      setLoading(false);
      hydrate(list.map((m) => m.user_id));
    })();

    const channel = supabase
      .channel(`hub-chat-${roomId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${roomId}` },
        (payload) => {
          const msg = payload.new as Message;
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-60)));
          hydrate([msg.user_id]);
        },
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, (payload) => {
        const gone = payload.old as Message;
        setMessages((prev) => prev.filter((m) => m.id !== gone.id));
      })
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // Keep the newest message in view, inside the panel only (the page does not jump).
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, roomId]);

  const send = async () => {
    const body = input.trim();
    if (!body || !roomId || sending) return;
    setSending(true);
    setInput('');
    const { data, error } = await supabase
      .from('chat_messages')
      .insert({ room_id: roomId, user_id: userId, body })
      .select()
      .single();
    if (error) {
      toast.error('Message failed to send');
      setInput(body);
    } else if (data) {
      setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
    }
    setSending(false);
  };

  const activeRoom = rooms.find((r) => r.id === roomId);

  return (
    <section id="chat" aria-label="Community chat" className="rounded-2xl border border-border bg-card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-border">
        <h2 className="font-display text-xl font-semibold">Community chat</h2>
        <Link to={`/chat/${activeRoom?.slug ?? ''}`} className="text-sm text-primary hover:underline">
          Open full chat
        </Link>
      </header>

      <div className="flex gap-2 px-5 pt-4 overflow-x-auto" role="tablist" aria-label="Chat rooms">
        {rooms.map((room) => {
          const active = room.id === roomId;
          const here = online.filter((o) => o.room === room.slug).length;
          return (
            <button
              key={room.id}
              role="tab"
              aria-selected={active}
              onClick={() => setRoomId(room.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border text-sm transition-colors ${
                active
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {room.name}
              {here > 0 && <span className="text-xs text-primary">{here}</span>}
            </button>
          );
        })}
      </div>

      <div ref={scrollRef} className="h-80 overflow-y-auto px-5 py-4 space-y-4">
        {loading && <p className="text-sm text-muted-foreground">Loading messages…</p>}
        {!loading && !messages.length && (
          <p className="text-sm text-muted-foreground py-10 text-center">
            No messages in {activeRoom?.name ?? 'this room'} yet. Be the first to say hello.
          </p>
        )}
        {messages.map((m) => {
          const author = authors[m.user_id];
          const name = m.user_id === userId ? 'You' : author?.name ?? 'Community member';
          return (
            <div key={m.id} className="flex gap-3">
              <Avatar className="w-8 h-8 border border-primary/25 shrink-0">
                <AvatarImage src={author?.avatarUrl || undefined} />
                <AvatarFallback className="text-[11px] bg-primary/20 text-primary">
                  {initialsOf(author?.name ?? name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium">{name}</span>
                  <span className="text-[11px] text-muted-foreground">{timeLabel(m.created_at)}</span>
                </div>
                <p className="text-sm text-foreground/90 whitespace-pre-wrap break-words">{m.body}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="px-5 pt-3 border-t border-border">
        <CodeOfConductNotice />
      </div>
      <div className="p-5 pt-2 flex items-end gap-2">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={`Message ${activeRoom?.name ?? ''}…`}
          aria-label="Message"
          rows={1}
          maxLength={2000}
          className="min-h-[44px] max-h-32 resize-none bg-background/60"
        />
        <Button size="icon" className="h-11 w-11" onClick={send} disabled={!input.trim() || sending} aria-label="Send message">
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </section>
  );
};

export default HubChat;
