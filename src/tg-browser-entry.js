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

async function syncPrivateChannel({
  channelKey,
  fromDate = null,
  toDate = null,
  onProgress = () => {},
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

  let avatarApiUrl = '';
  try {
    const avatarBuf = await client.downloadProfilePhoto(ent, { isBig: false });
    if (avatarBuf && avatarBuf.length > 200) {
      avatarApiUrl = await uploadMedia(`avatar_${username}.jpg`, new Uint8Array(avatarBuf));
    }
  } catch {}

  const channelMeta = { username, title, avatar: avatarApiUrl, subscribers };
  let scanned = 0;
  let matched = 0;
  let totalAdded = 0;
  let totalUpdated = 0;
  let lastTotalProducts = 0;
  let batch = [];

  for await (const msg of client.iterMessages(ent, { limit: 3000 })) {
    if (shouldCancel()) break;
    scanned++;
    const msgMs = msg.date ? msg.date * 1000 : null;
    const dateIso = msgMs ? new Date(msgMs).toISOString() : null;

    if (msgMs !== null) {
      if (toMs !== null && msgMs > toMs) continue;
      if (fromMs !== null && msgMs < fromMs) break;
    }

    const rawText = msg.message || '';
    const hasPhoto = Boolean(msg.photo || (msg.media && msg.media.className === 'MessageMediaPhoto'));
    if (!hasPhoto) {
      if (scanned % 10 === 0) {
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

    let imgUrl = '';
    try {
      const photoBuf = await client.downloadMedia(msg, { thumb: 2 });
      if (photoBuf && photoBuf.length > 500) {
        imgUrl = await uploadMedia(`${username}_${msg.id}.jpg`, new Uint8Array(photoBuf));
      }
    } catch {}
    if (!imgUrl) continue;

    const tgUrl = ent.username
      ? `https://t.me/${ent.username}/${msg.id}`
      : `https://t.me/c/${rawId}/${msg.id}`;

    batch.push({
      id: `${username}:${msg.id}`,
      messageId: msg.id,
      channel: username,
      telegramUrl: tgUrl,
      title: parsed.title,
      description: parsed.description,
      code: parsed.code,
      cartonQty: parsed.cartonQty || '',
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

    onProgress({ scanned, matched, added: totalAdded, updated: totalUpdated, currentDate: dateIso });

    if (batch.length >= 10) {
      const r = await importBatch(channelMeta, batch);
      totalAdded += r.added || 0;
      totalUpdated += r.updated || 0;
      lastTotalProducts = r.totalProducts || lastTotalProducts;
      batch = [];
      onProgress({
        scanned,
        matched,
        added: totalAdded,
        updated: totalUpdated,
        currentDate: dateIso,
        totalProducts: lastTotalProducts,
      });
    }
  }

  if (batch.length > 0 || (matched === 0 && !shouldCancel())) {
    const r = await importBatch(channelMeta, batch);
    totalAdded += r.added || 0;
    totalUpdated += r.updated || 0;
    lastTotalProducts = r.totalProducts || lastTotalProducts;
  }

  return {
    scanned,
    matched,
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
