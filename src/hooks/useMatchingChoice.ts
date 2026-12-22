import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

/** The member's own choice to be suggested to fellow members, and how to change it. */
export const useMatchingChoice = () => {
  const { user, profile, refreshProfile } = useAuth();
  const [saving, setSaving] = useState(false);

  const setChoice = async (next: boolean) => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase.from('profiles').update({ matching_opt_in: next }).eq('user_id', user.id);
    if (!error) await refreshProfile();
    setSaving(false);
    if (error) toast.error('Could not save your choice. Please try again.');
    else toast.success(next ? 'You can now be suggested to fellow members.' : 'You will no longer be suggested to other members.');
  };

  return { on: !!profile?.matching_opt_in, saving, setChoice };
};
