import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Mail, MessagesSquare, Plus, Users, Video, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { skills as skillCatalogue } from '@/data/skills';
import type { WorkGroup } from '@/lib/hub';
import InviteToGroupDialog from './InviteToGroupDialog';

const SHOWN = 5;

const tagOf = (g: WorkGroup, since: string | null) => {
  if (g.my_role === 'lead') return { text: 'You lead it', cls: 'text-primary' };
  if (g.my_role) return { text: 'You are in it', cls: 'text-primary' };
  if (g.my_request) return { text: 'Requested', cls: 'text-accent' };
  if (since && g.created_at > since) return { text: 'New', cls: 'text-accent' };
  return { text: g.join_mode === 'open' ? 'Open' : 'Ask to join', cls: 'text-muted-foreground' };
};

const WorkGroups = ({ groups, since, onChanged }: {
  groups: WorkGroup[]; since: string | null; onChanged: () => void;
}) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [starting, setStarting] = useState(false);
  const [inviting, setInviting] = useState<{ id: string; name: string } | null>(null);
  const navigate = useNavigate();

  // Your own groups first, then the newest.
  const sorted = [...groups].sort((a, b) => Number(!!b.my_role) - Number(!!a.my_role));
  const shown = showAll ? sorted : sorted.slice(0, SHOWN);

  return (
    <section id="groups" aria-label="Work groups" className="scroll-mt-28 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <h2 className="font-display text-lg font-semibold">Work groups</h2>
        {groups.length > SHOWN && (
          <button className="text-sm text-primary hover:underline" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show fewer' : `Show all ${groups.length}`}
          </button>
        )}
      </div>

      {!groups.length && (
        <p className="text-sm text-muted-foreground mb-2">No work groups yet. Start the first one around something you care about.</p>
      )}

      <div className="space-y-2.5">
        {shown.map((g) => (
          <GroupCard key={g.id} group={g} tag={tagOf(g, since)} open={openId === g.id}
            onToggle={() => setOpenId(openId === g.id ? null : g.id)} onChanged={onChanged}
            onInvite={() => setInviting({ id: g.id, name: g.name })} />
        ))}
      </div>

      <Button variant="outline" className="mt-4 w-full h-11 border-dashed border-primary/70 text-primary hover:text-primary" onClick={() => setStarting(true)}>
        <Plus className="w-4 h-4 mr-1.5" /> Start a work group
      </Button>

      {starting && (
        <StartWorkGroupDialog
          onClose={() => setStarting(false)}
          onCreated={(id) => { setStarting(false); onChanged(); navigate(`/groups/${id}?new=1`); }}
        />
      )}
      {inviting && (
        <InviteToGroupDialog groupId={inviting.id} groupName={inviting.name} onClose={() => setInviting(null)} onChanged={onChanged} />
      )}
    </section>
  );
};

