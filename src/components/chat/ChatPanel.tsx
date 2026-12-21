import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown, Flag, MessageCircle, MessageSquareReply, MoreHorizontal, Smile, Sprout, Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useMemberNames } from '@/hooks/useMemberNames';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import CodeOfConductNotice from '@/components/CodeOfConductNotice';
import { StartWorkGroupDialog } from '@/components/hub/WorkGroups';
import { initialsOf } from '@/lib/hub';
import { REACTIONS, SENSITIVE, type ChatMessage, type Reaction, type SlashCommand } from '@/lib/chat';
import Composer, { type Outgoing } from './Composer';
import MessageBody from './MessageBody';
import InviteCard, { type Invite } from './InviteCard';
import HelpSuggestions from './HelpSuggestions';
import ReportDialog from './ReportDialog';
import ThankDialog from './ThankDialog';

export type PanelRoom = { id: string; slug: string; name: string; kind: string };

const PAGE = 80;
const COLS = 'id, room_id, user_id, body, created_at, parent_id, kind, invite_id, mentions, is_question, reply_count, last_reply_at';

const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return 'Today';
  if (d.toDateString() === new Date(Date.now() - 86400000).toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
};

/**
 * One conversation, wherever it lives: the chat page, a Townhall, an event page,
 * a work group. Threads, reactions, mentions, invitation cards, "who can help",
 * reporting, and a "new since you were here" line with a jump button.
 */
