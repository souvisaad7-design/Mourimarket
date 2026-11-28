#!/usr/bin/env node
// Restore a Souk Chinguetti backup (.scbk) into a database.
//
//   DATABASE_URL="postgresql://…" node scripts/restore-backup.mjs <backup.scbk> <private-key.pem> --yes
//
// 1. creates the tables if needed (same schema as the site),
// 2. EMPTIES every table of that database, then
// 3. puts back every row of the backup.
// Try it first on a new, empty database; only then on the real one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptBackup, restoreDatabase } from '../src/lib/backup.js';

const [file, keyFile] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!file || !keyFile || !process.env.DATABASE_URL) {
  console.error('Usage: DATABASE_URL="postgresql://…" node scripts/restore-backup.mjs <backup.scbk> <private-key.pem> --yes');
  process.exit(1);
}
const dump = decryptBackup(fs.readFileSync(file), fs.readFileSync(keyFile, 'utf8'));
const total = Object.values(dump.tables).reduce((n, t) => n + t.rows.length, 0);
console.log(`Backup from ${dump.createdAt}: ${Object.keys(dump.tables).length} tables, ${total} rows.`);
if (!process.argv.includes('--yes')) {
  console.log('Nothing changed. Add --yes to empty the target database and restore this backup into it.');
  process.exit(0);
}
const { pool } = await import('../src/db.js');
const client = await pool.connect();
try {
  // Create the tables when they do not exist yet (the site's own schema; safe to run again).
  await client.query(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/db/schema.sql'), 'utf8'));
  await client.query('BEGIN');
  await restoreDatabase(client, dump, { log: (line) => console.log('  ', line) });
  await client.query('COMMIT');
  console.log('Restore complete.');
} catch (err) {
  await client.query('ROLLBACK');
  console.error('Restore failed, nothing was changed:', err.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
