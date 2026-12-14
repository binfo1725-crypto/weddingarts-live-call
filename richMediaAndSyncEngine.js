// ─── OmniSix AI Rich Media, Location, Google Sheet Sync & Quiet Hours Engine ──
const dns = require('dns').promises;
const net = require('net');
const pdfParse = require('pdf-parse');
const { extractVideoKeyframes } = require('./audioTranscoder.js');
const { getSyncedNowDate, getLocalDateTimeSnapshot } = require('./workingHoursEngine.js');

// ─── 1. PDF Compatibility Extractor (pdf-parse v1 & v2) ──────────────────────
async function extractPdfTextCompat(buffer) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) return '';
  if (typeof pdfParse === 'function') {
    const parsed = await pdfParse(buffer);
    return String(parsed?.text || '').trim();
  }
  if (pdfParse && typeof pdfParse.PDFParse === 'function') {
    const parser = new pdfParse.PDFParse({ data: buffer });
    try {
      const res = await parser.getText();
      return String(res?.text || '').trim();
    } finally {
      if (typeof parser.destroy === 'function') {
        await parser.destroy().catch(() => {});
      }
    }
  }
  throw new Error('pdf-parse module export unavailable');
}

// ─── 2. PDF / Document Multimodal Gemini Analyzer ──────────────────────────────
function safeParseJsonObject(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  try { return JSON.parse(cleaned); } catch (_) {}
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (m) {
    try { return JSON.parse(m[0]); } catch (_) {}
  }
  return null;
}

