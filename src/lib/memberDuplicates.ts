import { supabase } from '@/integrations/supabase/client';

/** A member record: an account, or a Legacy member who has not activated. */
export type MemberRef = `user:${string}` | `legacy:${string}`;
export interface PickedMember { ref: MemberRef; name: string; email?: string }

export const MAX_MERGE = 5;

/** "José de la Cruz" and "cruz de la jose" give the same key. */
const nameKey = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(' ');

/** Group number per record that shares its name (first and last) or email with another one. */
export function duplicateGroups(rows: { id: string; name: string; email?: string }[]): Record<string, number> {
  const parent = rows.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    const name = nameKey(r.name);
    const email = (r.email || '').trim().toLowerCase();
    // A first name alone says too little.
    for (const key of [name.includes(' ') && `n:${name}`, email && `e:${email}`]) {
      if (!key) continue;
      if (seen.has(key)) parent[root(i)] = root(seen.get(key)!); else seen.set(key, i);
    }
  });
  const size: Record<number, number> = {};
  rows.forEach((_, i) => { size[root(i)] = (size[root(i)] || 0) + 1; });
  return Object.fromEntries(rows.map((r, i) => [r.id, root(i)] as const).filter(([, g]) => size[g] > 1));
}

/** Calls the member-account function; returns the reason in words when it refuses. */
export async function memberAdminAction(body: Record<string, unknown>): Promise<{ error?: string; warning?: string }> {
  const { data, error } = await supabase.functions.invoke('member-account', { body });
  if (!error) return { warning: data?.warning };
  try {
    const detail = await (error as { context?: Response }).context?.json();
    if (detail?.error) return { error: detail.error };
  } catch { /* fall through */ }
  return { error: 'No answer from the server. Reload the page to see if it worked before you try again.' };
}
