import { supabase, isSupabaseConfigured } from './supabase';
import { remember } from '../render/foundColors';

// Data-access layer for saved designs. A design is stored seed-first: `data` holds the
// canonical { generatorVersion, seed, colors, ... } payload (or { animation, frames } for
// animations), reconstructable at any resolution. Relational columns carry ownership,
// visibility, and like counts.

// Every row read brings a chaos piece's found colors with it
const read = rows => {
  for (const row of rows) remember(row?.data);
  return rows;
};

function client() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured. Add credentials to .env.local.');
  }
  return supabase;
}

async function currentUser() {
  const {
    data: { user }
  } = await client().auth.getUser();
  return user;
}

// Persist a design for the signed-in user. `data` is the seed-based payload.
export async function saveDesign({ title = null, kind = 'image', data, isPublic = true }) {
  const sb = client();
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in to save a design.');

  const { data: row, error } = await sb
    .from('designs')
    .insert({ user_id: user.id, title, kind, data, is_public: isPublic })
    .select()
    .single();
  if (error) throw error;
  return row;
}

export async function getDesign(id) {
  const { data, error } = await client().from('designs').select('*').eq('id', id).single();
  if (error) throw error;
  read([data]);
  return data;
}

// Public gallery feed, newest first. `before` is an ISO timestamp for keyset pagination.
// `excludeUserId` makes "Public" mean "everyone else's" for signed-in users -- both the
// gallery page and the product-page picker have a separate My Designs tab, so the same
// design appearing under both tabs read as a duplicate, not as membership in two lists.
export async function listPublicDesigns({ limit = 30, before = null, kind = null, excludeUserId = null } = {}) {
  // Disambiguate the profiles embed: `likes` also links designs<->profiles, so PostgREST
  // sees two relationship paths. The `!designs_user_id_fkey` hint pins it to the author FK.
  let query = client()
    .from('designs')
    .select('*, profiles!designs_user_id_fkey(username, display_name, avatar_url)')
    .eq('is_public', true)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (before) query = query.lt('created_at', before);
  if (kind) query = query.eq('kind', kind);
  if (excludeUserId) query = query.neq('user_id', excludeUserId);

  const { data, error } = await query;
  if (error) throw error;
  return read(data);
}

// Top-liked public designs for the homepage gallery preview, most-liked first.
export async function listTopLikedDesigns({ limit = 8 } = {}) {
  const { data, error } = await client()
    .from('designs')
    .select('*, profiles!designs_user_id_fkey(username, display_name, avatar_url)')
    .eq('is_public', true)
    .order('likes_count', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return read(data);
}

// The homepage's hand-picked designs (migration 0027), in the admin's chosen order (`position`,
// 0028; created_at breaks a tie, e.g. a half-finished reorder). The table
// caps itself at 8 and only accepts public images; a design made private after being picked comes
// back with a null embed (designs' own RLS) and is dropped here.
export const MAX_FEATURED = 8;

export async function listFeaturedDesigns() {
  const { data, error } = await client()
    .from('featured_designs')
    .select('position, created_at, designs(*, profiles!designs_user_id_fkey(username, display_name, avatar_url))')
    .order('position', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return read(data.map(row => row.designs).filter(Boolean));
}

// Ids only, for the gallery's admin controls (which designs are currently picked).
export async function listFeaturedIds() {
  const { data, error } = await client().from('featured_designs').select('design_id');
  if (error) throw error;
  return data.map(row => row.design_id);
}

// Admin only (RLS, 0028): writes the homepage order, `ids` first to last. Every pick is written,
// not just the two that swapped, so one call also repairs any tie a failed earlier write left.
export async function setFeaturedOrder(ids) {
  const sb = client();
  const results = await Promise.all(
    ids.map((id, i) =>
      sb.from('featured_designs').update({ position: i + 1 }).eq('design_id', id).select('design_id')
    )
  );
  const failed = results.find(r => r.error);
  if (failed) throw failed.error;
  // RLS refuses an update by matching no rows, not with an error.
  if (results.some(r => !r.data?.length)) throw new Error('The featured order was not saved.');
}

// Admin only -- RLS refuses anyone else, and the table refuses a 9th pick or an animation.
export async function setDesignFeatured(designId, featured) {
  const sb = client();
  const { error } = featured
    ? await sb.from('featured_designs').insert({ design_id: designId })
    : await sb.from('featured_designs').delete().eq('design_id', designId);
  if (error) throw error;
}

// Options are all optional so the Gallery's existing unbounded "my designs" tab keeps
// working; the ProductPage artwork-picker modal passes a real `limit` + `before` cursor
// (same keyset pagination as listPublicDesigns) so it never fetches a whole library.
export async function listMyDesigns({ limit = null, before = null, kind = null } = {}) {
  const sb = client();
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in.');

  let query = sb
    .from('designs')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });
  if (before) query = query.lt('created_at', before);
  if (kind) query = query.eq('kind', kind);
  if (limit) query = query.limit(limit);

  const { data, error } = await query;
  if (error) throw error;
  return read(data);
}