async function analyzeDocumentWithGemini(
  docBuffer,
  mimeType = 'application/pdf',
  fileName = 'document.pdf',
  caption = '',
  storeName = 'OmniSix AI',
  keysToTry = [],
  geminiApiBase = 'https://generativelanguage.googleapis.com',
  fetchFn = fetch
) {
  const cleanMime = String(mimeType || 'application/pdf').split(';')[0].trim() || 'application/pdf';
  const isPdf = /pdf/i.test(cleanMime) || /\.pdf$/i.test(fileName || '');

  let extractedText = '';
  try {
    if (isPdf) {
      extractedText = await extractPdfTextCompat(docBuffer);
    } else if (/text|csv|json|markdown/i.test(cleanMime) || /\.(txt|csv|md|json)$/i.test(fileName || '')) {
      extractedText = Buffer.from(docBuffer || '').toString('utf8').trim();
    }
  } catch (err) {
    console.warn(`[doc-analyzer] Local extraction warning (${fileName}):`, err && err.message ? err.message : err);
  }

  const textSnippet = extractedText.slice(0, 6000);
  const canInlinePdf = isPdf && Buffer.isBuffer(docBuffer) && docBuffer.length > 0 && docBuffer.length <= 3.5 * 1024 * 1024;
  const cleanBase = String(geminiApiBase || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const models = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-lite-latest'];

  const promptText = [
    `Analyze this customer-sent WhatsApp document for "${storeName}".`,
    `File Name: ${fileName} | MIME: ${cleanMime}`,
    caption ? `Customer Caption: "${caption}"` : '',
    textSnippet ? `Extracted Document Text:\n${textSnippet}` : '',
    `Determine if this is a Sri Lankan Bank Transfer e-Receipt / Slip (BOC, Commercial Bank, Sampath, HNB, Seylan, NTB, NSB, FriMi, Solo, eZ Cash, LankaQR) OR another document (quotation, catalog, inquiry).`,
    `Return ONLY valid JSON with exact keys: {"isBankSlip":boolean,"amount":string,"bankName":string,"referenceNumber":string,"documentType":string,"summary":string,"customerIntent":string,"extractedItems":string[]}.`,
    `Put "0" for amount if not a bank slip.`
  ].filter(Boolean).join('\n');

  if (Array.isArray(keysToTry) && keysToTry.length > 0 && (canInlinePdf || textSnippet)) {
    for (const model of models) {
      for (const key of keysToTry) {
        const parts = [{ text: promptText }];
        if (canInlinePdf) {
          parts.push({ inlineData: { mimeType: 'application/pdf', data: docBuffer.toString('base64') } });
        }
        const genConfig = {
          temperature: 0.1,
          maxOutputTokens: 1024,
          responseMimeType: 'application/json'
        };
        if (/-flash/i.test(model) && !/-lite/i.test(model)) {
          genConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        try {
          const res = await fetchFn(`${cleanBase}/v1beta/models/${model}:generateContent`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key
            },
            body: JSON.stringify({
              contents: [{ role: 'user', parts }],
              generationConfig: genConfig
            }),
            signal: AbortSignal.timeout(22000)
          });
          const data = await res.json();
          if (!res.ok || data?.error) {
            const code = data?.error?.code || res.status;
            const statusStr = data?.error?.status || '';
            if (code === 404 || code === 503 || code === 500 || statusStr === 'NOT_FOUND' || statusStr === 'UNAVAILABLE') {
              break;
            }
            continue;
          }
          const rawOut = (data?.candidates?.[0]?.content?.parts || [])
            .filter(p => p && !p.thought && typeof p.text === 'string')
            .map(p => p.text)
            .join('');
          const parsed = safeParseJsonObject(rawOut);
          if (parsed && typeof parsed === 'object') {
            return {
              isBankSlip: Boolean(parsed.isBankSlip),
              amount: String(parsed.amount || '0'),
              bankName: String(parsed.bankName || ''),
              referenceNumber: String(parsed.referenceNumber || ''),
              documentType: String(parsed.documentType || (parsed.isBankSlip ? 'bank_slip' : 'document')),
              summary: String(parsed.summary || textSnippet.slice(0, 200) || `Document: ${fileName}`),
              customerIntent: String(parsed.customerIntent || ''),
              extractedItems: Array.isArray(parsed.extractedItems) ? parsed.extractedItems : [],
              extractedText: textSnippet,
              model
            };
          }
        } catch (err) {
          console.warn(`[doc-analyzer] ${model} error:`, err && err.message ? err.message : err);
        }
      }
    }
  }

  return {
    isBankSlip: false,
    amount: '0',
    bankName: '',
    referenceNumber: '',
    documentType: isPdf ? 'pdf_document' : 'document',
    summary: textSnippet ? textSnippet.slice(0, 260) : `Uploaded document "${fileName}"`,
    customerIntent: caption || '',
    extractedItems: [],
    extractedText: textSnippet
  };
}

// ─── 3. WhatsApp Quoted / Reply-To Context Extractor ──────────────────────────
function extractQuotedContext(unwrappedMsg) {
  if (!unwrappedMsg || typeof unwrappedMsg !== 'object') return null;

  const holderKeys = [
    'extendedTextMessage',
    'imageMessage',
    'audioMessage',
    'videoMessage',
    'documentMessage',
    'buttonsResponseMessage',
    'listResponseMessage',
    'templateButtonReplyMessage'
  ];

  let ctx = null;
  for (const k of holderKeys) {
    if (unwrappedMsg[k] && unwrappedMsg[k].contextInfo && unwrappedMsg[k].contextInfo.quotedMessage) {
      ctx = unwrappedMsg[k].contextInfo;
      break;
    }
  }
  if (!ctx && unwrappedMsg.contextInfo && unwrappedMsg.contextInfo.quotedMessage) {
    ctx = unwrappedMsg.contextInfo;
  }
  if (!ctx || !ctx.quotedMessage) return null;

  const q = ctx.quotedMessage;
  let quotedType = 'text';
  let quotedText = '';

  if (q.conversation) {
    quotedType = 'text';
    quotedText = q.conversation;
  } else if (q.extendedTextMessage?.text) {
    quotedType = 'text';
    quotedText = q.extendedTextMessage.text;
  } else if (q.imageMessage) {
    quotedType = 'image';
    quotedText = q.imageMessage.caption || 'Shared product or payment image';
  } else if (q.videoMessage) {
    quotedType = 'video';
    quotedText = q.videoMessage.caption || 'Shared video clip';
  } else if (q.documentMessage) {
    quotedType = 'document';
    quotedText = [q.documentMessage.fileName, q.documentMessage.caption].filter(Boolean).join(' — ') || 'Shared document';
  } else if (q.audioMessage) {
    quotedType = 'voice note';
    quotedText = 'Previous voice message';
  } else if (q.locationMessage) {
    quotedType = 'location';
    quotedText = q.locationMessage.name || q.locationMessage.address || 'Shared GPS pin';
  }

  const cleanQuote = String(quotedText || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!cleanQuote) return null;

  return {
    quotedType,
    quotedText: cleanQuote,
    stanzaId: ctx.stanzaId || '',
    participant: ctx.participant || '',
    promptPrefix: `[Customer is specifically replying to an earlier ${quotedType} message: "${cleanQuote}"]`
  };
}

