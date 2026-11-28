// Sending e-mail (password-reset links) through Brevo's free transactional API.
// Off until BREVO_API_KEY and MAIL_FROM (a sender address verified in Brevo) are set in Vercel.
// While off, nothing pretends to send: "forgot password" goes to the admins instead (routes/auth.js).
const API = 'https://api.brevo.com/v3/smtp/email';

export const mailEnabled = () => Boolean(process.env.BREVO_API_KEY && process.env.MAIL_FROM);

// Tests replace the sender (no network).
let sender = async (payload) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`mail provider answered ${r.status}`);
  } finally { clearTimeout(timer); }
};
export function setMailSender(fn) { sender = fn; }

/** Send one e-mail. Throws if the provider refuses it. */
export async function sendMail({ to, subject, text, html, siteName }) {
  if (!mailEnabled()) throw new Error('mail_disabled');
  await sender({
    sender: { email: process.env.MAIL_FROM, name: siteName || 'Souk Chinguetti' },
    to: [{ email: to }],
    subject,
    textContent: text,
    htmlContent: html,
  });
}
