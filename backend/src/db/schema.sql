-- Souk Chinguetti (سوق شنقيط) – PostgreSQL schema
-- All prices are stored in MRU (Mauritanian ouguiya, new).

-- Uploaded images (stored in the database so they survive redeploys).
CREATE TABLE IF NOT EXISTS files (
  id          SERIAL PRIMARY KEY,
  mime        VARCHAR(40) NOT NULL,
  data        BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id             SERIAL PRIMARY KEY,
  name           VARCHAR(100) NOT NULL,
  email          VARCHAR(160) NOT NULL UNIQUE,
  phone          VARCHAR(30),
  password_hash  TEXT NOT NULL,
  role           VARCHAR(10) NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  account_type   VARCHAR(12) NOT NULL DEFAULT 'individual' CHECK (account_type IN ('individual','merchant')),
  city           VARCHAR(40),
  bio            TEXT,
  avatar_url     TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_resets (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_resets_token ON password_resets(token_hash);

CREATE TABLE IF NOT EXISTS categories (
  id          SERIAL PRIMARY KEY,
  slug        VARCHAR(60) NOT NULL UNIQUE,
  name_ar     VARCHAR(80) NOT NULL,
  name_fr     VARCHAR(80) NOT NULL,
  name_en     VARCHAR(80) NOT NULL,
  icon        VARCHAR(16),
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stores (
  id           SERIAL PRIMARY KEY,
  owner_id     INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name         VARCHAR(100) NOT NULL,
  slug         VARCHAR(120) NOT NULL UNIQUE,
  logo_url     TEXT,
  description  TEXT,
  phone        VARCHAR(30),
  whatsapp     VARCHAR(30),
  email        VARCHAR(160),
  city         VARCHAR(40),
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id                SERIAL PRIMARY KEY,
  seller_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id       INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  store_id          INTEGER REFERENCES stores(id) ON DELETE SET NULL,
  title             VARCHAR(140) NOT NULL,
  description       TEXT NOT NULL,
  price             NUMERIC(14,2) NOT NULL CHECK (price >= 0),
  city              VARCHAR(40) NOT NULL,
  condition         VARCHAR(10) NOT NULL DEFAULT 'used' CHECK (condition IN ('new','used')),
  status            VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  availability      VARCHAR(10) NOT NULL DEFAULT 'available' CHECK (availability IN ('available','sold')),
  rejection_reason  TEXT,
  sold_to_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sold_at           TIMESTAMPTZ,
  views             INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_products_listing ON products(status, availability, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_id);
CREATE INDEX IF NOT EXISTS idx_products_city ON products(city);
CREATE INDEX IF NOT EXISTS idx_products_price ON products(price);

CREATE TABLE IF NOT EXISTS product_images (
  id          SERIAL PRIMARY KEY,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images(product_id);

CREATE TABLE IF NOT EXISTS favorites (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id               SERIAL PRIMARY KEY,
  product_id       INTEGER REFERENCES products(id) ON DELETE SET NULL,
  buyer_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_message_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (buyer_id <> seller_id),
  UNIQUE (product_id, buyer_id, seller_id)
);
CREATE INDEX IF NOT EXISTS idx_conversations_buyer ON conversations(buyer_id);
CREATE INDEX IF NOT EXISTS idx_conversations_seller ON conversations(seller_id);

CREATE TABLE IF NOT EXISTS messages (
  id               SERIAL PRIMARY KEY,
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body             TEXT NOT NULL,
  read_at          TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);

-- A review is only possible for a documented sale: products.sold_to_id = reviewer.
CREATE TABLE IF NOT EXISTS reviews (
  id           SERIAL PRIMARY KEY,
  product_id   INTEGER NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
  reviewer_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating       SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment      TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (reviewer_id <> seller_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_seller ON reviews(seller_id);

CREATE TABLE IF NOT EXISTS reports (
  id           SERIAL PRIMARY KEY,
  reporter_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id   INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  reason       VARCHAR(20) NOT NULL CHECK (reason IN ('scam','prohibited','wrong_category','duplicate','offensive','other')),
  details      TEXT,
  status       VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  handled_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);

CREATE TABLE IF NOT EXISTS notifications (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        VARCHAR(30) NOT NULL,
  data        JSONB NOT NULL DEFAULT '{}'::jsonb,
  link        TEXT,
  is_read     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);

-- ---------------------------------------------------------------------------
-- v1.1 additions (safe to re-run on an existing database)
-- ---------------------------------------------------------------------------

-- Verified sellers (badge granted by an admin).
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- Featured listings: shown first with a badge until this date.
ALTER TABLE products ADD COLUMN IF NOT EXISTS featured_until TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_products_featured ON products(featured_until) WHERE featured_until IS NOT NULL;

-- Special offers: optional price before discount (shown struck through).
ALTER TABLE products ADD COLUMN IF NOT EXISTS old_price NUMERIC(14,2) CHECK (old_price IS NULL OR old_price >= 0);
CREATE INDEX IF NOT EXISTS idx_products_deals ON products(created_at DESC) WHERE old_price IS NOT NULL;

-- Category icons closer to the new design.
UPDATE categories SET icon = '💼' WHERE slug = 'services' AND icon = '🤝';

-- v1.3: buyers vs sellers, phone-number login ----------------------------------
-- account_type: 'buyer' (cannot post ads), 'individual' (seller), 'merchant' (seller with a store).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_type_check;
ALTER TABLE users ADD CONSTRAINT users_account_type_check CHECK (account_type IN ('buyer', 'individual', 'merchant'));
ALTER TABLE users ALTER COLUMN account_type SET DEFAULT 'buyer';
-- Log in with a phone number; email becomes optional.
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
-- Canonical phone format +222XXXXXXXX (only rewrites values that clearly are Mauritanian numbers).
UPDATE users SET phone = '+222' || right(regexp_replace(phone, '[^0-9]', '', 'g'), 8)
  WHERE phone IS NOT NULL AND phone !~ '^\+222[234][0-9]{7}$'
    AND regexp_replace(phone, '[^0-9]', '', 'g') ~ '^(00222|222)?[234][0-9]{7}$';
CREATE UNIQUE INDEX IF NOT EXISTS users_phone_unique ON users(phone) WHERE phone IS NOT NULL;

-- Search normalisation: lower-case; unify Arabic letter variants (أ إ آ ٱ → ا, ة → ه,
-- ى → ي, ؤ → و, ئ → ي); drop tashkeel/tatweel; strip French accents.
CREATE OR REPLACE FUNCTION mm_normalize(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $fn$
  SELECT regexp_replace(
    translate(lower(coalesce(t, '')),
      'أإآٱةىؤئéèêëàâäîïôöùûüç',
      'ااااهيويeeeeaaaiioouuuc'),
    '[ً-ْـ]', '', 'g')
$fn$;

ALTER TABLE products ADD COLUMN IF NOT EXISTS search_text TEXT
  GENERATED ALWAYS AS (mm_normalize(title || ' ' || description)) STORED;

-- Typo-tolerant search uses pg_trgm when it is available (it is on Supabase).
DO $do$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'pg_trgm could not be created by this role; ask an admin to install it';
  END;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    BEGIN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_products_search_trgm ON products USING gin (search_text gin_trgm_ops)';
    EXCEPTION WHEN undefined_object THEN
      RAISE NOTICE 'gin_trgm_ops not on search_path; skipping trigram index';
    END;
  END IF;
END
$do$;

-- Supabase exposes the public schema through its REST API (PostgREST) to anyone
-- holding the public anon key. Enabling RLS with no policies blocks that API
-- entirely; the app connects as the table owner, which bypasses RLS.
ALTER TABLE files            ENABLE ROW LEVEL SECURITY;
ALTER TABLE users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets  ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories       ENABLE ROW LEVEL SECURITY;
ALTER TABLE stores           ENABLE ROW LEVEL SECURITY;
ALTER TABLE products         ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_images   ENABLE ROW LEVEL SECURITY;
ALTER TABLE favorites        ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations    ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages         ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews          ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports          ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications    ENABLE ROW LEVEL SECURITY;

-- ---------- Verification & featuring requests (paid, reviewed by an admin) ----------
-- Private files (payment receipts) are never served by the public /uploads route.
ALTER TABLE files ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS upgrade_requests (
  id              SERIAL PRIMARY KEY,
  user_id         INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('verify', 'feature')),
  product_id      INT REFERENCES products(id) ON DELETE CASCADE,
  days            INT CHECK (days IS NULL OR days > 0),
  amount          INT NOT NULL CHECK (amount >= 0),
  payment_method  TEXT NOT NULL,
  payment_ref     TEXT,
  note            TEXT,
  receipt_file_id INT REFERENCES files(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note      TEXT,
  reviewed_by     INT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind = 'verify' OR (product_id IS NOT NULL AND days IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_upgrade_requests_status ON upgrade_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_upgrade_requests_user ON upgrade_requests(user_id, created_at DESC);
-- At most one pending request per account (verify) or per listing (feature).
CREATE UNIQUE INDEX IF NOT EXISTS upgrade_requests_one_pending_verify ON upgrade_requests(user_id) WHERE status = 'pending' AND kind = 'verify';
CREATE UNIQUE INDEX IF NOT EXISTS upgrade_requests_one_pending_feature ON upgrade_requests(product_id) WHERE status = 'pending' AND kind = 'feature';
ALTER TABLE upgrade_requests ENABLE ROW LEVEL SECURITY;

-- ---------- Merchant accounts are reviewed by an admin ----------
-- Choosing "merchant" puts the account in a queue (merchant_status = 'pending'); it stays an
-- individual seller until an admin approves it. Existing merchants are approved already.
ALTER TABLE users ADD COLUMN IF NOT EXISTS merchant_status TEXT;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_merchant_status_check;
ALTER TABLE users ADD CONSTRAINT users_merchant_status_check CHECK (merchant_status IS NULL OR merchant_status IN ('pending', 'approved', 'rejected'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS merchant_note TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS merchant_requested_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS merchant_reviewed_by INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS merchant_reviewed_at TIMESTAMPTZ;
UPDATE users SET merchant_status = 'approved' WHERE account_type = 'merchant' AND merchant_status IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_merchant_status ON users(merchant_status, merchant_requested_at);

-- ---------- Site settings edited from the admin panel ----------
-- One JSON document per section (contact, social, announcement, features, payment, texts).
CREATE TABLE IF NOT EXISTS site_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_by  INT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE site_settings ENABLE ROW LEVEL SECURITY;

-- ---------- Custom pages the admin creates (terms, privacy, offers…) ----------
CREATE TABLE IF NOT EXISTS pages (
  id            SERIAL PRIMARY KEY,
  slug          VARCHAR(80) NOT NULL UNIQUE,
  title         JSONB NOT NULL,           -- {ar, fr, en}
  body          JSONB NOT NULL,           -- {ar, fr, en}, simple text formatting
  cover_url     TEXT,
  is_published  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE pages ENABLE ROW LEVEL SECURITY;

-- ---------- Banners (home page slider), edited in Admin → Banners ----------
CREATE TABLE IF NOT EXISTS banners (
  id          SERIAL PRIMARY KEY,
  title       JSONB NOT NULL DEFAULT '{}',   -- {ar, fr, en}
  subtitle    JSONB NOT NULL DEFAULT '{}',
  cta         JSONB NOT NULL DEFAULT '{}',
  link        TEXT NOT NULL DEFAULT '/products',
  image_url   TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Slides saved earlier in site_settings move to the table once.
INSERT INTO banners (title, subtitle, cta, link, image_url, is_active, sort_order)
SELECT COALESCE(s->'title', '{}'), COALESCE(s->'text', '{}'), COALESCE(s->'cta', '{}'), COALESCE(NULLIF(s->>'link', ''), '/products'),
       NULLIF(s->>'image', ''), COALESCE((s->>'enabled')::boolean, true), (ord * 10)::int
FROM site_settings st, jsonb_array_elements(st.value->'slides') WITH ORDINALITY AS t(s, ord)
WHERE st.key = 'hero' AND NOT EXISTS (SELECT 1 FROM banners);
DELETE FROM site_settings WHERE key = 'hero';

-- ---------- Cities / wilayas shown in filters and forms, edited in Admin → Cities ----------
CREATE TABLE IF NOT EXISTS cities (
  id          SERIAL PRIMARY KEY,
  key         VARCHAR(40) NOT NULL UNIQUE,   -- stored on listings, users and stores
  name_ar     VARCHAR(80) NOT NULL,
  name_fr     VARCHAR(80) NOT NULL,
  name_en     VARCHAR(80) NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
-- First run only (so cities the admin deletes are not brought back).
INSERT INTO cities (key, name_ar, name_fr, name_en, sort_order)
SELECT * FROM (VALUES
  ('nouakchott', 'نواكشوط', 'Nouakchott', 'Nouakchott', 10),
  ('nouadhibou', 'نواذيبو', 'Nouadhibou', 'Nouadhibou', 20),
  ('rosso', 'روصو', 'Rosso', 'Rosso', 30),
  ('kaedi', 'كيهيدي', 'Kaédi', 'Kaedi', 40),
  ('kiffa', 'كيفة', 'Kiffa', 'Kiffa', 50),
  ('zouerate', 'ازويرات', 'Zouérate', 'Zouerate', 60),
  ('atar', 'أطار', 'Atar', 'Atar', 70),
  ('selibaby', 'سيلبابي', 'Sélibaby', 'Selibaby', 80),
  ('nema', 'النعمة', 'Néma', 'Nema', 90),
  ('aioun', 'العيون', 'Aïoun', 'Aioun', 100),
  ('aleg', 'ألاك', 'Aleg', 'Aleg', 110),
  ('akjoujt', 'أكجوجت', 'Akjoujt', 'Akjoujt', 120),
  ('tidjikja', 'تجكجة', 'Tidjikja', 'Tidjikja', 130),
  ('boutilimit', 'بوتلميت', 'Boutilimit', 'Boutilimit', 140),
  ('other', 'مدينة أخرى', 'Autre ville', 'Other city', 150)
) AS v(key, name_ar, name_fr, name_en, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM cities);

-- ---------- Row-level security ----------
-- The app server connects as the table owner and checks the admin role itself, so it is the
-- only writer. Through Supabase's public API (roles anon / authenticated) these tables are
-- read-only: there is a SELECT policy and no INSERT / UPDATE / DELETE policy.
ALTER TABLE banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE cities  ENABLE ROW LEVEL SECURITY;
DO $rls$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    FOREACH t IN ARRAY ARRAY['site_settings', 'banners', 'categories', 'cities'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS public_read ON %I', t);
      EXECUTE format('CREATE POLICY public_read ON %I FOR SELECT TO anon, authenticated USING (true)', t);
      EXECUTE format('GRANT SELECT ON %I TO anon, authenticated', t);
    END LOOP;
    DROP POLICY IF EXISTS public_read ON pages;
    CREATE POLICY public_read ON pages FOR SELECT TO anon, authenticated USING (is_published);
    GRANT SELECT ON pages TO anon, authenticated;
  END IF;
END
$rls$;

-- ---------- Geolocation ----------
-- Where a listing is. The exact point is only shown to buyers when the seller chooses
-- (loc_exact); otherwise the API rounds it to about 1 km.
ALTER TABLE products ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE products ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
ALTER TABLE products ADD COLUMN IF NOT EXISTS area VARCHAR(80);       -- moughataa / department
ALTER TABLE products ADD COLUMN IF NOT EXISTS district VARCHAR(80);   -- neighbourhood
ALTER TABLE products ADD COLUMN IF NOT EXISTS loc_exact BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_lat_lng_check;
ALTER TABLE products ADD CONSTRAINT products_lat_lng_check
  CHECK ((lat IS NULL AND lng IS NULL) OR (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180));
CREATE INDEX IF NOT EXISTS idx_products_lat_lng ON products(lat, lng) WHERE lat IS NOT NULL;

-- City centres: distance for listings without a pin, and "my city" when the visitor
-- picks it by hand instead of sharing their position.
ALTER TABLE cities ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
UPDATE cities c SET lat = v.lat, lng = v.lng FROM (VALUES
  ('nouakchott', 18.0858, -15.9785), ('nouadhibou', 20.9310, -17.0347), ('rosso', 16.5138, -15.8050),
  ('kaedi', 16.1503, -13.5047), ('kiffa', 16.6166, -11.4044), ('zouerate', 22.7354, -12.4792),
  ('atar', 20.5170, -13.0499), ('selibaby', 15.1585, -12.1843), ('nema', 16.6170, -7.2500),
  ('aioun', 16.6611, -9.6149), ('aleg', 17.0530, -13.9137), ('akjoujt', 19.7469, -14.3853),
  ('tidjikja', 18.5564, -11.4271), ('boutilimit', 17.5500, -14.7000)
) AS v(key, lat, lng)
WHERE c.key = v.key AND c.lat IS NULL;

-- Great-circle distance in km (NULL when a point is missing).
CREATE OR REPLACE FUNCTION mm_distance_km(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $fn$
  SELECT 6371 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$fn$;

-- ---------- Delivery service ----------
-- Delivery partners: any user can apply; an admin approves.
CREATE TABLE IF NOT EXISTS couriers (
  id              SERIAL PRIMARY KEY,
  user_id         INT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
  phone           VARCHAR(20) NOT NULL,
  city            VARCHAR(40) NOT NULL,
  vehicle         TEXT NOT NULL CHECK (vehicle IN ('motorbike', 'car', 'bicycle', 'tricycle', 'foot')),
  note            TEXT,
  admin_note      TEXT,
  is_available    BOOLEAN NOT NULL DEFAULT TRUE,
  share_location  BOOLEAN NOT NULL DEFAULT FALSE,   -- the courier's consent to be tracked
  last_lat        DOUBLE PRECISION,
  last_lng        DOUBLE PRECISION,
  last_seen_at    TIMESTAMPTZ,
  reviewed_by     INT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_couriers_status_city ON couriers(status, city);

-- Orders with delivery (cash on delivery). Prices are copied at order time.
CREATE TABLE IF NOT EXISTS orders (
  id              SERIAL PRIMARY KEY,
  product_id      INT REFERENCES products(id) ON DELETE SET NULL,
  product_title   VARCHAR(140) NOT NULL,
  buyer_id        INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  courier_id      INT REFERENCES couriers(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'accepted', 'preparing', 'picked_up', 'on_the_way', 'delivered', 'cancelled')),
  item_price      BIGINT NOT NULL,
  delivery_fee    BIGINT NOT NULL,
  total           BIGINT NOT NULL,
  payment_method  TEXT NOT NULL DEFAULT 'cod' CHECK (payment_method IN ('cod')),
  distance_km     NUMERIC(7, 1),
  -- Delivery address (private: buyer, assigned courier and admins only)
  city            VARCHAR(40) NOT NULL,
  area            VARCHAR(80),
  district        VARCHAR(80),
  address         VARCHAR(300),
  phone           VARCHAR(20) NOT NULL,
  lat             DOUBLE PRECISION,
  lng             DOUBLE PRECISION,
  -- Pick-up point (the listing's place at order time)
  pickup_city     VARCHAR(40),
  pickup_lat      DOUBLE PRECISION,
  pickup_lng      DOUBLE PRECISION,
  note            VARCHAR(500),
  cancel_reason   VARCHAR(300),
  cancelled_by    TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_courier ON orders(courier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at DESC);
-- One open order per buyer and listing.
CREATE UNIQUE INDEX IF NOT EXISTS orders_one_open_per_buyer ON orders(product_id, buyer_id)
  WHERE status NOT IN ('delivered', 'cancelled');

-- Every status change, for the order timeline.
CREATE TABLE IF NOT EXISTS order_events (
  id          SERIAL PRIMARY KEY,
  order_id    INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status      TEXT NOT NULL,
  actor_id    INT REFERENCES users(id) ON DELETE SET NULL,
  actor_role  TEXT,
  note        VARCHAR(300),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id, id);

-- The buyer rates the delivery once it is done.
CREATE TABLE IF NOT EXISTS delivery_ratings (
  id          SERIAL PRIMARY KEY,
  order_id    INT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  courier_id  INT REFERENCES couriers(id) ON DELETE SET NULL,
  buyer_id    INT REFERENCES users(id) ON DELETE SET NULL,
  rating      SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     VARCHAR(500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE couriers         ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders           ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_events     ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_ratings ENABLE ROW LEVEL SECURITY;

-- ---------- Security hardening ----------
-- Sessions issued before a password change are rejected (see middleware/auth.js).
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
CREATE OR REPLACE FUNCTION mm_password_changed() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN NEW.password_changed_at := now(); END IF;
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS users_password_changed ON users;
CREATE TRIGGER users_password_changed BEFORE UPDATE OF password_hash ON users FOR EACH ROW EXECUTE FUNCTION mm_password_changed();
-- Functions run with a fixed search_path (Supabase advisor 0011).
ALTER FUNCTION mm_normalize(text) SET search_path = public, pg_temp;
ALTER FUNCTION mm_distance_km(double precision, double precision, double precision, double precision) SET search_path = public, pg_temp;

-- Shared rate-limit counters (lib/rateLimit.js). Keys are SHA-256 hashes.
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  hits INT NOT NULL DEFAULT 0,
  reset_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits (reset_at);
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;

-- The site's own server is the only caller of these functions: Supabase's public API may not run them.
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'mm\_%' LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', f); END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', f); END IF;
  END LOOP;
END $$;

-- ---------- Web Push (notifications on the phone while the site is closed) ----------
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  lang        VARCHAR(2) NOT NULL DEFAULT 'ar',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_ok_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
-- Keys the server generates for itself (e.g. the VAPID key pair); never sent to browsers except the public part.
CREATE TABLE IF NOT EXISTS app_secrets (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE app_secrets ENABLE ROW LEVEL SECURITY;

-- ---------- Saved searches and price-drop alerts ----------
CREATE TABLE IF NOT EXISTS saved_searches (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        VARCHAR(120) NOT NULL,
  filters     JSONB NOT NULL,            -- { q, category, city, minPrice, maxPrice, condition }
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  hits        INT NOT NULL DEFAULT 0,
  last_hit_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_searches_user_idx ON saved_searches (user_id);
CREATE INDEX IF NOT EXISTS saved_searches_active_idx ON saved_searches (is_active) WHERE is_active;
ALTER TABLE saved_searches ENABLE ROW LEVEL SECURITY;
-- When the "new listing" alerts went out for a listing (they go out once, when it first goes live).
ALTER TABLE products ADD COLUMN IF NOT EXISTS alerted_at TIMESTAMPTZ;
-- The price buyers last saw while the listing was live (to detect a drop after an edit and re-review).
ALTER TABLE products ADD COLUMN IF NOT EXISTS live_price BIGINT;
-- Listings already live before alerts existed: no "new listing" alert for them, and their current price is the reference.
UPDATE products SET alerted_at = COALESCE(alerted_at, updated_at), live_price = COALESCE(live_price, price)
WHERE status = 'approved' AND (alerted_at IS NULL OR live_price IS NULL) AND updated_at < now() - interval '1 day';

-- ---------- Phone verification (SMS code) ----------
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;

-- ---------- Chat: price offers, photos and voice notes ----------
ALTER TABLE messages ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'text';
DO $$ BEGIN
  ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind IN ('text', 'offer', 'image', 'audio'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS amount BIGINT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS offer_status TEXT;
DO $$ BEGIN
  ALTER TABLE messages ADD CONSTRAINT messages_offer_status_check CHECK (offer_status IS NULL OR offer_status IN ('pending', 'accepted', 'declined', 'countered', 'withdrawn', 'superseded'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS file_id INT REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS duration SMALLINT;
CREATE INDEX IF NOT EXISTS idx_messages_file ON messages(file_id) WHERE file_id IS NOT NULL;

-- ---------- Category-specific details (car make, year, mileage; rooms, area…) ----------
ALTER TABLE products ADD COLUMN IF NOT EXISTS attrs JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS idx_products_attrs ON products USING gin (attrs);

-- ---------- Short video on a listing (Vercel Blob URL) ----------
ALTER TABLE products ADD COLUMN IF NOT EXISTS video_url TEXT;
-- ---------- "Wanted" ads: buyers post what they are looking for ----------
CREATE TABLE IF NOT EXISTS wanted_ads (
  id           SERIAL PRIMARY KEY,
  user_id      INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        VARCHAR(140) NOT NULL,
  description  VARCHAR(2000),
  category_id  INT REFERENCES categories(id) ON DELETE SET NULL,
  city         VARCHAR(40),
  budget       BIGINT,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed', 'hidden')),
  replies      INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 days'
);
CREATE INDEX IF NOT EXISTS wanted_ads_active_idx ON wanted_ads (status, created_at DESC);
ALTER TABLE wanted_ads ENABLE ROW LEVEL SECURITY;
-- A conversation can be about a listing or about a "wanted" ad (a seller answering a buyer's request).
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS wanted_id INT REFERENCES wanted_ads(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS conversations_wanted_unique ON conversations (wanted_id, buyer_id, seller_id) WHERE wanted_id IS NOT NULL;

-- ---------- Seller statistics: listing views per day and source ----------
CREATE TABLE IF NOT EXISTS product_views_daily (
  product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  source     TEXT NOT NULL,
  views      INT NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, day, source)
);
CREATE INDEX IF NOT EXISTS product_views_day_idx ON product_views_daily (day);
ALTER TABLE product_views_daily ENABLE ROW LEVEL SECURITY;

-- ---------- Bump a listing back to the top (free every N days, or paid) ----------
ALTER TABLE products ADD COLUMN IF NOT EXISTS bumped_at TIMESTAMPTZ;
ALTER TABLE upgrade_requests DROP CONSTRAINT IF EXISTS upgrade_requests_kind_check;
ALTER TABLE upgrade_requests ADD CONSTRAINT upgrade_requests_kind_check CHECK (kind IN ('verify', 'feature', 'bump'));
CREATE UNIQUE INDEX IF NOT EXISTS upgrade_requests_one_pending_bump ON upgrade_requests(product_id) WHERE status = 'pending' AND kind = 'bump';
ALTER TABLE upgrade_requests DROP CONSTRAINT IF EXISTS upgrade_requests_check;
ALTER TABLE upgrade_requests DROP CONSTRAINT IF EXISTS upgrade_requests_target_check;
ALTER TABLE upgrade_requests ADD CONSTRAINT upgrade_requests_target_check CHECK (kind = 'verify' OR (kind = 'bump' AND product_id IS NOT NULL) OR (product_id IS NOT NULL AND days IS NOT NULL));

-- ---------- Car inspection reports (partner workshop) ----------
CREATE TABLE IF NOT EXISTS inspections (
  id              SERIAL PRIMARY KEY,
  product_id      INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  requested_by    INT REFERENCES users(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'scheduled', 'published', 'cancelled')),
  workshop        VARCHAR(120),
  inspected_on    DATE,
  mileage         INT,
  overall         TEXT CHECK (overall IS NULL OR overall IN ('excellent', 'good', 'fair', 'poor')),
  checklist       JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary         VARCHAR(2000),
  report_file_id  INT REFERENCES files(id) ON DELETE SET NULL,
  admin_note      VARCHAR(500),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inspections_product_idx ON inspections (product_id);
CREATE INDEX IF NOT EXISTS inspections_status_idx ON inspections (status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS inspections_one_open ON inspections (product_id) WHERE status IN ('requested', 'scheduled');
ALTER TABLE inspections ENABLE ROW LEVEL SECURITY;

-- ---------- Monthly store plans (featured-listing credits, Pro badge) ----------
ALTER TABLE stores ADD COLUMN IF NOT EXISTS plan TEXT;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS plan_until TIMESTAMPTZ;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS feature_credits INT NOT NULL DEFAULT 0;
ALTER TABLE upgrade_requests ADD COLUMN IF NOT EXISTS plan_key TEXT;
ALTER TABLE upgrade_requests ADD COLUMN IF NOT EXISTS months INT;
ALTER TABLE upgrade_requests DROP CONSTRAINT IF EXISTS upgrade_requests_kind_check;
ALTER TABLE upgrade_requests ADD CONSTRAINT upgrade_requests_kind_check CHECK (kind IN ('verify', 'feature', 'bump', 'plan'));
ALTER TABLE upgrade_requests DROP CONSTRAINT IF EXISTS upgrade_requests_target_check;
ALTER TABLE upgrade_requests ADD CONSTRAINT upgrade_requests_target_check CHECK (kind = 'verify' OR (kind = 'plan' AND plan_key IS NOT NULL AND months IS NOT NULL) OR (kind = 'bump' AND product_id IS NOT NULL) OR (product_id IS NOT NULL AND days IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS upgrade_requests_one_pending_plan ON upgrade_requests(user_id) WHERE status = 'pending' AND kind = 'plan';

-- ---------- Secure payment (escrow): the platform holds the money until the buyer confirms ----------
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_method_check CHECK (payment_method IN ('cod', 'escrow'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT;
DO $$ BEGIN
  ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IS NULL OR payment_status IN ('awaiting_payment', 'submitted', 'held', 'release_due', 'released', 'disputed', 'refund_due', 'refunded'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_channel TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_ref VARCHAR(80);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_receipt_file_id INT REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payout_ref VARCHAR(120);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS dispute_reason VARCHAR(500);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_updated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS orders_payment_status_idx ON orders (payment_status) WHERE payment_status IS NOT NULL;

-- ---------- Souk AI: cost log, translation cache, fraud flags ----------
-- One row per call to the AI provider (or per refusal by our own limits), to watch usage and cost.
CREATE TABLE IF NOT EXISTS ai_usage (
  id             BIGSERIAL PRIMARY KEY,
  feature        VARCHAR(30) NOT NULL,
  request_id     UUID,
  user_id        INT REFERENCES users(id) ON DELETE SET NULL,
  model          VARCHAR(60),
  input_tokens   INT NOT NULL DEFAULT 0,
  output_tokens  INT NOT NULL DEFAULT 0,
  cache_read     INT NOT NULL DEFAULT 0,
  cache_write    INT NOT NULL DEFAULT 0,
  cost_usd       NUMERIC(12, 6) NOT NULL DEFAULT 0,
  ok             BOOLEAN NOT NULL DEFAULT true,
  error          VARCHAR(80),
  ms             INT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON ai_usage (created_at);
CREATE INDEX IF NOT EXISTS ai_usage_user_idx ON ai_usage (user_id, feature, created_at);
ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;

-- Machine translations of a listing, reused until its title / description change.
CREATE TABLE IF NOT EXISTS ai_translations (
  product_id   INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  lang         VARCHAR(2) NOT NULL CHECK (lang IN ('ar', 'fr', 'en')),
  source_hash  CHAR(64) NOT NULL,
  title        VARCHAR(200) NOT NULL,
  description  TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, lang)
);
ALTER TABLE ai_translations ENABLE ROW LEVEL SECURITY;

-- Suspicious listings / accounts found by the rules or by the AI review, for the admin to check.
CREATE TABLE IF NOT EXISTS fraud_flags (
  id           SERIAL PRIMARY KEY,
  product_id   INT REFERENCES products(id) ON DELETE CASCADE,
  user_id      INT REFERENCES users(id) ON DELETE CASCADE,
  source       VARCHAR(10) NOT NULL CHECK (source IN ('rules', 'ai')),
  risk         VARCHAR(10) NOT NULL CHECK (risk IN ('low', 'medium', 'high')),
  score        INT NOT NULL DEFAULT 0,
  reasons      JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary      VARCHAR(500),
  status       VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  handled_by   INT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  handled_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS fraud_flags_status_idx ON fraud_flags (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS fraud_flags_one_open ON fraud_flags (product_id, source) WHERE status = 'open' AND product_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS fraud_flags_one_open_user ON fraud_flags (user_id, source) WHERE status = 'open' AND product_id IS NULL;
ALTER TABLE fraud_flags ENABLE ROW LEVEL SECURITY;

-- ---------- Souk Social: product posts, likes, comments, follows, blocks, content reports ----------
CREATE TABLE IF NOT EXISTS posts (
  id             SERIAL PRIMARY KEY,
  author_id      INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id     INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  body           VARCHAR(2000) NOT NULL DEFAULT '',
  media          JSONB NOT NULL DEFAULT '[]'::jsonb,
  visibility     VARCHAR(10) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'followers')),
  comments       VARCHAR(10) NOT NULL DEFAULT 'everyone' CHECK (comments IN ('everyone', 'followers', 'off')),
  status         VARCHAR(10) NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden', 'removed')),
  like_count     INT NOT NULL DEFAULT 0,
  comment_count  INT NOT NULL DEFAULT 0,
  share_count    INT NOT NULL DEFAULT 0,
  removed_reason VARCHAR(200),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS posts_feed_idx ON posts (status, created_at DESC);
CREATE INDEX IF NOT EXISTS posts_author_idx ON posts (author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS posts_product_idx ON posts (product_id);
ALTER TABLE posts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS post_likes (
  post_id    INT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
ALTER TABLE post_likes ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS post_comments (
  id          SERIAL PRIMARY KEY,
  post_id     INT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body        VARCHAR(1000) NOT NULL,
  status      VARCHAR(10) NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'removed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS post_comments_post_idx ON post_comments (post_id, created_at);
ALTER TABLE post_comments ENABLE ROW LEVEL SECURITY;

-- Following a store = following its owner.
CREATE TABLE IF NOT EXISTS follows (
  follower_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);
CREATE INDEX IF NOT EXISTS follows_followee_idx ON follows (followee_id);
ALTER TABLE follows ENABLE ROW LEVEL SECURITY;

-- A blocked user cannot follow, comment on, or see the blocker's followers-only posts and lives.
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
ALTER TABLE user_blocks ENABLE ROW LEVEL SECURITY;

-- Admin ban from social features (posting, commenting, going live) until a date.
ALTER TABLE users ADD COLUMN IF NOT EXISTS social_banned_until TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS content_reports (
  id           SERIAL PRIMARY KEY,
  reporter_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type  VARCHAR(15) NOT NULL CHECK (target_type IN ('post', 'comment', 'live', 'live_comment')),
  target_id    INT NOT NULL,
  reason       VARCHAR(20) NOT NULL CHECK (reason IN ('scam', 'prohibited', 'offensive', 'nudity', 'violence', 'spam', 'other')),
  details      VARCHAR(500),
  status       VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  handled_by   INT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  handled_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS content_reports_once ON content_reports (reporter_id, target_type, target_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS content_reports_status_idx ON content_reports (status, created_at DESC);
ALTER TABLE content_reports ENABLE ROW LEVEL SECURITY;

-- ---------- Souk Live: peer-to-peer live video (relay tree), scheduled lives, live chat ----------
CREATE TABLE IF NOT EXISTS live_streams (
  id               SERIAL PRIMARY KEY,
  host_id          INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title            VARCHAR(140) NOT NULL,
  description      VARCHAR(1000) NOT NULL DEFAULT '',
  status           VARCHAR(10) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended', 'cancelled', 'removed')),
  visibility       VARCHAR(10) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'followers')),
  scheduled_at     TIMESTAMPTZ,
  started_at       TIMESTAMPTZ,
  ended_at         TIMESTAMPTZ,
  record           BOOLEAN NOT NULL DEFAULT false,
  recording_url    TEXT,
  comments_enabled BOOLEAN NOT NULL DEFAULT true,
  peak_viewers     INT NOT NULL DEFAULT 0,
  total_viewers    INT NOT NULL DEFAULT 0,
  host_seen_at     TIMESTAMPTZ,
  removed_reason   VARCHAR(200),
  reminded_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_streams_status_idx ON live_streams (status, scheduled_at);
CREATE INDEX IF NOT EXISTS live_streams_host_idx ON live_streams (host_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS live_streams_one_live ON live_streams (host_id) WHERE status = 'live';
ALTER TABLE live_streams ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS live_products (
  live_id    INT NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
  product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sort       INT NOT NULL DEFAULT 0,
  pinned_at  TIMESTAMPTZ,
  PRIMARY KEY (live_id, product_id)
);
ALTER TABLE live_products ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS live_comments (
  id          BIGSERIAL PRIMARY KEY,
  live_id     INT NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body        VARCHAR(300) NOT NULL,
  status      VARCHAR(10) NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'removed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_comments_live_idx ON live_comments (live_id, id);
ALTER TABLE live_comments ENABLE ROW LEVEL SECURITY;

-- Viewers the host muted in the live chat.
CREATE TABLE IF NOT EXISTS live_mutes (
  live_id  INT NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
  user_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (live_id, user_id)
);
ALTER TABLE live_mutes ENABLE ROW LEVEL SECURITY;

-- Everyone connected to a live: the host is the root; each viewer receives the video from its parent
-- (the host or another viewer that relays it), so the host's upload stays small.
CREATE TABLE IF NOT EXISTS live_peers (
  id          UUID PRIMARY KEY,
  live_id     INT NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
  user_id     INT REFERENCES users(id) ON DELETE SET NULL,
  role        VARCHAR(6) NOT NULL CHECK (role IN ('host', 'viewer')),
  parent_id   UUID,
  depth       INT NOT NULL DEFAULT 0,
  can_relay   BOOLEAN NOT NULL DEFAULT false,
  connected   BOOLEAN NOT NULL DEFAULT false,
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_peers_live_idx ON live_peers (live_id, last_seen);
ALTER TABLE live_peers ENABLE ROW LEVEL SECURITY;

-- WebRTC signalling messages (offer / answer / ICE) waiting to be picked up by a peer.
CREATE TABLE IF NOT EXISTS live_signals (
  id          BIGSERIAL PRIMARY KEY,
  live_id     INT NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
  to_peer     UUID NOT NULL,
  from_peer   UUID NOT NULL,
  kind        VARCHAR(10) NOT NULL CHECK (kind IN ('offer', 'answer', 'ice', 'bye')),
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_signals_to_idx ON live_signals (to_peer, id);
ALTER TABLE live_signals ENABLE ROW LEVEL SECURITY;

-- ---------- Livestock category (also used by the seasonal Eid sheep market) ----------
INSERT INTO categories (slug, name_ar, name_fr, name_en, icon, sort_order)
VALUES ('livestock', 'المواشي', 'Bétail', 'Livestock', '🐑', 85)
ON CONFLICT (slug) DO NOTHING;

-- ---------- Barter (المقايضة): listings that accept a swap, and swap offers in the chat ----------
ALTER TABLE products ADD COLUMN IF NOT EXISTS accepts_swap BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS swap_wanted VARCHAR(200);
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind IN ('text', 'offer', 'image', 'audio', 'swap'));
-- The listing offered in exchange, and the cash difference (> 0: the proposer adds money; < 0: asks for money).
ALTER TABLE messages ADD COLUMN IF NOT EXISTS swap_product_id INT REFERENCES products(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS swap_cash BIGINT;

-- ---------- Spoken description of a listing (for sellers who prefer talking to typing) ----------
ALTER TABLE products ADD COLUMN IF NOT EXISTS voice_url TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS voice_duration SMALLINT;

-- ---------- Safe meeting places (admin-managed), suggested in the chat for hand-overs ----------
CREATE TABLE IF NOT EXISTS meeting_places (
  id          SERIAL PRIMARY KEY,
  city        VARCHAR(40) NOT NULL,
  name_ar     VARCHAR(120) NOT NULL,
  name_fr     VARCHAR(120) NOT NULL DEFAULT '',
  address     VARCHAR(200) NOT NULL DEFAULT '',
  kind        VARCHAR(10) NOT NULL DEFAULT 'other' CHECK (kind IN ('mall', 'police', 'station', 'market', 'bank', 'other')),
  lat         DOUBLE PRECISION,
  lng         DOUBLE PRECISION,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  sort_order  INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meeting_places_city_idx ON meeting_places (city, sort_order);
ALTER TABLE meeting_places ENABLE ROW LEVEL SECURITY;

-- ---------- Weekly livestock markets (admin-managed): which town holds its market on which days ----------
CREATE TABLE IF NOT EXISTS livestock_markets (
  id          SERIAL PRIMARY KEY,
  city        VARCHAR(40) NOT NULL,
  name_ar     VARCHAR(120) NOT NULL,
  name_fr     VARCHAR(120) NOT NULL DEFAULT '',
  days        SMALLINT[] NOT NULL DEFAULT '{}',   -- 0 = Sunday … 6 = Saturday
  notes       VARCHAR(200) NOT NULL DEFAULT '',
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE livestock_markets ENABLE ROW LEVEL SECURITY;

-- ---------- Auctions (المزادات): a seller puts a listing up for bids; the winner and the seller then
-- meet in the chat (cash on hand-over, no payment through the site). ----------
CREATE TABLE IF NOT EXISTS auctions (
  id                 SERIAL PRIMARY KEY,
  product_id         INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  seller_id          INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_price        BIGINT NOT NULL CHECK (start_price >= 1),
  min_increment      BIGINT NOT NULL CHECK (min_increment >= 1),
  reserve_price      BIGINT,                        -- hidden minimum; below it the seller does not have to sell
  ends_at            TIMESTAMPTZ NOT NULL,
  status             VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'cancelled')),
  current_bid        BIGINT,
  current_bidder_id  INT REFERENCES users(id) ON DELETE SET NULL,
  bid_count          INT NOT NULL DEFAULT 0,
  winner_id          INT REFERENCES users(id) ON DELETE SET NULL,
  reserve_met        BOOLEAN,
  conversation_id    INT REFERENCES conversations(id) ON DELETE SET NULL,
  cancel_reason      VARCHAR(200),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at           TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS auctions_one_active ON auctions (product_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS auctions_due_idx ON auctions (ends_at) WHERE status = 'active';
ALTER TABLE auctions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS auction_bids (
  id          SERIAL PRIMARY KEY,
  auction_id  INT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  bidder_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount      BIGINT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auction_bids_auction_idx ON auction_bids (auction_id, amount DESC);
CREATE INDEX IF NOT EXISTS auction_bids_bidder_idx ON auction_bids (bidder_id);
ALTER TABLE auction_bids ENABLE ROW LEVEL SECURITY;

ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind IN ('text', 'offer', 'image', 'audio', 'swap', 'auction'));

-- ---------- Souk Pay: who must receive how much from each order, and every movement of money ----------
-- order_settlements: the split of a delivered order (seller / courier / platform), fixed when it is delivered.
-- pay_transfers: money that actually moved between two holders (buyer, courier, seller, platform, escrow).
-- A holder's position = what they received − what they sent − what they are entitled to:
--   above 0 = holding someone else's money (e.g. a courier's cash), below 0 = still owed money.
CREATE TABLE IF NOT EXISTS order_settlements (
  order_id         INT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  method           VARCHAR(10) NOT NULL CHECK (method IN ('cod', 'escrow')),
  total            BIGINT NOT NULL,
  seller_id        INT REFERENCES users(id) ON DELETE SET NULL,
  seller_amount    BIGINT NOT NULL,
  courier_user_id  INT REFERENCES users(id) ON DELETE SET NULL,
  courier_amount   BIGINT NOT NULL DEFAULT 0,
  platform_amount  BIGINT NOT NULL DEFAULT 0,
  commission_pct   NUMERIC(5,2) NOT NULL DEFAULT 0,
  delivery_pct     NUMERIC(5,2) NOT NULL DEFAULT 0,
  is_void          BOOLEAN NOT NULL DEFAULT false,      -- refunded after delivery
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (seller_amount + courier_amount + platform_amount = total)
);
ALTER TABLE order_settlements ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS pay_transfers (
  id            SERIAL PRIMARY KEY,
  order_id      INT REFERENCES orders(id) ON DELETE SET NULL,
  from_account  VARCHAR(10) NOT NULL CHECK (from_account IN ('buyer', 'courier', 'seller', 'platform', 'escrow')),
  from_user     INT REFERENCES users(id) ON DELETE SET NULL,
  to_account    VARCHAR(10) NOT NULL CHECK (to_account IN ('buyer', 'courier', 'seller', 'platform', 'escrow')),
  to_user       INT REFERENCES users(id) ON DELETE SET NULL,
  amount        BIGINT NOT NULL CHECK (amount > 0),
  kind          VARCHAR(20) NOT NULL,                  -- cod_collected, handover, remittance, escrow_in, payout, refund, adjustment
  method        VARCHAR(20) NOT NULL DEFAULT 'cash',   -- cash, bankily, masrvi, sedad, other
  ref           VARCHAR(120),
  note          VARCHAR(300),
  status        VARCHAR(10) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'disputed', 'cancelled')),
  created_by    INT REFERENCES users(id) ON DELETE SET NULL,
  confirmed_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS pay_transfers_from_idx ON pay_transfers (from_user, status);
CREATE INDEX IF NOT EXISTS pay_transfers_to_idx ON pay_transfers (to_user, status);
CREATE INDEX IF NOT EXISTS pay_transfers_order_idx ON pay_transfers (order_id);
-- One courier → seller hand-over per order (re-declared after a cancellation).
CREATE UNIQUE INDEX IF NOT EXISTS pay_transfers_one_handover ON pay_transfers (order_id) WHERE kind = 'handover' AND status IN ('pending', 'confirmed', 'disputed');
ALTER TABLE pay_transfers ENABLE ROW LEVEL SECURITY;

-- ---------- Souk Pro: merchant tools ----------
-- Inventory: NULL = not tracked (a single item, as before); a number = units in stock.
ALTER TABLE products ADD COLUMN IF NOT EXISTS stock INT;
DO $$ BEGIN
  ALTER TABLE products ADD CONSTRAINT products_stock_check CHECK (stock IS NULL OR stock >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Discount coupons a seller gives on delivery orders of their listings.
CREATE TABLE IF NOT EXISTS coupons (
  id          SERIAL PRIMARY KEY,
  seller_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code        VARCHAR(30) NOT NULL,
  kind        VARCHAR(10) NOT NULL CHECK (kind IN ('percent', 'amount')),
  value       BIGINT NOT NULL CHECK (value > 0),
  min_total   BIGINT NOT NULL DEFAULT 0,
  max_uses    INT,
  uses        INT NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ,
  is_public   BOOLEAN NOT NULL DEFAULT false,   -- shown on the store page
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (seller_id, code),
  CHECK (kind <> 'percent' OR value <= 90)
);
ALTER TABLE coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_id INT REFERENCES coupons(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(30);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount BIGINT NOT NULL DEFAULT 0;

-- Store page look: cover image, colour, tagline, opening hours, listings pinned at the top.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS banner_url TEXT;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS theme_color VARCHAR(7);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS tagline VARCHAR(140);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS hours VARCHAR(200);
ALTER TABLE stores ADD COLUMN IF NOT EXISTS pinned_ids INT[] NOT NULL DEFAULT '{}';

-- Store staff (Souk Pro): employees who manage a store's listings and/or orders, never its money.
CREATE TABLE IF NOT EXISTS store_staff (
  store_id    INT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  user_id     INT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,   -- one store per person
  role        VARCHAR(10) NOT NULL CHECK (role IN ('listings', 'orders', 'manager')),
  added_by    INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, user_id)
);
ALTER TABLE store_staff ENABLE ROW LEVEL SECURITY;

-- ---------- Site statistics (built in, no outside service, nothing personal kept) ----------
-- Page views per day / page group / source / device, and one row per visitor per day where the visitor
-- is a salted hash of (IP + browser + day): it cannot be traced back to anyone and changes every day.
CREATE TABLE IF NOT EXISTS site_stats_daily (
  day     DATE NOT NULL,
  page    VARCHAR(40) NOT NULL,
  source  VARCHAR(12) NOT NULL,
  device  VARCHAR(8) NOT NULL,
  views   INT NOT NULL DEFAULT 0,
  PRIMARY KEY (day, page, source, device)
);
CREATE TABLE IF NOT EXISTS site_visitors_daily (
  day     DATE NOT NULL,
  vhash   CHAR(32) NOT NULL,
  device  VARCHAR(8) NOT NULL,
  PRIMARY KEY (day, vhash)
);
ALTER TABLE site_stats_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_visitors_daily ENABLE ROW LEVEL SECURITY;

-- ---------- Indexes on frequently joined foreign keys (Supabase performance advisor) ----------
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_favorites_product ON favorites (product_id);
CREATE INDEX IF NOT EXISTS idx_products_store ON products (store_id);
CREATE INDEX IF NOT EXISTS idx_reports_product ON reports (product_id);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewer ON reviews (reviewer_id);
CREATE INDEX IF NOT EXISTS idx_auctions_seller ON auctions (seller_id);
CREATE INDEX IF NOT EXISTS idx_settlements_seller ON order_settlements (seller_id);
CREATE INDEX IF NOT EXISTS idx_settlements_courier ON order_settlements (courier_user_id);
CREATE INDEX IF NOT EXISTS idx_wanted_user ON wanted_ads (user_id);
CREATE INDEX IF NOT EXISTS idx_post_comments_user ON post_comments (user_id);
CREATE INDEX IF NOT EXISTS idx_post_likes_user ON post_likes (user_id);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);
CREATE INDEX IF NOT EXISTS idx_delivery_ratings_courier ON delivery_ratings (courier_id);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_coupon ON orders (coupon_id) WHERE coupon_id IS NOT NULL;

-- ---------- Backups made by the site itself (lib/backup.js): one row per run ----------
CREATE TABLE IF NOT EXISTS backup_log (
  id          SERIAL PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  trigger     VARCHAR(10) NOT NULL DEFAULT 'cron',  -- cron | admin
  ok          BOOLEAN NOT NULL,
  url         TEXT,
  size        INT,
  tables      INT,
  rows        INT,
  error       VARCHAR(300),
  deleted     BOOLEAN NOT NULL DEFAULT false
);
ALTER TABLE backup_log ENABLE ROW LEVEL SECURITY;
