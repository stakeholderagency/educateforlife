/**
 * Remembers the page a visitor wanted when they first have to sign in or answer the
 * welcome questions, so they get there afterwards (e.g. from an email button).
 * localStorage, not sessionStorage: a magic link opens in a new tab. Kept for an hour.
 */
const KEY = 'efl-return-to';
const MAX_AGE = 60 * 60 * 1000;

export const rememberReturn = (path: string) => {
  try { localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() })); } catch { /* private mode: they land on the Hub */ }
};

export const pendingReturn = (): string | null => {
  try {
    const { path, at } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof path === 'string' && /^\/(?![/\\])/.test(path) && Date.now() - at < MAX_AGE) return path;
  } catch { /* fall through */ }
  return null;
};

export const clearReturn = () => {
  try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ }
};
