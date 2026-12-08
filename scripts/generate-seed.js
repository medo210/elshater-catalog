const fs = require('fs');
const path = require('path');
const { normalizeArabic } = require('../lib/parser');

const products = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'products.json'), 'utf8')
);
const settings = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'settings.json'), 'utf8')
);

const sqlStr = (v) => {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
};

const lines = [];
for (const p of products) {
  const title = (p.customTitle && p.customTitle.trim()) || p.title || 'منتج';
  const category = (p.customCategory && p.customCategory.trim()) || p.category || 'أخرى';
  const searchText = normalizeArabic(`${title} ${p.code || ''} ${p.description || ''} ${category}`);
  const dateMs = p.date ? new Date(p.date).getTime() : null;
  const remoteImages = JSON.stringify(p.remoteImages || []);

  lines.push(
    `INSERT OR REPLACE INTO products (id, message_id, channel, telegram_url, title, description, search_text, code, price, old_price, discount_percent, category, is_offer, is_imported, remote_images, date, date_ms, views) VALUES (${[
      sqlStr(p.id),
      Number(p.messageId) || 0,
      sqlStr(p.channel || 'kayanelshater'),
      sqlStr(p.telegramUrl || ''),
      sqlStr(title),
      sqlStr(p.description || ''),
      sqlStr(searchText),
      sqlStr(p.code || ''),
      p.price !== null && p.price !== undefined ? Number(p.price) : 'NULL',
      p.oldPrice !== null && p.oldPrice !== undefined ? Number(p.oldPrice) : 'NULL',
      Number(p.discountPercent) || 0,
      sqlStr(category),
      p.isOffer ? 1 : 0,
      p.isImported ? 1 : 0,
      sqlStr(remoteImages),
      sqlStr(p.date || null),
      dateMs && !isNaN(dateMs) ? dateMs : 'NULL',
      sqlStr(p.views || ''),
    ].join(', ')});`
  );
}

lines.push(
  `INSERT OR REPLACE INTO meta (key, value) VALUES ('lastSyncAt', ${sqlStr(settings.lastSyncAt || new Date().toISOString())});`
);

const outFile = path.join(__dirname, '..', 'seed_all.sql');
fs.writeFileSync(outFile, lines.join('\n'), 'utf8');
console.log(`Generated ${outFile} with ${products.length} products (${(fs.statSync(outFile).size / 1024 / 1024).toFixed(2)} MB)`);
