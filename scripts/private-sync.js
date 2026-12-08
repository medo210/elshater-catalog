const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { TelegramClient, Api } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { parseTelegramPost } = require('../lib/parser');

const ENV_FILE = path.join(__dirname, '..', '.env.local');
const DEFAULT_SITE_URL = 'https://elshater-catalog.ammareweda1.workers.dev';

function loadEnv() {
  const env = {};
  if (!fs.existsSync(ENV_FILE)) return env;
  const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    env[k] = v;
  }
  return env;
}

function saveEnv(env) {
  const lines = Object.entries(env).map(([k, v]) => `${k}=${v ?? ''}`);
  fs.writeFileSync(ENV_FILE, lines.join('\n') + '\n', 'utf8');
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((resolve) => rl.question(q, (ans) => resolve(ans.trim())));

function toInputDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function pickDateRange() {
  console.log('\n📅 اختر الفترة المطلوبة للسحب:');
  console.log('  1) اليوم');
  console.log('  2) يوم أمس');
  console.log('  3) هذا الشهر');
  console.log('  4) الشهر السابق');
  console.log('  5) آخر 3 شهور');
  console.log('  6) تاريخ مخصص (من - إلى)');
  const choice = await ask('اختيارك (1-6) [افتراضي 3]: ');
  const now = new Date();

  if (choice === '1') {
    const s = toInputDate(now);
    return { fromDate: s, toDate: s };
  }
  if (choice === '2') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const s = toInputDate(y);
    return { fromDate: s, toDate: s };
  }
  if (choice === '4') {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    return { fromDate: toInputDate(first), toDate: toInputDate(last) };
  }
  if (choice === '5') {
    const from = new Date(now.getFullYear(), now.getMonth() - 3, 1);
    return { fromDate: toInputDate(from), toDate: toInputDate(now) };
  }
  if (choice === '6') {
    const fromDate = await ask('من تاريخ (YYYY-MM-DD): ');
    const toDate = await ask(`إلى تاريخ (YYYY-MM-DD) [افتراضي ${toInputDate(now)}]: `);
    return { fromDate: fromDate || null, toDate: toDate || toInputDate(now) };
  }
  // Default: this month
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  return { fromDate: toInputDate(first), toDate: toInputDate(now) };
}

async function uploadMedia(siteUrl, syncSecret, key, buffer) {
  const res = await fetch(`${siteUrl}/api/private/media?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${syncSecret}`,
      'Content-Type': 'image/jpeg',
    },
    body: buffer,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Upload media failed (${res.status}): ${txt}`);
  }
  const data = await res.json();
  return data.url;
}

async function importBatch(siteUrl, syncSecret, channelMeta, products) {
  const res = await fetch(`${siteUrl}/api/private/import`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${syncSecret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ channel: channelMeta, products }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Import batch failed (${res.status}): ${txt}`);
  }
  return res.json();
}

