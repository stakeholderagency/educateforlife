import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type PickedMember = { user_id: string; name: string };

/** Find one member by name. Names show as first name and last initial, like everywhere else. */
const MemberPicker = ({ label, value, onChange }: { label: string; value: PickedMember | null; onChange: (m: PickedMember | null) => void }) => {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<PickedMember[] | null>(null);

  useEffect(() => {
    if (!query.trim()) return setFound(null);
    let current = true;
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('mention_search', { _q: query.trim() });
      if (current) setFound((data ?? []).map((m) => ({ user_id: m.user_id, name: m.name })));
    }, 250);
    return () => { current = false; clearTimeout(t); };
  }, [query]);

  if (value) {
    return (
      <div className="space-y-1.5">
        <p className="text-sm font-medium">{label}</p>
        <div className="flex items-center justify-between rounded-lg border border-primary bg-primary/5 py-1.5 pl-3 pr-1.5">
          <span>{value.name}</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => { onChange(null); setQuery(''); }}>Change</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor="member-picker">{label}</Label>
      <Input id="member-picker" autoComplete="off" placeholder="Type their first name" value={query} onChange={(e) => setQuery(e.target.value)} />
      {found && (found.length === 0 ? <p className="text-[13px] text-muted-foreground">No member found with that first name.</p> : (
        <ul className="overflow-hidden rounded-lg border border-border">
          {found.map((m) => (
            <li key={m.user_id}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => onChange(m)}>{m.name}</button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
};

export default MemberPicker;
