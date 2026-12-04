// How full the free plans are. Listing photos are kept inside the database (table "files"),
// so the database is what fills up first; videos and backups go to Vercel Blob.
import { list } from '@vercel/blob';
import { query } from '../db.js';

// Free-plan sizes (Supabase Free: 500 MB database; Vercel Blob on Hobby: 1 GB). Change here if the plan changes.
export const LIMITS = { db: 500 * 1024 * 1024, blob: 1024 * 1024 * 1024 };
export const WARN_AT = 0.8;

let blobLister = async () => {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  let total = 0; let count = 0; let cursor;
  do {
    const page = await list({ cursor, limit: 1000, token: process.env.BLOB_READ_WRITE_TOKEN });
    for (const b of page.blobs) { total += b.size; count += 1; }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return { bytes: total, count };
};
export function setBlobLister(fn) { blobLister = fn; }

/** { db: {bytes, limit}, photos: {bytes, count}, blob: {bytes, count, limit} | null } */
export async function storageUsage() {
  const { rows } = await query(`SELECT pg_database_size(current_database())::bigint AS db,
    pg_total_relation_size('files')::bigint AS photos, (SELECT count(*) FROM files)::int AS photo_count`);
  let blob = null;
  try { blob = await blobLister(); } catch (err) { console.error('blob usage failed', err.message); }
  return {
    db: { bytes: Number(rows[0].db), limit: LIMITS.db },
    photos: { bytes: Number(rows[0].photos), count: rows[0].photo_count },
    blob: blob && { ...blob, limit: LIMITS.blob },
  };
}
