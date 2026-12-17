// OmniSix AI — Commercial SaaS Power Upgrades Engine
// Covers:
// 1. Pre-Compressed Brotli + Gzip In-Memory HTML Accelerator + ETag 304 (<0.2ms reloads)
// 2. Multi-Tenant Order Lifecycle WhatsApp Alerts (Confirmed + PDF Invoice / Dispatched + Tracking / Delivered + Review)
// 3. Automated Subscription Bank Slip Vision Verification, Expired Self-Renewal & Admin 1-Click Approval Queue
// 4. Official Meta Cloud API v22.0 Approved Message Templates Manager (Sync + 24h Outbound Send)
// 5. Zero-Dependency W3C Web Push (VAPID RFC 8292 ES256 + RFC 8291 aes128gcm Payload Encryption)
// 6. 1-Click Per-Store Full Backup, Restore & Admin Store Cloning

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

// ─── Base64URL Helpers ───────────────────────────────────────────────────────
function toBase64Url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s + pad, 'base64');
}

// ─── 1. Pre-Compressed Brotli + Gzip In-Memory HTML Accelerator ──────────────
function createFastHtmlSender(publicDir) {
  const cache = new Map(); // fileName -> { mtimeMs, size, etag, raw, gzip, brotli }

  function loadAndCompress(fileName) {
    const fullPath = path.join(publicDir, fileName);
    const stat = fs.statSync(fullPath);
    const cached = cache.get(fileName);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached;
    }

    const raw = fs.readFileSync(fullPath);
    const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16);
    const etag = `W/"${stat.size.toString(16)}-${hash}"`;
    let gzip = null;
    let brotli = null;
    try {
      gzip = zlib.gzipSync(raw, { level: 6 });
    } catch (_) {}
    try {
      brotli = zlib.brotliCompressSync(raw, {
        params: {
          [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
          [zlib.constants.BROTLI_PARAM_QUALITY]: 6
        }
      });
    } catch (_) {}

    const entry = { mtimeMs: stat.mtimeMs, size: stat.size, etag, raw, gzip, brotli };
    cache.set(fileName, entry);
    return entry;
  }

  function sendFastHtml(req, res, fileName) {
    try {
      const entry = loadAndCompress(fileName);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.setHeader('ETag', entry.etag);
      res.setHeader('Vary', 'Accept-Encoding');

      const inm = String(req.headers['if-none-match'] || '').trim();
      if (inm && inm === entry.etag) {
        return res.status(304).end();
      }

      const acceptEnc = String(req.headers['accept-encoding'] || '');
      if (entry.brotli && /\bbr\b/.test(acceptEnc)) {
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Length', entry.brotli.length);
        return res.status(200).end(entry.brotli);
      }
      if (entry.gzip && /\bgzip\b/.test(acceptEnc)) {
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', entry.gzip.length);
        return res.status(200).end(entry.gzip);
      }

      res.setHeader('Content-Length', entry.raw.length);
      return res.status(200).end(entry.raw);
    } catch (_) {
      return res.sendFile(path.join(publicDir, fileName));
    }
  }

  return { sendFastHtml, loadAndCompress, cache };
}

// ─── 2. Native Zero-Dep W3C Web Push (VAPID ES256 + RFC 8291 aes128gcm) ──────
function ensureVapidKeys(db) {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY.trim(),
      privateKeyPem: process.env.VAPID_PRIVATE_KEY.replace(/\\n/g, '\n'),
      subject: process.env.VAPID_SUBJECT || 'mailto:support@omnisix.ai'
    };
  }
  const existing = typeof db.getVapidKeys === 'function' ? db.getVapidKeys() : null;
  if (existing && existing.publicKey && existing.privateKeyPem) {
    return existing;
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1'
  });
  const jwk = publicKey.export({ format: 'jwk' });
  const xBuf = fromBase64Url(jwk.x);
  const yBuf = fromBase64Url(jwk.y);
  // Uncompressed P-256 public point: 0x04 || X (32B) || Y (32B) = 65 bytes
  const uncompressedPub = Buffer.concat([Buffer.from([0x04]), xBuf, yBuf]);
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });

  const generated = {
    publicKey: toBase64Url(uncompressedPub),
    privateKeyPem,
    subject: 'mailto:support@omnisix.ai',
    createdAt: new Date().toISOString()
  };
  if (typeof db.saveVapidKeys === 'function') {
    db.saveVapidKeys(generated);
  }
  return generated;
}

