import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Ban, CalendarDays, Circle, ExternalLink, GraduationCap, Lightbulb, Lock, MessageCircle,
  MessagesSquare, MoreVertical, Radio, Rocket, Users, Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useChatPresence } from '@/hooks/useChatPresence';
import { useChatOverview } from '@/hooks/useChatOverview';
import { useIsMobile } from '@/hooks/use-mobile';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ChatPanel, { type PanelRoom } from '@/components/chat/ChatPanel';
import FeaturedNow from '@/components/chat/FeaturedNow';
import CatchUp from '@/components/chat/CatchUp';
import { initialsOf, shortName } from '@/lib/hub';
import { groupRooms, isLiveEventRoom, pickFeatured, roomTitle, type OverviewRoom } from '@/lib/chat';

const ICONS: Record<string, typeof MessagesSquare> = {
  MessagesSquare, Rocket, CalendarDays, GraduationCap, Lightbulb, Users, MessageCircle,
};

const eventWhenShort = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';

/**
 * The chat. Rooms follow what is happening: community rooms, a room for each
 * activity (live ones on top), your work groups and your one-to-one conversations.
 * "Featured now" picks the conversation that matters most at this moment.
 * On a phone it is a list, then one conversation full screen.
 */
const Chat = () => {
  const { slug } = useParams<{ slug: string }>();
  const [params] = useSearchParams();
  const focus = params.get('m');
  const draft = params.get('draft');
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { user, profile, loading } = useAuth();
  const { rooms, loaded, markRead, reload } = useChatOverview(user?.id);
  const [extraRoom, setExtraRoom] = useState<PanelRoom | null>(null);
  const [blocked, setBlocked] = useState(false);

  const me = useMemo(() => (user ? {
    userId: user.id,
    name: shortName(profile?.first_name, profile?.last_name, profile?.display_name || profile?.full_name),
    avatarUrl: profile?.avatar_url ?? null,
  } : null), [user, profile]);
  const online = useChatPresence(me, slug ?? null);
  const townhallPeople = online.filter((o) => o.room === 'townhall');

  const sections = useMemo(() => groupRooms(rooms), [rooms]);
  const active: OverviewRoom | undefined = rooms.find((r) => r.slug === slug);

  // What was new when the room was opened (the room is marked read right after).
  const [arrival, setArrival] = useState<{ slug: string; unread: number; authors: string[] } | null>(null);
  useEffect(() => {
    if (active && arrival?.slug !== active.slug) setArrival({ slug: active.slug, unread: active.unread, authors: active.unread_authors });
  }, [active, arrival?.slug]);
  const arrived = arrival && arrival.slug === slug && arrival.unread > 0 ? arrival : null;

  // Bare /chat: on a computer open the featured conversation; on a phone show the list.
  useEffect(() => {
    if (slug || !loaded || isMobile) return;
    const f = pickFeatured(rooms, { townhallPeople });
    const target = f.room?.slug ?? rooms[0]?.slug;
    if (target) navigate(`/chat/${target}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, loaded, isMobile]);

  // A room that is not in the list (an older event, say) is opened directly.
  useEffect(() => {
    setExtraRoom(null);
    if (!slug || !loaded || active) return;
    supabase.from('chat_rooms').select('id, slug, name, kind').eq('slug', slug).maybeSingle()
      .then(({ data }) => {
        if (data) setExtraRoom(data);
        else { toast.error('That conversation is not available to you.'); navigate('/chat', { replace: true }); }
      });
  }, [slug, loaded, active, navigate]);

  useEffect(() => {
    if (!user || !active?.other_user_id) { setBlocked(false); return; }
    supabase.from('chat_blocks').select('blocked_id').eq('blocker_id', user.id).eq('blocked_id', active.other_user_id)
      .maybeSingle().then(({ data }) => setBlocked(!!data));
  }, [user, active?.other_user_id]);

  const toggleBlock = async () => {
    if (!user || !active?.other_user_id) return;
    if (blocked) {
      await supabase.from('chat_blocks').delete().eq('blocker_id', user.id).eq('blocked_id', active.other_user_id);
      setBlocked(false);
      toast.success(`You unblocked ${active.other_name}`);
    } else {
      if (!window.confirm(`Block ${active.other_name}? They won't be able to message you, invite you or see you in suggestions.`)) return;
      const { error } = await supabase.from('chat_blocks').insert({ blocked_id: active.other_user_id });
      if (error) return toast.error('Could not block.');
      setBlocked(true);
      toast.success(`You blocked ${active.other_name}`);
    }
  };

  if (!loading && !user) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="max-w-3xl mx-auto px-6 pt-40 pb-32 text-center">
          <Lock className="w-10 h-10 mx-auto text-primary mb-6" />
          <h1 className="font-display text-3xl md:text-4xl font-bold mb-4">Members only</h1>
          <p className="text-muted-foreground mb-8">The live community chat is open to signed-in Educatefor.Life members.</p>
          <Button asChild size="lg"><Link to="/auth">Sign in to join the conversation</Link></Button>
        </main>
        <Footer />
      </div>
    );
  }

  const panelRoom: PanelRoom | null = active
    ? { id: active.id, slug: active.slug, name: roomTitle(active), kind: active.kind }
    : extraRoom;
  const open = (s: string) => navigate(`/chat/${s}`);

  const roomButton = (r: OverviewRoom) => {
    const Icon = ICONS[r.icon ?? ''] ?? MessagesSquare;
    const isActive = r.slug === slug;
    const here = online.filter((o) => o.room === r.slug).length;
    const live = isLiveEventRoom(r);
    return (
      <button key={r.id} onClick={() => open(r.slug)} aria-current={isActive ? 'page' : undefined}
        className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors min-h-[44px] ${
          isActive ? 'border-primary/40 bg-primary/10 text-foreground' : 'border-transparent text-muted-foreground hover:bg-card hover:text-foreground'}`}>
        {r.kind === 'direct' ? (
          <Avatar className="h-6 w-6 shrink-0">
            <AvatarImage src={r.other_avatar || undefined} />
            <AvatarFallback className="text-[9px] bg-primary/20 text-primary">{initialsOf(r.other_name ?? '?')}</AvatarFallback>
          </Avatar>
        ) : live ? <Radio className="h-4 w-4 shrink-0 text-accent animate-pulse motion-reduce:animate-none" />
          : <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-primary' : ''}`} />}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm ${r.unread ? 'font-semibold text-foreground' : 'font-medium'}`}>{roomTitle(r)}</span>
          {r.kind === 'event' && (
            <span className="block truncate text-[11px] text-muted-foreground">{live ? 'Live now' : eventWhenShort(r.starts_at)}</span>
          )}
        </span>
        {here > 0 && <span className="text-[11px] text-primary">{here}</span>}
        {r.unread_mentions > 0 ? (
          <span className="rounded-full bg-accent px-1.5 text-[11px] font-semibold text-accent-foreground">@{r.unread_mentions}</span>
        ) : r.unread > 0 ? (
          <span className="rounded-full bg-primary/20 px-1.5 text-[11px] font-semibold text-primary">{r.unread > 99 ? '99+' : r.unread}</span>
        ) : null}
      </button>
    );
  };

  const section = (title: string, list: OverviewRoom[], empty?: React.ReactNode) => (
    (list.length || empty) ? (
      <div>
        <p className="mb-1.5 px-1 text-xs uppercase tracking-widest text-muted-foreground">{title}</p>
        <div className="space-y-0.5">
          {list.map(roomButton)}
          {!list.length && empty}
        </div>
      </div>
    ) : null
  );

  const sidebar = (
    <div className="space-y-5">
      <FeaturedNow rooms={rooms} townhallPeople={townhallPeople} activeSlug={slug} onPick={open} compact />
      {isMobile && <CatchUp rooms={rooms} onOpen={(r) => open(r.slug)} />}
      {section('Community', sections.community)}
      {section('Happening and coming up', sections.events)}
      {section('Your work groups', sections.groups,
        <Link to="/hub#groups" className="block px-3 py-2 text-sm text-primary hover:underline">Find or start a work group</Link>)}
      {section('Direct messages', sections.direct,
        <Link to="/people" className="block px-3 py-2 text-sm text-primary hover:underline">Find people to talk to</Link>)}
    </div>
  );

  const contextLink = active?.kind === 'event' && active.event_id ? { to: `/events/${active.event_id}`, label: 'Event page', icon: CalendarDays }
    : active?.kind === 'workgroup' && active.team_id ? { to: `/groups/${active.team_id}`, label: 'Group page', icon: Users }
    : active?.kind === 'direct' && active.other_user_id ? { to: `/members/${active.other_user_id}`, label: 'Profile', icon: ExternalLink }
    : null;
  const ContextIcon = contextLink?.icon;
  const liveTownhall = active && isLiveEventRoom(active) && (active.event_location === 'townhall' || active.event_kind === 'townhall');

  const conversation = panelRoom ? (
    <section className="flex min-h-0 flex-col rounded-2xl border border-border/50 bg-card/30 backdrop-blur">
      <header className="flex items-center gap-2 border-b border-border/50 px-3 md:px-5 py-3">
        {isMobile && (
          <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label="All conversations" onClick={() => navigate('/chat')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display font-semibold">{panelRoom.name}</h2>
          {active?.description && active.kind !== 'direct' && <p className="truncate text-xs text-muted-foreground">{active.description}</p>}
          {active?.kind === 'direct' && <p className="text-xs text-muted-foreground">Only the two of you can see this conversation.</p>}
        </div>
        {liveTownhall && (
          <Button asChild size="sm" className="bg-accent text-accent-foreground hover:bg-accent/90">
            <Link to="/townhall"><Video className="mr-1.5 h-4 w-4" /> Join</Link>
          </Button>
        )}
        {active?.kind === 'workgroup' && active.team_id && (
          <Button asChild size="sm" variant="outline" className="hidden sm:inline-flex">
            <Link to={`/teams/${active.team_id}/room`}><Video className="mr-1.5 h-4 w-4" /> Video room</Link>
          </Button>
        )}
        {contextLink && ContextIcon && (
          <Button asChild size="sm" variant="ghost">
            <Link to={contextLink.to} aria-label={contextLink.label}><ContextIcon className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">{contextLink.label}</span></Link>
          </Button>
        )}
        {active?.kind === 'direct' && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Conversation options"><MoreVertical className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={toggleBlock}><Ban className="mr-2 h-4 w-4" /> {blocked ? `Unblock ${active.other_name}` : `Block ${active.other_name}`}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      {blocked && <p className="bg-destructive/10 px-5 py-2 text-xs text-destructive">You blocked this member. Unblock them to write here again.</p>}
      <ChatPanel key={panelRoom.id} room={panelRoom} lastReadAt={active?.last_read_at ?? null} focusMessageId={focus} draft={draft}
        onRead={() => { markRead(panelRoom.id); }}
        scrollClass={isMobile ? 'h-[calc(100dvh-25rem)] min-h-[240px]' : 'h-[62vh]'} />
    </section>
  ) : null;

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Navbar />
      <main className={`flex-1 max-w-7xl w-full mx-auto px-3 md:px-8 ${isMobile && slug ? "pt-[72px] pb-2" : "pt-20 pb-6"} md:pt-28 md:pb-10`}>
        {!(isMobile && slug) && (
          <div className="mb-5 px-1">
            <h1 className="font-display text-3xl md:text-4xl font-bold"><span className="text-gradient-primary">Live</span> commUnity chat</h1>
            <p className="text-muted-foreground mt-1 text-sm">
              Conversations follow what is happening. Messages are kept for 30 days. Type <span className="font-mono">/</span> for shortcuts.
            </p>
          </div>
        )}

        {isMobile ? (
          slug ? conversation : sidebar
        ) : (
          <div className="grid grid-cols-[260px_1fr] xl:grid-cols-[260px_1fr_210px] gap-5">
            <aside className="sticky top-28 self-start max-h-[calc(100vh-8rem)] overflow-y-auto pr-1">{sidebar}</aside>
            <div className="min-w-0 space-y-3">
              {arrived && (
                <p className="rounded-xl border border-accent/40 bg-accent/5 px-4 py-2.5 text-sm">
                  <strong>While you were away:</strong> {arrived.unread} new {arrived.unread === 1 ? 'message' : 'messages'}
                  {arrived.authors.length > 0 && <> from {arrived.authors.join(', ')}</>}
                  <span className="text-muted-foreground"> · The orange line marks where you left off</span>
                </p>
              )}
              {!arrived && <CatchUp rooms={rooms.filter((r) => r.slug !== slug)} onOpen={(r) => open(r.slug)} max={2} />}
              {conversation ?? <p className="text-muted-foreground">Pick a conversation.</p>}
            </div>
            <aside className="hidden xl:block sticky top-28 self-start">
              <p className="mb-3 flex items-center gap-2 px-1 text-xs uppercase tracking-widest text-muted-foreground">
                <Users className="h-3.5 w-3.5" /> Online · {online.length}
              </p>
              <div className="space-y-1.5">
                {online.map((m) => (
                  <div key={m.userId} className="flex items-center gap-2.5 rounded-lg border border-border/40 bg-card/40 px-2 py-1.5">
                    <Avatar className="h-7 w-7 border border-primary/25">
                      <AvatarImage src={m.avatarUrl || undefined} />
                      <AvatarFallback className="text-[10px] bg-primary/20 text-primary">{initialsOf(m.name)}</AvatarFallback>
                    </Avatar>
                    <span className="truncate text-sm">{m.userId === user?.id ? 'You' : m.name}</span>
                    <Circle className="ml-auto h-2 w-2 shrink-0 fill-primary text-primary" />
                  </div>
                ))}
                {!online.length && <p className="px-1 text-sm text-muted-foreground">Nobody else here yet.</p>}
              </div>
              <Button variant="ghost" size="sm" className="mt-3 w-full" onClick={reload}>Refresh</Button>
            </aside>
          </div>
        )}
      </main>
      {!isMobile && <Footer />}
    </div>
  );
};

export default Chat;
