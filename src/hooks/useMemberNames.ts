import { useCallback, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export type MemberName = { name: string; first: string | null; avatarUrl: string | null };

// Shared across every chat on the page, so a name is fetched once.
const cache: Record<string, MemberName> = {};

/** Names as First name + last initial (the privacy rule), from the member_names function. */
export const useMemberNames = () => {
  const [names, setNames] = useState<Record<string, MemberName>>(() => ({ ...cache }));
  const pending = useRef(new Set<string>());

  const need = useCallback(async (ids: (string | null | undefined)[]) => {
    const missing = Array.from(new Set(ids.filter((id): id is string => !!id && !cache[id] && !pending.current.has(id))));
    if (!missing.length) {
      setNames((prev) => (Object.keys(prev).length === Object.keys(cache).length ? prev : { ...cache }));
      return;
    }
    missing.forEach((id) => pending.current.add(id));
    const { data } = await supabase.rpc('member_names', { _ids: missing });
    (data ?? []).forEach((p) => { cache[p.user_id] = { name: p.name, first: p.first_name, avatarUrl: p.avatar_url }; });
    missing.forEach((id) => pending.current.delete(id));
    setNames({ ...cache });
  }, []);

  return { names, need };
};
