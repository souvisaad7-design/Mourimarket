import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import multer from 'multer';
import { config } from './config.js';
import { HttpError } from './lib/http.js';
import { limiter } from './lib/rateLimit.js';
import { serveFile } from './middleware/upload.js';
import accountRoutes from './routes/account.js';
import adminRoutes from './routes/admin.js';
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import { getSettings } from './lib/settings.js';
import { optionalAuth } from './middleware/auth.js';
import publicRoutes from './routes/public.js';
import geoRoutes from './routes/geo.js';
import orderRoutes from './routes/orders.js';
import seoRoutes, { HTML_CSP } from './routes/seo.js';
import pushRoutes from './routes/push.js';
import alertRoutes from './routes/alerts.js';
import wantedRoutes from './routes/wanted.js';
import statsRoutes from './routes/stats.js';
import inspectionRoutes from './routes/inspections.js';
import escrowRoutes from './routes/escrow.js';
import aiRoutes from './routes/ai.js';
import socialRoutes from './routes/social.js';
import liveRoutes from './routes/live.js';
import placesRoutes from './routes/places.js';
import auctionRoutes from './routes/auctions.js';
import payRoutes from './routes/pay.js';
import proRoutes from './routes/pro.js';
import adminMarketRoutes from './routes/adminMarket.js';
import backupRoutes from './routes/backups.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        // blob: is needed for local previews of photos before upload.
        // OpenStreetMap tiles for the maps (Leaflet).
        'img-src': ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org'],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
      },
    },
  }));
  app.use(cors({ origin: config.corsOrigin.split(','), credentials: false }));
  app.use(express.json({ limit: '200kb' }));
  if (process.env.NODE_ENV !== 'test') app.use(morgan(config.isProd ? 'combined' : 'dev'));

  app.get('/uploads/f/:id', serveFile);
  app.use('/uploads', express.static(config.uploadDir, { maxAge: '30d', immutable: true }));

  // Brute-force protection on credential endpoints.
  const authLimiter = limiter('auth', { windowMs: 15 * 60 * 1000, limit: config.isProd ? 30 : 1000 });

  // API answers depend on who asks: never let a browser or proxy cache them
  // (routes that are safe to cache set their own Cache-Control).
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  // Maintenance mode (Admin → Identity & appearance): visitors can read, only admins can change things.
  app.use('/api', async (req, res, next) => {
    try {
      if (req.method === 'GET' || req.path.startsWith('/auth/login') || req.path.startsWith('/admin')) return next();
      if (!(await getSettings()).maintenance.enabled) return next();
      await new Promise((resolve) => optionalAuth(req, res, resolve));
      if (req.user?.role === 'admin') return next();
      return res.status(503).json({ error: 'maintenance' });
    } catch (err) { return next(err); }
  });
  // Per-account limit as well, so guessing one account's password from many IPs is also slowed down.
  const accountLimiter = limiter('login-account', {
    windowMs: 15 * 60 * 1000,
    limit: config.isProd ? 10 : 1000,
    keyGenerator: (req) => String(req.body?.identifier ?? req.body?.phone ?? req.body?.email ?? '').trim().toLowerCase().slice(0, 160),
    skip: (req) => req.method !== 'POST',
  });
  app.use('/api/auth/login', authLimiter, accountLimiter);
  app.use('/api/auth/reset-password', authLimiter);
  app.use('/api/auth/me/password', authLimiter);
  app.use('/api/admin/account', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/forgot-password', authLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/social', socialRoutes);
  app.use('/api/live', liveRoutes);
  app.use('/api', placesRoutes);
  app.use('/api', auctionRoutes);
  app.use('/api', payRoutes);
  app.use('/api', proRoutes);
  app.use('/api', inspectionRoutes);
  app.use('/api', escrowRoutes);
  app.use('/api', backupRoutes);
  app.use('/api/admin/market', adminMarketRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/geo', geoRoutes);
  app.use('/api/push', pushRoutes);
  app.use('/api/wanted', wantedRoutes);
  app.use('/api', statsRoutes);
  app.use('/api', orderRoutes);
  app.use('/api', alertRoutes);
  app.use('/api', publicRoutes);
  app.use('/api', accountRoutes);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

  // Pages with their own title / image for WhatsApp, Facebook and Google; sitemap.xml, robots.txt.
  app.use(seoRoutes);

  // Serve the built React app (single deployable). On Vercel the static files are served by Vercel itself.
  const shellFile = ['app.html', 'index.html'].map((f) => path.join(config.frontendDist, f)).find((f) => fs.existsSync(f));
  if (shellFile) {
    app.use(express.static(config.frontendDist, { maxAge: '1h', index: false }));
    app.get(/^(?!\/api|\/uploads).*/, (_req, res) => res.set({ 'Content-Security-Policy': HTML_CSP, 'X-Frame-Options': 'DENY' }).sendFile(shellFile));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.code, fields: err.details });
    }
    if (err instanceof multer.MulterError) {
      const code = err.code === 'LIMIT_FILE_SIZE' ? 'image_too_large' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'too_many_images' : 'upload_error';
      return res.status(400).json({ error: code });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  });

  return app;
}