// ─── 4. Sri Lanka Location Pin & Courier Fee Resolver ─────────────────────────
const SL_DISTRICTS = [
  { district: 'Colombo', province: 'Western', zone: 'colombo', lat: 6.9271, lng: 79.8612 },
  { district: 'Gampaha', province: 'Western', zone: 'suburbs', lat: 7.0873, lng: 80.0144 },
  { district: 'Kalutara', province: 'Western', zone: 'suburbs', lat: 6.5854, lng: 79.9607 },
  { district: 'Kandy', province: 'Central', zone: 'outstation', lat: 7.2906, lng: 80.6337 },
  { district: 'Matale', province: 'Central', zone: 'outstation', lat: 7.4675, lng: 80.6234 },
  { district: 'Nuwara Eliya', province: 'Central', zone: 'outstation', lat: 6.9497, lng: 80.7891 },
  { district: 'Galle', province: 'Southern', zone: 'outstation', lat: 6.0535, lng: 80.2210 },
  { district: 'Matara', province: 'Southern', zone: 'outstation', lat: 5.9549, lng: 80.5550 },
  { district: 'Hambantota', province: 'Southern', zone: 'outstation', lat: 6.1429, lng: 81.1212 },
  { district: 'Jaffna', province: 'Northern', zone: 'outstation', lat: 9.6615, lng: 80.0255 },
  { district: 'Kilinochchi', province: 'Northern', zone: 'outstation', lat: 9.3803, lng: 80.3770 },
  { district: 'Mannar', province: 'Northern', zone: 'outstation', lat: 8.9810, lng: 79.9044 },
  { district: 'Vavuniya', province: 'Northern', zone: 'outstation', lat: 8.7542, lng: 80.4982 },
  { district: 'Mullaitivu', province: 'Northern', zone: 'outstation', lat: 9.2671, lng: 80.8142 },
  { district: 'Batticaloa', province: 'Eastern', zone: 'outstation', lat: 7.7310, lng: 81.6747 },
  { district: 'Ampara', province: 'Eastern', zone: 'outstation', lat: 7.2975, lng: 81.6820 },
  { district: 'Trincomalee', province: 'Eastern', zone: 'outstation', lat: 8.5874, lng: 81.2152 },
  { district: 'Kurunegala', province: 'North Western', zone: 'outstation', lat: 7.4863, lng: 80.3647 },
  { district: 'Puttalam', province: 'North Western', zone: 'outstation', lat: 8.0362, lng: 79.8283 },
  { district: 'Anuradhapura', province: 'North Central', zone: 'outstation', lat: 8.3114, lng: 80.4037 },
  { district: 'Polonnaruwa', province: 'North Central', zone: 'outstation', lat: 7.9403, lng: 81.0188 },
  { district: 'Badulla', province: 'Uva', zone: 'outstation', lat: 6.9934, lng: 81.0550 },
  { district: 'Monaragala', province: 'Uva', zone: 'outstation', lat: 6.8728, lng: 81.3507 },
  { district: 'Ratnapura', province: 'Sabaragamuwa', zone: 'outstation', lat: 6.6828, lng: 80.3992 },
  { district: 'Kegalle', province: 'Sabaragamuwa', zone: 'outstation', lat: 7.2513, lng: 80.3464 }
];

