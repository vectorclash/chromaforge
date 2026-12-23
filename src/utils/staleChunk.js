// A tab older than the site's last deploy asks for code files the deploy has deleted.
//
// Every push to master replaces the hashed chunks on the server (deploy.yml's rsync
// --delete-after), so a tab loaded before it keeps naming chunks that no longer exist. Route
// chunks are covered by lazyWithReload. This covers code a page imports on demand: the 3D flight
// (three.js and tunnelScene) loads only when someone opens the Animation tab, and StudioPage is
// eager (the homepage hero IS the studio), so going from the homepage to the studio never loads a
// fresh route chunk that would have triggered that reload. The import then fails, and the preview
// reported it as "Animations need WebGL" (2026-12-08, Aaron: on iOS Safari, where tabs live for
// days across deploys, the Animation tab "always" showed the WebGL warning and a refresh fixed it).

// Each engine words a failed dynamic import differently; Vite's preload helper adds its own.
const CHUNK_ERROR = /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module|unable to preload css|failed to load module script/i;

/** @param {any} err */
export function isChunkLoadError(err) {
  const message = String(err?.message || err || '');
  return CHUNK_ERROR.test(message);
}

const KEEP_DESIGN_KEY = 'cf-keep-design-once';

function storage() {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Reload the page once to pick up the current build, keeping the design on screen across it.
 * Returns true when a reload is under way. The guard allows one reload per `name` until
 * `staleChunkRecovered(name)` clears it, so a failure that a reload does not fix (a real network
 * outage) falls through to the caller's own error handling instead of looping.
 * @param {string} name
 */
export function reloadForNewBuild(name) {
  const store = storage();
  if (!store) return false;
  const key = `cf-chunk-reload-${name}`;
  if (store.getItem(key)) return false;
  try {
    store.setItem(key, '1');
    // The studio normally opens on new art after a reload (activeDesignSession's FRESH_PATHS);
    // this reload is ours, not the visitor's, so it comes back on the same design.
    store.setItem(KEEP_DESIGN_KEY, '1');
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** The import worked: a later deploy in the same tab may reload again. @param {string} name */
export function staleChunkRecovered(name) {
  try {
    storage()?.removeItem(`cf-chunk-reload-${name}`);
  } catch {
    // nothing to clear
  }
}

/** Bring this tab's design back on the next load, whichever page that is. Once. */
export function keepDesignOnce() {
  try {
    storage()?.setItem(KEEP_DESIGN_KEY, '1');
  } catch {
    // Blocked: that load opens on new art, as it would have
  }
}

/** True once, on the load that follows reloadForNewBuild or keepDesignOnce. */
export function takeKeepDesignOnce() {
  const store = storage();
  if (!store) return false;
  try {
    if (!store.getItem(KEEP_DESIGN_KEY)) return false;
    store.removeItem(KEEP_DESIGN_KEY);
    return true;
  } catch {
    return false;
  }
}
