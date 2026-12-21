import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lightbulb, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { initialsOf } from '@/lib/hub';
import { SENSITIVE, type Match } from '@/lib/chat';
import ReasonChips from './ReasonChips';

type Related = { id: string; room_slug: string; room_name: string; author: string; excerpt: string };

/**
 * "Who can help with this?" Shown only to the person who asked, right under their
 * question: up to three members whose profile fits, and earlier messages on the topic.
 * Nothing is sent until the member chooses to tag someone.
 */
const HelpSuggestions = ({ question, roomId, onTag, onClose }: {
  question: { id: string; body: string };
  roomId: string;
  onTag: (people: { user_id: string; first: string }[]) => Promise<void>;
  onClose: () => void;
}) => {
  const [people, setPeople] = useState<Match[] | null>(null);
  const [related, setRelated] = useState<Related[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Bring the suggestions into view inside the chat once they are there.
  useEffect(() => {
    const el = box.current;
    const scroller = el?.closest('.overflow-y-auto');
    if (!el || !scroller) return;
    const below = el.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 16;
    if (below > 0) scroller.scrollTop += below;
  }, [people, related]);

  useEffect(() => {
    if (SENSITIVE.test(question.body)) { setPeople([]); return; }
    (async () => {
      const [{ data: m }, { data: r }] = await Promise.all([
        supabase.rpc('match_members', { _purpose: 'question', _text: question.body, _room_id: roomId, _limit: 3 }),
        supabase.rpc('related_messages', { _text: question.body, _exclude: question.id }),
      ]);
      setPeople((m ?? []) as Match[]);
      setRelated((r ?? []) as Related[]);
      setPicked(((m ?? []) as Match[]).slice(0, 2).map((x) => x.user_id));
    })();
  }, [question.id, question.body, roomId]);

  if (people === null || (!people.length && !related.length)) return null;

  const tag = async () => {
    setBusy(true);
    await onTag(people.filter((p) => picked.includes(p.user_id)).map((p) => ({ user_id: p.user_id, first: p.name.split(' ')[0] })));
    setBusy(false);
    onClose();
  };

  return (
    <div ref={box} className="mt-2 max-w-xl rounded-xl border border-dashed border-primary/50 bg-card p-3.5 text-sm" aria-label="Who can help with this">
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-center gap-1.5 font-medium"><Lightbulb className="h-4 w-4 text-accent" /> Who could help with this?</p>
        <button onClick={onClose} aria-label="Hide suggestions" className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">Only you see this. Picked from what members share in their profiles.</p>

      {people.length > 0 && (
        <div className="mt-2.5 space-y-2">
          {people.map((p) => (
            <label key={p.user_id} className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-2 accent-primary" checked={picked.includes(p.user_id)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, p.user_id] : picked.filter((x) => x !== p.user_id))} />
              <Avatar className="h-7 w-7 border border-primary/25">
                <AvatarImage src={p.avatar_url || undefined} />
                <AvatarFallback className="text-[10px] bg-primary/20 text-primary">{initialsOf(p.name)}</AvatarFallback>
              </Avatar>
              <span className="min-w-0">
                <span className="font-medium">{p.name}</span>
                <ReasonChips reasons={p.reasons} max={2} />
              </span>
            </label>
          ))}
          <Button size="sm" onClick={tag} disabled={busy || !picked.length}>Ask them in a reply</Button>
        </div>
      )}

      {related.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Talked about before</p>
          {related.map((r) => (
            <Link key={r.id} to={`/chat/${r.room_slug}?m=${r.id}`} className="block rounded-lg bg-secondary/50 px-2.5 py-1.5 hover:bg-secondary">
              <span className="text-xs text-muted-foreground">{r.author} in {r.room_name}</span>
              <span className="block truncate">{r.excerpt}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

export default HelpSuggestions;
