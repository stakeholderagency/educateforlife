import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * A short list of tags: type, press Enter (or +), remove with ×.
 * maxChars limits each entry (default 60); showCount shows the characters used while typing.
 */
const TagField = ({ id, label, hint, value, onChange, max, placeholder, suggestions = [], maxChars = 60, showCount = false }: {
  id: string; label: string; hint?: string; value: string[]; onChange: (v: string[]) => void;
  max: number; placeholder: string; suggestions?: string[]; maxChars?: number; showCount?: boolean;
}) => {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const t = raw.trim().slice(0, maxChars);
    if (!t || value.length >= max || value.some((v) => v.toLowerCase() === t.toLowerCase())) return;
    onChange([...value, t]);
    setDraft('');
  };
  const left = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase())).slice(0, 6);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="flex gap-2">
        <Input id={id} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={placeholder} maxLength={maxChars}
          disabled={value.length >= max} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(draft); } }} className="flex-1" />
        <Button type="button" size="icon" onClick={() => add(draft)} disabled={value.length >= max} aria-label={`Add to ${label}`}><Plus className="h-4 w-4" /></Button>
      </div>
      {showCount && value.length < max && (
        <p className={`text-[11px] ${draft.length >= maxChars ? 'text-primary' : 'text-muted-foreground'}`} aria-live="polite">
          {draft.length} / {maxChars} characters{draft.length ? ' · press Enter or + to add' : ''}
        </p>
      )}
      {left.length > 0 && value.length < max && (
        <div className="flex flex-wrap gap-1.5">
          {left.map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-full border border-dashed border-border px-2.5 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary">+ {s}</button>
          ))}
        </div>
      )}
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((v) => (
            <span key={v} className="inline-flex max-w-full items-center gap-1 break-words rounded-xl bg-secondary px-2.5 py-0.5 text-left text-xs">
              {v}
              <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} aria-label={`Remove ${v}`} className="hover:text-destructive"><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
      <p className="text-right text-[11px] text-muted-foreground">{value.length} / {max}</p>
    </div>
  );
};

export default TagField;
