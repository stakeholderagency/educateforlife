import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { clearReturn, pendingReturn, rememberReturn } from '@/lib/returnTo';

/** Pages a member can still open before answering the welcome questions. */
const OPEN = ['/welcome', '/profile/setup', '/auth', '/reset-password', '/legacy/', '/code-of-conduct', '/memorandum', '/programs'];

/** Where signing in or answering the questions ends; from here we go on to the page they wanted. */
const LANDINGS = ['/', '/auth', '/hub', '/people', '/profile/setup'];

/** Every member must answer the Pathways welcome questions, new, legacy and existing (Lazi, 2026-12-22). */
export const mustAnswerWelcome = (profile: unknown) => {
  const p = profile as { onboarding_completed?: boolean; welcome_answered_at?: string | null } | null;
  return !!p?.onboarding_completed && !p.welcome_answered_at;
};

/**
 * Sends a member who has not answered the welcome questions back to them,
 * from any member page. Public pages (home, Programs, Code of Conduct) stay open.
 * Then takes them to the page they first asked for, if any (lib/returnTo).
 */
const WelcomeGuard = () => {
  const { user, profile, loading } = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (loading || !user || !profile?.onboarding_completed) return;
    if (!mustAnswerWelcome(profile)) {
      const wanted = pendingReturn();
      if (!wanted) return;
      if (wanted.split('?')[0] === pathname) clearReturn();
      else if (LANDINGS.includes(pathname)) navigate(wanted, { replace: true });
      return;
    }
    if (pathname === '/' || OPEN.some((o) => pathname === o || (o.endsWith('/') && pathname.startsWith(o)))) return;
    if (!LANDINGS.includes(pathname)) rememberReturn(pathname + search);
    navigate((profile as { is_legacy_member?: boolean })?.is_legacy_member ? '/welcome?from=legacy' : '/welcome', { replace: true });
  }, [loading, user, profile, pathname, search, navigate]);
  return null;
};

export default WelcomeGuard;