function createVapidAuthHeader(endpoint, vapidKeys) {
  const parsed = new URL(endpoint);
  const origin = `${parsed.protocol}//${parsed.host}`;
  const header = toBase64Url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = toBase64Url(Buffer.from(JSON.stringify({
    aud: origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: vapidKeys.subject || 'mailto:support@omnisix.ai'
  })));
  const unsignedToken = `${header}.${payload}`;
  const signature = crypto.sign('sha256', Buffer.from(unsignedToken), {
    key: vapidKeys.privateKeyPem,
    dsaEncoding: 'ieee-p1363'
  });
  const jwt = `${unsignedToken}.${toBase64Url(signature)}`;
  return `vapid t=${jwt}, k=${vapidKeys.publicKey}`;
}

function encryptWebPushPayload(payloadString, p256dhBase64Url, authBase64Url) {
  const uaPublic = fromBase64Url(p256dhBase64Url);
  const authSecret = fromBase64Url(authBase64Url);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscriber p256dh key length');
  }
  if (authSecret.length < 16) {
    throw new Error('Invalid subscriber auth secret length');
  }

  const serverEcdh = crypto.createECDH('prime256v1');
  serverEcdh.generateKeys();
  const asPublic = serverEcdh.getPublicKey(); // 65-byte uncompressed
  const sharedSecret = serverEcdh.computeSecret(uaPublic);
  const salt = crypto.randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12));

  const plaintext = Buffer.concat([Buffer.from(String(payloadString || ''), 'utf8'), Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const rsBuf = Buffer.alloc(4);
  rsBuf.writeUInt32BE(4096, 0);
  const header = Buffer.concat([salt, rsBuf, Buffer.from([asPublic.length]), asPublic]);
  return Buffer.concat([header, encrypted]);
}

function isSafePushEndpoint(endpoint) {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0') return false;
    const ipv4 = host.split('.').map(Number);
    if (ipv4.length === 4 && ipv4.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
      if (ipv4[0] === 10 || ipv4[0] === 127) return false;
      if (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) return false;
      if (ipv4[0] === 192 && ipv4[1] === 168) return false;
      if (ipv4[0] === 169 && ipv4[1] === 254) return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

async function sendWebPushNotification(db, businessId, notificationPayload = {}, fetchImpl = globalThis.fetch) {
  try {
    if (typeof db.getPushSubscriptions !== 'function') return { ok: false, sent: 0 };
    const subs = db.getPushSubscriptions(businessId);
    if (!subs || subs.length === 0) return { ok: true, sent: 0 };

    const vapidKeys = ensureVapidKeys(db);
    const jsonStr = JSON.stringify({
      title: notificationPayload.title || 'OmniSix AI Alert',
      body: notificationPayload.body || '',
      tag: notificationPayload.tag || 'omnisix-alert',
      url: notificationPayload.url || '/portal',
      icon: '/app-icon.png',
      badge: '/app-icon-round.png',
      timestamp: Date.now()
    });

    let sent = 0;
    let pruned = 0;
    await Promise.all(subs.map(async (sub) => {
      if (!sub || !sub.endpoint || !isSafePushEndpoint(sub.endpoint)) return;
      try {
        const bodyBuf = encryptWebPushPayload(jsonStr, sub.keys.p256dh, sub.keys.auth);
        const authHeader = createVapidAuthHeader(sub.endpoint, vapidKeys);
        const res = await fetchImpl(sub.endpoint, {
          method: 'POST',
          headers: {
            'Authorization': authHeader,
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(bodyBuf.length),
            'TTL': '86400',
            'Urgency': 'high'
          },
          body: bodyBuf,
          signal: AbortSignal.timeout(8000)
        });
        if (res.status === 404 || res.status === 410) {
          db.removePushSubscription(sub.endpoint);
          pruned++;
        } else if (res.ok || res.status === 201) {
          sent++;
        }
      } catch (_) {}
    }));

    return { ok: true, sent, pruned };
  } catch (e) {
    return { ok: false, sent: 0, error: e.message };
  }
}

// ─── 3. Multi-Tenant Order Lifecycle WhatsApp Alerts + PDF Invoice ───────────
function buildOrderLifecycleMessage(order, business, status, trackingNumber = '') {
  const storeName = (business && business.name) || order.store || 'අපගේ ආයතනය';
  const custName = order.customerName || 'පාරිභෝගික මහත්මයා/මහත්මිය';
  const totalStr = order.totalAmount ? `Rs. ${Number(order.totalAmount).toLocaleString()}` : '';
  const itemsStr = Array.isArray(order.items)
    ? order.items.map(i => (typeof i === 'string' ? i : `${i.name || 'Item'} x${i.qty || i.quantity || 1}`)).join(', ')
    : (order.product || order.items || '');
  const normStatus = String(status || '').trim().toLowerCase();

  if (normStatus === 'confirmed' || normStatus === 'paid') {
    return (
      `✅ *ඇණවුම තහවුරු කරන ලදී (Order Confirmed) — ${storeName}*\n\n` +
      `👤 නම: *${custName}*\n` +
      `📦 ඇණවුම් අංකය: *#${order.id}*\n` +
      (itemsStr ? `🛍️ භාණ්ඩ: ${itemsStr}\n` : '') +
      (totalStr ? `💰 මුළු මුදල: *${totalStr}*\n` : '') +
      `📍 ලිපිනය: ${order.address || 'Standard Delivery'}\n\n` +
      `_ඔබගේ ඇණවුම සූදානම් කරමින් පවතී. බෙදාහැරීමට යොමු කළ වහාම Tracking අංකය දැනුම් දෙන්නෙමු!_ 🙏✨`
    );
  }

  if (normStatus === 'dispatched' || normStatus === 'shipped') {
    const trk = trackingNumber || order.trackingNumber || '';
    return (
      `🚚 *ඇණවුම බෙදාහැරීම සඳහා පිටත් කරන ලදී (Order Dispatched) — ${storeName}*\n\n` +
      `👤 පාරිභෝගික නම: *${custName}*\n` +
      `📦 ඇණවුම් අංකය: *#${order.id}*\n` +
      (trk ? `🔢 Courier Tracking අංකය: *${trk}*\n` : '') +
      `📍 ලැබිය යුතු ලිපිනය: ${order.address || 'Standard Delivery'}\n\n` +
      `_දින 1-3ක් ඇතුළත කුරියර් නිලධාරියා ඔබව අමතා පාර්සලය භාරදෙනු ඇත. ${storeName} තෝරාගත්තාට ස්තූතියි!_ 🙏✨`
    );
  }

  if (normStatus === 'delivered' || normStatus === 'completed') {
    return (
      `🎉 *ඔබගේ ඇණවුම සාර්ථකව භාර දෙන ලදී (Order Delivered) — ${storeName}*\n\n` +
      `ආයුබෝවන් *${custName}*, ඔබගේ *#${order.id}* ඇණවුම ආරක්ෂිතව ලැබුණු බව විශ්වාස කරමු! 😊\n\n` +
      `⭐ *අපගේ සේවාව පිළිබඳ ඔබේ අදහස (1 සිට 5 දක්වා තරු හෝ කෙටි පණිවිඩයක්) මෙහි reply කරන්න.* ඔබගේ ප්‍රතිචාරය අපට ඉතා වටිනවා! 🙏💚`
    );
  }

  return null;
}

async function dispatchOrderStatusLifecycleAlert({ order, status, trackingNumber, db, waEngine, generateInvoicePdf }) {
  if (!order || !order.customerPhone || !waEngine) return { ok: false, skipped: true };
  const orderBizId = order.businessId || (db.getActiveBusiness && db.getActiveBusiness()?.id) || 'weddingarts';
  const business = db.getBusiness(orderBizId) || (db.getActiveBusiness ? db.getActiveBusiness() : {});
  const tenantSettings = (typeof db.getTenantSettings === 'function' && db.getTenantSettings(orderBizId)) || db.getSettings() || {};
  if (tenantSettings.orderStatusAlertsEnabled === false) {
    return { ok: false, skipped: true, reason: 'disabled_by_tenant' };
  }

  const msg = buildOrderLifecycleMessage(order, business, status, trackingNumber);
  if (!msg) return { ok: false, skipped: true };

  const scopedAccId = 'wa_' + orderBizId;
  const textRes = await waEngine.sendTextMessage(order.customerPhone, msg, scopedAccId, { businessId: orderBizId });

  let invoiceSent = false;
  const normStatus = String(status || '').trim().toLowerCase();
  if ((normStatus === 'confirmed' || normStatus === 'paid') && typeof generateInvoicePdf === 'function' && typeof waEngine.sendDocumentMessage === 'function') {
    try {
      const pdfBuf = await generateInvoicePdf(order, business);
      if (pdfBuf && pdfBuf.length > 100) {
        const docRes = await waEngine.sendDocumentMessage(
          order.customerPhone,
          pdfBuf,
          `Invoice_${order.id}.pdf`,
          `📄 Official Receipt #${order.id} — ${business.name || 'OmniSix AI'}`,
          scopedAccId,
          { businessId: orderBizId }
        );
        invoiceSent = Boolean(docRes && docRes.ok);
      }
    } catch (_) {}
  }

  if (textRes && textRes.ok && typeof db.addChatMessage === 'function') {
    db.addChatMessage(order.customerPhone, 'ai', msg, order.customerName || 'Customer', order.customerPhone, orderBizId, {
      accountId: scopedAccId,
      automatedOrderAlert: true,
      orderId: order.id
    });
  }

  return { ok: Boolean(textRes && textRes.ok), invoiceSent };
}

// ─── 4. Express Route Registration for All Power Upgrades ────────────────────
function registerSaasPowerRoutes(app, deps) {
  const {
    db,
    waEngine,
    requireSessionAuth,
    requireAdminAuth,
    isAdminReq,
    isTenantReq,
    resolveReqBusinessId,
    analyzeImageWithGeminiVision,
    collectTenantGeminiKeys
  } = deps;

  // Ensure VAPID keys exist at boot
  try { ensureVapidKeys(db); } catch (_) {}

  // Strict image MIME allowlist + base64 validation to prevent Stored XSS via bank slip uploads
  const ALLOWED_SLIP_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);
  function normalizeSafeSlipMime(mime, fallback = 'image/jpeg') {
    const clean = String(mime || '').split(';')[0].trim().toLowerCase();
    if (ALLOWED_SLIP_MIMES.has(clean)) return clean === 'image/jpg' ? 'image/jpeg' : clean;
    const fb = String(fallback || '').split(';')[0].trim().toLowerCase();
    if (ALLOWED_SLIP_MIMES.has(fb)) return fb === 'image/jpg' ? 'image/jpeg' : fb;
    return null;
  }

  // Per-IP rate limiter for public /api/subscription/renew-expired (prevents brute-force & AI/WhatsApp spam)
  const renewExpiredRateBuckets = new Map();
  const RENEW_WINDOW_MS = 15 * 60 * 1000;
  const RENEW_MAX_REQS = 10;
  function renewExpiredRateLimit(req, res, next) {
    const now = Date.now();
    if (renewExpiredRateBuckets.size > 500) {
      for (const [ipKey, entry] of renewExpiredRateBuckets.entries()) {
        if (!entry || entry.resetAt <= now) renewExpiredRateBuckets.delete(ipKey);
      }
    }
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    let bucket = renewExpiredRateBuckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + RENEW_WINDOW_MS };
    }
    bucket.count += 1;
    renewExpiredRateBuckets.set(ip, bucket);
    if (bucket.count > RENEW_MAX_REQS) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({ ok: false, error: 'Too many renewal attempts. Please wait 15 minutes and try again.' });
    }
    return next();
  }

  // Helper: parse base64 image or data URL (strict MIME + strict base64 characters)
  function parseSlipDataUrl(rawSlip, fallbackMime = 'image/jpeg') {
    if (!rawSlip || typeof rawSlip !== 'string') return null;
    const trimmed = rawSlip.trim();
    const m = /^data:([^;,]+);base64,(.+)$/s.exec(trimmed);
    if (m) {
      const safeMime = normalizeSafeSlipMime(m[1], null);
      if (!safeMime) return null;
      const cleanB64 = m[2].replace(/\s+/g, '');
      if (!cleanB64 || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) return null;
      const buf = Buffer.from(cleanB64, 'base64');
      if (buf.length < 32) return null;
      return {
        mimeType: safeMime,
        base64: cleanB64,
        buffer: buf
      };
    }
    try {
      const safeMime = normalizeSafeSlipMime(fallbackMime, 'image/jpeg');
      if (!safeMime) return null;
      const cleanB64 = trimmed.replace(/\s+/g, '');
      if (!cleanB64 || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) return null;
      const buf = Buffer.from(cleanB64, 'base64');
      if (buf.length < 32) return null;
      return { mimeType: safeMime, base64: cleanB64, buffer: buf };
    } catch (_) {
      return null;
    }
  }

  async function verifyUploadedSubscriptionSlip(slipObj, planId, storeName) {
    if (!slipObj || !slipObj.buffer || typeof analyzeImageWithGeminiVision !== 'function') return null;
    try {
      const sysSettings = db.getSettings() || {};
      const activeBiz = db.getActiveBusiness ? db.getActiveBusiness() : null;
      const keys = typeof collectTenantGeminiKeys === 'function'
        ? collectTenantGeminiKeys(sysSettings, activeBiz)
        : [process.env.GEMINI_API_KEY, sysSettings.geminiApiKey].filter(Boolean);
      if (!keys || keys.length === 0) return null;

      const vis = await analyzeImageWithGeminiVision(slipObj.buffer, slipObj.mimeType, keys, {
        caption: `OmniSix SaaS Plan Renewal (${planId})`,
        storeName: storeName || 'OmniSix AI Billing'
      });
      if (!vis || vis.error) return null;
      const expected = db.SUBSCRIPTION_PLANS[planId]?.price || 0;
      const detectedAmount = Number(vis.amount) || 0;
      return {
        isBankSlip: Boolean(vis.isBankSlip),
        bankName: vis.bankName || 'N/A',
        amount: detectedAmount,
        expectedAmount: expected,
        amountMatched: Boolean(vis.isBankSlip && expected > 0 && detectedAmount >= expected),
        referenceNumber: vis.referenceNumber || 'N/A',
        date: vis.date || '',
        confidence: Number(vis.confidence) || 0,
        summary: vis.summary || ''
      };
    } catch (_) {
      return null;
    }
  }

  // ── A. Subscription Renewal, Expired Plan Self-Renewal & Admin Approval Queue
  app.get('/api/subscription/my-requests', requireSessionAuth, (req, res) => {
    const bId = resolveReqBusinessId(req);
    const list = db.getSubscriptionRequests(bId).map(r => ({
      ...r,
      slipBase64: undefined // omit heavy base64 in list summary
    }));
    res.json({ ok: true, requests: list });
  });

  // Public/Semi-Authenticated Renewal Endpoint for Expired Licenses or Portal Login Screen
  app.post('/api/subscription/renew-expired', renewExpiredRateLimit, async (req, res) => {
    try {
      const { licenseKey, username, password, planId = 'pro', durationDays = 30, clientPhone = '', notes = '', slipDataUrl = '', slipMimeType = '' } = req.body || {};
      if (!db.SUBSCRIPTION_PLANS[planId]) {
        return res.status(400).json({ ok: false, error: 'Invalid subscription plan selected' });
      }

      let targetBiz = null;
      let matchedLic = null;

      if (licenseKey && String(licenseKey).trim()) {
        matchedLic = db.getLicenseByKey(String(licenseKey).trim());
        if (!matchedLic || matchedLic.status === 'Revoked') {
          return res.status(403).json({ ok: false, error: 'Invalid or revoked License Key.' });
        }
        targetBiz = matchedLic.businessId ? db.getBusiness(matchedLic.businessId) : null;
      } else if (username && password) {
        const member = db.authenticateStaff(String(username).trim().toLowerCase(), String(password));
        if (!member || !member.businessId || member.businessId === 'all') {
          return res.status(401).json({ ok: false, error: 'Invalid Store Owner Username or Password.' });
        }
        targetBiz = db.getBusiness(member.businessId);
        const rawLic = (db.data.licenses || []).find(l => l && l.businessId === member.businessId);
        matchedLic = rawLic ? db.getLicenseByKey(rawLic.key) : null;
      } else {
        return res.status(400).json({ ok: false, error: 'Provide your License Key or Store Username & Password to renew.' });
      }

      if (!targetBiz) {
        return res.status(404).json({ ok: false, error: 'Associated store not found.' });
      }

      const parsedSlip = parseSlipDataUrl(slipDataUrl, slipMimeType);
      if (parsedSlip && parsedSlip.buffer.length > 2 * 1024 * 1024) {
        return res.status(413).json({ ok: false, error: 'Bank slip image must be under 2 MB.' });
      }

      const visionVerification = await verifyUploadedSubscriptionSlip(parsedSlip, planId, targetBiz.name);
      const entry = db.addSubscriptionRequest({
        businessId: targetBiz.id,
        storeName: targetBiz.name,
        planId,
        durationDays,
        licenseKey: matchedLic ? matchedLic.key : null,
        clientPhone: clientPhone || targetBiz.phone || targetBiz.whatsappPhone || '',
        clientName: targetBiz.ownerName || targetBiz.name,
        notes,
        source: 'expired_renewal',
        slipBase64: parsedSlip ? parsedSlip.base64 : null,
        slipMimeType: parsedSlip ? parsedSlip.mimeType : null,
        visionVerification
      });

      sendWebPushNotification(db, 'weddingarts', {
        title: `💰 Plan Renewal Slip: ${targetBiz.name}`,
        body: `${db.SUBSCRIPTION_PLANS[planId].name} (${visionVerification?.isBankSlip ? `Slip Rs.${visionVerification.amount}` : 'Pending Review'})`,
        tag: `sub-req-${entry.id}`,
        url: '/admin'
      }).catch(() => {});

      const supportPhone = process.env.SUPPORT_WHATSAPP_NUMBER || db.getSettings()?.ownerAlertPhone || '';
      if (supportPhone && waEngine) {
        const alertMsg =
          `💰 *New SaaS Renewal Request (${entry.id})*\n` +
          `🏪 Store: *${targetBiz.name}* (${targetBiz.id})\n` +
          `💎 Plan: *${entry.planName}* (${entry.durationDays}d)\n` +
          `📞 Phone: ${entry.clientPhone || 'N/A'}\n` +
          (visionVerification ? `🤖 AI Slip Check: ${visionVerification.isBankSlip ? `✅ ${visionVerification.bankName} Rs.${visionVerification.amount} (Ref: ${visionVerification.referenceNumber})` : '⚠️ Unverified image'}\n` : '') +
          `\n_Admin Dashboard -> Plan Renewals තුළින් 1-Click Approve කරන්න._`;
        waEngine.sendTextMessage(supportPhone, alertMsg).catch(() => {});
      }

      res.json({
        ok: true,
        message: parsedSlip
          ? `✅ ඔබගේ ${entry.planName} බැංකු රිසිට්පත ලැබිණි! Admin තහවුරු කළ සැණින් ඔබේ Store එක ස්වයංක්‍රීයව සක්‍රීය වී WhatsApp පණිවිඩයක් ලැබෙනු ඇත.`
          : `✅ ඔබගේ ${entry.planName} අලුත් කිරීමේ ඉල්ලීම ලැබිණි.`,
        request: { ...entry, slipBase64: undefined },
        visionVerification
      });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.get('/api/admin/subscription-requests', requireAdminAuth, (req, res) => {
    const includeSlip = req.query.includeSlip === '1';
    const requests = db.getSubscriptionRequests('all').map(r => includeSlip ? r : ({
      ...r,
      slipBase64: undefined
    }));
    res.json({ ok: true, requests });
  });

  app.get('/api/admin/subscription-requests/:id/slip', requireAdminAuth, (req, res) => {
    const found = db.getSubscriptionRequests('all').find(r => r && r.id === req.params.id);
    if (!found || !found.slipBase64) {
      return res.status(404).json({ ok: false, error: 'No bank slip attached to this request' });
    }
    const safeMime = normalizeSafeSlipMime(found.slipMimeType, 'image/jpeg') || 'image/jpeg';
    const safeB64 = String(found.slipBase64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
    if (!safeB64) {
      return res.status(404).json({ ok: false, error: 'Invalid bank slip data' });
    }
    res.json({
      ok: true,
      id: found.id,
      slipMimeType: safeMime,
      slipDataUrl: `data:${safeMime};base64,${safeB64}`,
      visionVerification: found.visionVerification || null
    });
  });

  app.post('/api/admin/subscription-requests/:id/approve', requireAdminAuth, async (req, res) => {
    try {
      const { durationDays, adminNote } = req.body || {};
      const result = db.approveSubscriptionRequest(req.params.id, {
        approvedBy: 'SuperAdmin',
        durationDays,
        adminNote
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }

      db.logAuditEvent({
        type: 'SUBSCRIPTION_REQUEST_APPROVED',
        businessId: result.business?.id || null,
        actor: 'SuperAdmin',
        ip: req.ip || '',
        status: 'SUCCESS',
        details: { requestId: result.request.id, planId: result.request.planId, days: result.request.approvedDays }
      });

      const recipientPhone = result.request.clientPhone || result.business?.phone || result.business?.whatsappPhone || '';
      if (recipientPhone && waEngine) {
        const expDate = result.license?.expiresAt ? new Date(result.license.expiresAt).toLocaleDateString('en-GB') : '';
        const receiptText =
          `🎉 *OmniSix AI Plan Activated — ගෙවීම තහවුරු කරන ලදී!*\n\n` +
          `🏪 ආයතනය: *${result.business.name}*\n` +
          `💎 සක්‍රීය පැකේජය: *${result.request.planName}*\n` +
          `🔑 License Key: \`${result.license?.key || ''}\`\n` +
          `📅 වලංගු කාලය: *${expDate}* දක්වා (${result.request.approvedDays} Days)\n\n` +
          `_දැන් ඔබට Client Portal (/portal-login) වෙත පිවිස සියලුම පහසුකම් භාවිතා කළ හැක. ස්තූතියි!_ 🚀✨`;
        waEngine.sendTextMessage(recipientPhone, receiptText).catch(() => {});
      }

      sendWebPushNotification(db, result.business.id, {
        title: `🎉 ${result.request.planName} Activated!`,
        body: `Your OmniSix AI subscription is now active for ${result.request.approvedDays} days.`,
        tag: `sub-approved-${result.request.id}`,
        url: '/portal'
      }).catch(() => {});

      res.json(result);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/admin/subscription-requests/:id/reject', requireAdminAuth, (req, res) => {
    const { reason } = req.body || {};
    const result = db.rejectSubscriptionRequest(req.params.id, {
      rejectedBy: 'SuperAdmin',
      reason
    });
    if (!result.ok) return res.status(404).json(result);
    res.json(result);
  });

  // ── B. Official Meta Cloud API v22.0 Message Templates Endpoints ────────────
  function resolveCallerMetaCfg(req) {
    const isTenant = isTenantReq(req);
    const bId = resolveReqBusinessId(req) || (!isTenant ? db.getActiveBusiness()?.id : null);
    const settings = isTenant ? (db.getTenantSettings(bId) || {}) : (db.getTenantSettings(bId) || db.getSettings() || {});
    return { bId, metaCfg: settings.metaCloudApi || {} };
  }

  app.get('/api/meta-cloud/templates', requireSessionAuth, async (req, res) => {
    try {
      const { metaCfg } = resolveCallerMetaCfg(req);
      const out = await waEngine.listMetaCloudTemplates(metaCfg);
      if (!out.ok) return res.status(400).json(out);
      res.json(out);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/meta-cloud/send-template', requireSessionAuth, async (req, res) => {
    try {
      const { bId, metaCfg } = resolveCallerMetaCfg(req);
      const { to, templateName, languageCode = 'en_US', bodyParameters = [], headerImageUrl = '' } = req.body || {};
      const out = await waEngine.sendMetaCloudTemplate(to, {
        templateName,
        languageCode,
        bodyParameters,
        headerImageUrl
      }, metaCfg);
      if (!out.ok) return res.status(400).json(out);

      const cleanTo = String(to || '').replace(/\D/g, '');
      if (cleanTo && bId) {
        db.addChatMessage(
          cleanTo,
          'ai',
          `📋 [Meta Template: ${templateName} (${languageCode})]${bodyParameters.length ? ' — ' + bodyParameters.join(' | ') : ''}`,
          'Customer',
          cleanTo,
          bId,
          { accountId: 'wa_' + bId, channel: 'meta_cloud', templateName }
        );
      }
      res.json(out);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  // ── C. Native Web Push (VAPID) Endpoints ────────────────────────────────────
  app.get('/api/push/vapid-public-key', (req, res) => {
    const keys = ensureVapidKeys(db);
    res.json({ ok: true, publicKey: keys.publicKey });
  });

  app.post('/api/push/subscribe', requireSessionAuth, (req, res) => {
    try {
      const { subscription } = req.body || {};
      if (!subscription || !subscription.endpoint || !subscription.keys) {
        return res.status(400).json({ ok: false, error: 'Valid push subscription object is required' });
      }
      if (!isSafePushEndpoint(subscription.endpoint)) {
        return res.status(400).json({ ok: false, error: 'Push subscription endpoint must be a public HTTPS URL' });
      }
      const isAdmin = isAdminReq(req);
      const bId = resolveReqBusinessId(req) || db.getActiveBusiness()?.id || 'weddingarts';
      const saved = db.upsertPushSubscription({
        endpoint: subscription.endpoint,
        keys: subscription.keys,
        businessId: bId,
        role: isAdmin ? 'super_admin' : 'tenant',
        userAgent: req.headers['user-agent'] || ''
      });
      res.json({ ok: true, subscriptionId: saved.id });
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/push/unsubscribe', requireSessionAuth, (req, res) => {
    const { endpoint } = req.body || {};
    if (!endpoint) return res.status(400).json({ ok: false, error: 'endpoint is required' });
    const isAdmin = isAdminReq(req);
    const bId = isAdmin ? null : resolveReqBusinessId(req);
    const removed = db.removePushSubscription(endpoint, bId);
    res.json({ ok: true, removed });
  });

  app.post('/api/push/test', requireSessionAuth, async (req, res) => {
    const bId = resolveReqBusinessId(req) || db.getActiveBusiness()?.id || 'weddingarts';
    const biz = db.getBusiness(bId);
    const out = await sendWebPushNotification(db, bId, {
      title: `🔔 ${biz?.name || 'OmniSix AI'} — Push Alerts Active!`,
      body: 'Tab එක වසා තිබුණද අලුත් Orders, Bank Slips සහ Human Takeover පණිවිඩ දැන් එසැණින් ලැබේ.',
      tag: 'omnisix-push-test',
      url: isAdminReq(req) ? '/admin' : '/portal'
    });
    res.json(out);
  });

  // ── D. 1-Click Full Store Backup, Restore & Admin Clone ─────────────────────
  app.get('/api/store/backup', requireSessionAuth, (req, res) => {
    try {
      const isAdmin = isAdminReq(req);
      const bId = (!isTenantReq(req) && req.query.businessId) ? String(req.query.businessId) : resolveReqBusinessId(req);
      if (!bId) return res.status(400).json({ ok: false, error: 'Target store businessId not resolved' });

      const includeSecrets = Boolean(isAdmin && req.query.includeSecrets === '1');
      const bundle = db.exportStoreBackup(bId, { includeSecrets });
      const dateStr = new Date().toISOString().slice(0, 10);
      const safeSlug = String(bId).replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="omnisix_store_${safeSlug}_${dateStr}.json"`);
      res.send(JSON.stringify(bundle, null, 2));
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/store/restore', requireSessionAuth, (req, res) => {
    try {
      const { backup, mode = 'merge', businessId } = req.body || {};
      const targetBizId = (!isTenantReq(req) && businessId) ? String(businessId) : resolveReqBusinessId(req);
      if (!targetBizId) return res.status(400).json({ ok: false, error: 'Target store businessId required' });

      const parsed = typeof backup === 'string' ? JSON.parse(backup) : backup;
      const stats = db.restoreStoreBackup(targetBizId, parsed, { mode });
      db.logAuditEvent({
        type: 'STORE_BACKUP_RESTORED',
        businessId: targetBizId,
        actor: isAdminReq(req) ? 'SuperAdmin' : 'StoreOwner',
        ip: req.ip || '',
        status: 'SUCCESS',
        details: stats
      });
      res.json({
        ok: true,
        message: 'Store backup restored successfully!',
        businessId: targetBizId,
        stats
      });
    } catch (e) {
      res.status(400).json({ ok: false, error: 'Failed to restore store backup: ' + e.message });
    }
  });

  app.post('/api/admin/store/clone', requireAdminAuth, (req, res) => {
    try {
      const { sourceBusinessId, newName, newOwnerName, newPhone, planTier } = req.body || {};
      const srcId = sourceBusinessId || resolveReqBusinessId(req) || db.getActiveBusiness()?.id;
      const cloned = db.cloneStore(srcId, { newName, newOwnerName, newPhone, planTier });
      db.logAuditEvent({
        type: 'STORE_CLONED',
        businessId: cloned.business.id,
        actor: 'SuperAdmin',
        ip: req.ip || '',
        status: 'SUCCESS',
        details: { sourceBusinessId: srcId, newBusinessId: cloned.business.id }
      });
      res.json({
        ok: true,
        message: `Store cloned successfully as "${cloned.business.name}"!`,
        ...cloned
      });
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message });
    }
  });

  return {
    parseSlipDataUrl,
    verifyUploadedSubscriptionSlip
  };
}

module.exports = {
  toBase64Url,
  fromBase64Url,
  createFastHtmlSender,
  ensureVapidKeys,
  createVapidAuthHeader,
  encryptWebPushPayload,
  isSafePushEndpoint,
  sendWebPushNotification,
  buildOrderLifecycleMessage,
  dispatchOrderStatusLifecycleAlert,
  registerSaasPowerRoutes
};
