// Instant updates (Supabase Realtime "Broadcast", free plan: 200 connections, 2 million messages a month).
// Privacy: nothing private goes through Supabase. Each user listens on a channel whose name is an HMAC of
// their id (nobody can guess another person's channel), and a broadcast only says "something changed"
// (kind + conversation id). The browser then fetches the real content from our own API, with the login token.
// Off unless SUPABASE_URL and SUPABASE_ANON_KEY are set; the site then simply keeps refreshing every few seconds.
import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { config } from '../config.js';

const url = () => (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const key = () => process.env.SUPABASE_ANON_KEY || '';

export const realtimeOn = () => Boolean(url() && key());

/** The browser-side settings (the anon key is public by design). */
export const realtimeClientConfig = () => (realtimeOn() ? { url: url(), key: key() } : null);

/** This user's private channel name. */
export function topicFor(userId) {
  return `mm-${crypto.createHmac('sha256', config.jwtSecret).update(`realtime:${userId}`).digest('hex').slice(0, 32)}`;
}

// Tests replace the sender (no network).
let sender = async (messages) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    await fetch(`${url()}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key(), Authorization: `Bearer ${key()}` },
      body: JSON.stringify({ messages }),
      signal: ctrl.signal,
    });
  } finally { clearTimeout(timer); }
};
export function setRealtimeSender(fn) { sender = fn; }

/** Tell a user's open pages that something changed. Never throws, never delays the request. */
export function ping(userId, payload = {}) {
  if (!realtimeOn() || !userId) return;
  const p = sender([{ topic: topicFor(userId), event: 'ping', payload }]).catch(() => {});
  try { waitUntil(p); } catch { /* not on Vercel */ }
}
