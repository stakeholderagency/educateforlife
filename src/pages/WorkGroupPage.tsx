import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarPlus, Lock, Mail, Sparkles, Users, Video } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useIsMobile } from '@/hooks/use-mobile';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import ChatPanel, { type PanelRoom } from '@/components/chat/ChatPanel';
import SuggestedPeople from '@/components/chat/SuggestedPeople';
import CommonGround from '@/components/chat/CommonGround';
import InviteToGroupDialog from '@/components/hub/InviteToGroupDialog';
import { eventWhen, initialsOf } from '@/lib/hub';

type Detail = {
  id: string; name: string; description: string | null; join_mode: string; skills: string[]; created_at: string;
  my_role: string | null; my_request: boolean; room_slug: string | null;
  members: { user_id: string; name: string; avatar_url: string | null; role: string }[];
};
type GroupEvent = { id: string; title: string; starts_at: string };

/**
 * A work group's home: the group chat in the middle, its video room one tap away,
 * members, upcoming sessions, and members who would fit (with reasons) to invite.
 */
const WorkGroupPage = () => {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const isNew = params.get('new') === '1';
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { user, loading } = useAuth();
  const [group, setGroup] = useState<Detail | null | undefined>(undefined);
  const [room, setRoom] = useState<PanelRoom | null>(null);
  const [lastRead, setLastRead] = useState<string | null>(null);
  const [events, setEvents] = useState<GroupEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [emailInvite, setEmailInvite] = useState(false);

  useEffect(() => { if (!loading && !user) navigate('/auth', { replace: true }); }, [loading, user, navigate]);

  const load = useCallback(async () => {
    if (!id || !user) return;
    const { data } = await supabase.rpc('work_group_detail', { _team_id: id });
    const g = (data ?? null) as Detail | null;
    setGroup(g);
    if (g?.my_role) {
      const { data: r } = await supabase.from('chat_rooms').select('id, slug, name, kind').eq('team_id', id).maybeSingle();
      setRoom(r ?? null);
      if (r) {
        const { data: mark } = await supabase.from('chat_reads').select('last_read_at').eq('room_id', r.id).eq('user_id', user.id).maybeSingle();
        setLastRead(mark?.last_read_at ?? null);
      }
    } else setRoom(null);
    const { data: ev } = await supabase.from('community_events').select('id, title, starts_at')
      .eq('team_id', id).gte('starts_at', new Date().toISOString()).order('starts_at').limit(3);
    setEvents(ev ?? []);
  }, [id, user]);
  useEffect(() => { load(); }, [load]);

  const join = async () => {
    if (!group) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('join_work_group', { _team_id: group.id });
    setBusy(false);
    if (error) return toast.error('That did not work. Please try again.');
    toast.success(data === 'joined' ? `Welcome to ${group.name}` : 'Request sent to the group lead');
    load();
  };
  const leave = async () => {
    if (!group || !window.confirm(`Leave ${group.name}?`)) return;
    const { error } = await supabase.rpc('leave_work_group', { _team_id: group.id });
    if (error) return toast.error('Could not leave the group.');
    navigate('/hub#groups');
  };

  if (group === null) {
    return (
      <div className="min-h-screen bg-background"><Navbar />
        <main className="mx-auto max-w-3xl px-6 pt-32 pb-24 text-center">
          <Users className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
          <p className="mb-4 text-muted-foreground">This work group does not exist or has closed.</p>
          <Link to="/hub#groups" className="text-primary hover:underline">See all work groups</Link>
        </main><Footer /></div>
    );
  }
  if (!group) return <div className="min-h-screen bg-background"><Navbar /></div>;

  const member = !!group.my_role;
  const lead = group.my_role === 'lead';
  const canInvite = member && (group.join_mode === 'open' || lead);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-7xl px-3 md:px-8 pt-20 md:pt-28 pb-24">
        <Link to="/hub#groups" className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary">
          <ArrowLeft className="h-4 w-4" /> Work groups
        </Link>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="mb-1 text-xs uppercase tracking-widest text-primary">Work group</p>
            <h1 className="font-display text-3xl md:text-4xl font-bold">{group.name}</h1>
            {group.description && <p className="mt-2 max-w-2xl text-muted-foreground">{group.description}</p>}
            {group.skills.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {group.skills.map((s) => <span key={s} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs text-primary">{s}</span>)}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {member ? (
              <>
                <Button asChild className="bg-accent text-accent-foreground hover:bg-accent/90">
                  <Link to={`/teams/${group.id}/room`}><Video className="mr-1.5 h-4 w-4" /> Group video room</Link>
                </Button>
                {lead && (
                  <Button asChild variant="outline"><Link to={`/events/new?team=${group.id}`}><CalendarPlus className="mr-1.5 h-4 w-4" /> Plan a session</Link></Button>
                )}
                <Button variant="ghost" onClick={leave}>Leave</Button>
              </>
            ) : group.my_request ? (
              <span className="text-sm text-accent">Your request is waiting for the lead</span>
            ) : (
              <Button onClick={join} disabled={busy}>{group.join_mode === 'open' ? 'Join the group' : 'Ask to join'}</Button>
            )}
          </div>
        </div>

        {isNew && lead && (
          <p className="mb-5 flex items-start gap-2 rounded-xl border border-accent/50 bg-accent/10 px-4 py-3 text-sm">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <span><strong>Your group is live.</strong> Here are members who fit it, with the reasons why. Invite the ones you like: they get a message and decide for themselves.</span>
          </p>
        )}

        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <section aria-label="Group chat" className={`min-w-0 rounded-2xl border border-border/50 bg-card/30 ${isNew && lead && isMobile ? 'order-2' : ''}`}>
            <header className="flex items-center justify-between border-b border-border/50 px-4 md:px-5 py-3">
              <h2 className="font-display font-semibold">Group chat</h2>
              {room && <Link to={`/chat/${room.slug}`} className="text-sm text-primary hover:underline">Open in chat</Link>}
            </header>
            {room ? (
              <ChatPanel room={{ ...room, name: group.name }} lastReadAt={lastRead}
                onRead={() => { supabase.rpc('mark_chat_read', { _room_id: room.id }).then(() => undefined); }}
                scrollClass={isMobile ? 'h-[60dvh]' : 'h-[58vh]'} emptyText="No messages yet. Say hello to the group!" />
            ) : (
              <div className="flex flex-col items-center gap-3 px-6 py-16 text-center text-muted-foreground">
                <Lock className="h-8 w-8" />
                <p>The group chat and video room are for members of the group.</p>
              </div>
            )}
          </section>

          <aside className="space-y-6">
            {canInvite && (
              <section id="suggested" aria-label="Members who fit" className="rounded-2xl border border-primary/40 bg-card p-5">
                <h2 className="mb-3 font-display text-lg font-semibold">Members who fit this group</h2>
                <SuggestedPeople teamId={group.id} groupName={group.name} />
                {lead && (
                  <Button variant="ghost" size="sm" className="mt-3" onClick={() => setEmailInvite(true)}>
                    <Mail className="mr-1.5 h-4 w-4" /> Invite someone by email
                  </Button>
                )}
              </section>
            )}

            <section aria-label="Members" className="rounded-2xl border border-border bg-card p-5">
              <h2 className="mb-3 font-display text-lg font-semibold">Members · {group.members.length}</h2>
              <ul className="space-y-2">
                {group.members.map((m) => (
                  <li key={m.user_id}>
                    {m.user_id === user?.id ? (
                      <span className="flex items-center gap-2.5 text-sm">
                        <Avatar className="h-8 w-8"><AvatarImage src={m.avatar_url || undefined} /><AvatarFallback className="text-[10px] bg-primary/20 text-primary">{initialsOf(m.name)}</AvatarFallback></Avatar>
                        You {m.role === 'lead' && <span className="text-xs text-primary">Lead</span>}
                      </span>
                    ) : (
                      <CommonGround userId={m.user_id} name={m.name}>
                        <button className="flex w-full items-center gap-2.5 rounded-lg text-left text-sm hover:bg-secondary/60">
                          <Avatar className="h-8 w-8"><AvatarImage src={m.avatar_url || undefined} /><AvatarFallback className="text-[10px] bg-primary/20 text-primary">{initialsOf(m.name)}</AvatarFallback></Avatar>
                          {m.name} {m.role === 'lead' && <span className="text-xs text-primary">Lead</span>}
                        </button>
                      </CommonGround>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section aria-label="Coming up" className="rounded-2xl border border-border bg-card p-5">
              <h2 className="mb-3 font-display text-lg font-semibold">Coming up</h2>
              {events.length ? (
                <ul className="space-y-2">
                  {events.map((e) => (
                    <li key={e.id}><Link to={`/events/${e.id}`} className="block rounded-lg bg-secondary/50 px-3 py-2 hover:bg-secondary">
                      <span className="block font-medium">{e.title}</span>
                      <span className="text-xs text-muted-foreground">{eventWhen(e.starts_at)}</span>
                    </Link></li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">No sessions planned yet.{lead ? ' Plan one so members can put it in their calendar.' : ''}</p>}
            </section>
          </aside>
        </div>
      </main>
      <Footer />
      {emailInvite && <InviteToGroupDialog groupId={group.id} groupName={group.name} onClose={() => setEmailInvite(false)} onChanged={load} />}
    </div>
  );
};

export default WorkGroupPage;
