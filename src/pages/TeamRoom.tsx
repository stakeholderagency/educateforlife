import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Users } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import VideoRoom from '@/components/video/VideoRoom';
import { Button } from '@/components/ui/button';
import ChatPanel, { type PanelRoom } from '@/components/chat/ChatPanel';

/** A community team's own video room. Access is decided by the `video-room` function. */
const TeamRoom = () => {
  const { teamId } = useParams<{ teamId: string }>();
  const { user, loading } = useAuth();
  const [team, setTeam] = useState<{ name: string; description: string | null } | null>(null);
  const [checked, setChecked] = useState(false);
  const [room, setRoom] = useState<PanelRoom | null>(null);

  useEffect(() => {
    if (!user || !teamId) return;
    supabase.from('community_teams').select('name,description').eq('id', teamId).maybeSingle()
      .then(({ data }) => { setTeam(data); setChecked(true); });
    supabase.from('chat_rooms').select('id, slug, name, kind').eq('team_id', teamId).maybeSingle()
      .then(({ data }) => setRoom(data ?? null));
  }, [user, teamId]);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="max-w-7xl mx-auto px-4 md:px-6 pt-24 md:pt-28 pb-24">
        {loading || (user && !checked) ? null : !user ? (
          <div className="rounded-2xl border border-border bg-card p-8 md:p-12 text-center glow-border">
            <p className="text-muted-foreground mb-6">Sign in to enter your team's room.</p>
            <Button variant="hero" size="lg" asChild><Link to="/auth">Sign in</Link></Button>
          </div>
        ) : !team || !teamId ? (
          <div className="text-center">
            <Users className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground mb-4">We could not find a team room for you here.</p>
            <Link to="/dashboard" className="text-primary hover:underline">Back to your dashboard</Link>
          </div>
        ) : (
          <>
            <Link to={room ? `/groups/${teamId}` : '/dashboard'} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary mb-6">
              <ArrowLeft className="w-4 h-4" /> {room ? 'Group page' : 'Dashboard'}
            </Link>
            <h1 className="text-3xl md:text-4xl font-display font-bold mb-2">
              <span className="text-gradient-primary">{team.name}</span>
            </h1>
            {team.description && <p className="text-muted-foreground mb-8 max-w-2xl">{team.description}</p>}
            <div className={room ? 'grid gap-6 lg:grid-cols-[1fr_380px] items-start' : ''}>
              <VideoRoom target={{ team_id: teamId }} joinLabel="Enter the team room" />
              {room && (
                <section aria-label="Group chat" className="rounded-2xl border border-border bg-card overflow-hidden">
                  <header className="border-b border-border px-4 py-3"><h2 className="font-display font-semibold">Group chat</h2></header>
                  <ChatPanel room={{ ...room, name: team.name }} onRead={() => { supabase.rpc('mark_chat_read', { _room_id: room.id }).then(() => undefined); }} scrollClass="h-[50vh]" />
                </section>
              )}
            </div>
          </>
        )}
      </div>
      <Footer />
    </div>
  );
};

export default TeamRoom;