const ChatPanel = ({ room, lastReadAt, focusMessageId, onRead, scrollClass = 'h-[60vh]', placeholder, emptyText, draft }: {
  room: PanelRoom;
  lastReadAt?: string | null;
  focusMessageId?: string | null;
  onRead?: () => void;
  scrollClass?: string;
  placeholder?: string;
  emptyText?: string;
  /** Text to start the message box with (a "Say hi" opener, for example). */
  draft?: string | null;
}) => {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id ?? '';
  const { names, need } = useMemberNames();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threads, setThreads] = useState<Record<string, ChatMessage[]>>({});
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [invites, setInvites] = useState<Record<string, Invite>>({});
  const [loading, setLoading] = useState(true);
  const [askedFor, setAskedFor] = useState<ChatMessage | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [thanking, setThanking] = useState<{ user_id: string; name: string } | null | undefined>(undefined);
  const [startGroup, setStartGroup] = useState(false);
  const [canHost, setCanHost] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(focusMessageId ?? null);
  const [showJump, setShowJump] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const firstScroll = useRef(true);
  // The "new since" line stays where it was when the room opened.
  const readMark = useRef<string | null>(lastReadAt ?? null);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;

  useEffect(() => {
    if (!userId) return;
    supabase.rpc('can_host_events', { _user_id: userId }).then(({ data }) => setCanHost(Boolean(data)));
  }, [userId]);

  const loadExtras = useCallback(async (list: ChatMessage[]) => {
    need(list.flatMap((m) => [m.user_id, ...m.mentions]));
    const ids = list.map((m) => m.id);
    const inviteIds = list.map((m) => m.invite_id).filter(Boolean) as string[];
    const [{ data: r }, inv] = await Promise.all([
      ids.length ? supabase.from('chat_reactions').select('message_id, user_id, emoji').in('message_id', ids) : Promise.resolve({ data: [] }),
      inviteIds.length
        ? supabase.from('chat_invites').select('id, kind, from_user, to_user, team_id, reasons, note, status, community_teams(name)').in('id', inviteIds)
        : Promise.resolve({ data: [] }),
    ]);
    setReactions((prev) => [...prev.filter((x) => !ids.includes(x.message_id)), ...((r ?? []) as Reaction[])]);
    const invList = ((inv as { data: unknown[] | null }).data ?? []) as Invite[];
    if (invList.length) {
      setInvites((prev) => ({ ...prev, ...Object.fromEntries(invList.map((i) => [i.id, i])) }));
      need(invList.flatMap((i) => [i.from_user, i.to_user]));
    }
  }, [need]);

  const loadThread = useCallback(async (parentId: string) => {
    const { data } = await supabase.from('chat_messages').select(COLS).eq('parent_id', parentId).order('created_at').limit(200);
    const list = (data ?? []) as ChatMessage[];
    setThreads((t) => ({ ...t, [parentId]: list }));
    loadExtras(list);
  }, [loadExtras]);

  // Messages and live updates.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setLoading(true);
    setMessages([]);
    setThreads({});
    setOpenThread(null);
    setAskedFor(null);
    firstScroll.current = true;
    readMark.current = lastReadAt ?? null;
    (async () => {
      const { data, error } = await supabase.from('chat_messages').select(COLS)
        .eq('room_id', room.id).is('parent_id', null).order('created_at', { ascending: false }).limit(PAGE);
      if (cancelled) return;
      if (error) toast.error('Could not load messages');
      let list = ((data ?? []) as ChatMessage[]).reverse();
      // A message linked from a notification may be a reply: open its thread.
      if (focusMessageId && !list.some((m) => m.id === focusMessageId)) {
        const { data: f } = await supabase.from('chat_messages').select(COLS).eq('id', focusMessageId).maybeSingle();
        const found = f as ChatMessage | null;
        if (found?.parent_id) { setOpenThread(found.parent_id); loadThread(found.parent_id); }
        else if (found && found.room_id === room.id) list = [found, ...list];
      } else if (focusMessageId) {
        const target = list.find((m) => m.id === focusMessageId);
        if (target?.reply_count) { setOpenThread(target.id); loadThread(target.id); }
      }
      setMessages(list);
      setLoading(false);
      loadExtras(list);
      onReadRef.current?.();
    })();

    const channel = supabase
      .channel(`chat-panel-${room.id}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${room.id}` }, (p) => {
        const m = p.new as ChatMessage;
        if (m.parent_id) {
          setThreads((t) => (t[m.parent_id as string] && !t[m.parent_id as string].some((x) => x.id === m.id)
            ? { ...t, [m.parent_id as string]: [...t[m.parent_id as string], m] } : t));
        } else {
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        }
        loadExtras([m]);
        if (m.user_id !== userId && document.visibilityState === 'visible') onReadRef.current?.();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${room.id}` }, (p) => {
        const m = p.new as ChatMessage;
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, reply_count: m.reply_count, last_reply_at: m.last_reply_at } : x)));
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, (p) => {
        const gone = (p.old as { id: string }).id;
        setMessages((prev) => prev.filter((x) => x.id !== gone));
        setThreads((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.filter((x) => x.id !== gone)])));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reactions' }, (p) => {
        if (p.eventType === 'INSERT') {
          const r = p.new as Reaction;
          setReactions((prev) => (prev.some((x) => x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji) ? prev : [...prev, r]));
        } else if (p.eventType === 'DELETE') {
          const r = p.old as Reaction;
          setReactions((prev) => prev.filter((x) => !(x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji)));
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_invites' }, (p) => {
        const i = p.new as Invite;
        setInvites((prev) => (prev[i.id] ? { ...prev, [i.id]: { ...prev[i.id], status: i.status } } : prev));
      })
      .subscribe();

    return () => { cancelled = true; supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id, userId]);

  // First view: the focused message, else the "new" line, else the newest message.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || loading) return;
    if (firstScroll.current) {
      firstScroll.current = false;
      const focus = highlight ? el.querySelector<HTMLElement>(`[data-mid="${highlight}"]`) : null;
      const target = focus ?? dividerRef.current;
      if (target) el.scrollTop = Math.max(0, el.scrollTop + offsetIn(target) - 80);
      else el.scrollTop = el.scrollHeight;
      return;
    }
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    const last = messages[messages.length - 1];
    if (nearBottom || last?.user_id === userId) el.scrollTop = el.scrollHeight;
  }, [messages.length, loading, highlight, messages, userId]);

  useEffect(() => {
    if (!highlight) return;
    const t = window.setTimeout(() => setHighlight(null), 4000);
    return () => window.clearTimeout(t);
  }, [highlight]);

  const firstUnread = useMemo(() => {
    const mark = readMark.current;
    if (!mark) return null;
    return messages.find((m) => m.created_at > mark && m.user_id !== userId)?.id ?? null;
  }, [messages, userId]);
  const unreadCount = useMemo(() => {
    const mark = readMark.current;
    return mark ? messages.filter((m) => m.created_at > mark && m.user_id !== userId).length : 0;
  }, [messages, userId]);

  /** Distance from the top of the visible chat to an element inside it. */
  const offsetIn = (el: HTMLElement) => {
    const box = scrollRef.current as HTMLDivElement;
    return el.getBoundingClientRect().top - box.getBoundingClientRect().top;
  };
  const onScroll = () => {
    const el = scrollRef.current;
    const d = dividerRef.current;
    if (!el || !d) return setShowJump(false);
    const at = offsetIn(d);
    setShowJump(at < 0 || at > el.clientHeight);
  };
  useEffect(onScroll, [firstUnread, loading]);

  const send = async (m: Outgoing, parentId: string | null = null) => {
    if (!userId) return false;
    const { data, error } = await supabase.from('chat_messages')
      .insert({ room_id: room.id, user_id: userId, body: m.body, mentions: m.mentions, is_question: m.isQuestion, parent_id: parentId })
      .select(COLS).single();
    if (error) { toast.error(/row-level/.test(error.message) ? "You can't post here." : 'Message failed to send'); return false; }
    const row = data as ChatMessage;
    if (parentId) {
      setThreads((t) => ({ ...t, [parentId]: [...(t[parentId] ?? []).filter((x) => x.id !== row.id), row] }));
    } else {
      setMessages((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]));
      if (row.is_question && !SENSITIVE.test(row.body) && room.kind !== 'direct') setAskedFor(row);
    }
    need(row.mentions);
    return true;
  };

  const command = async (cmd: SlashCommand, rest: string) => {
    if (cmd === '/group') { setStartGroup(true); return true; }
    if (cmd === '/thank') { setThanking(null); return true; }
    if (cmd === '/event') {
      if (canHost) { navigate('/events/new'); return true; }
      if (!rest) { toast('Write your idea after /event, for example: /event A walk-and-talk in Copenhagen'); return false; }
      const ok = await send({ body: `📅 Event idea: ${rest}`, mentions: [], isQuestion: false });
      if (ok) toast.success('Shared as an idea. Community hosts can turn it into an event.');
      return ok;
    }
    return false;
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    const mine = reactions.some((r) => r.message_id === messageId && r.user_id === userId && r.emoji === emoji);
    if (mine) {
      setReactions((prev) => prev.filter((r) => !(r.message_id === messageId && r.user_id === userId && r.emoji === emoji)));
      await supabase.from('chat_reactions').delete().eq('message_id', messageId).eq('user_id', userId).eq('emoji', emoji);
    } else {
      setReactions((prev) => [...prev, { message_id: messageId, user_id: userId, emoji }]);
      const { error } = await supabase.from('chat_reactions').insert({ message_id: messageId, emoji });
      if (error && !/duplicate/.test(error.message)) toast.error('Could not add that reaction');
    }
  };

  const remove = async (m: ChatMessage) => {
    if (!window.confirm('Delete this message?')) return;
    const { error } = await supabase.from('chat_messages').delete().eq('id', m.id);
    if (error) return toast.error('Could not delete message');
    setMessages((prev) => prev.filter((x) => x.id !== m.id));
    if (m.parent_id) setThreads((t) => ({ ...t, [m.parent_id as string]: (t[m.parent_id as string] ?? []).filter((x) => x.id !== m.id) }));
  };

  const messagePrivately = async (otherId: string) => {
    const { data, error } = await supabase.rpc('open_direct_chat', { _other: otherId });
    if (error || !data) return toast.error(/20 new/.test(error?.message ?? '') ? 'You can start at most 20 new conversations a day.' : 'Could not open a conversation.');
    navigate(`/chat/${data}`);
  };

  const toggleThread = (id: string) => {
    if (openThread === id) { setOpenThread(null); return; }
    setOpenThread(id);
    loadThread(id);
  };

  const nameOf = (id: string) => (id === userId ? 'You' : names[id]?.name ?? 'Community member');
  const mentionNames = (m: ChatMessage) => m.mentions.map((id) => names[id]?.first ?? '').filter(Boolean);

  const renderMessage = (m: ChatMessage, inThread = false) => {
    const own = m.user_id === userId;
    const author = names[m.user_id];
    const mine = reactions.filter((r) => r.message_id === m.id);
    const counts = REACTIONS.map((e) => ({ e, n: mine.filter((r) => r.emoji === e).length, me: mine.some((r) => r.emoji === e && r.user_id === userId) }))
      .filter((x) => x.n > 0);

    if (m.kind === 'system') {
      return (
        <div key={m.id} data-mid={m.id} className="my-2 text-center text-xs text-muted-foreground">{m.body} · {timeLabel(m.created_at)}</div>
      );
    }

    return (
      <div key={m.id} data-mid={m.id}
        className={`group relative flex gap-3 rounded-lg px-1.5 py-1 transition-colors ${highlight === m.id ? 'bg-primary/10' : ''}`}>
        <Avatar className={`${inThread ? 'h-6 w-6' : 'h-8 w-8'} shrink-0 border border-primary/25`}>
          <AvatarImage src={author?.avatarUrl || undefined} />
          <AvatarFallback className="text-[10px] bg-primary/20 text-primary">{initialsOf(author?.name ?? 'M')}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-medium">{nameOf(m.user_id)}</span>
            <span className="text-[11px] text-muted-foreground">{timeLabel(m.created_at)}</span>
            {m.is_question && <span className="rounded-full bg-accent/15 px-1.5 text-[10px] text-accent">Question</span>}
          </div>

          {m.kind === 'thanks' ? (
            <p className="mt-0.5 inline-flex items-start gap-1.5 rounded-lg bg-accent/10 px-2.5 py-1.5 text-sm">
              <Sprout className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span><MessageBody body={m.body} mentionNames={mentionNames(m)} /></span>
            </p>
          ) : m.kind === 'invite' && m.invite_id && invites[m.invite_id] ? (
            <InviteCard invite={invites[m.invite_id]} userId={userId}
              fromName={nameOf(invites[m.invite_id].from_user)} toName={names[invites[m.invite_id].to_user]?.name ?? 'them'}
              onChanged={(status) => setInvites((p) => ({ ...p, [m.invite_id as string]: { ...p[m.invite_id as string], status } }))} />
          ) : (
            <p className="text-sm text-foreground/90 whitespace-pre-wrap break-words"><MessageBody body={m.body} mentionNames={mentionNames(m)} /></p>
          )}

          {(counts.length > 0 || (!inThread && m.reply_count > 0)) && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {counts.map((c) => (
                <button key={c.e} onClick={() => toggleReaction(m.id, c.e)} aria-pressed={c.me}
                  className={`h-7 rounded-full border px-2 text-xs ${c.me ? 'border-primary bg-primary/15' : 'border-border'}`}>
                  {c.e} {c.n}
                </button>
              ))}
              {!inThread && m.reply_count > 0 && (
                <button onClick={() => toggleThread(m.id)} className="h-7 rounded-full px-2 text-xs font-medium text-primary hover:bg-primary/10">
                  {openThread === m.id ? 'Hide replies' : `${m.reply_count} ${m.reply_count === 1 ? 'reply' : 'replies'}`}
                </button>
              )}
            </div>
          )}

          {!inThread && askedFor?.id === m.id && (
            <HelpSuggestions question={{ id: m.id, body: m.body }} roomId={room.id} onClose={() => setAskedFor(null)}
              onTag={async (people) => {
                if (!people.length) return;
                const ok = await send({
                  body: `${people.map((p) => `@${p.first}`).join(' ')} could you help with this?`,
                  mentions: people.map((p) => p.user_id), isQuestion: false,
                }, m.id);
                if (ok) { setOpenThread(m.id); loadThread(m.id); }
              }} />
          )}

          {!inThread && openThread === m.id && (
            <div className="mt-2 space-y-1 border-l-2 border-primary/30 pl-3">
              {(threads[m.id] ?? []).map((r) => renderMessage(r, true))}
              <Composer roomId={room.id} slash={false} placeholder="Reply in thread…" autoFocus
                onSend={(o) => send(o, m.id)} />
            </div>
          )}
        </div>

        {m.kind !== 'invite' && (
          <div className="absolute right-1 top-0.5 flex gap-0.5 rounded-lg bg-card/90 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label="React">
                  <Smile className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="flex gap-1 p-1.5">
                {REACTIONS.map((e) => (
                  <DropdownMenuItem key={e} className="h-9 w-9 justify-center p-0 text-lg" onSelect={() => toggleReaction(m.id, e)}>{e}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label="More actions">
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!inThread && (
                  <DropdownMenuItem onSelect={() => toggleThread(m.id)}><MessageSquareReply className="mr-2 h-4 w-4" /> Reply in thread</DropdownMenuItem>
                )}
                {!own && room.kind !== 'direct' && (
                  <DropdownMenuItem onSelect={() => messagePrivately(m.user_id)}><MessageCircle className="mr-2 h-4 w-4" /> Message privately</DropdownMenuItem>
                )}
                {!own && (
                  <DropdownMenuItem onSelect={() => setThanking({ user_id: m.user_id, name: nameOf(m.user_id) })}><Sprout className="mr-2 h-4 w-4" /> Thank {names[m.user_id]?.first ?? 'them'}</DropdownMenuItem>
                )}
                {!own && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setReporting(m.id)}><Flag className="mr-2 h-4 w-4" /> Report</DropdownMenuItem>
                  </>
                )}
                {(own || isAdmin) && (
                  <DropdownMenuItem onSelect={() => remove(m)} className="text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Delete</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    );
  };

  let lastDay = '';
  return (
    <div className="relative flex min-h-0 flex-col">
      {showJump && firstUnread && (
        <button onClick={() => { const el = scrollRef.current; const d = dividerRef.current; if (el && d) el.scrollTop += offsetIn(d) - 80; }}
          className="absolute left-1/2 top-2 z-10 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground shadow-lg">
          <ArrowDown className="h-3.5 w-3.5" /> Jump to first unread ({unreadCount})
        </button>
      )}
      <div ref={scrollRef} onScroll={onScroll} className={`${scrollClass} overflow-y-auto overscroll-contain px-3 md:px-5 py-4 space-y-1`}>
        {loading && <p className="text-sm text-muted-foreground">Loading messages…</p>}
        {!loading && !messages.length && (
          <p className="py-12 text-center text-sm text-muted-foreground">{emptyText ?? 'No messages yet. Be the first to say hello.'}</p>
        )}
        {messages.map((m) => {
          const day = dayLabel(m.created_at);
          const showDay = day !== lastDay;
          lastDay = day;
          return (
            <div key={m.id}>
              {showDay && (
                <div className="my-4 flex items-center gap-3">
                  <div className="h-px flex-1 bg-border/60" />
                  <span className="text-[10px] uppercase tracking-widest text-muted-foreground">{day}</span>
                  <div className="h-px flex-1 bg-border/60" />
                </div>
              )}
              {m.id === firstUnread && (
                <div ref={dividerRef} className="my-3 flex items-center gap-3" aria-label="New messages start here">
                  <div className="h-px flex-1 bg-accent/60" />
                  <span className="text-[11px] font-medium text-accent">New since you were here</span>
                  <div className="h-px flex-1 bg-accent/60" />
                </div>
              )}
              {renderMessage(m)}
            </div>
          );
        })}
      </div>

      <div className="border-t border-border/50 px-3 md:px-5 pt-3">
        <CodeOfConductNotice />
      </div>
      <div className="p-3 md:p-4 pt-2">
        <Composer roomId={room.id} onSend={(o) => send(o)} onCommand={command} initial={draft ?? ''} autoFocus={!!draft}
          placeholder={placeholder ?? `Message ${room.name}…`} />
      </div>

      {reporting && <ReportDialog messageId={reporting} onClose={() => setReporting(null)} />}
      {thanking !== undefined && <ThankDialog roomId={room.id} initial={thanking} onClose={() => setThanking(undefined)} />}
      {startGroup && (
        <StartWorkGroupDialog onClose={() => setStartGroup(false)}
          onCreated={(id) => { setStartGroup(false); navigate(`/groups/${id}?new=1`); }} />
      )}
    </div>
  );
};

export default ChatPanel;
