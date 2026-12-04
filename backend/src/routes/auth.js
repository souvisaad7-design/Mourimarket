import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { notifyMerchantRequest } from '../lib/merchant.js';
import { getSettings } from '../lib/settings.js';
import { assertCity, cityKey } from '../lib/cities.js';
import { badRequest, conflict, forbidden, parse, unauthorized } from '../lib/http.js';
import { normalizePhone } from '../lib/phone.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { phoneVerificationOn } from '../middleware/phone.js';
import { limiter } from '../lib/rateLimit.js';
import { checkCode, sendCode } from '../lib/sms.js';
import { removeUploads, saveFile, upload } from '../middleware/upload.js';
import { topicFor } from '../lib/realtime.js';
import { notify } from '../lib/notify.js';
import { mailEnabled, sendMail } from '../lib/mail.js';
import { emailAdmins } from '../lib/adminAlerts.js';
import { waitUntil } from '@vercel/functions';

const router = Router();

const USER_FIELDS = `id, name, email, phone, phone_verified_at, role, account_type, merchant_status, merchant_note, city, bio, avatar_url, is_verified, created_at`;

// Text copied from RTL (Arabic) content often carries invisible direction marks
// (U+200E, U+200F, U+202A–U+202E, U+2066–U+2069, zero-width chars). Strip them
// from credentials so a pasted phone/password still works.
const INVISIBLE = /[​-‏‪-‮⁦-⁩﻿]/g;
const clean = (v) => (typeof v === 'string' ? v.replace(INVISIBLE, '') : v);
const emptyToUndefined = (v) => (typeof v === 'string' && clean(v).trim() === '' ? undefined : v);
const optionalEmail = z.preprocess(
  (v) => emptyToUndefined(clean(v)),
  z.string().trim().toLowerCase().email('invalid_email').max(160).optional(),
);
const password = z.preprocess(clean, z.string().min(8, 'min_8').max(100));
/** Mauritanian mobile number, normalised to +222XXXXXXXX. */
const phoneField = z.preprocess(
  (v) => (typeof v === 'string' ? (normalizePhone(v) ?? `invalid:${v}`) : v),
  z.string({ required_error: 'required' }).regex(/^\+222[234]\d{7}$/, 'invalid_phone'),
);

export const ACCOUNT_TYPES = ['buyer', 'individual', 'merchant'];

const registerSchema = z.object({
  name: z.string().trim().min(2, 'min_2').max(100),
  phone: phoneField,
  email: optionalEmail,
  password,
  accountType: z.enum(ACCOUNT_TYPES).default('buyer'),
  city: cityKey.optional(),
});

/** Map unique-index violations to friendly error codes. */
function uniqueConflict(err) {
  if (err.code !== '23505') return err;
  if (String(err.constraint || err.detail).includes('phone')) return conflict('phone_taken');
  if (String(err.constraint || err.detail).includes('email')) return conflict('email_taken');
  return err;
}

router.post('/register', async (req, res) => {
  if (!(await getSettings()).features.registration) throw forbidden('registration_closed');
  const data = parse(registerSchema, req.body);
  await assertCity(data.city);
  if ((await query('SELECT 1 FROM users WHERE phone = $1', [data.phone])).rowCount) throw conflict('phone_taken');
  if (data.email && (await query('SELECT 1 FROM users WHERE email = $1', [data.email])).rowCount) throw conflict('email_taken');
  const hash = await bcrypt.hash(data.password, 12);
  // A merchant account needs an admin's approval: until then it is an individual seller.
  const wantsMerchant = data.accountType === 'merchant';
  try {
    const { rows } = await query(
      `INSERT INTO users (name, email, phone, password_hash, account_type, city, merchant_status, merchant_requested_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${USER_FIELDS}`,
      [data.name, data.email ?? null, data.phone, hash, wantsMerchant ? 'individual' : data.accountType, data.city || null,
        wantsMerchant ? 'pending' : null, wantsMerchant ? new Date() : null],
    );
    if (wantsMerchant) await notifyMerchantRequest(rows[0]);
    res.status(201).json({ user: rows[0], token: signToken(rows[0]), verifyPhone: await phoneVerificationOn() });
  } catch (err) {
    throw uniqueConflict(err);
  }
});

