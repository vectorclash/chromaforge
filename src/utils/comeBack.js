// Google signs people in by leaving the site and coming back to its first page. These carry the page they were on
// across that, for this tab only; the piece they were making comes back with keepDesignOnce (staleChunk.js).
import { keepDesignOnce } from './staleChunk';

const KEY = 'cf-come-back';

/** @param {string} path */
export function comeBackTo(path) {
  keepDesignOnce();
  try {
    if (path) sessionStorage.setItem(KEY, path);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Blocked: they land on the first page, as before
  }
}

/**
 * Back from Google: puts the page they left in the address before anything has rendered, so the first page is never
 * seen on the way. What Google sent stays in the hash for Supabase. Once, and only ever to a page of ours.
 */
export function comeBack() {
  if (!/access_token|error/.test(location.hash)) return;
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (path && /^\/(?!\/)/.test(path) && !location.hash.includes('type=recovery'))
      history.replaceState(null, '', path + location.hash);
  } catch {
    // Blocked: the first page, then
  }
}
