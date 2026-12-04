// E-mails to the site's admins for things that need them (a backup failed, the e-mail key stopped,
// space is running out, a daily summary of what waits for review…), on top of the in-site notification.
// Sent only when the e-mail provider is set up (lib/mail.js). Never throws: an alert must not break anything.
import { config } from '../config.js';
import { query } from '../db.js';
import { mailConfig, sendMail } from './mail.js';
import { getSettings } from './settings.js';

const PLACEHOLDER = /@souk-chinguetti\.mr$/i; // the address the site was installed with, not a real mailbox

/** Real admin addresses (+ the sender address, which is the owner's own mailbox). */
export async function adminRecipients() {
  const { rows } = await query("SELECT email FROM users WHERE role = 'admin' AND is_active AND email IS NOT NULL");
  const list = rows.map((r) => r.email.toLowerCase()).filter((e) => !PLACEHOLDER.test(e));
  const { from } = await mailConfig();
  if (from && !list.includes(from.toLowerCase())) list.push(from.toLowerCase());
  return list;
}

export const isPlaceholderEmail = (email) => PLACEHOLDER.test(String(email || ''));

/**
 * E-mail the admins. `key` + `everyHours` avoid repeats (e.g. one storage warning a week).
 * Returns the number of e-mails sent.
 */
export async function emailAdmins({ key, everyHours = 0, subject, lines, link }) {
  try {
    const c = await mailConfig();
    if (!c.key || !c.from) return 0;
    if (key && everyHours) {
      const { rows } = await query('SELECT value FROM app_secrets WHERE key = $1', [`alert:${key}`]);
      const last = rows[0]?.value?.at;
      if (last && Date.now() - new Date(last).getTime() < everyHours * 3600_000) return 0;
    }
    const to = await adminRecipients();
    if (!to.length) return 0;
    const siteName = (await getSettings()).appearance?.siteName || 'سوق شنقيط';
    const url = link ? `${config.corsOrigin}${link}` : config.corsOrigin;
    const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    let sent = 0;
    for (const email of to) {
      try {
        await sendMail({
          to: email, siteName,
          subject: `${siteName} – ${subject}`,
          text: `${lines.join('\n')}\n\n${url}`,
          html: `<div dir="rtl" style="font-family:sans-serif;line-height:1.8">${lines.map((l) => `<p style="margin:4px 0">${esc(l)}</p>`).join('')}
            <p style="margin-top:14px"><a href="${esc(url)}" style="background:#2f5d50;color:#fff;padding:9px 16px;border-radius:10px;text-decoration:none">فتح لوحة الإدارة</a></p></div>`,
        });
        sent += 1;
      } catch (err) {
        console.error('[admin e-mail] not sent:', err.message);
      }
    }
    if (sent && key) {
      await query(`INSERT INTO app_secrets (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [`alert:${key}`, JSON.stringify({ at: new Date().toISOString() })]);
    }
    return sent;
  } catch (err) {
    console.error('[admin e-mail] failed:', err.message);
    return 0;
  }
}
