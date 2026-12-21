import { useEffect, useRef, useState } from 'react';
import { Send, Slash } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { mentionAt, SLASH_COMMANDS, type SlashCommand } from '@/lib/chat';

type Person = { user_id: string; name: string; first_name: string | null };
export type Outgoing = { body: string; mentions: string[]; isQuestion: boolean };

/**
 * The message box. Type @ to mention a member, or / for shortcuts:
 * /ask, /group, /event, /thank.
 */
const Composer = ({ roomId, placeholder, onSend, onCommand, slash = true, autoFocus = false, initial = '' }: {
  roomId: string;
  placeholder: string;
  onSend: (m: Outgoing) => Promise<boolean>;
  onCommand?: (cmd: SlashCommand, rest: string) => Promise<boolean> | boolean;
  slash?: boolean;
  autoFocus?: boolean;
  initial?: string;
}) => {
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const [found, setFound] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const chosen = useRef<Record<string, string>>({}); // first name -> user id
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { setText(initial); }, [initial]);

  const slashQuery = slash && /^\/\w*$/.test(text) ? text.toLowerCase() : null;
  const commands = slashQuery !== null ? SLASH_COMMANDS.filter((c) => c.cmd.startsWith(slashQuery)) : [];

  useEffect(() => {
    if (!mention || mention.query.length < 1) { setFound([]); return; }
    const t = window.setTimeout(async () => {
      const { data } = await supabase.rpc('mention_search', { _q: mention.query, _room_id: roomId });
      setFound(data ?? []);
      setActive(0);
    }, 150);
    return () => window.clearTimeout(t);
  }, [mention, roomId]);

  const onChange = (value: string, cursor: number) => {
    setText(value);
    setMention(mentionAt(value, cursor));
  };

  const pickPerson = (p: Person) => {
    if (!mention) return;
    const first = (p.first_name || p.name.split(' ')[0]).trim();
    chosen.current[first] = p.user_id;
    const next = `${text.slice(0, mention.start)}@${first} ${text.slice(mention.start + 1 + mention.query.length)}`;
    setText(next);
    setMention(null);
    setFound([]);
    window.setTimeout(() => ref.current?.focus(), 0);
  };

  const pickCommand = async (cmd: SlashCommand) => {
    if (cmd === '/ask' || cmd === '/event') { setText(`${cmd} `); ref.current?.focus(); return; }
    setText('');
    await onCommand?.(cmd, '');
  };

  const submit = async () => {
    const raw = text.trim();
    if (!raw || sending) return;
    const cmd = slash ? SLASH_COMMANDS.find((c) => raw === c.cmd || raw.startsWith(`${c.cmd} `)) : undefined;
    let body = raw;
    let isQuestion = false;
    if (cmd) {
      const rest = raw.slice(cmd.cmd.length).trim();
      if (cmd.cmd === '/ask') {
        if (!rest) return;
        body = rest;
        isQuestion = true;
      } else {
        setSending(true);
        const handled = await onCommand?.(cmd.cmd, rest);
        setSending(false);
        if (handled) setText('');
        return;
      }
    }
    const mentions = Object.entries(chosen.current)
      .filter(([first]) => new RegExp(`@${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(body))
      .map(([, id]) => id);
    setSending(true);
    const ok = await onSend({ body, mentions, isQuestion });
    setSending(false);
    if (ok) { setText(''); chosen.current = {}; }
  };

  const menuOpen = commands.length > 0 || found.length > 0;

  return (
    <div className="relative">
      {menuOpen && (
        <div className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-border bg-popover p-1.5 shadow-lg z-20" role="listbox">
          {commands.map((c, i) => (
            <button key={c.cmd} type="button" role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pickCommand(c.cmd); }}
              className={`flex w-full items-baseline gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${i === active ? 'bg-secondary' : ''}`}>
              <span className="font-mono text-primary">{c.cmd}</span>
              <span className="font-medium">{c.label}</span>
              <span className="truncate text-xs text-muted-foreground">{c.hint}</span>
            </button>
          ))}
          {found.map((p, i) => (
            <button key={p.user_id} type="button" role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pickPerson(p); }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${i === active ? 'bg-secondary' : ''}`}>
              @{p.name}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          ref={ref}
          value={text}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          onKeyDown={(e) => {
            const n = commands.length || found.length;
            if (n && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
              return;
            }
            if (n && (e.key === 'Tab' || e.key === 'Enter')) {
              e.preventDefault();
              if (commands.length) pickCommand(commands[active]?.cmd ?? commands[0].cmd);
              else pickPerson(found[active] ?? found[0]);
              return;
            }
            if (e.key === 'Escape') { setMention(null); setFound([]); return; }
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
          }}
          placeholder={placeholder}
          aria-label="Message"
          rows={1}
          maxLength={2000}
          className="min-h-[44px] max-h-32 resize-none bg-background/60 text-base md:text-sm"
        />
        {slash && (
          <Button type="button" size="icon" variant="ghost" className="h-11 w-11 shrink-0 text-muted-foreground" aria-label="Shortcuts"
            onClick={() => { setText('/'); ref.current?.focus(); }}>
            <Slash className="h-4 w-4" />
          </Button>
        )}
        <Button size="icon" className="h-11 w-11 shrink-0" onClick={submit} disabled={!text.trim() || sending} aria-label="Send message">
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
};

export default Composer;