function classifySriLankaZoneFromText(text = '') {
  const low = String(text || '').toLowerCase();
  if (/colombo|dehiwala|mount lavinia|nugegoda|maharagama|kotte|kaduwela|kolonnawa|moratuwa|homagama|boralesgamuwa/.test(low)) {
    return { district: 'Colombo', province: 'Western', zone: 'colombo' };
  }
  if (/gampaha|negombo|kelaniya|kadawatha|wattala|ja-ela|minuwangoda|veyangoda|kiribathgoda/.test(low)) {
    return { district: 'Gampaha', province: 'Western', zone: 'suburbs' };
  }
  if (/kalutara|panadura|horana|beruwala|matugama/.test(low)) {
    return { district: 'Kalutara', province: 'Western', zone: 'suburbs' };
  }
  for (const d of SL_DISTRICTS) {
    if (low.includes(d.district.toLowerCase())) {
      return { district: d.district, province: d.province, zone: d.zone };
    }
  }
  return null;
}

function nearestSriLankaDistrict(lat, lng) {
  let best = SL_DISTRICTS[0];
  let bestDistSq = Infinity;
  for (const d of SL_DISTRICTS) {
    const dLat = lat - d.lat;
    const dLng = lng - d.lng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = d;
    }
  }
  return best;
}

async function resolveSriLankaLocation(lat, lng, name = '', address = '', settings = {}, fetchFn = fetch) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
    return null;
  }

  let formattedAddress = [name, address].filter(Boolean).join(', ').trim();
  let zoneMatch = classifySriLankaZoneFromText(formattedAddress);

  if (typeof fetchFn === 'function') {
    try {
      const geoUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(numLat)}&lon=${encodeURIComponent(numLng)}&accept-language=en`;
      const res = await fetchFn(geoUrl, {
        headers: { 'User-Agent': 'OmniSixAI/2.0 (WhatsApp Location Resolver)' },
        signal: AbortSignal.timeout(5000)
      });
      if (res && res.ok) {
        const geo = await res.json();
        if (geo && geo.display_name) {
          formattedAddress = formattedAddress ? `${formattedAddress} (${geo.display_name})` : geo.display_name;
        }
        const addrObj = geo?.address || {};
        const geoHint = [addrObj.city, addrObj.town, addrObj.suburb, addrObj.county, addrObj.state_district, addrObj.state, geo?.display_name].filter(Boolean).join(' ');
        const matchedFromGeo = classifySriLankaZoneFromText(geoHint);
        if (matchedFromGeo) zoneMatch = matchedFromGeo;
      }
    } catch (_) {
      // Offline / Nominatim timeout fallback uses local SL coordinate lookup cleanly
    }
  }

  if (!zoneMatch) {
    const nearest = nearestSriLankaDistrict(numLat, numLng);
    zoneMatch = { district: nearest.district, province: nearest.province, zone: nearest.zone };
  }

  if (!formattedAddress) {
    formattedAddress = `${zoneMatch.district}, ${zoneMatch.province} (${numLat.toFixed(5)}, ${numLng.toFixed(5)})`;
  }

  const feeColombo = Number(settings.deliveryFeeColombo) > 0 ? Number(settings.deliveryFeeColombo) : 350;
  const feeSuburbs = Number(settings.deliveryFeeSuburbs) > 0 ? Number(settings.deliveryFeeSuburbs) : 400;
  const feeOutstation = Number(settings.deliveryFeeOutstation) > 0 ? Number(settings.deliveryFeeOutstation) : 450;

  const estimatedFee = zoneMatch.zone === 'colombo'
    ? feeColombo
    : (zoneMatch.zone === 'suburbs' ? feeSuburbs : feeOutstation);

  return {
    lat: numLat,
    lng: numLng,
    formattedAddress,
    district: zoneMatch.district,
    province: zoneMatch.province,
    zone: zoneMatch.zone,
    estimatedFee,
    mapsUrl: `https://maps.google.com/?q=${numLat},${numLng}`
  };
}

