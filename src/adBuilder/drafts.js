// Work that has not been saved, kept in this browser as it is made (2026-12-27): closing the page, a restart of the
// dev server or opening another ad used to lose it. The page works on one draft at a time; New and Open put it away,
// where Open shows it. A page holds a lock on its draft, so a second tab never takes it for one left behind.
const KEY = 'ad-builder-drafts';
const MOST = 8;
const lockName = id => `ad-draft:${id}`;

/** @typedef {{ id: string, at: number, open: boolean, slug: string | null, ad: any }} Draft */

let current = null; // this page's draft id
let release = () => {};
let claiming = null;

/** @returns {Draft[]} newest first */
function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter(d => d?.id && d.ad) : [];
  } catch {
    return [];
  }
}
function store(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    console.error('[ad builder] the draft could not be kept', e);
    return false;
  }
}

// Makes a draft this page's, unless another page has it. `wanted` is asked once the lock is free.
function hold(id, wanted = () => true) {
  return new Promise(resolve => {
    const take = () => {
      release();
      release = () => {};
      current = id;
    };
    if (!navigator.locks) {
      take();
      return resolve(true);
    }
    navigator.locks
      .request(lockName(id), { ifAvailable: true }, lock => {
        if (!lock || !wanted()) return resolve(false);
        take();
        const held = new Promise(done => (release = () => done(undefined)));
        resolve(true);
        return held;
      })
      .catch(() => resolve(false));
  });
}

async function claim() {
  // Twice: on a refresh the page before this one may not have let go yet
  for (let go = 0; go < 2; go++) {
    for (const d of read().filter(x => x.open)) if (await hold(d.id)) return;
    if (!read().some(x => x.open)) break;
    await new Promise(r => setTimeout(r, 300));
  }
  await hold(crypto.randomUUID());
}

/** The draft this page left behind, or null. Claimed once however often the builder mounts.
 * @returns {Promise<Draft | null>} */
export async function claimDraft() {
  await (claiming ??= claim());
  return read().find(d => d.id === current) ?? null;
}

/** Keeps the work as this page's draft. False when the browser would not. */
export function keepDraft(slug, ad, open = true) {
  if (!current) return false;
  const others = read().filter(d => d.id !== current);
  return store([{ id: current, at: Date.now(), open, slug, ad }, ...others].slice(0, MOST));
}

/** Forgets a draft: this page's, or the one named. */
export function dropDraft(id = current) {
  const list = read();
  if (list.some(d => d.id === id)) store(list.filter(d => d.id !== id));
}

/** Keeps the work for later, and starts this page on another draft. Its id, or null if it could not be kept. */
export function putAway(slug, ad) {
  const id = current;
  if (!keepDraft(slug, ad, false)) return null;
  freshDraft();
  return id;
}

/** This page's work is something else now. The id changes at once; the lock follows. */
export function freshDraft(id = crypto.randomUUID()) {
  release();
  release = () => {};
  current = id;
  hold(id, () => current === id);
}

/** The drafts to offer: not this page's, nor one open in another tab. */
export async function otherDrafts() {
  const held = new Set(
    navigator.locks ? ((await navigator.locks.query()).held ?? []).map(l => l.name) : []
  );
  return read().filter(d => d.id !== current && !held.has(lockName(d.id)));
}
