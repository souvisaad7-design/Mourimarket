// Encrypted database backups, made by the site itself (Vercel cron, weekly) and kept in Vercel Blob.
//
// Format (.scbk): "SCBK1\n" + header length (4 bytes) + JSON header + AES-256-GCM ciphertext of gzip(JSON dump).
// The random AES key is encrypted with the owner's RSA public key (BACKUP_PUBLIC_KEY). Only the matching
// private key, which the site does not have, can open a backup: a leaked file is useless.
// Restore: backend/scripts/restore-backup.mjs (see docs/BACKUP.md).
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import pg from 'pg';
import { query } from '../db.js';

// Dates and times are kept as the exact text Postgres gives (JavaScript dates would drop the microseconds).
const TEXT_TYPES = new Set([1082, 1083, 1114, 1184, 1266]); // date, time, timestamp, timestamptz, timetz
const exactTypes = { getTypeParser: (oid, format) => (TEXT_TYPES.has(oid) ? (v) => v : pg.types.getTypeParser(oid, format)) };

const MAGIC = Buffer.from('SCBK1\n');

/** Tables of the public schema, with row counts, in a stable order. */
async function tables(client) {
  const { rows } = await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  return rows.map((r) => r.tablename);
}

/** JSON-safe value: binary as base64, everything else as pg returns it. */
const encode = (v) => (Buffer.isBuffer(v) ? { $b64: v.toString('base64') } : v instanceof Date ? v.toISOString() : v);

/** Read every row of every table (in pages, so large tables do not load in one go). */
export async function dumpDatabase(client = { query }) {
  const out = { version: 1, createdAt: new Date().toISOString(), tables: {} };
  for (const t of await tables(client)) {
    const cols = (await client.query(
      'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position', ['public', t],
    )).rows.map((r) => r.column_name);
    const rows = [];
    // Page through by ctid order: stable within one run, works for tables without an id column.
    const page = 500;
    for (let offset = 0; ; offset += page) {
      const { rows: batch } = await client.query({ text: `SELECT * FROM "${t}" ORDER BY ctid LIMIT ${page} OFFSET ${offset}`, types: exactTypes });
      for (const r of batch) rows.push(cols.map((c) => encode(r[c])));
      if (batch.length < page) break;
    }
    out.tables[t] = { columns: cols, rows };
  }
  return out;
}