// ─── 5. Short Video Keyframe Vision Analyzer ───────────────────────────────────
async function analyzeVideoWithGemini(
  videoBuffer,
  caption = '',
  storeName = 'OmniSix AI',
  keysToTry = [],
  geminiApiBase = 'https://generativelanguage.googleapis.com',
  fetchFn = fetch
) {
  const frames = await extractVideoKeyframes(videoBuffer, 3).catch(() => []);
  if (!frames || frames.length === 0) {
    return {
      videoSummary: caption || 'Customer sent a short WhatsApp video clip',
      customerIntent: caption || 'Product or support inquiry',
      defectDetected: false,
      matchedProductHint: '',
      frameCount: 0
    };
  }

  const cleanBase = String(geminiApiBase || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const models = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-lite-latest'];
  const promptText = [
    `Inspect these ${frames.length} video keyframes sent by a customer to "${storeName}".`,
    caption ? `Customer Caption: "${caption}"` : '',
    `Describe what product/item or issue is shown in concise clear text and return ONLY strict JSON:`,
    `{"videoSummary":string,"customerIntent":string,"defectDetected":boolean,"matchedProductHint":string}`
  ].filter(Boolean).join('\n');

  if (Array.isArray(keysToTry) && keysToTry.length > 0) {
    for (const model of models) {
      for (const key of keysToTry) {
        const parts = [{ text: promptText }];
        for (const f of frames) {
          parts.push({ inlineData: { mimeType: 'image/jpeg', data: f.toString('base64') } });
        }
        const genConfig = {
          temperature: 0.15,
          maxOutputTokens: 700,
          responseMimeType: 'application/json'
        };
        if (/-flash/i.test(model) && !/-lite/i.test(model)) {
          genConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        try {
          const res = await fetchFn(`${cleanBase}/v1beta/models/${model}:generateContent`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key
            },
            body: JSON.stringify({
              contents: [{ role: 'user', parts }],
              generationConfig: genConfig
            }),
            signal: AbortSignal.timeout(22000)
          });
          const data = await res.json();
          if (!res.ok || data?.error) {
            const code = data?.error?.code || res.status;
            const statusStr = data?.error?.status || '';
            if (code === 404 || code === 503 || code === 500 || statusStr === 'NOT_FOUND' || statusStr === 'UNAVAILABLE') {
              break;
            }
            continue;
          }
          const rawOut = (data?.candidates?.[0]?.content?.parts || [])
            .filter(p => p && !p.thought && typeof p.text === 'string')
            .map(p => p.text)
            .join('');
          const parsed = safeParseJsonObject(rawOut);
          if (parsed && typeof parsed === 'object') {
            return {
              videoSummary: String(parsed.videoSummary || 'Customer video clip'),
              customerIntent: String(parsed.customerIntent || caption || ''),
              defectDetected: Boolean(parsed.defectDetected),
              matchedProductHint: String(parsed.matchedProductHint || ''),
              frameCount: frames.length,
              model
            };
          }
        } catch (err) {
          console.warn(`[video-vision] ${model} error:`, err && err.message ? err.message : err);
        }
      }
    }
  }

  return {
    videoSummary: caption || `Short video (${frames.length} keyframes extracted)`,
    customerIntent: caption || '',
    defectDetected: false,
    matchedProductHint: '',
    frameCount: frames.length
  };
}

