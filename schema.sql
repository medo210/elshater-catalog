CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  message_id INTEGER NOT NULL,
  channel TEXT NOT NULL,
  telegram_url TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  search_text TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  carton_qty TEXT NOT NULL DEFAULT '',
  price REAL,
  old_price REAL,
  discount_percent INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT 'أخرى',
  is_offer INTEGER NOT NULL DEFAULT 0,
  is_imported INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  remote_images TEXT NOT NULL DEFAULT '[]',
  date TEXT,
  date_ms INTEGER,
  views TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_products_message_id ON products(message_id DESC);
CREATE INDEX IF NOT EXISTS idx_products_date_ms ON products(date_ms DESC);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_price ON products(price);
CREATE INDEX IF NOT EXISTS idx_products_channel ON products(channel);
CREATE INDEX IF NOT EXISTS idx_products_favorite ON products(is_favorite);
CREATE INDEX IF NOT EXISTS idx_products_archived ON products(is_archived);
CREATE INDEX IF NOT EXISTS idx_products_arch_date ON products(is_archived, date_ms DESC, message_id DESC);
CREATE INDEX IF NOT EXISTS idx_products_arch_ch_date ON products(is_archived, channel, date_ms DESC, message_id DESC);
CREATE INDEX IF NOT EXISTS idx_products_fav_arch_date ON products(is_favorite, is_archived, date_ms DESC);

CREATE TABLE IF NOT EXISTS channels (
  username TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  avatar TEXT DEFAULT '',
  subscribers TEXT DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_sync_at TEXT,
  added_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS media (
  key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL DEFAULT 'image/jpeg',
  data BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS image_vectors (
  id TEXT PRIMARY KEY,
  vec BLOB NOT NULL
);
