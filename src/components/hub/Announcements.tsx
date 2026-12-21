import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Megaphone, Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { initialsOf, shortName } from '@/lib/hub';

type Announcement = {
  id: string;
  title: string;
  body: string;
  link_url: string | null;
  link_label: string | null;
  pinned: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
};

type Author = { name: string; avatar_url: string | null };

const SHOWN = 3;

const postedOn = (iso: string) =>
  new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * News and important updates from community leaders (admins and event hosts).
 * Pinned posts stay on top; the rest are newest first.
 */
const Announcements = ({ userId, canPost, isAdmin, since }: {
  userId: string; canPost: boolean; isAdmin: boolean; since: string | null;
}) => {
  const [items, setItems] = useState<Announcement[] | null>(null);
  const [authors, setAuthors] = useState<Record<string, Author>>({});
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<Announcement | 'new' | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('hub_announcements')
      .select('*')
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(12);
    if (error) { setItems([]); return; }
    const rows = (data ?? []) as Announcement[];
    setItems(rows);
    const ids = [...new Set(rows.map((r) => r.created_by))];
    if (!ids.length) return;
    const { data: people } = await supabase
      .from('public_profiles' as any)
      .select('user_id, first_name, last_name, display_name, full_name, avatar_url')
      .in('user_id', ids);
    const map: Record<string, Author> = {};
    ((people ?? []) as any[]).forEach((p) => {
      map[p.user_id] = { name: shortName(p.first_name, p.last_name, p.display_name || p.full_name), avatar_url: p.avatar_url };
    });
    setAuthors(map);
  }, []);

  useEffect(() => { load(); }, [load]);

  const remove = async (a: Announcement) => {
    if (!window.confirm(`Remove the announcement "${a.title}"?`)) return;
    const { error } = await supabase.from('hub_announcements').delete().eq('id', a.id);
    if (error) toast.error('Could not remove the announcement.');
    else load();
  };

  if (items === null) return null;
  if (!items.length && !canPost) return null;

  const visible = showAll ? items : items.slice(0, SHOWN);

  return (
    <section id="announcements" aria-label="Announcements" className="scroll-mt-28 rounded-2xl border border-accent/40 bg-gradient-to-br from-accent/10 via-card to-card p-5 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
        <h2 className="font-display text-xl font-semibold flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-accent" /> Announcements
        </h2>
        {canPost && (
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            <Plus className="w-4 h-4 mr-1.5" /> Post an announcement
          </Button>
        )}
      </div>

      {!items.length && (
        <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
          No announcements yet. Share news or an important update and every member sees it here first.
        </p>
      )}

      <ul className="space-y-3">
        {visible.map((a) => {
          const author = authors[a.created_by];
          const isNew = since !== null && a.created_at > since;
          const mine = a.created_by === userId;
          const internal = a.link_url?.startsWith('/');
          const linkText = a.link_label || 'Read more';
          return (
            <li key={a.id} className="relative rounded-xl border border-border bg-card/80 p-4">
              <div className="flex items-start gap-3">
                <Avatar className="w-9 h-9 shrink-0">
                  <AvatarImage src={author?.avatar_url || undefined} alt={author?.name ?? ''} />
                  <AvatarFallback className="text-xs bg-accent/20 text-accent">{initialsOf(author?.name ?? 'Community')}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 pr-16">
                    {a.pinned && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 text-[11px] font-semibold text-accent">
                        <Pin className="w-3 h-3" /> Pinned
                      </span>
                    )}
                    {isNew && <span className="rounded-full bg-accent px-2 text-[11px] font-bold text-accent-foreground">NEW</span>}
                    <h3 className="font-display font-semibold leading-snug">{a.title}</h3>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {author?.name ?? 'A community leader'} · {postedOn(a.created_at)}
                  </p>
                  <p className="mt-2 whitespace-pre-line text-sm text-foreground/90">{a.body}</p>
                  {a.link_url && (
                    internal ? (
                      <Link to={a.link_url} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                        {linkText} <ArrowRight className="w-4 h-4" />
                      </Link>
                    ) : (
                      <a href={a.link_url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                        {linkText} <ArrowRight className="w-4 h-4" />
                      </a>
                    )
                  )}
                </div>
              </div>
              {((mine && canPost) || isAdmin) && (
                <div className="absolute right-2 top-2 flex">
                  <Button variant="ghost" size="icon" aria-label={`Edit ${a.title}`} onClick={() => setEditing(a)}>
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Remove ${a.title}`} onClick={() => remove(a)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {items.length > SHOWN && (
        <button onClick={() => setShowAll((s) => !s)} className="mt-3 text-sm font-medium text-primary hover:underline">
          {showAll ? 'Show fewer' : `Show ${items.length - SHOWN} older`}
        </button>
      )}

      {editing && (
        <AnnouncementDialog
          announcement={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </section>
  );
};

const AnnouncementDialog = ({ announcement, onClose, onSaved }: {
  announcement: Announcement | null; onClose: () => void; onSaved: () => void;
}) => {
  const [title, setTitle] = useState(announcement?.title ?? '');
  const [body, setBody] = useState(announcement?.body ?? '');
  const [linkUrl, setLinkUrl] = useState(announcement?.link_url ?? '');
  const [linkLabel, setLinkLabel] = useState(announcement?.link_label ?? '');
  const [pinned, setPinned] = useState(announcement?.pinned ?? false);
  const [saving, setSaving] = useState(false);

  const link = linkUrl.trim();
  const linkOk = !link || /^(https:\/\/|\/)/i.test(link);
  const valid = title.trim().length >= 3 && body.trim().length > 0 && linkOk;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    const fields = {
      title: title.trim(),
      body: body.trim(),
      link_url: link || null,
      link_label: link ? linkLabel.trim() || null : null,
      pinned,
    };
    const { error } = announcement
      ? await supabase.from('hub_announcements').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', announcement.id)
      : await supabase.from('hub_announcements').insert(fields);
    setSaving(false);
    if (error) toast.error('Could not save the announcement.');
    else { toast.success(announcement ? 'Announcement updated' : 'Announcement posted'); onSaved(); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{announcement ? 'Edit announcement' : 'Post an announcement'}</DialogTitle>
          <DialogDescription>Every member sees this at the top of the Hub.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ann-title">Headline</Label>
            <Input id="ann-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Builders applications are open" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ann-body">Message</Label>
            <Textarea id="ann-body" value={body} maxLength={2000} rows={5} onChange={(e) => setBody(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <div className="space-y-1.5">
              <Label htmlFor="ann-link">Link (optional)</Label>
              <Input id="ann-link" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://… or /programs" />
              {!linkOk && <p className="text-xs text-destructive">Use a link that starts with https:// or /</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ann-label">Link text</Label>
              <Input id="ann-label" value={linkLabel} maxLength={40} onChange={(e) => setLinkLabel(e.target.value)} placeholder="Read more" disabled={!link} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--accent))]" />
            Pin to the top
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!valid || saving}>{announcement ? 'Save changes' : 'Post'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default Announcements;
