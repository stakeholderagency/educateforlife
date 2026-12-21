import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Library, Play } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { videos, thumbnailOf, type Video } from '@/data/library';

const KIND_LABEL: Record<Video['category'], string> = {
  all: 'Video', interview: 'Interview', presentation: 'Talk', sprint: 'Sprint session', creative: 'Creative',
};

// Interviews first, then the other featured talks, then the rest.
const rank = (v: Video) => (v.category === 'interview' ? 0 : v.featured ? 1 : 2);
const picks = [...videos].sort((a, b) => rank(a) - rank(b)).slice(0, 4);

/** A few hand-picked interviews and talks from the Community Library, playable right on the Hub. */
const LibraryShowcase = () => {
  const [playing, setPlaying] = useState<Video | null>(null);
  if (!picks.length) return null;
  const [lead, ...rest] = picks;

  return (
    <section aria-label="From the Library">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
        <h2 className="font-display text-xl font-semibold flex items-center gap-2">
          <Library className="w-5 h-5 text-primary" /> From the Library
        </h2>
        <Link to="/library" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          Browse all {videos.length} videos <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-5">
        <button
          onClick={() => setPlaying(lead)}
          aria-label={`Play ${lead.title}`}
          className="group relative overflow-hidden rounded-2xl border border-border bg-card text-left md:col-span-3"
        >
          <div className="relative aspect-video">
            <img src={thumbnailOf(lead)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent" />
            <span className="absolute left-1/2 top-[40%] flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary/90 shadow-lg transition-transform group-hover:scale-110">
              <Play className="ml-1 h-7 w-7 text-primary-foreground" fill="currentColor" />
            </span>
            <div className="absolute inset-x-0 bottom-0 p-4 md:p-5">
              <span className="inline-block rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-accent-foreground">
                {KIND_LABEL[lead.category]}
              </span>
              <h3 className="mt-2 font-display text-lg font-semibold leading-snug line-clamp-2">{lead.title}</h3>
              <p className="mt-1 hidden text-sm text-muted-foreground line-clamp-2 sm:block">{lead.description}</p>
              <span className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground"><Clock className="w-3 h-3" /> {lead.duration}</span>
            </div>
          </div>
        </button>

        <ul className="flex flex-col gap-3 md:col-span-2">
          {rest.map((v) => (
            <li key={v.id}>
              <button
                onClick={() => setPlaying(v)}
                aria-label={`Play ${v.title}`}
                className="group flex w-full gap-3 rounded-xl border border-border bg-card p-2 text-left hover:border-primary/40"
              >
                <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-secondary">
                  <img src={thumbnailOf(v, 'mqdefault')} alt="" loading="lazy" className="h-full w-full object-cover" />
                  <span className="absolute inset-0 flex items-center justify-center bg-background/30 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play className="h-6 w-6 text-foreground" fill="currentColor" />
                  </span>
                  <span className="absolute bottom-1 right-1 rounded bg-background/80 px-1 text-[10px]">{v.duration}</span>
                </div>
                <div className="min-w-0 py-0.5">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-primary">{KIND_LABEL[v.category]}</div>
                  <div className="text-sm font-semibold leading-snug line-clamp-2">{v.title}</div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <Dialog open={!!playing} onOpenChange={(o) => !o && setPlaying(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader><DialogTitle>{playing?.title}</DialogTitle></DialogHeader>
          {playing && (
            <div className="aspect-video w-full overflow-hidden rounded-lg bg-black">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${playing.youtubeId}?autoplay=1&rel=0`}
                title={playing.title}
                className="h-full w-full"
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default LibraryShowcase;
