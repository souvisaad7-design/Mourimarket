// Secrets the admin enters in the admin panel instead of Vercel (e.g. the Brevo API key).
// Encrypted at rest with a key derived from JWT_SECRET, so a copy of the database alone does not reveal them.
// Write-only from the browser's point of view: the API only ever says whether one is set (and its last 4 characters).
import crypto from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db.js';

const KEY = crypto.createHash('sha256').update(`${config.jwtSecret}|app-secrets-v1`).digest();
const cache = new Map(); // name -> { value, at }
const TTL = 60_000;

function seal(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

function open(sealed) {
  const [v, iv, tag, data] = sealed.split('.');
  if (v !== 'v1') return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null; // JWT_SECRET changed: the admin simply enters it again
  }
}

/** The saved value, or null. */
export async function getSecret(name) {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const { rows } = await query('SELECT value FROM app_secrets WHERE key = $1', [name]);
  const value = typeof rows[0]?.value === 'string' ? open(rows[0].value) : null;
  cache.set(name, { value, at: Date.now() });
  return value;
}

/** Save (or with null / '' remove) a secret. */
export async function setSecret(name, value) {
  if (value) {
    await query(
      'INSERT INTO app_secrets (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
      [name, JSON.stringify(seal(value))],
    );
  } else {
    await query('DELETE FROM app_secrets WHERE key = $1', [name]);
  }
  cache.delete(name);
}