// ─── 6. Google Sheets / CSV Auto-Sync to Dataset ──────────────────────────────
const SYNC_START_MARKER = '--- [AUTO-SYNCED CATALOG START] ---';
const SYNC_END_MARKER = '--- [AUTO-SYNCED CATALOG END] ---';

function normalizeGoogleSheetCsvUrl(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) return '';
  const sheetMatch = input.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);
  if (sheetMatch) {
    const id = sheetMatch[1];
    const gidMatch = input.match(/[?#&]gid=([0-9]+)/i);
    const gid = gidMatch ? gidMatch[1] : '0';
    return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
  }
  return input;
}

function isPrivateOrBlockedIp(ip) {
  const clean = String(ip || '').toLowerCase();
  if (!clean) return true;
  if (clean === '::1' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrBlockedIp(clean.slice(7));
  }
  const parts = clean.split('.').map(n => parseInt(n, 10));
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return false;
  if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  return false;
}

function isSafePublicHttpsUrl(urlStr) {
  try {
    const u = new URL(String(urlStr || '').trim());
    if (u.protocol !== 'https:') return false;
    const host = (u.hostname || '').toLowerCase();
    if (!host) return false;
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (net.isIP(host) && isPrivateOrBlockedIp(host)) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const src = String(csvText || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(c => c !== '')) rows.push(row);
  return rows;
}

function parseCsvToDatasetMarkdown(csvText, sourceLabel = 'Live Sheet Sync') {
  const rows = parseCsvRows(csvText);
  if (rows.length === 0) return { markdown: '', rowCount: 0 };

  if (rows.length === 1) {
    return {
      markdown: `${SYNC_START_MARKER}\nUpdated: ${new Date().toISOString()} (${sourceLabel})\n• ${rows[0].join(' | ')}\n${SYNC_END_MARKER}`,
      rowCount: 1
    };
  }

  const headers = rows[0].map((h, i) => h || `Field_${i + 1}`);
  const dataRows = rows.slice(1, 501);
  const bullets = dataRows.map(cols => {
    const pairs = headers.map((h, idx) => {
      const val = (cols[idx] || '').trim();
      return val ? `${h}: ${val}` : '';
    }).filter(Boolean);
    return `• ${pairs.join(' | ')}`;
  }).filter(line => line.length > 2);

  const markdown = [
    SYNC_START_MARKER,
    `Updated: ${new Date().toISOString()} (${sourceLabel}, ${bullets.length} items)`,
    ...bullets,
    SYNC_END_MARKER
  ].join('\n');

  return { markdown, rowCount: bullets.length };
}

function mergeSyncedCatalogIntoDataset(existingDataset = '', syncedBlock = '') {
  const base = String(existingDataset || '');
  const cleanSynced = String(syncedBlock || '').trim();
  if (!cleanSynced) return base;

  const startIdx = base.indexOf(SYNC_START_MARKER);
  const endIdx = base.indexOf(SYNC_END_MARKER);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = base.slice(0, startIdx).trimEnd();
    const after = base.slice(endIdx + SYNC_END_MARKER.length).trimStart();
    return [before, cleanSynced, after].filter(Boolean).join('\n\n');
  }
  return base.trim() ? `${base.trim()}\n\n${cleanSynced}` : cleanSynced;
}

async function validateUrlNotPrivate(urlStr) {
  if (!isSafePublicHttpsUrl(urlStr)) {
    throw new Error('Only public HTTPS URLs (e.g. Google Sheets or HTTPS CSV) are allowed');
  }
  try {
    const host = new URL(urlStr).hostname;
    if (!net.isIP(host)) {
      const resolved = await dns.lookup(host).catch(() => null);
      if (resolved && resolved.address && isPrivateOrBlockedIp(resolved.address)) {
        throw new Error('Blocked private destination host');
      }
    }
  } catch (err) {
    if (err && /Blocked private/.test(err.message)) throw err;
  }
}

async function fetchAndSyncDatasetFromUrl(rawUrl, existingDataset = '', fetchFn = fetch) {
  let currentUrl = normalizeGoogleSheetCsvUrl(rawUrl);
  const maxBytes = 2 * 1024 * 1024; // 2MB remote sheet cap
  const maxRedirects = 3;
  let res = null;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await validateUrlNotPrivate(currentUrl);
    res = await fetchFn(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': 'OmniSixAI-SheetSync/2.0' },
      signal: AbortSignal.timeout(15000)
    });
    if (!res) {
      throw new Error('Sheet sync HTTP ERROR');
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers && (typeof res.headers.get === 'function' ? res.headers.get('location') : res.headers.location);
      if (!loc) throw new Error(`Redirect HTTP ${res.status} missing Location header`);
      if (hop >= maxRedirects) throw new Error('Too many redirects while syncing sheet');
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    break;
  }

  if (!res || !res.ok) {
    throw new Error(`Sheet sync HTTP ${res ? res.status : 'ERROR'}`);
  }
  const declaredLen = res.headers && (typeof res.headers.get === 'function' ? Number(res.headers.get('content-length') || 0) : 0);
  if (declaredLen > maxBytes) {
    throw new Error('Synced sheet exceeds 2MB size limit');
  }
  const bodyText = await res.text();
  if (Buffer.byteLength(bodyText || '', 'utf8') > maxBytes) {
    throw new Error('Synced sheet exceeds 2MB size limit');
  }
  if (!bodyText || !bodyText.trim()) {
    throw new Error('Synced sheet/file is empty');
  }
  if (/<!doctype html|<html/i.test(bodyText.slice(0, 250))) {
    throw new Error('Google Sheet must be shared as "Anyone with link can view" or published to CSV');
  }

  const normalizedUrl = currentUrl;
  const isCsv = /format=csv|\.csv(\?|$)/i.test(normalizedUrl) || bodyText.includes(',');
  const { markdown, rowCount } = isCsv
    ? parseCsvToDatasetMarkdown(bodyText, 'Google Sheet / CSV')
    : { markdown: `${SYNC_START_MARKER}\n${bodyText.trim().slice(0, 20000)}\n${SYNC_END_MARKER}`, rowCount: bodyText.trim().split(/\r?\n/).length };

  const mergedDataset = mergeSyncedCatalogIntoDataset(existingDataset, markdown);
  return {
    normalizedUrl,
    rowCount,
    syncedBlock: markdown,
    mergedDataset,
    syncedAt: Date.now()
  };
}