const DUMMY_HASH = bcrypt.hashSync('timing-equalizer', 12);

/**
 * Users log in with their phone number. An email still works for accounts
 * that have one (e.g. the admin account created by the seed).
 */
function findByIdentifier(identifier) {
  const id = clean(String(identifier || '')).trim();
  if (id.includes('@')) {
    return query(`SELECT ${USER_FIELDS}, password_hash, is_active FROM users WHERE email = $1`, [id.toLowerCase()]);
  }
  const phone = normalizePhone(id);
  if (!phone) return { rows: [] };
  return query(`SELECT ${USER_FIELDS}, password_hash, is_active FROM users WHERE phone = $1`, [phone]);
}

const loginSchema = z.object({
  identifier: z.preprocess(clean, z.string().trim().min(1, 'required').max(160)),
  password: z.preprocess(clean, z.string().min(1, 'required')),
});

router.post('/login', async (req, res) => {
  const body = { ...req.body, identifier: req.body?.identifier ?? req.body?.phone ?? req.body?.email };
  const { identifier, password: pw } = parse(loginSchema, body);
  const { rows } = await findByIdentifier(identifier);
  const user = rows[0];
  // Compare even when the user is missing to keep timing similar.
  const ok = await bcrypt.compare(pw, user?.password_hash || DUMMY_HASH);
  if (!user || !ok) throw unauthorized('invalid_credentials');
  if (!user.is_active) throw forbidden('account_disabled');
  delete user.password_hash;
  delete user.is_active;
  res.json({ user, token: signToken(user) });
});