// Row count only (no rows fetched -- head:true) for the artwork-picker modal's
// "page n / m" pager, which uses keyset pagination and so can't derive a total itself.
export async function countDesigns({ mine = false, kind = null, excludeUserId = null } = {}) {
  const sb = client();
  let query = sb.from('designs').select('id', { count: 'exact', head: true });
  if (mine) {
    const user = await currentUser();
    if (!user) throw new Error('You must be signed in.');
    query = query.eq('user_id', user.id);
  } else {
    query = query.eq('is_public', true);
    // Must mirror listPublicDesigns' exclusion exactly, or the pager's "n / m" total
    // counts pages the list queries will never return.
    if (excludeUserId) query = query.neq('user_id', excludeUserId);
  }
  if (kind) query = query.eq('kind', kind);

  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

export async function deleteDesign(id) {
  const sb = client();
  const user = await currentUser();
  const { error } = await sb.from('designs').delete().eq('id', id);
  if (error) throw error;
  // Best-effort: the design row is already gone at this point, so a thumbnail-removal
  // failure shouldn't surface as a failed delete -- a stray orphaned thumbnail is far
  // cheaper than telling the user their delete didn't work. Path matches
  // uploadDesignThumbnail's own scheme; a design with no thumbnail (pre-dates the
  // thumbnail feature, or the upload never succeeded) just 404s here, same as it already
  // does client-side via <img onError>.
  if (user) {
    await sb.storage.from(THUMBNAIL_BUCKET).remove([`${user.id}/${id}.jpg`]).catch(() => {});
  }
}

// Lightweight count + total-likes for the signed-in user's own designs, for the account
// page's stats line -- one query (count header + the likes_count column already kept in
// sync by a DB trigger), rather than listMyDesigns()'s full rows.
export async function getMyDesignStats() {
  const sb = client();
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in.');

  const { data, error, count } = await sb
    .from('designs')
    .select('likes_count', { count: 'exact' })
    .eq('user_id', user.id);
  if (error) throw error;

  return {
    designCount: count ?? data.length,
    totalLikes: data.reduce((sum, row) => sum + (row.likes_count || 0), 0)
  };
}

const THUMBNAIL_BUCKET = 'design-thumbnails';

// Upload a thumbnail for a design the signed-in user owns. Path is
// `${user_id}/${design_id}.jpg` so storage RLS can key off the folder alone -- see
// supabase/migrations/0002_design_thumbnails_storage.sql. upsert:true lets re-saving
// regenerate a design's thumbnail in place.
export async function uploadDesignThumbnail(designId, blob) {
  const sb = client();
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in to upload a thumbnail.');

  const path = `${user.id}/${designId}.jpg`;
  const { error } = await sb.storage
    .from(THUMBNAIL_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
}

// Public URL for a design's thumbnail, keyed by the design's owner + id. Returns null
// when Supabase isn't configured; callers should already be handling a missing/404
// image (older designs predating this feature simply have nothing at this path).
export function getThumbnailUrl(userId, designId) {
  if (!isSupabaseConfigured || !userId) return null;
  const path = `${userId}/${designId}.jpg`;
  return supabase.storage.from(THUMBNAIL_BUCKET).getPublicUrl(path).data.publicUrl;
}

// Design ids the signed-in user has liked, among the given list -- used to seed each
// gallery card's initial liked/unliked state. Returns an empty array when signed out
// (no error -- callers render unliked hearts for anonymous visitors) rather than throwing,
// since this is meant to be called unconditionally alongside the gallery's own list fetch.
export async function listMyLikedIds(designIds) {
  if (!designIds || designIds.length === 0) return [];
  const sb = client();
  const user = await currentUser();
  if (!user) return [];

  const { data, error } = await sb
    .from('likes')
    .select('design_id')
    .eq('user_id', user.id)
    .in('design_id', designIds);
  if (error) throw error;
  return data.map(row => row.design_id);
}

// Every design the signed-in user has liked (ids). [] when signed out.
export async function listMyLikes() {
  const sb = client();
  const user = await currentUser();
  if (!user) return [];
  const { data, error } = await sb.from('likes').select('design_id').eq('user_id', user.id);
  if (error) throw error;
  return data.map(row => row.design_id);
}

// Toggle the signed-in user's like on a design. Returns the new liked state.
// designs.likes_count is kept in sync by a database trigger.
export async function toggleLike(designId) {
  const sb = client();
  const user = await currentUser();
  if (!user) throw new Error('You must be signed in to like a design.');

  const { data: existing } = await sb
    .from('likes')
    .select('design_id')
    .eq('user_id', user.id)
    .eq('design_id', designId)
    .maybeSingle();

  if (existing) {
    const { error } = await sb
      .from('likes')
      .delete()
      .eq('user_id', user.id)
      .eq('design_id', designId);
    if (error) throw error;
    return { liked: false };
  }

  const { error } = await sb.from('likes').insert({ user_id: user.id, design_id: designId });
  if (error) throw error;
  return { liked: true };
}
