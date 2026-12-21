import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useChatOverview } from '@/hooks/useChatOverview';
import type { PresentMember } from '@/hooks/useChatPresence';
import ChatPanel from '@/components/chat/ChatPanel';
import FeaturedNow from '@/components/chat/FeaturedNow';
import CatchUp from '@/components/chat/CatchUp';
import { isLiveEventRoom, pickFeatured, roomTitle } from '@/lib/chat';

/**
 * The chat inside the Hub. "Featured now" decides which conversation opens first
 * (a live Townhall, your event about to start, your work group, ...). Tabs switch
 * between that, the community rooms and your work groups.
 */
const HubChat = ({ userId, online }: { userId: string; online: PresentMember[] }) => {
  const { rooms, markRead } = useChatOverview(userId);
  const townhallPeople = online.filter((o) => o.room === 'townhall');
  const featured = useMemo(() => pickFeatured(rooms, { townhallPeople }), [rooms, townhallPeople]);
  const [roomId, setRoomId] = useState<string | null>(null);

  // Open the featured room first; follow it while the member has not picked another.
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!picked && featured.room) setRoomId(featured.room.id);
  }, [featured.room, picked]);

  const tabs = useMemo(() => {
    const list = rooms.filter((r) => r.kind === 'community' || r.kind === 'workgroup' || isLiveEventRoom(r));
    if (featured.room && !list.some((r) => r.id === featured.room?.id)) list.unshift(featured.room);
    return list.sort((a, b) => Number(b.id === featured.room?.id) - Number(a.id === featured.room?.id));
  }, [rooms, featured.room]);
  const active = rooms.find((r) => r.id === roomId);

  return (
    <section id="chat" aria-label="Community chat" className="scroll-mt-28 overflow-hidden rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <h2 className="font-display text-xl font-semibold">Community chat</h2>
        <Link to={active ? `/chat/${active.slug}` : '/chat'} className="text-sm text-primary hover:underline">Open full chat</Link>
      </header>

      <div className="grid items-start gap-3 px-5 pt-4 sm:grid-cols-2">
        <FeaturedNow rooms={rooms} townhallPeople={townhallPeople} activeSlug={active?.slug}
          onPick={(slug) => { const r = rooms.find((x) => x.slug === slug); if (r) { setPicked(true); setRoomId(r.id); } }} compact />
        <CatchUp rooms={rooms.filter((r) => r.id !== roomId)} max={2}
          onOpen={(r) => { setPicked(true); setRoomId(r.id); }} />
      </div>

      <div className="flex gap-2 overflow-x-auto px-5 pt-4" role="tablist" aria-label="Chat rooms">
        {tabs.map((room) => {
          const isActive = room.id === roomId;
          const here = online.filter((o) => o.room === room.slug).length;
          return (
            <button key={room.id} role="tab" aria-selected={isActive}
              onClick={() => { setPicked(true); setRoomId(room.id); }}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors ${
                isActive ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
              {isLiveEventRoom(room) && <span className="h-2 w-2 rounded-full bg-accent animate-pulse motion-reduce:animate-none" />}
              {roomTitle(room)}
              {room.unread > 0 && !isActive && <span className="text-xs font-semibold text-primary">{room.unread}</span>}
              {here > 0 && <span className="text-xs text-primary">· {here}</span>}
            </button>
          );
        })}
      </div>

      {active && (
        <ChatPanel key={active.id} room={{ id: active.id, slug: active.slug, name: roomTitle(active), kind: active.kind }}
          lastReadAt={active.last_read_at} onRead={() => markRead(active.id)} scrollClass="h-80" />
      )}
    </section>
  );
};

export default HubChat;