router.get('/me', requireAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT ${USER_FIELDS},
       (SELECT row_to_json(s) FROM (SELECT id, name, slug FROM stores WHERE owner_id = users.id) s) AS store,
       (SELECT row_to_json(x) FROM (SELECT ss.role, s.id AS store_id, s.name, s.slug FROM store_staff ss JOIN stores s ON s.id = ss.store_id
          WHERE ss.user_id = users.id AND s.is_active) x) AS staff,
       (SELECT COUNT(*) FROM products p WHERE p.seller_id = users.id AND p.status = 'approved' AND p.availability = 'available') AS live_count,
       (SELECT COUNT(*) FROM products p WHERE p.seller_id = users.id AND p.availability = 'sold') AS sold_count,
       (SELECT COUNT(*) FROM favorites f WHERE f.user_id = users.id) AS favorites_count,
       (SELECT ROUND(AVG(rating)::numeric, 1) FROM reviews r WHERE r.seller_id = users.id) AS rating,
       (SELECT COUNT(*) FROM reviews r WHERE r.seller_id = users.id) AS reviews_count
     FROM users WHERE id = $1`,
    [req.user.id],
  );
  // The private channel this browser listens on for instant updates (see lib/realtime.js).
  res.json({ user: { ...rows[0], realtime_topic: topicFor(req.user.id) } });
});

const profileSchema = z.object({
  name: z.string().trim().min(2, 'min_2').max(100),
  phone: z.preprocess(emptyToUndefined, phoneField.optional()),
  email: optionalEmail,
  city: cityKey.optional().or(z.literal('')),
  bio: z.string().trim().max(500).optional(),
  accountType: z.enum(ACCOUNT_TYPES).optional(),
});

router.put('/me', requireAuth, upload.single('avatar'), async (req, res) => {
  const data = parse(profileSchema, req.body);
  await assertCity(data.city);
  const old = (await query('SELECT avatar_url, phone, email, account_type, merchant_status FROM users WHERE id = $1', [req.user.id])).rows[0];
  // Account type: asking for "merchant" files a request for an admin to review instead.
  let accountType = data.accountType || old.account_type;
  let merchantStatus = old.merchant_status;
  let newRequest = false;
  if (data.accountType === 'merchant' && old.account_type !== 'merchant') {
    accountType = old.account_type === 'buyer' ? 'individual' : old.account_type;
    newRequest = merchantStatus !== 'pending';
    merchantStatus = 'pending';
  } else if (data.accountType && data.accountType !== 'merchant') {
    // Choosing another type withdraws a pending request; leaving a merchant account ends it.
    if (merchantStatus === 'pending' || old.account_type === 'merchant') merchantStatus = null;
  }
  // Every account needs a way to log in: a phone number, or an email for older accounts.
  if (!data.phone && !data.email) throw badRequest('validation_error', { phone: 'required' });
  const avatar = req.file ? await saveFile(req.file) : null;
  try {
    const { rows } = await query(
      `UPDATE users SET name = $1, phone = $2::varchar, email = $3, city = $4, bio = $5,
         phone_verified_at = CASE WHEN phone IS DISTINCT FROM $2::varchar THEN NULL ELSE phone_verified_at END,
         account_type = $6, avatar_url = COALESCE($7, avatar_url), merchant_status = $9,
         merchant_requested_at = CASE WHEN $10 THEN now() ELSE merchant_requested_at END,
         merchant_note = CASE WHEN $10 THEN NULL ELSE merchant_note END, updated_at = now()
       WHERE id = $8 RETURNING ${USER_FIELDS}`,
      [data.name, data.phone ?? null, data.email ?? null, data.city || null, data.bio || null,
        accountType, avatar, req.user.id, merchantStatus, newRequest],
    );
    if (newRequest) await notifyMerchantRequest(rows[0]);
    if (avatar) removeUploads([old?.avatar_url]);
    res.json({ user: rows[0] });
  } catch (err) {
    if (avatar) removeUploads([avatar]);
    throw uniqueConflict(err);
  }
});

router.put('/me/password', requireAuth, async (req, res) => {
  const data = parse(z.object({ currentPassword: z.preprocess(clean, z.string().min(1)), newPassword: password }), req.body);
  const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(data.currentPassword, rows[0].password_hash))) {
    throw badRequest('wrong_password');
  }
  await query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [
    await bcrypt.hash(data.newPassword, 12),
    req.user.id,
  ]);
  // Other devices are signed out; this one gets a new session (issued after the change).
  res.json({ ok: true, token: signToken(req.user) });
});

/**
 * DELETE /api/auth/me { password } – delete my account (privacy right).
 * Personal data is erased: name, e-mail, phone, photo, bio, listings and their photos, store, favourites,
 * saved searches, follows, posts and notification devices. Orders and chats stay for the other person,
 * shown as "deleted account". Admin accounts cannot delete themselves this way.
 */
router.delete('/me', requireAuth, async (req, res) => {
  const { password: pw } = parse(z.object({ password: z.preprocess(clean, z.string().min(1, 'required')) }), req.body || {});
  if (req.user.role === 'admin') throw forbidden('admin_cannot_delete');
  const { rows } = await query('SELECT password_hash, avatar_url FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(pw, rows[0].password_hash))) throw badRequest('wrong_password');
  const files = [rows[0].avatar_url];
  const { rows: imgs } = await query('SELECT i.url FROM product_images i JOIN products p ON p.id = i.product_id WHERE p.seller_id = $1', [req.user.id]);
  const { rows: voices } = await query('SELECT voice_url AS url FROM products WHERE seller_id = $1 AND voice_url IS NOT NULL', [req.user.id]);
  files.push(...imgs.map((r) => r.url), ...voices.map((r) => r.url));
  const id = req.user.id;
  for (const sql of [
    'DELETE FROM products WHERE seller_id = $1',
    'DELETE FROM stores WHERE owner_id = $1',
    'DELETE FROM store_staff WHERE user_id = $1',
    'DELETE FROM favorites WHERE user_id = $1',
    'DELETE FROM saved_searches WHERE user_id = $1',
    'DELETE FROM push_subscriptions WHERE user_id = $1',
    'DELETE FROM follows WHERE follower_id = $1 OR followee_id = $1',
    'DELETE FROM posts WHERE author_id = $1',
    'DELETE FROM notifications WHERE user_id = $1',
  ]) await query(sql, [id]).catch(() => {}); // tables a feature may not have are skipped
  await query(
    `UPDATE users SET name = 'حساب محذوف', email = 'deleted-' || id || '@deleted.invalid', phone = NULL, bio = NULL, avatar_url = NULL,
       city = NULL, phone_verified_at = NULL, is_verified = false, is_active = false,
       password_hash = $2, password_changed_at = now(), updated_at = now() WHERE id = $1`,
    [id, await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10)],
  );
  removeUploads(files);
  res.json({ ok: true });
});

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/**
 * Forgotten password.
 * - With an e-mail provider connected (lib/mail.js) and an e-mail address typed: a one-hour link is e-mailed.
 * - Otherwise (phone number, or no provider): nothing is sent automatically. The request goes to the admins
 *   (notification with the person's name and number), who reset it from Admin → Users. The page says exactly that.
 * The answer never reveals whether an account exists.
 */
router.post('/forgot-password', async (req, res) => {
  const { identifier } = parse(
    z.object({ identifier: z.preprocess(clean, z.string().trim().min(1, 'required').max(160)) }),
    { identifier: req.body?.identifier ?? req.body?.email ?? req.body?.phone },
  );
  const byEmail = identifier.includes('@') && (await mailEnabled());
  const { rows } = await findByIdentifier(identifier);
  const user = rows[0];
  const response = { ok: true, channel: byEmail ? 'email' : 'admin' };
  if (user?.is_active && byEmail && user.email) {
    const token = crypto.randomBytes(32).toString('hex');
    await query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`,
      [user.id, sha256(token)],
    );
    const link = `${config.corsOrigin}/reset-password?token=${token}`;
    const siteName = (await getSettings()).appearance?.siteName || 'سوق شنقيط';
    try {
      await sendMail({
        to: user.email, siteName,
        subject: `${siteName} – إعادة تعيين كلمة المرور / Réinitialisation du mot de passe`,
        text: `طلبت إعادة تعيين كلمة المرور. افتح هذا الرابط خلال ساعة:\n${link}\n\nVous avez demandé à réinitialiser votre mot de passe. Ouvrez ce lien dans l’heure :\n${link}\n\nإن لم تطلب ذلك فتجاهل هذه الرسالة. / Si ce n’est pas vous, ignorez ce message.`,
        html: `<div dir="rtl" style="font-family:sans-serif;line-height:1.7"><p>طلبت إعادة تعيين كلمة المرور في <b>${siteName}</b>.</p><p><a href="${link}" style="background:#2f5d50;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none">إعادة تعيين كلمة المرور</a></p><p style="color:#666;font-size:13px">الرابط صالح لمدة ساعة. إن لم تطلب ذلك فتجاهل هذه الرسالة.</p></div><hr><div dir="ltr" style="font-family:sans-serif;color:#444;font-size:13px">Password reset requested. <a href="${link}">Reset your password</a> (valid for one hour). Ignore this e-mail if it was not you.</div>`,
      });
    } catch (err) {
      console.error('[password-reset] e-mail not sent:', err.message);
    }
    if (!config.isProd) response.devResetLink = link;
  }
  if (user?.is_active && !byEmail) {
    // One alert per person per hour, so the form cannot be used to flood the admins.
    const { rowCount: recent } = await query(
      "SELECT 1 FROM notifications WHERE type = 'password_reset_request' AND data->>'userId' = $1 AND created_at > now() - interval '1 hour' LIMIT 1",
      [String(user.id)],
    );
    if (!recent) {
      const { rows: admins } = await query("SELECT id FROM users WHERE role = 'admin' AND is_active");
      const full = (await query('SELECT name, phone, email FROM users WHERE id = $1', [user.id])).rows[0];
      const search = full.phone || full.email || full.name;
      for (const a of admins) {
        await notify(a.id, 'password_reset_request', { userId: user.id, name: full.name, phone: full.phone || '' }, `/admin/users?q=${encodeURIComponent(search)}`);
      }
      // In the background: the answer must take the same time whether the account exists or not.
      const mailed = emailAdmins({ subject: 'طلب استرجاع كلمة مرور', link: `/admin/users?q=${encodeURIComponent(search)}`,
        lines: [`${full.name} نسي كلمة المرور ويطلب المساعدة.`, 'افتح لوحة الإدارة ← المستخدمون، وضع له كلمة مرور جديدة، ثم أرسلها له على واتساب.'] });
      try { waitUntil(mailed); } catch { /* not on Vercel */ }
    }
  }
  res.json(response);
});

