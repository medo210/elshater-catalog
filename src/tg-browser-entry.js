const { TelegramClient, Api } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { parseTelegramPost } = require('../lib/parser');

let client = null;
const entityCache = new Map();

async function connect({ apiId, apiHash, sessionString = '', phoneNumber, phoneCode, password }) {
  if (client) {
    try { await client.disconnect(); } catch {}
    client = null;
  }
  const session = new StringSession(sessionString || '');
  client = new TelegramClient(session, Number(apiId), String(apiHash), {
    connectionRetries: 5,
    useWSS: true,
  });

  await client.start({
    phoneNumber,
    phoneCode,
    password,
    onError: (err) => {
      throw err;
    },
  });

  const me = await client.getMe();
  const savedSession = client.session.save();
  return {
    sessionString: savedSession,
    me: {
      id: String(me.id),
      firstName: me.firstName || '',
      lastName: me.lastName || '',
      username: me.username || '',
      phone: me.phone || '',
    },
  };
}

async function restore({ apiId, apiHash, sessionString }) {
  if (!apiId || !apiHash || !sessionString) return null;
  if (client && client.connected) {
    try {
      const me = await client.getMe();
      return {
        sessionString,
        me: {
          id: String(me.id),
          firstName: me.firstName || '',
          lastName: me.lastName || '',
          username: me.username || '',
        },
      };
    } catch {}
  }

  const session = new StringSession(sessionString);
  client = new TelegramClient(session, Number(apiId), String(apiHash), {
    connectionRetries: 5,
    useWSS: true,
  });
  await client.connect();
  const authorized = await client.checkAuthorization();
  if (!authorized) {
    await client.disconnect();
    client = null;
    return null;
  }
  const me = await client.getMe();
  return {
    sessionString: client.session.save(),
    me: {
      id: String(me.id),
      firstName: me.firstName || '',
      lastName: me.lastName || '',
      username: me.username || '',
    },
  };
}

async function disconnect() {
  if (client) {
    try { await client.disconnect(); } catch {}
    client = null;
  }
  entityCache.clear();
}

function getEntityKey(entity) {
  const rawId = String(entity.id).replace(/^-100/, '');
  const username = entity.username ? String(entity.username).toLowerCase() : `priv_${rawId}`;
  return { rawId, username, isPrivate: !entity.username };
}

async function listChannels() {
  if (!client) throw new Error('سجّل دخولك في تليجرام أولاً');
  const dialogs = await client.getDialogs({ limit: 150 });
  const list = [];
  for (const d of dialogs) {
    if (!d.isChannel && !d.isGroup) continue;
    const ent = d.entity;
    const { rawId, username, isPrivate } = getEntityKey(ent);
    entityCache.set(username, ent);
    list.push({
      username,
      rawId,
      title: d.title || ent.title || username,
      isPrivate,
      subscribers: ent.participantsCount ? String(ent.participantsCount) : '',
    });
  }
  return list;
}

async function resolveEntity(inputOrKey) {
  if (!client) throw new Error('سجّل دخولك في تليجرام أولاً');
  if (entityCache.has(inputOrKey)) return entityCache.get(inputOrKey);

  // If priv_<id>, load dialogs to find it in user's joined chats
  if (/^priv_\d+$/.test(inputOrKey)) {
    await listChannels();
    if (entityCache.has(inputOrKey)) return entityCache.get(inputOrKey);
    const numId = inputOrKey.replace('priv_', '');
    try {
      const ent = await client.getEntity(BigInt(`-100${numId}`));
      entityCache.set(inputOrKey, ent);
      return ent;
    } catch {}
    throw new Error('لم يتم العثور على القناة الخاصة في حسابك — تأكد إنك مشترك فيها');
  }

  // Handle private invite link t.me/+... or t.me/joinchat/...
  const inviteMatch = String(inputOrKey).match(/t\.me\/(?:\+|joinchat\/)([A-Za-z0-9_-]+)/i);
  if (inviteMatch) {
    const hash = inviteMatch[1];
    const check = await client.invoke(new Api.messages.CheckChatInvite({ hash }));
    let ent = check.chat || null;
    if (!ent) {
      const imported = await client.invoke(new Api.messages.ImportChatInvite({ hash }));
      ent = imported.chats?.[0] || null;
    }
    if (!ent) throw new Error('رابط الدعوة غير صالح أو منتهي الصلاحية');
    const { username } = getEntityKey(ent);
    entityCache.set(username, ent);
    return ent;
  }

  // Public username/link
  let clean = String(inputOrKey).trim()
    .replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '')
    .replace(/^s\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0];
  const ent = await client.getEntity(clean);
  const { username } = getEntityKey(ent);
  entityCache.set(username, ent);
  return ent;
}