const GroupCard = ({ group: g, tag, open, onToggle, onChanged, onInvite }: {
  group: WorkGroup; tag: { text: string; cls: string }; open: boolean; onToggle: () => void; onChanged: () => void; onInvite: () => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [requests, setRequests] = useState<{ user_id: string; name: string }[] | null>(null);

  const run = async (fn: () => PromiseLike<{ error: unknown }>, ok: string) => {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) toast.error('That did not work. Please try again.');
    else { toast.success(ok); onChanged(); }
  };

  const loadRequests = async () => {
    const { data } = await supabase.rpc('work_group_requests', { _team_id: g.id });
    setRequests(data ?? []);
  };

  const decide = async (userId: string, approve: boolean) => {
    const { error } = await supabase.rpc('decide_work_group_request', { _team_id: g.id, _user_id: userId, _approve: approve });
    if (error) return toast.error('Could not save that decision.');
    setRequests((r) => (r ?? []).filter((x) => x.user_id !== userId));
    onChanged();
  };

  const toggle = () => {
    onToggle();
    if (!open && g.pending_requests > 0 && requests === null) loadRequests();
  };

  return (
    <div className="rounded-xl bg-secondary/60">
      <button onClick={toggle} aria-expanded={open} className="w-full text-left p-3.5">
        <div className="flex justify-between gap-3">
          <span className="font-semibold">{g.name}</span>
          <span className={`shrink-0 text-xs ${tag.cls}`}>{tag.text}</span>
        </div>
        {g.description && <p className="mt-1 text-sm text-muted-foreground">{g.description}</p>}
        <div className="mt-1.5 flex items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" /> {g.member_count}</span>
          {g.pending_requests > 0 && <span className="text-accent">{g.pending_requests} waiting to join</span>}
          <ChevronDown className={`ml-auto w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {open && (
        <div className="px-3.5 pb-3.5 space-y-3">
          {g.skills.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {g.skills.map((s) => <span key={s} className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{s}</span>)}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {g.my_role ? (
              <>
                <Button size="sm" asChild><Link to={`/groups/${g.id}`}><MessagesSquare className="w-4 h-4 mr-1.5" /> Open group</Link></Button>
                <Button size="sm" variant="outline" asChild><Link to={`/teams/${g.id}/room`}><Video className="w-4 h-4 mr-1.5" /> Video room</Link></Button>
                {g.my_role === 'lead' && (
                  <Button size="sm" variant="outline" onClick={onInvite}><Mail className="w-4 h-4 mr-1.5" /> Invite people</Button>
                )}
                <Button size="sm" variant="ghost" disabled={busy}
                  onClick={() => window.confirm(`Leave ${g.name}?`) && run(() => supabase.rpc('leave_work_group', { _team_id: g.id }), 'You left the group')}>
                  Leave
                </Button>
              </>
            ) : g.my_request ? (
              <Button size="sm" variant="ghost" disabled={busy}
                onClick={() => run(() => supabase.rpc('leave_work_group', { _team_id: g.id }), 'Request withdrawn')}>
                Withdraw request
              </Button>
            ) : (
              <Button size="sm" disabled={busy}
                onClick={() => run(() => supabase.rpc('join_work_group', { _team_id: g.id }),
                  g.join_mode === 'open' ? `Welcome to ${g.name}` : 'Request sent to the group lead')}>
                {g.join_mode === 'open' ? 'Join' : 'Ask to join'}
              </Button>
            )}
            {!g.my_role && (
              <Button size="sm" variant="ghost" asChild><Link to={`/groups/${g.id}`}>View group</Link></Button>
            )}
          </div>

          {requests && requests.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Waiting to join</p>
              {requests.map((r) => (
                <div key={r.user_id} className="flex items-center gap-2 text-sm">
                  <Link to={`/members/${r.user_id}`} className="flex-1 hover:underline">{r.name}</Link>
                  <Button size="icon" variant="ghost" aria-label={`Accept ${r.name}`} onClick={() => decide(r.user_id, true)}><Check className="w-4 h-4 text-primary" /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Decline ${r.name}`} onClick={() => decide(r.user_id, false)}><X className="w-4 h-4" /></Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const StartWorkGroupDialog = ({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string, name: string) => void }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [skillQuery, setSkillQuery] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [joinMode, setJoinMode] = useState<'open' | 'request'>('open');
  const [saving, setSaving] = useState(false);

  const matches = skillQuery.trim().length < 2 ? [] : skillCatalogue
    .filter((s) => s.name.toLowerCase().includes(skillQuery.trim().toLowerCase()) && !chosen.includes(s.name))
    .slice(0, 6);

  const create = async () => {
    if (name.trim().length < 3) return toast.error('The title needs at least 3 characters.');
    if (description.trim().length < 10) return toast.error('Add a short description (at least 10 characters).');
    setSaving(true);
    const { data, error } = await supabase.rpc('create_work_group', {
      _name: name.trim(), _description: description.trim(), _join_mode: joinMode, _skills: chosen,
    });
    setSaving(false);
    if (error) {
      toast.error(/a day/.test(error.message) ? 'You can start at most 3 work groups a day.' : 'Could not create the group.');
      return;
    }
    toast.success(`${name.trim()} is live in the Hub`);
    onCreated(data as string, name.trim());
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Start a work group</DialogTitle>
          <DialogDescription>Your group shows up in the Hub for every member. Keep it short: a title and one or two lines.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="wg-name">Title</Label>
            <Input id="wg-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Facilitation circle" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wg-desc">Short description</Label>
            <Textarea id="wg-desc" value={description} maxLength={160} rows={3} onChange={(e) => setDescription(e.target.value)}
              placeholder="What the group does together, in a sentence or two." className="resize-none" />
            <p className="text-right text-xs text-muted-foreground">{description.length} / 160</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wg-skills">Skills it is about (optional, up to 5)</Label>
            <Input id="wg-skills" value={skillQuery} onChange={(e) => setSkillQuery(e.target.value)} placeholder="Search skills, e.g. Facilitation" disabled={chosen.length >= 5} />
            {matches.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {matches.map((s) => (
                  <button key={s.slug} type="button" className="rounded-full border border-border px-2.5 py-1 text-xs hover:border-primary"
                    onClick={() => { setChosen([...chosen, s.name]); setSkillQuery(''); }}>
                    + {s.name}
                  </button>
                ))}
              </div>
            )}
            {chosen.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {chosen.map((s) => (
                  <button key={s} type="button" aria-label={`Remove ${s}`} className="rounded-full bg-primary/15 px-2.5 py-1 text-xs text-primary"
                    onClick={() => setChosen(chosen.filter((c) => c !== s))}>
                    {s} ×
                  </button>
                ))}
              </div>
            )}
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium mb-1">Who can join</legend>
            <label className="flex items-start gap-2.5 text-sm">
              <input type="radio" name="wg-join" className="mt-1 accent-primary" checked={joinMode === 'open'} onChange={() => setJoinMode('open')} />
              <span><b>Open</b> <span className="text-muted-foreground">Any member joins with one click.</span></span>
            </label>
            <label className="flex items-start gap-2.5 text-sm">
              <input type="radio" name="wg-join" className="mt-1 accent-primary" checked={joinMode === 'request'} onChange={() => setJoinMode('request')} />
              <span><b>Ask to join</b> <span className="text-muted-foreground">You approve each request.</span></span>
            </label>
          </fieldset>
          <p className="text-sm text-muted-foreground">
            You become the group's lead. The group gets its own video room, and you can add its meetups to Coming up.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={create} disabled={saving}>{saving ? 'Creating…' : 'Create group'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default WorkGroups;
