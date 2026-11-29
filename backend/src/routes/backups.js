// Backups made by the site itself (see lib/backup.js):
//   GET  /api/cron/backup      – called every week by Vercel Cron (Authorization: Bearer CRON_SECRET)
//   GET  /api/admin/backups    – the list, for the admin
//   POST /api/admin/backups    – "back up now"
// Files go to Vercel Blob under an unguessable name and are encrypted for the owner's key; copies older
// than 90 days are deleted. Without BACKUP_PUBLIC_KEY nothing runs (and the admin page says so).
import { del, put } from '@vercel/blob';
import { Router } from 'express';
import { query } from '../db.js';
import { dumpDatabase, encryptBackup } from '../lib/backup.js';
import { forbidden } from '../lib/http.js';
import { notify } from '../lib/notify.js';
import { submitAll } from '../lib/indexnow.js';
import { checkMailKey } from '../lib/mail.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';

const router = Router();
const KEEP_DAYS = 90;
const publicKey = () => (process.env.BACKUP_PUBLIC_KEY || '').replace(/\\n/g, '\n').trim();
export const backupsConfigured = () => Boolean(publicKey() && process.env.BLOB_READ_WRITE_TOKEN);

// Tests replace the storage (no network).
let store = async (name, data) => (await put(name, data, {
  access: 'public', addRandomSuffix: true, contentType: 'application/octet-stream', token: process.env.BLOB_READ_WRITE_TOKEN,
})).url;
let remove = async (urls) => del(urls, { token: process.env.BLOB_READ_WRITE_TOKEN });
export function setBackupStorage(s, r) { store = s; remove = r; }

/** Make one backup now. Returns the log row. */
export async function runBackup(trigger = 'cron') {
  if (!backupsConfigured()) throw forbidden('backups_not_configured');
  try {
    const dump = await dumpDatabase();
    const file = encryptBackup(dump, publicKey());
    const name = `backups/souk-chinguetti-${dump.createdAt.slice(0, 10)}.scbk`;
    const url = await store(name, file);
    const rows = Object.values(dump.tables).reduce((n, t) => n + t.rows.length, 0);
    const { rows: log } = await query(
      'INSERT INTO backup_log (trigger, ok, url, size, tables, rows) VALUES ($1, true, $2, $3, $4, $5) RETURNING *',
      [trigger, url, file.length, Object.keys(dump.tables).length, rows],
    );
    // Old copies go (the newest ones are always kept).
    const { rows: old } = await query(
      `SELECT id, url FROM backup_log WHERE ok AND NOT deleted AND created_at < now() - interval '${KEEP_DAYS} days'
         AND id NOT IN (SELECT id FROM backup_log WHERE ok AND NOT deleted ORDER BY id DESC LIMIT 4)`,
    );
    if (old.length) {
      await remove(old.map((o) => o.url)).catch(() => {});
      await query('UPDATE backup_log SET deleted = true WHERE id = ANY($1::int[])', [old.map((o) => o.id)]);
    }
    return log[0];
  } catch (err) {
    const { rows: log } = await query('INSERT INTO backup_log (trigger, ok, error) VALUES ($1, false, $2) RETURNING *', [trigger, String(err.message).slice(0, 300)]);
    // The admins hear about a failed backup.
    const { rows: admins } = await query("SELECT id FROM users WHERE role = 'admin' AND is_active");
    for (const a of admins) await notify(a.id, 'backup_failed', { error: String(err.message).slice(0, 120) }, '/admin/backups').catch(() => {});
    return log[0];
  }
}

const cronAllowed = (req) => Boolean(process.env.CRON_SECRET) && req.get('authorization') === `Bearer ${process.env.CRON_SECRET}`;

/**
 * GET /api/cron/daily – every day, by Vercel Cron. Keeps the free Supabase database awake
 * (it pauses after 7 days without activity), tidies expired rows, and records the check.
 * The site does this by itself: nothing depends on GitHub or on visitors.
 */
router.get('/cron/daily', async (req, res) => {
  if (!cronAllowed(req)) return res.status(401).json({ error: 'unauthorized' });
  const { rows } = await query(`SELECT (SELECT count(*) FROM users)::int AS users,
    (SELECT count(*) FROM products WHERE status = 'approved')::int AS products`);
  await query("DELETE FROM rate_limits WHERE reset_at < now() - interval '1 hour'");
  await query("DELETE FROM password_resets WHERE expires_at < now() - interval '1 day'");
  const mail = await checkMailKey();
  const before = (await query("SELECT value FROM app_secrets WHERE key = 'daily_check'")).rows[0]?.value;
  if (mail.startsWith('failed:401') && !String(before?.mail || '').startsWith('failed:401')) {
    // The e-mail key stopped working (expired or deleted in Brevo): tell the admins once.
    const { rows: admins } = await query("SELECT id FROM users WHERE role = 'admin' AND is_active");
    for (const a of admins) await notify(a.id, 'mail_key_failed', {}, '/admin/settings').catch(() => {});
  }
  const check = { at: new Date().toISOString(), ...rows[0], mail };
  await query(`INSERT INTO app_secrets (key, value) VALUES ('daily_check', $1::jsonb)
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(check)]);
  res.json({ ok: true, ...check });
});

/** GET /api/cron/backup – Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". */
router.get('/cron/backup', async (req, res) => {
  if (!cronAllowed(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!backupsConfigured()) return res.status(503).json({ error: 'backups_not_configured' });
  const log = await runBackup('cron');
  await submitAll(); // weekly: remind search engines of every public page
  res.status(log.ok ? 200 : 500).json({ ok: log.ok, id: log.id });
});

router.get('/admin/backups', requireAuth, requireAdmin, async (_req, res) => {
  const { rows } = await query('SELECT id, created_at, trigger, ok, url, size, tables, rows, error, deleted FROM backup_log ORDER BY id DESC LIMIT 60');
  const daily = (await query("SELECT value FROM app_secrets WHERE key = 'daily_check'")).rows[0]?.value || null;
  res.json({ configured: backupsConfigured(), keepDays: KEEP_DAYS, items: rows, daily });
});

router.post('/admin/backups', requireAuth, requireAdmin, async (_req, res) => {
  const log = await runBackup('admin');
  res.status(log.ok ? 201 : 500).json({ backup: log });
});

export default router;