router.post('/reset-password', async (req, res) => {
  const data = parse(z.object({ token: z.string().min(10), password }), req.body);
  const { rows } = await query(
    `SELECT id, user_id FROM password_resets
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [sha256(data.token)],
  );
  if (!rows[0]) throw badRequest('invalid_or_expired_token');
  await query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [
    await bcrypt.hash(data.password, 12),
    rows[0].user_id,
  ]);
  await query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [rows[0].user_id]);
  res.json({ ok: true });
});

// ---------- Phone verification (SMS code) ----------

const perUser = limiter('sms-user', { windowMs: 60 * 60 * 1000, limit: 5, keyGenerator: (req) => String(req.user.id) });
const perUserCheck = limiter('sms-check', { windowMs: 15 * 60 * 1000, limit: 10, keyGenerator: (req) => String(req.user.id) });

/** GET /api/auth/phone – is verification needed, and is my number confirmed? */
router.get('/phone', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT phone, phone_verified_at FROM users WHERE id = $1', [req.user.id]);
  res.json({ required: await phoneVerificationOn(), phone: rows[0].phone, verified: Boolean(rows[0].phone_verified_at) });
});

/** POST /api/auth/phone/send { lang } – text a code to my number. */
router.post('/phone/send', requireAuth, perUser, async (req, res) => {
  if (!(await phoneVerificationOn())) throw badRequest('verification_off');
  const { rows } = await query('SELECT phone, phone_verified_at FROM users WHERE id = $1', [req.user.id]);
  const u = rows[0];
  if (!u.phone) throw badRequest('validation_error', { phone: 'required' });
  if (u.phone_verified_at) return res.json({ ok: true, verified: true });
  // The same number cannot be confirmed by two accounts.
  if ((await query('SELECT 1 FROM users WHERE phone = $1 AND id <> $2 AND phone_verified_at IS NOT NULL', [u.phone, req.user.id])).rowCount) throw conflict('phone_taken');
  const lang = ['ar', 'fr', 'en'].includes(req.body?.lang) ? req.body.lang : 'ar';
  try {
    const r = await sendCode(u.phone, lang);
    res.json({ ok: true, phone: u.phone, ...(config.isProd ? {} : r) });
  } catch (err) {
    console.error('sms send failed', err.message);
    throw badRequest(err.twilioCode === 60200 || err.twilioCode === 21211 ? 'invalid_phone' : 'sms_failed');
  }
});

/** POST /api/auth/phone/verify { code } */
router.post('/phone/verify', requireAuth, perUserCheck, async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().regex(/^\d{4,8}$/, 'invalid_code') }), req.body);
  const { rows } = await query('SELECT phone, phone_verified_at FROM users WHERE id = $1', [req.user.id]);
  if (rows[0].phone_verified_at) return res.json({ ok: true });
  if (!(await checkCode(rows[0].phone, code))) throw badRequest('wrong_code');
  try {
    await query('UPDATE users SET phone_verified_at = now() WHERE id = $1', [req.user.id]);
  } catch (err) { throw uniqueConflict(err); }
  res.json({ ok: true });
});

export default router;
