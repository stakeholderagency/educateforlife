import { Fragment } from 'react';

/** Message text with @mentions and links picked out. Plain text otherwise (no HTML). */
const MessageBody = ({ body, mentionNames }: { body: string; mentionNames: string[] }) => {
  const names = mentionNames.filter(Boolean).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts: { text: string; kind: 'text' | 'mention' | 'link' }[] = [];
  const pattern = new RegExp(`(https?://[^\\s]+)${names.length ? `|(@(?:${names.join('|')}))` : ''}`, 'gu');
  let last = 0;
  for (const m of body.matchAll(pattern)) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ text: body.slice(last, i), kind: 'text' });
    parts.push({ text: m[0], kind: m[1] ? 'link' : 'mention' });
    last = i + m[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last), kind: 'text' });
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {p.kind === 'mention' ? <span className="rounded bg-primary/15 px-1 text-primary font-medium">{p.text}</span>
            : p.kind === 'link' ? <a href={p.text} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline break-all">{p.text}</a>
            : p.text}
        </Fragment>
      ))}
    </>
  );
};

export default MessageBody;