/** Encrypt a dump for the holder of the private key. */
export function encryptBackup(dump, publicKeyPem) {
  const plain = zlib.gzipSync(Buffer.from(JSON.stringify(dump)), { level: 9 });
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  const header = Buffer.from(JSON.stringify({
    alg: 'RSA-OAEP-SHA256+AES-256-GCM',
    key: crypto.publicEncrypt({ key: publicKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, key).toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    createdAt: dump.createdAt,
  }));
  const len = Buffer.alloc(4); len.writeUInt32BE(header.length);
  return Buffer.concat([MAGIC, len, header, data]);
}

/** Open a backup with the private key (used by the restore script). */
export function decryptBackup(file, privateKeyPem) {
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Not a Souk Chinguetti backup file');
  const len = file.readUInt32BE(MAGIC.length);
  const header = JSON.parse(file.subarray(MAGIC.length + 4, MAGIC.length + 4 + len).toString());
  const data = file.subarray(MAGIC.length + 4 + len);
  const key = crypto.privateDecrypt({ key: privateKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(header.key, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(header.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(header.tag, 'base64'));
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(zlib.gunzipSync(plain).toString());
}

/** Rows as pg values again (base64 back to binary). */
export const decode = (v) => (v && typeof v === 'object' && !Array.isArray(v) && typeof v.$b64 === 'string' ? Buffer.from(v.$b64, 'base64') : v);

/**
 * Put a dump back into a database whose schema is already created (node src/db/migrate.js).
 * Every table is emptied first. Tables are filled parents-first; references to the same table
 * (or in a loop) are filled in afterwards. Sequences continue after the restored ids.
 */
export async function restoreDatabase(client, dump, { log = () => {} } = {}) {
  const names = Object.keys(dump.tables).filter((t) => t !== 'rate_limits'); // counters, not data
  const existing = new Set((await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.map((r) => r.tablename));
  const tablesToFill = names.filter((t) => existing.has(t));
  await client.query(`TRUNCATE ${[...existing].map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);

  // Column types (json needs stringifying; generated columns are skipped).
  const { rows: colRows } = await client.query(
    "SELECT table_name, column_name, data_type, is_generated FROM information_schema.columns WHERE table_schema = 'public'",
  );
  const colInfo = {};
  for (const c of colRows) (colInfo[c.table_name] ||= {})[c.column_name] = c;

  // Foreign keys: child → parent, with the child's columns.
  const { rows: fks } = await client.query(`
    SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent,
           array_agg(a.attname::text ORDER BY a.attnum) AS cols
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
    GROUP BY c.oid, c.conrelid, c.confrelid`);
  const strip = (n) => n.replace(/^public\./, '').replace(/"/g, '');
  const deps = Object.fromEntries(tablesToFill.map((t) => [t, new Set()]));
  const deferred = {}; // table → columns filled after everything is in
  const defer = (t, cols) => { deferred[t] ||= new Set(); cols.forEach((c) => deferred[t].add(c)); };
  for (const fk of fks) {
    const child = strip(fk.child); const parent = strip(fk.parent);
    if (!deps[child]) continue;
    if (child === parent) defer(child, fk.cols);
    else if (deps[parent]) deps[child].add(parent);
  }
  // Order parents first; a loop between tables is broken by deferring the child's columns.
  const order = []; const done = new Set();
  while (order.length < tablesToFill.length) {
    const ready = tablesToFill.filter((t) => !done.has(t) && [...deps[t]].every((p) => done.has(p)));
    if (!ready.length) {
      const t = tablesToFill.find((x) => !done.has(x));
      for (const fk of fks) if (strip(fk.child) === t && !done.has(strip(fk.parent))) defer(t, fk.cols);
      deps[t].clear();
      continue;
    }
    for (const t of ready) { order.push(t); done.add(t); }
  }

  const later = [];
  for (const t of order) {
    const { columns, rows } = dump.tables[t];
    const keep = columns.map((c, i) => [c, i]).filter(([c]) => colInfo[t]?.[c] && colInfo[t][c].is_generated !== 'ALWAYS');
    const deferredCols = deferred[t] || new Set();
    const value = (c, v) => {
      const d = decode(v);
      const type = colInfo[t][c].data_type;
      return (type === 'json' || type === 'jsonb') && d !== null ? JSON.stringify(d) : d;
    };
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const params = [];
      const tuples = chunk.map((r) => `(${keep.map(([c, idx]) => { params.push(deferredCols.has(c) ? null : value(c, r[idx])); return `$${params.length}`; }).join(', ')})`);
      await client.query(`INSERT INTO "${t}" (${keep.map(([c]) => `"${c}"`).join(', ')}) VALUES ${tuples.join(', ')}`, params);
    }
    if (deferredCols.size) later.push({ t, keep, deferredCols, rows, value });
    log(`${t}: ${rows.length}`);
  }
  // Second pass: references to rows that now exist.
  for (const { t, keep, deferredCols, rows, value } of later) {
    const idx = Object.fromEntries(keep.map(([c, i]) => [c, i]));
    if (idx.id === undefined) continue;
    for (const r of rows) {
      const sets = [...deferredCols].filter((c) => idx[c] !== undefined && r[idx[c]] !== null && r[idx[c]] !== undefined);
      if (!sets.length) continue;
      const params = sets.map((c) => value(c, r[idx[c]]));
      params.push(r[idx.id]);
      await client.query(`UPDATE "${t}" SET ${sets.map((c, i) => `"${c}" = $${i + 1}`).join(', ')} WHERE id = $${params.length}`, params);
    }
  }
  // Sequences continue after the restored ids.
  const { rows: seqs } = await client.query(`
    SELECT table_name, column_name, pg_get_serial_sequence('public.' || quote_ident(table_name), column_name) AS seq
    FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval(%'`);
  for (const s of seqs) {
    if (!s.seq) continue;
    await client.query(`SELECT setval($1, COALESCE((SELECT MAX("${s.column_name}") FROM "${s.table_name}"), 0) + 1, false)`, [s.seq]);
  }
  return order.length;
}
