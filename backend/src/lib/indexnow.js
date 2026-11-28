// IndexNow: tells Bing, Yandex, Seznam, Naver… about new or changed pages right away.
// Free, no account: the site proves it owns its host by serving /<key>.txt containing the key.
// Only the production site pings; local runs and tests never send anything.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db.js';

export const INDEXNOW_HOST = 'souk-chinguetti.vercel.app';
const ENDPOINT = 'https://api.indexnow.org/indexnow';

/** A stable 32-hex key derived from the server secret (nothing to store, never changes). */
export const indexNowKey = () => crypto.createHmac('sha256', config.jwtSecret).update('indexnow-v1').digest('hex').slice(0, 32);

const enabled = () => process.env.VERCEL_ENV === 'production' && process.env.INDEXNOW !== 'off';

let sender = (body) => fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(4000),
}).then((r) => r.status);

/** Tests replace the network call. */
export function setIndexNowSender(fn, force = false) { sender = fn; forced = force; }
let forced = false;

/** Submit paths ("/products/12") of the main host. Never throws; returns the HTTP status or null. */
export async function submitPaths(paths) {
  if (!(enabled() || forced) || !paths.length) return null;
  const base = `https://${INDEXNOW_HOST}`;
  try {
    return await sender({ host: INDEXNOW_HOST, key: indexNowKey(), keyLocation: `${base}/${indexNowKey()}.txt`, urlList: paths.slice(0, 10000).map((p) => base + p) });
  } catch (err) {
    console.error('indexnow failed', err.message);
    return null;
  }
}

/** Every public page (same list as the sitemap, listings first). Used by the weekly cron. */
export async function submitAll() {
  const [products, stores, pages] = await Promise.all([
    query(`SELECT p.id FROM products p JOIN users u ON u.id = p.seller_id
           WHERE p.status = 'approved' AND u.is_active AND p.availability = 'available' ORDER BY p.updated_at DESC LIMIT 9000`),
    query('SELECT s.slug FROM stores s JOIN users u ON u.id = s.owner_id WHERE s.is_active AND u.is_active'),
    query('SELECT slug FROM pages WHERE is_published'),
  ]);
  return submitPaths(['/', '/products', '/categories', '/stores', '/about', '/help', '/safety', '/privacy', '/terms', '/sell/whatsapp',
    ...products.rows.map((p) => `/products/${p.id}`),
    ...stores.rows.map((s) => `/stores/${encodeURIComponent(s.slug)}`),
    ...pages.rows.map((p) => `/p/${encodeURIComponent(p.slug)}`)]);
}
