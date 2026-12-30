import { useCallback, useEffect, useState } from 'react';
import { seedTable, type SeedActivity } from '@/lib/seeds';

/**
 * The activities a member can offer to do: the ones in the Earn Seeds dialog.
 * With `all` (admins), also those switched off or without Seeds, so that earlier answers keep their name.
 */
export const useContributeActivities = (all = false) => {
  const [activities, setActivities] = useState<SeedActivity[] | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    setFailed(false);
    const query = seedTable('seed_activities').select('*').order('sort').order('title');
    const { data, error } = await (all ? query : query.eq('active', true).not('seeds', 'is', null));
    if (error) return setFailed(true);
    setActivities(data ?? []);
  }, [all]);
  useEffect(() => { reload(); }, [reload]);
  return { activities, failed, reload };
};
