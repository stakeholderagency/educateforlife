import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Video } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import VideoRoom from '@/components/video/VideoRoom';
import { useChatPresence } from '@/hooks/useChatPresence';
import { shortName } from '@/lib/hub';
import { useChatOverview } from '@/hooks/useChatOverview';
import ChatPanel from '@/components/chat/ChatPanel';
import { isLiveEventRoom, isTownhallRoom } from '@/lib/chat';

const TOWNHALL = { room: 'townhall' } as const;

const Townhall = () => {
  const { user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const [inCall, setInCall] = useState(false);

  // While the member is in the call, the Hub shows them as in the Townhall.
  const me = useMemo(() => (user ? {
    userId: user.id,
    name: shortName(profile?.first_name, profile?.last_name, profile?.display_name || profile?.full_name),
    avatarUrl: profile?.avatar_url ?? null,
  } : null), [user, profile]);
  useChatPresence(me, inCall ? 'townhall' : null);

  // The chat beside the video: the live Townhall session's own room, else General.
  const { rooms, markRead } = useChatOverview(user?.id);
  const chatRoom = rooms.find((r) => isLiveEventRoom(r) && isTownhallRoom(r)) ?? rooms.find((r) => r.slug === 'general');

  // The Townhall is for signed-in members only.
  useEffect(() => {
    if (!loading && !user) navigate('/auth', { replace: true });
  }, [user, loading, navigate]);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="max-w-7xl mx-auto px-4 md:px-6 pt-24 md:pt-28 pb-24">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center mb-10">
          <div className="flex items-center justify-center gap-3 mb-4">
            <Video className="w-10 h-10 text-primary" />
            <h1 className="text-4xl md:text-5xl font-display font-bold">
              <span className="text-gradient-primary">Townhall</span>
            </h1>
          </div>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            Our always-open meeting place. Step in to talk with whoever else is here, or wait for company —
            members are welcome to arrange a time to meet here.
          </p>
        </motion.div>

        {user && (
          <div className="grid gap-6 lg:grid-cols-[1fr_380px] items-start">
            <VideoRoom target={TOWNHALL} joinLabel="Join the Townhall" onLiveChange={setInCall} />
            {chatRoom && (
              <section aria-label="Townhall chat" className="rounded-2xl border border-border bg-card overflow-hidden">
                <header className="border-b border-border px-4 py-3">
                  <h2 className="font-display font-semibold">{chatRoom.kind === 'event' ? `Live chat: ${chatRoom.name}` : 'Chat while you are here'}</h2>
                  <p className="text-xs text-muted-foreground">Share links and questions without interrupting the speaker.</p>
                </header>
                <ChatPanel key={chatRoom.id} room={{ id: chatRoom.id, slug: chatRoom.slug, name: chatRoom.name, kind: chatRoom.kind }}
                  lastReadAt={chatRoom.last_read_at} onRead={() => markRead(chatRoom.id)} scrollClass="h-[50vh]" />
              </section>
            )}
          </div>
        )}
      </div>
      <Footer />
    </div>
  );
};

export default Townhall;
