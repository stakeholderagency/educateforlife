import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

/** Pages a member can still open before answering the welcome questions. */
const OPEN = ['/welcome', '/profile/setup', '/auth', '/reset-password', '/legacy/', '/code-of-conduct', '/memorandum', '/programs'];

/** Every member must answer the Pathways welcome questions, new, legacy and existing (Lazi, 2026-12-22). */
export const mustAnswerWelcome = (profile: unknown) => {
  const p = profile as { onboarding_completed?: boolean; welcome_answered_at?: string | null } | null;
  return !!p?.onboarding_completed && !p.welcome_answered_at;
};

/**
 * Sends a member who has not answered the welcome questions back to them,
 * from any member page. Public pages (home, Programs, Code of Conduct) stay open.
 */
const WelcomeGuard = () => {
  const { user, profile, loading } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (loading || !user || !mustAnswerWelcome(profile)) return;
    if (pathname === '/' || OPEN.some((o) => pathname === o || (o.endsWith('/') && pathname.startsWith(o)))) return;
    navigate((profile as { is_legacy_member?: boolean })?.is_legacy_member ? '/welcome?from=legacy' : '/welcome', { replace: true });
  }, [loading, user, profile, pathname, navigate]);
  return null;
};

export default WelcomeGuard;