async function main() {
  console.log('====================================================');
  console.log('  📡 أداة سحب القنوات الخاصة من تليجرام إلى Cloudflare');
  console.log('====================================================\n');

  const env = loadEnv();
  const siteUrl = (env.SITE_URL || DEFAULT_SITE_URL).replace(/\/$/, '');
  const syncSecret = env.SYNC_SECRET || '';

  if (!syncSecret) {
    console.error('❌ SYNC_SECRET غير موجود في ملف .env.local');
    process.exit(1);
  }

  let apiId = Number(env.API_ID);
  let apiHash = env.API_HASH || '';

  if (!apiId || !apiHash) {
    console.log('لأول مرة فقط، محتاجين API_ID و API_HASH من موقع تليجرام الرسمي:');
    console.log('👉 افتح https://my.telegram.org وسجل برقمك -> API development tools -> Create app\n');
    apiId = Number(await ask('أدخل API_ID (رقم): '));
    apiHash = await ask('أدخل API_HASH: ');
    if (!apiId || !apiHash) {
      console.error('❌ لازم تدخل API_ID و API_HASH صحيحين.');
      process.exit(1);
    }
    env.API_ID = String(apiId);
    env.API_HASH = apiHash;
    saveEnv(env);
  }

  const session = new StringSession(env.SESSION || '');
  const client = new TelegramClient(session, apiId, apiHash, { connectionRetries: 5 });

  await client.start({
    phoneNumber: async () => await ask('📱 رقم تليفونك بكود الدولة (مثلاً +2010xxxxxxxx): '),
    password: async () => await ask('🔐 كلمة سر التحقق بخطوتين (لو مفعّلة): '),
    phoneCode: async () => await ask('✉️ الكود اللي وصلك على تليجرام: '),
    onError: (err) => console.error('Telegram auth error:', err.message),
  });

  // Save session so future runs never ask for login again
  const savedSession = client.session.save();
  if (savedSession && savedSession !== env.SESSION) {
    env.SESSION = savedSession;
    saveEnv(env);
    console.log('✅ تم حفظ الجلسة محلياً (مش هيطلب تسجيل دخول تاني).\n');
  }

  console.log('⏳ جاري جلب قائمة قنواتك وجروباتك من تليجرام...');
  const dialogs = await client.getDialogs({ limit: 150 });
  const channels = dialogs.filter((d) => d.isChannel || d.isGroup);

  console.log('\n📢 القنوات والجروبات المشترك فيها:');
  channels.forEach((d, i) => {
    const ent = d.entity;
    const tag = ent.username ? `@${ent.username}` : '🔒 خاص';
    console.log(`  ${i + 1}) ${d.title}  [${tag}]`);
  });

  console.log('\nاكتب رقم القناة من القائمة فوق، أو الصق رابط دعوة مباشر (مثل https://t.me/+...):');
  const sel = await ask('اختيارك: ');

  let entity = null;
  if (/^\d+$/.test(sel)) {
    const idx = Number(sel) - 1;
    if (channels[idx]) entity = channels[idx].entity;
  } else if (/t\.me\/(\+|joinchat\/)/i.test(sel)) {
    const hashMatch = sel.match(/t\.me\/(?:\+|joinchat\/)([A-Za-z0-9_-]+)/i);
    if (hashMatch) {
      const hash = hashMatch[1];
      const check = await client.invoke(new Api.messages.CheckChatInvite({ hash }));
      if (check.chat) {
        entity = check.chat;
      } else {
        const imported = await client.invoke(new Api.messages.ImportChatInvite({ hash }));
        entity = imported.chats?.[0] || null;
      }
    }
  } else {
    entity = await client.getEntity(sel);
  }

  if (!entity) {
    console.error('❌ لم يتم العثور على القناة.');
    await client.disconnect();
    rl.close();
    process.exit(1);
  }

  const rawId = String(entity.id).replace(/^-100/, '');
  const channelUsername = entity.username ? entity.username.toLowerCase() : `priv_${rawId}`;
  const channelTitle = entity.title || channelUsername;
  const subscribers = entity.participantsCount ? String(entity.participantsCount) : '';

  console.log(`\n✅ تم اختيار القناة: ${channelTitle} (${channelUsername})`);
  const { fromDate, toDate } = await pickDateRange();
  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00+02:00`).getTime() : null;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999+02:00`).getTime() : null;

  // 1. Download & upload channel avatar
  let avatarApiUrl = '';
  try {
    const avatarBuf = await client.downloadProfilePhoto(entity, { isBig: false });
    if (avatarBuf && avatarBuf.length > 200) {
      avatarApiUrl = await uploadMedia(siteUrl, syncSecret, `avatar_${channelUsername}.jpg`, avatarBuf);
      console.log('🖼️ تم رفع صورة القناة بنجاح.');
    }
  } catch (err) {
    console.log('⚠️ تعذر تحميل صورة القناة (سيتم المتابعة بدونها):', err.message);
  }

  const channelMeta = {
    username: channelUsername,
    title: channelTitle,
    avatar: avatarApiUrl,
    subscribers,
  };

  console.log(`\n⏳ جاري سحب الرسائل للفترة (${fromDate || 'البداية'} ← ${toDate || 'اليوم'})...\n`);

  let scanned = 0;
  let matched = 0;
  let uploadedCount = 0;
  let batch = [];

  for await (const msg of client.iterMessages(entity, { limit: 5000 })) {
    scanned++;
    const msgMs = msg.date ? msg.date * 1000 : null;
    if (msgMs !== null) {
      if (toMs !== null && msgMs > toMs) continue;
      if (fromMs !== null && msgMs < fromMs) break; // older than range -> done!
    }

    const rawText = msg.message || '';
    const hasPhoto = Boolean(msg.photo || (msg.media && msg.media.className === 'MessageMediaPhoto'));
    if (!hasPhoto) continue;

    const dateIso = msgMs ? new Date(msgMs).toISOString() : null;
    const parsed = parseTelegramPost({
      messageId: msg.id,
      channel: channelUsername,
      rawText,
      photos: ['placeholder'], // indicates photo exists
      date: dateIso,
      views: msg.views ? String(msg.views) : '',
    });

    if (!parsed.isProduct) continue;
    matched++;

    // Download photo from private channel & upload to Cloudflare D1 media
    let imgUrl = '';
    try {
      const photoBuf = await client.downloadMedia(msg, { thumb: 2 });
      if (photoBuf && photoBuf.length > 500) {
        const key = `${channelUsername}_${msg.id}.jpg`;
        imgUrl = await uploadMedia(siteUrl, syncSecret, key, photoBuf);
      }
    } catch (err) {
      console.log(`⚠️ تخطي صورة الرسالة ${msg.id}: ${err.message}`);
    }

    if (!imgUrl) continue;

    const tgUrl = entity.username
      ? `https://t.me/${entity.username}/${msg.id}`
      : `https://t.me/c/${rawId}/${msg.id}`;

    batch.push({
      id: `${channelUsername}:${msg.id}`,
      messageId: msg.id,
      channel: channelUsername,
      telegramUrl: tgUrl,
      title: parsed.title,
      description: parsed.description,
      code: parsed.code,
      price: parsed.price,
      oldPrice: parsed.oldPrice,
      discountPercent: parsed.discountPercent,
      category: parsed.category,
      isOffer: parsed.isOffer,
      isImported: parsed.isImported,
      images: [imgUrl],
      date: dateIso,
      views: parsed.views,
    });

    const dateShort = dateIso ? dateIso.slice(0, 10) : '';
    process.stdout.write(`\r📦 تم تجهيز ${matched} منتج (فحص ${scanned} رسالة • تاريخ ${dateShort})...`);

    if (batch.length >= 15) {
      const r = await importBatch(siteUrl, syncSecret, channelMeta, batch);
      uploadedCount += batch.length;
      batch = [];
      process.stdout.write(` ✅ مرفوع: ${uploadedCount} (إجمالي الموقع: ${r.totalProducts})\n`);
    }
  }

  if (batch.length > 0 || uploadedCount === 0) {
    const r = await importBatch(siteUrl, syncSecret, channelMeta, batch);
    uploadedCount += batch.length;
    console.log(`\n✅ تم الرفع بالكامل! إجمالي المرفوع من هذه القناة: ${uploadedCount} منتج • الإجمالي بالموقع: ${r.totalProducts}`);
  }

  console.log(`\n🌐 افتح القناة على موقعك مباشرة:\n   ${siteUrl}/?channel=${encodeURIComponent(channelUsername)}\n`);

  await client.disconnect();
  rl.close();
}

main().catch((err) => {
  console.error('\n❌ خطأ:', err.message);
  rl.close();
  process.exit(1);
});
