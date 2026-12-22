import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, ImagePlus, Loader2, Megaphone, Pencil, Pin, Plus, Trash2, X } from 'lucide-react';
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
  image_url: string | null;
  image_alt: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

type Author = { name: string; avatar_url: string | null };

const SHOWN = 3;

const BUCKET = 'announcement-images';
const MAX_SIDE = 1600;

/** Shrinks big photos before upload (keeps GIFs as they are, so they stay animated). */
const prepareImage = async (file: File): Promise<Blob> => {
  if (file.type === 'image/gif') return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 900_000) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b ?? file), 'image/webp', 0.85));
};

/**
 * Shows a post's image at the width of the post, whatever its shape: wide
 * images fill the width; tall or square ones are capped in height and centred
 * on a soft, blurred copy of themselves, so nothing is cropped.
 */
export const AnnouncementImage = ({ src, alt }: { src: string; alt: string }) => (
  <div className="relative mt-3 overflow-hidden rounded-xl bg-secondary">
    <img src={src} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl" />
    <img src={src} alt={alt} loading="lazy" className="relative mx-auto block h-auto max-h-[26rem] w-auto max-w-full object-contain" />
  </div>
);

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
  // Collapsed by default: only the latest announcement's headline and first lines.
  const [open, setOpen] = useState(false);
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
  const latest = items.reduce<Announcement | null>((a, b) => (!a || b.created_at > a.created_at ? b : a), null);
  const unseen = since === null ? 0 : items.filter((a) => a.created_at > since).length;

  return (
    <section id="announcements" aria-label="Announcements" className="scroll-mt-28 rounded-2xl border border-accent/40 bg-gradient-to-br from-accent/10 via-card to-card p-5 md:p-6">
      <div className={`flex flex-wrap items-center justify-between gap-3 ${open || !items.length ? 'mb-4' : 'mb-3'}`}>
        <h2 className="font-display text-xl font-semibold">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="announcements-list"
            disabled={!items.length}
            className="flex items-center gap-2 text-left disabled:cursor-default"
          >
            <Megaphone className="w-5 h-5 text-accent" /> Announcements
            {items.length > 0 && (
              <>
                <span className="text-sm font-normal text-muted-foreground">({items.length})</span>
                {!open && unseen > 0 && (
                  <span className="rounded-full bg-accent px-2 text-[11px] font-bold text-accent-foreground">{unseen} NEW</span>
                )}
                <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
              </>
            )}
          </button>
        </h2>
        {canPost && (
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            <Plus className="w-4 h-4 mr-1.5" /> Post an announcement
          </Button>
        )}
      </div>

      {!open && latest && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="block w-full rounded-xl border border-border bg-card/80 px-4 py-3 text-left hover:border-accent/50"
        >
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-display font-semibold leading-snug">{latest.title}</span>
            <span className="text-xs text-muted-foreground">{postedOn(latest.created_at)}</span>
          </span>
          {/* No `block` here: it would override line-clamp's display and show the whole text. */}
          <span className="mt-1 line-clamp-6 whitespace-pre-line text-sm text-foreground/80">{latest.body}</span>
          <span className="mt-1.5 inline-flex items-center gap-1 text-sm font-medium text-primary">
            Read more <ChevronDown className="w-4 h-4" />
          </span>
        </button>
      )}

      {!items.length && (
        <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
          No announcements yet. Share news or an important update and every member sees it here first.
        </p>
      )}

      {open && (<>
      <ul id="announcements-list" className="space-y-3">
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
                  {a.image_url && <AnnouncementImage src={a.image_url} alt={a.image_alt || a.title} />}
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
      <button onClick={() => { setOpen(false); setShowAll(false); }} className="mt-3 ml-4 text-sm text-muted-foreground hover:text-foreground">
        Collapse
      </button>
      </>)}

      {editing && (
        <AnnouncementDialog
          userId={userId}
          announcement={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </section>
  );
};

const AnnouncementDialog = ({ userId, announcement, onClose, onSaved }: {
  userId: string; announcement: Announcement | null; onClose: () => void; onSaved: () => void;
}) => {
  const [title, setTitle] = useState(announcement?.title ?? '');
  const [body, setBody] = useState(announcement?.body ?? '');
  const [linkUrl, setLinkUrl] = useState(announcement?.link_url ?? '');
  const [linkLabel, setLinkLabel] = useState(announcement?.link_label ?? '');
  const [pinned, setPinned] = useState(announcement?.pinned ?? false);
  const [saving, setSaving] = useState(false);
  const [imageUrl, setImageUrl] = useState(announcement?.image_url ?? '');
  const [imageAlt, setImageAlt] = useState(announcement?.image_alt ?? '');
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Please choose an image file.'); return; }
    if (file.size > 15 * 1024 * 1024) { toast.error('Please choose an image under 15 MB.'); return; }
    setUploading(true);
    try {
      const blob = await prepareImage(file);
      const ext = blob.type === 'image/webp' ? 'webp' : (file.name.split('.').pop() || 'jpg').toLowerCase();
      const path = `${userId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || file.type });
      if (error) throw error;
      setImageUrl(supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);
    } catch {
      toast.error('Could not upload the image.');
    } finally {
      setUploading(false);
    }
  };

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
      image_url: imageUrl || null,
      image_alt: imageUrl ? imageAlt.trim() || null : null,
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
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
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
          <div className="space-y-1.5">
            <Label>Photo or graphic (optional)</Label>
            {imageUrl ? (
              <div className="space-y-2">
                <div className="relative">
                  <AnnouncementImage src={imageUrl} alt={imageAlt || title} />
                  <Button
                    type="button" variant="secondary" size="icon" aria-label="Remove the image"
                    className="absolute right-2 top-5 h-8 w-8" onClick={() => setImageUrl('')}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
                <Input value={imageAlt} maxLength={200} onChange={(e) => setImageAlt(e.target.value)} placeholder="Describe the image for people using screen readers" />
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground">
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                {uploading ? 'Uploading…' : 'Add a photo or graphic'}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" disabled={uploading}
                  onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--accent))]" />
            Pin to the top
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!valid || saving || uploading}>{announcement ? 'Save changes' : 'Post'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default Announcements;
