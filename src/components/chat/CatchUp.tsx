import { AtSign } from 'lucide-react';
import { roomTitle, type OverviewRoom } from '@/lib/chat';

const ago = (iso: string | null) => {
  if (!iso) return '';
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600_000);
  if (h < 1) return 'just now';
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
};

/**
 * "While you were away": one small card per conversation with something new,
 * counted and named (no summaries): how many messages, from whom, mentions first.
 */
const CatchUp = ({ rooms, onOpen, max = 4 }: { rooms: OverviewRoom[]; onOpen: (r: OverviewRoom) => void; max?: number }) => {
  const fresh = rooms
    .filter((r) => r.unread > 0)
    .sort((a, b) => b.unread_mentions - a.unread_mentions || Number(b.kind === 'direct') - Number(a.kind === 'direct')
      || (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''))
    .slice(0, max);
  if (!fresh.length) return null;
  return (
    <section aria-label="While you were away" className="space-y-2">
      <p className="px-1 text-xs uppercase tracking-widest text-muted-foreground">While you were away</p>
      {fresh.map((r) => (
        <button key={r.id} onClick={() => onOpen(r)}
          className="block w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-left hover:border-primary">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-medium">{roomTitle(r)}</span>
            <span className="shrink-0 text-[11px] text-muted-foreground">{ago(r.last_message_at)}</span>
          </span>
          <span className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-primary">{r.unread} new</span>
            {r.unread_authors.length > 0 && <span className="truncate">from {r.unread_authors.join(', ')}</span>}
            {r.unread_mentions > 0 && (
              <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-full bg-accent/15 px-1.5 text-[11px] text-accent">
                <AtSign className="h-3 w-3" /> {r.unread_mentions}
              </span>
            )}
          </span>
        </button>
      ))}
    </section>
  );
};

export default CatchUp;