// ─── 7. Sri Lanka Quiet-Hours Guard (Auto-Synced Real-Time UTC+05:30) ─────────
function isWithinQuietHours(settings = {}, nowDate = null) {
  if (!settings || settings.quietHoursEnabled === false) return false;
  const start = Number.isFinite(Number(settings.quietHoursStart)) ? Number(settings.quietHoursStart) : 21;
  const end = Number.isFinite(Number(settings.quietHoursEnd)) ? Number(settings.quietHoursEnd) : 8;
  if (start === end) return false;

  const d = getSyncedNowDate(nowDate);
  const snap = getLocalDateTimeSnapshot(settings.businessTimezone || 'Asia/Colombo', d);
  const slHour = snap.totalMinutes / 60;

  if (start > end) {
    return slHour >= start || slHour < end;
  }
  return slHour >= start && slHour < end;
}

module.exports = {
  extractPdfTextCompat,
  analyzeDocumentWithGemini,
  extractQuotedContext,
  resolveSriLankaLocation,
  analyzeVideoWithGemini,
  normalizeGoogleSheetCsvUrl,
  isSafePublicHttpsUrl,
  parseCsvToDatasetMarkdown,
  mergeSyncedCatalogIntoDataset,
  fetchAndSyncDatasetFromUrl,
  isWithinQuietHours,
  SYNC_START_MARKER,
  SYNC_END_MARKER
};
