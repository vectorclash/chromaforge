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

/** The page to go back to, once. Only ever one of ours. */
export function takeComeBack() {
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return path && /^\/(?!\/)/.test(path) ? path : null;
  } catch {
    return null;
  }
}
