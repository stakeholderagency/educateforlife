import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { COMMUNITY_VALUES } from '@/lib/chat';

type Person = { user_id: string; name: string };

/** /thank: thank a member for one of our values. Posted in the room and kept for Seeds. */
const ThankDialog = ({ roomId, initial, onClose }: { roomId: string; initial?: Person | null; onClose: () => void }) => {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  const [person, setPerson] = useState<Person | null>(initial ?? null);
  const [value, setValue] = useState<string>(COMMUNITY_VALUES[0]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (person || query.trim().length < 1) { setFound([]); return; }
    const t = window.setTimeout(async () => {
      const { data } = await supabase.rpc('mention_search', { _q: query.trim(), _room_id: roomId });
      setFound((data ?? []).map((d) => ({ user_id: d.user_id, name: d.name })));
    }, 200);
    return () => window.clearTimeout(t);
  }, [query, person, roomId]);

  const send = async () => {
    if (!person) return toast.error('Choose who you want to thank.');
    setBusy(true);
    const { error } = await supabase.rpc('thank_member', { _room_id: roomId, _to: person.user_id, _value: value, _note: note || null });
    setBusy(false);
    if (error) return toast.error(/20 times/.test(error.message) ? 'You can thank at most 20 times a day.' : 'Could not send your thanks.');
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Thank a member</DialogTitle>
          <DialogDescription>Your thank-you is posted here for everyone to see, and counts towards their Seeds.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="thank-who">Who</Label>
            {person ? (
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                {person.name}
                <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => { setPerson(null); setQuery(''); }}>Change</button>
              </div>
            ) : (
              <>
                <Input id="thank-who" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type a first name" autoFocus />
                {found.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {found.map((f) => (
                      <button key={f.user_id} className="rounded-full border border-border px-2.5 py-1 text-xs hover:border-primary" onClick={() => setPerson(f)}>{f.name}</button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium mb-1">For being…</legend>
            <div className="flex flex-wrap gap-1.5">
              {COMMUNITY_VALUES.map((v) => (
                <button key={v} type="button" onClick={() => setValue(v)}
                  className={`rounded-full border px-2.5 py-1 text-xs ${value === v ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground'}`}>
                  {v}
                </button>
              ))}
            </div>
          </fieldset>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} placeholder="What did they do? (optional)" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={send} disabled={busy || !person}>Say thank you</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ThankDialog;
