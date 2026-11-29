// Sending e-mail (password-reset links) through Brevo's free transactional API (300 e-mails a day).
// Off until an API key and a sender address (verified in Brevo) are set: either by the admin in
// Admin → Site settings → E-mails (stored encrypted, lib/secrets.js), or as BREVO_API_KEY / MAIL_FROM in Vercel.
// The admin panel wins over Vercel. While off, nothing pretends to send: "forgot password" goes to the admins.
import { getSecret } from './secrets.js';

const API = 'https://api.brevo.com/v3/smtp/email';

/** { key, from, keySource } – keySource is 'admin', 'env' or null. */
export async function mailConfig() {
  const adminKey = await getSecret('brevo_api_key');
  const adminFrom = await getSecret('mail_from');
  const key = adminKey || process.env.BREVO_API_KEY || '';
  return { key, from: adminFrom || process.env.MAIL_FROM || '', keySource: adminKey ? 'admin' : process.env.BREVO_API_KEY ? 'env' : null };
}

export const mailEnabled = async () => { const c = await mailConfig(); return Boolean(c.key && c.from); };

// Tests replace the sender (no network).
let sender = async (payload, key) => {
  const r = await fetch(API, {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) {
    // Brevo explains the problem (unverified sender, wrong key…): pass it on to the admin's test button.
    let detail = '';
    try { detail = (await r.json()).message || ''; } catch { /* not JSON */ }
    throw new Error(`Brevo ${r.status}${detail ? `: ${detail}` : ''}`);
  }
};
export function setMailSender(fn) { sender = fn; }

// Brevo deletes API keys unused for 90 days: the daily self-check reads the account with the key
// (no e-mail is sent), which keeps it alive and tells the admin early if it stopped working.
let checker = async (key) => {
  const r = await fetch('https://api.brevo.com/v3/account', { headers: { 'api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  return r.status;
};
export function setMailChecker(fn) { checker = fn; }

/** 'off' (no key), 'ok', or 'failed:<status>'. Never throws. */
export async function checkMailKey() {
  const c = await mailConfig();
  if (!c.key) return 'off';
  try {
    const status = await checker(c.key);
    return status >= 200 && status < 300 ? 'ok' : `failed:${status}`;
  } catch (err) {
    return `failed:${err.name === 'TimeoutError' ? 'timeout' : 'network'}`;
  }
}

/** Send one e-mail. Throws if it is off or the provider refuses it. */
export async function sendMail({ to, subject, text, html, siteName }) {
  const c = await mailConfig();
  if (!c.key || !c.from) throw new Error('mail_disabled');
  await sender({
    sender: { email: c.from, name: siteName || 'Souk Chinguetti' },
    to: [{ email: to }],
    subject,
    textContent: text,
    htmlContent: html,
  }, c.key);
}
