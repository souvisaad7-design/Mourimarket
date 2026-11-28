// Instant updates: listens on this user's private channel (Supabase Realtime) and, when the server says
// "something changed", tells the open pages to refresh through our own API. The Supabase library is loaded
// only for signed-in users. If the connection fails, pages keep their regular refresh.
let client = null;
let channel = null;
let live = false;

/** Is the instant connection up? (pages then refresh less often on their own) */
export const isLive = () => live;

export async function connectRealtime({ url, key, topic }) {
  disconnectRealtime();
  if (!url || !key || !topic) return;
  try {
    const { RealtimeClient } = await import('@supabase/realtime-js');
    client = new RealtimeClient(`${url}/realtime/v1`, { params: { apikey: key } });
    channel = client.channel(topic, { config: { broadcast: { self: false } } });
    channel
      .on('broadcast', { event: 'ping' }, (msg) => {
        window.dispatchEvent(new CustomEvent('mm:ping', { detail: msg?.payload || {} }));
      })
      .subscribe((status) => { live = status === 'SUBSCRIBED'; });
  } catch {
    live = false;
  }
}

export function disconnectRealtime() {
  live = false;
  try { if (channel && client) client.removeChannel(channel); } catch { /* ignore */ }
  try { client?.disconnect(); } catch { /* ignore */ }
  channel = null; client = null;
}

/** React helper: run `fn(detail)` whenever the server signals a change for this user. */
export function onPing(fn) {
  const handler = (e) => fn(e.detail || {});
  window.addEventListener('mm:ping', handler);
  return () => window.removeEventListener('mm:ping', handler);
}