async function resolveChannelWithAvatar(inputOrKey) {
  const ent = await resolveEntity(inputOrKey);
  const { rawId, username, isPrivate } = getEntityKey(ent);
  let avatarBytes = null;
  try {
    const buf = await client.downloadProfilePhoto(ent, { isBig: false });
    if (buf && buf.length > 200) avatarBytes = new Uint8Array(buf);
  } catch {}
  return {
    username,
    rawId,
    title: ent.title || username,
    isPrivate,
    subscribers: ent.participantsCount ? String(ent.participantsCount) : '',
    avatarBytes,
  };
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const results = new Array(items.length);
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length || 1) }, () => worker())
  );
  return results;
}

async function syncPrivateChannel({
  channelKey,
  mode = 'dateRange',
  fromDate = null,
  toDate = null,
  existingInfo = null,
  onProgress = () => {},
  onBatchUploaded = () => {},
  shouldCancel = () => false,
  uploadMedia,
  importBatch,
}) {
  const ent = await resolveEntity(channelKey);
  const { rawId, username } = getEntityKey(ent);
  const title = ent.title || username;
  const subscribers = ent.participantsCount ? String(ent.participantsCount) : '';

  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00+02:00`).getTime() : null;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999+02:00`).getTime() : null;

  const existingIds = new Set(existingInfo?.ids || []);
  const savedMinId = existingInfo?.minId ? Number(existingInfo.minId) : null;
  const savedMaxId = existingInfo?.maxId ? Number(existingInfo.maxId) : null;
  const savedMinDateMs = existingInfo?.minDateMs ? Number(existingInfo.minDateMs) : null;

  // Only upload avatar if channel has no saved products yet (saves 1-2s on repeat syncs)
  let avatarApiUrl = '';
  if (existingIds.size === 0) {
    try {
      const avatarBuf = await client.downloadProfilePhoto(ent, { isBig: false });
      if (avatarBuf && avatarBuf.length > 200) {
        avatarApiUrl = await uploadMedia(`avatar_${username}.jpg`, new Uint8Array(avatarBuf));
      }
    } catch {}
  }

  const channelMeta = { username, title, avatar: avatarApiUrl, subscribers };
  let scanned = 0;
  let matched = 0;
  let skippedExisting = 0;
  let totalAdded = 0;
  let totalUpdated = 0;
  let lastTotalProducts = 0;
  let lastDateIso = null;
  let pendingCandidates = [];

  async function flushCandidates() {
    if (pendingCandidates.length === 0) return;
    const chunk = pendingCandidates;
    pendingCandidates = [];

    // Download & upload up to 5 photos in parallel!
    const prepared = await runPool(chunk, 5, async (item) => {
      if (shouldCancel()) return null;
      try {
        // thumb: 1 or 2 is fast medium-high resolution JPEG (~50-120KB instead of 2MB original)
        const photoBuf = await client.downloadMedia(item.msg, { thumb: 2 });
        if (!photoBuf || photoBuf.length < 400) return null;
        const imgUrl = await uploadMedia(`${username}_${item.msg.id}.jpg`, new Uint8Array(photoBuf));
        if (!imgUrl) return null;
        const tgUrl = ent.username
          ? `https://t.me/${ent.username}/${item.msg.id}`
          : `https://t.me/c/${rawId}/${item.msg.id}`;
        return {
          id: `${username}:${item.msg.id}`,
          messageId: item.msg.id,
          channel: username,
          telegramUrl: tgUrl,
          title: item.parsed.title,
          description: item.parsed.description,
          code: item.parsed.code,
          cartonQty: item.parsed.cartonQty || '',
          price: item.parsed.price,
          oldPrice: item.parsed.oldPrice,
          discountPercent: item.parsed.discountPercent,
          category: item.parsed.category,
          isOffer: item.parsed.isOffer,
          isImported: item.parsed.isImported,
          images: [imgUrl],
          date: item.dateIso,
          views: item.parsed.views,
        };
      } catch {
        return null;
      }
    });

    const validBatch = prepared.filter(Boolean);
    if (validBatch.length > 0) {
      const r = await importBatch(channelMeta, validBatch);
      totalAdded += r.added || 0;
      totalUpdated += r.updated || 0;
      lastTotalProducts = r.totalProducts || lastTotalProducts;
      onProgress({
        scanned,
        matched,
        added: totalAdded,
        updated: totalUpdated,
        currentDate: lastDateIso,
        totalProducts: lastTotalProducts,
      });
      if ((r.added || 0) > 0) {
        onBatchUploaded(r.added);
      }
    }
  }

  // Helper to iterate a range with smart gap-jumping!
  async function scanFrom(iterOpts) {
    let consecutiveExisting = 0;
    for await (const msg of client.iterMessages(ent, iterOpts)) {
      if (shouldCancel()) return 'cancelled';
      scanned++;
      const msgMs = msg.date ? msg.date * 1000 : null;
      const dateIso = msgMs ? new Date(msgMs).toISOString() : null;
      if (dateIso) lastDateIso = dateIso;

      if (msgMs !== null) {
        if (toMs !== null && msgMs > toMs) continue;
        if (fromMs !== null && msgMs < fromMs) return 'done';
      }

      // In 'latest' mode, stop immediately once we reach our newest already-saved message!
      if (mode === 'latest' && savedMaxId && msg.id <= savedMaxId) {
        await flushCandidates();
        return 'done';
      }

      // Skip already-saved messages instantly!
      if (existingIds.has(msg.id)) {
        skippedExisting++;
        consecutiveExisting++;
        if (scanned % 15 === 0) {
          onProgress({ scanned, matched, added: totalAdded, updated: totalUpdated, currentDate: dateIso });
        }
        // Smart Gap-Skip: if we hit 3+ already-saved messages inside [savedMinId..savedMaxId]
        if (consecutiveExisting >= 3 && savedMinId && savedMaxId && msg.id <= savedMaxId && msg.id > savedMinId) {
          await flushCandidates();
          if (mode === 'latest') return 'done';
          if (fromMs !== null && savedMinDateMs !== null && fromMs < savedMinDateMs) {
            return 'jump_to_min'; // Jump straight past the already-saved month!
          }
          if (fromMs !== null && savedMinDateMs !== null && fromMs >= savedMinDateMs) {
            return 'done'; // Entire requested range is already saved!
          }
        }
        continue;
      }
      consecutiveExisting = 0;

      const rawText = msg.message || '';
      const hasPhoto = Boolean(msg.photo || (msg.media && msg.media.className === 'MessageMediaPhoto'));
      if (!hasPhoto) {
        if (scanned % 15 === 0) {
          onProgress({ scanned, matched, added: totalAdded, updated: totalUpdated, currentDate: dateIso });
        }
        continue;
      }

      const parsed = parseTelegramPost({
        messageId: msg.id,
        channel: username,
        rawText,
        photos: ['placeholder'],
        date: dateIso,
        views: msg.views ? String(msg.views) : '',
      });
      if (!parsed.isProduct) continue;

      matched++;
      pendingCandidates.push({ msg, parsed, dateIso });

      if (pendingCandidates.length >= 12) {
        await flushCandidates();
      }
    }
    return 'done';
  }

  // Pass 1: in 'latest' mode cap at 120 messages; in 'dateRange' jump straight to toDate via offsetDate
  const firstOpts = { limit: mode === 'latest' ? 120 : 3500 };
  if (mode !== 'latest' && toMs !== null) {
    firstOpts.offsetDate = Math.floor(toMs / 1000) + 60;
  }
  const outcome = await scanFrom(firstOpts);
  await flushCandidates();

  // Pass 2: if Smart Gap-Skip triggered, jump straight to savedMinId and pull the older missing period!
  if (mode !== 'latest' && outcome === 'jump_to_min' && savedMinId && !shouldCancel()) {
    await scanFrom({ limit: 3500, offsetId: savedMinId });
    await flushCandidates();
  }

  // Ensure channel metadata is saved even if 0 new items
  if (totalAdded === 0 && totalUpdated === 0 && !shouldCancel()) {
    const r = await importBatch(channelMeta, []);
    lastTotalProducts = r.totalProducts || lastTotalProducts;
  }

  return {
    scanned,
    matched,
    skippedExisting,
    added: totalAdded,
    updated: totalUpdated,
    totalProducts: lastTotalProducts,
    channelMeta,
  };
}

window.TgBridge = {
  connect,
  restore,
  disconnect,
  listChannels,
  resolveChannelWithAvatar,
  syncPrivateChannel,
};
