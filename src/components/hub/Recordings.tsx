import { useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { videoEmbedUrl } from '@/lib/video-embed';

export type Recording = {
  id: string;
  title: string;
  video_url: string;
  recorded_on: string;
  duration_label: string | null;
  created_at: string;
};

/** A YouTube thumbnail when there is one; other videos get a tinted tile. */
const thumbnailOf = (url: string) => {
  const embed = videoEmbedUrl(url);
  const m = embed?.match(/youtube-nocookie\.com\/embed\/([\w-]+)/);
  return m ? `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg` : null;
};

const TINTS = ['from-primary/30', 'from-accent/30', 'from-violet-500/30'];

const Recordings = ({ recordings, isAdmin, since, onChanged }: {
  recordings: Recording[]; isAdmin: boolean; since: string | null; onChanged: () => void;
}) => {
  const [playing, setPlaying] = useState<Recording | null>(null);
  const [adding, setAdding] = useState(false);

  if (!recordings.length && !isAdmin) return null;

  const open = (r: Recording) => {
    if (videoEmbedUrl(r.video_url)) setPlaying(r);
    else window.open(r.video_url, '_blank', 'noopener,noreferrer');
  };

  const remove = async (r: Recording) => {
    if (!window.confirm(`Remove the recording "${r.title}"?`)) return;
    const { error } = await supabase.from('community_recordings').delete().eq('id', r.id);
    if (error) toast.error('Could not remove the recording.');
    else onChanged();
  };

  return (
    <section id="recordings" aria-label="Townhall recordings" className="scroll-mt-28">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
        <h2 className="font-display text-xl font-semibold">Townhall recordings</h2>
        {isAdmin && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus className="w-4 h-4 mr-1.5" /> Add a recording
          </Button>
        )}
      </div>
      {!recordings.length && (
        <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          No recordings yet. Add a YouTube or Vimeo link (unlisted works) and every member can watch it here.
        </p>
      )}
      <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
        {recordings.map((r, i) => {
          const thumb = thumbnailOf(r.video_url);
          const isNew = since !== null && r.created_at > since;
          return (
            <div key={r.id} className="group relative rounded-xl border border-border bg-card overflow-hidden">
              <button onClick={() => open(r)} className="block w-full text-left" aria-label={`Play ${r.title}`}>
                <div className={`relative aspect-video bg-gradient-to-br ${TINTS[i % TINTS.length]} to-secondary flex items-center justify-center`}>
                  {thumb && <img src={thumb} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-80" />}
                  <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-background/75">
                    <Play className="w-5 h-5 fill-foreground" />
                  </span>
                  {r.duration_label && (
                    <span className="absolute right-2 bottom-2 rounded bg-background/80 px-1.5 text-xs">{r.duration_label}</span>
                  )}
                  {isNew && (
                    <span className="absolute left-2 top-2 rounded-full bg-accent px-2 text-[11px] font-bold text-accent-foreground">NEW</span>
                  )}
                </div>
                <div className="px-3.5 py-3">
                  <div className="text-sm font-semibold">{r.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(r.recorded_on).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                </div>
              </button>
              {isAdmin && (
                <Button
                  variant="ghost" size="icon" aria-label={`Remove ${r.title}`}
                  className="absolute right-1 top-1 bg-background/70"
                  onClick={() => remove(r)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <Dialog open={!!playing} onOpenChange={(o) => !o && setPlaying(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader><DialogTitle>{playing?.title}</DialogTitle></DialogHeader>
          {playing && (
            <div className="aspect-video w-full overflow-hidden rounded-lg bg-black">
              <iframe
                src={videoEmbedUrl(playing.video_url) ?? undefined}
                title={playing.title}
                className="h-full w-full"
                allow="autoplay; fullscreen; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {adding && <AddRecordingDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged(); }} />}
    </section>
  );
};

const AddRecordingDialog = ({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) => {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [length, setLength] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (title.trim().length < 3) return toast.error('Give the recording a title.');
    if (!/^https:\/\//i.test(url.trim())) return toast.error('Paste the full link, starting with https://');
    setSaving(true);
    const { error } = await supabase.from('community_recordings').insert({
      title: title.trim(), video_url: url.trim(), recorded_on: date, duration_label: length.trim() || null,
    });
    setSaving(false);
    if (error) toast.error('Could not add the recording.');
    else { toast.success('Recording added'); onSaved(); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a recording</DialogTitle>
          <DialogDescription>
            YouTube and Vimeo links play inside the hub; other links open in a new tab. Unlisted videos work.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rec-title">Title</Label>
            <Input id="rec-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="December Townhall" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rec-url">Video link</Label>
            <Input id="rec-url" value={url} inputMode="url" onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rec-date">Recorded on</Label>
              <Input id="rec-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-len">Length (optional)</Label>
              <Input id="rec-len" value={length} maxLength={12} onChange={(e) => setLength(e.target.value)} placeholder="58:12" />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Adding…' : 'Add recording'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default Recordings;
