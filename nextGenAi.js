// ─── OmniSix AI — Next-Gen Autonomous AI Suite (Features 1–6) ──────────────────
// 1. Self-Healing AI Knowledge Engine (Auto-Learning from Human Staff Replies)
// 2. Predictive Churn & Buy-Intent Radar (Buying Temperature Engine)
// 3. Emotion-Aware Live Voice Agent Studio + Post-Call WhatsApp Summary
// 4. Live Multi-Agent Debate & Adversarial Red-Team Arena
// 5. Autonomous Competitor Price & Market Intelligence Monitor (SSRF-safe)
// 6. Visual No-Code AI Agent Workflow Engine (Trigger -> Condition -> Action)

const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');

// ─── SSRF Guard for Competitor Intelligence Scanner ──────────────────────────
function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  const low = ip.toLowerCase();
  if (
    low === '::1' ||
    low.startsWith('fe80:') ||
    low.startsWith('fc') ||
    low.startsWith('fd') ||
    low.startsWith('::ffff:127.') ||
    low.startsWith('::ffff:10.') ||
    low.startsWith('::ffff:169.254.') ||
    low.startsWith('::ffff:192.168.')
  ) {
    return true;
  }
  return false;
}

async function assertPublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch (_) {
    throw new Error('Invalid URL format');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS public URLs are allowed');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local/internal hostnames are blocked for security');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private IP addresses are blocked');
    return parsed.href;
  }
  const addrs = await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('Unable to resolve hostname');
  for (const a of addrs) {
    if (isPrivateIp(a.address)) {
      throw new Error('Target resolves to a private network address (SSRF blocked)');
    }
  }
  return parsed.href;
}

// ─── #1 SELF-HEALING AI KNOWLEDGE ENGINE ─────────────────────────────────────
function ensureNextGenCollections(db) {
  if (!db || !db.data) return;
  if (!Array.isArray(db.data.learnedKnowledgeQueue)) db.data.learnedKnowledgeQueue = [];
  if (!Array.isArray(db.data.voiceStudioLogs)) db.data.voiceStudioLogs = [];
  if (!Array.isArray(db.data.agentDebateLogs)) db.data.agentDebateLogs = [];
  if (!Array.isArray(db.data.competitorMonitors)) db.data.competitorMonitors = [];
  if (!Array.isArray(db.data.aiWorkflows)) db.data.aiWorkflows = [];
}

function captureHumanReplyLearning(db, { businessId, chatId, customerPhone, customerQuestion, staffReply, staffActor = 'Staff' }) {
  ensureNextGenCollections(db);
  const q = String(customerQuestion || '').trim();
  const a = String(staffReply || '').trim();
  if (!q || !a || q.length < 3 || a.length < 6) return null;
  if (/^(ok|okay|hari|thanks|sthuthi|bye|hi|hello)$/i.test(a)) return null;

  const biz = (businessId && db.getBusiness(businessId)) || db.getActiveBusiness();
  const dsLower = String(biz?.dataset || '').toLowerCase();
  // Skip if exact answer snippet is already inside the dataset
  if (a.length >= 20 && dsLower.includes(a.slice(0, 40).toLowerCase())) return null;

  // Deduplicate similar queued pending questions
  const dup = db.data.learnedKnowledgeQueue.find(
    item => item.businessId === biz.id && item.status === 'pending' && item.question.toLowerCase() === q.toLowerCase()
  );
  if (dup) {
    dup.answer = a.slice(0, 800);
    dup.formattedEntry = `Q: ${dup.question}\nA: ${dup.answer}`;
    dup.updatedAt = new Date().toISOString();
    db.save();
    return dup;
  }

  const cleanQ = q.slice(0, 300);
  const cleanA = a.slice(0, 800);
  const entry = {
    id: 'kn_' + crypto.randomBytes(4).toString('hex'),
    businessId: biz.id,
    chatId: chatId || customerPhone || '',
    customerPhone: customerPhone || '',
    question: cleanQ,
    answer: cleanA,
    formattedEntry: `Q: ${cleanQ}\nA: ${cleanA}`,
    learnedFrom: staffActor,
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  db.data.learnedKnowledgeQueue.unshift(entry);
  if (db.data.learnedKnowledgeQueue.length > 100) {
    db.data.learnedKnowledgeQueue = db.data.learnedKnowledgeQueue.slice(0, 100);
  }
  db.save();
  return entry;
}

// ─── #2 PREDICTIVE CHURN & BUY-INTENT RADAR ──────────────────────────────────
function computeChatIntentRadar(chat, memoryProfile = null) {
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  const custMsgs = msgs.filter(m => m && m.sender === 'customer');
  const recentText = custMsgs.slice(-6).map(m => String(m.text || '')).join(' ').toLowerCase();

  let buyScore = 22;
  const signals = [];

  if (/(price|kiyada|keeyada|mila|gana|cost|how much|මිල|කීයද|விலை)/i.test(recentText)) {
    buyScore += 22;
    signals.push('Price Inquiry');
  }
  if (/(order|buy|ganna|gannada|confirm|danma|cash on delivery|\bcod\b|delivery|deliver|address|ඇණවුම්)/i.test(recentText)) {
    buyScore += 28;
    signals.push('Order / Delivery Intent');
  }
  if (/(bank|account|slip|transfer|payhere|koko|mintpay|salli|gewanna|acc no)/i.test(recentText)) {
    buyScore += 25;
    signals.push('Payment Ready');
  }
  if (/(size|color|colour|stock|thiyenawada|available|photo|pic|sample)/i.test(recentText)) {
    buyScore += 14;
    signals.push('Product Spec Check');
  }
  if (memoryProfile && memoryProfile.isVip) {
    buyScore += 12;
    signals.push('VIP Repeat Buyer');
  }
  if (custMsgs.length >= 3) {
    buyScore += Math.min(12, custMsgs.length * 2);
  }

  let churnScore = 15;
  if (/(gana wadi|expensive|too much|adu karanna|discount|wasi nadda|budget)/i.test(recentText)) {
    churnScore += 32;
    signals.push('Price Sensitive');
  }
  if (/(passe kiyannam|later|think about|balala kiyannam|hithala|epaa|cancel)/i.test(recentText)) {
    churnScore += 38;
    buyScore -= 18;
    signals.push('Hesitation / Drop-off Risk');
  }
  if (chat?.isEscalated || /(horu|scam|damage|late|thama awe na|worst|angry)/i.test(recentText)) {
    churnScore += 45;
    buyScore -= 25;
    signals.push('Frustration / Escalation');
  }

  const lastMsg = msgs[msgs.length - 1];
  const lastTs = lastMsg && lastMsg.timestamp ? new Date(lastMsg.timestamp).getTime() : Date.now();
  const idleHours = Math.max(0, (Date.now() - lastTs) / (1000 * 60 * 60));
  if (idleHours > 2 && idleHours < 72 && buyScore >= 50) {
    churnScore += Math.min(30, Math.round(idleHours * 2));
    signals.push(`Idle ${Math.round(idleHours)}h`);
  }

  buyScore = Math.max(5, Math.min(99, Math.round(buyScore)));
  churnScore = Math.max(5, Math.min(98, Math.round(churnScore)));

  const temperature = buyScore >= 80
    ? '🔥 Closing Now'
    : (buyScore >= 55 ? '⚡ Warm Lead' : '🧊 Exploring');
  const churnRisk = churnScore >= 65 ? 'HIGH' : (churnScore >= 38 ? 'MEDIUM' : 'LOW');

  let recommendedOffer = 'Share exact price + clear next step';
  if (buyScore >= 80) {
    recommendedOffer = 'Offer express confirmation / priority dispatch to close immediately';
  } else if (churnRisk === 'HIGH' && signals.includes('Price Sensitive')) {
    recommendedOffer = 'Offer 5% bundle savings or free bonus to prevent drop-off';
  } else if (churnRisk === 'HIGH') {
    recommendedOffer = 'Send warm reassurance + direct owner support guarantee';
  } else if (buyScore >= 55) {
    recommendedOffer = 'Send real product photos + confirm preferred option';
  }

  return {
    phone: chat?.customerPhone || chat?.id || '',
    customerName: chat?.customerName || 'Customer',
    buyProbability: buyScore,
    churnProbability: churnScore,
    churnRisk,
    temperature,
    signals: [...new Set(signals)],
    recommendedOffer,
    messageCount: msgs.length,
    lastActiveAt: lastMsg?.timestamp || chat?.updatedAt || null
  };
}

// ─── #3 EMOTION-AWARE VOICE AGENT STUDIO ─────────────────────────────────────
function detectVoiceEmotion(text = '') {
  const s = String(text || '').toLowerCase();
  if (/(angry|furious|worst|scam|horu|thama awe na|damage|refund|manager|stupid|useless|boru|වංචා|තරහ)/i.test(s)) {
    return {
      emotion: 'frustrated',
      label: '😡 Frustrated / Urgent',
      voiceToneDirective: 'Caller sounds frustrated. Speak slowly, empathetically, apologize sincerely first, and resolve immediately without defensiveness.'
    };
  }
  if (/(urgent|hurry|quick|fast|danma|ikmanata|ikmanta|busy|short|immediately|දැන්ම|ඉක්මනට)/i.test(s)) {
    return {
      emotion: 'hurried',
      label: '⚡ Hurried / Direct',
      voiceToneDirective: 'Caller is in a hurry. Give ultra-crisp 1-sentence direct answers with exact prices and zero filler.'
    };
  }
  if (/(great|awesome|love|super|supiri|ela|thanks|thank you|sthuthi|wonderful|happy|නියමයි|ස්තූතියි)/i.test(s)) {
    return {
      emotion: 'happy',
      label: '😊 Enthusiastic / Warm',
      voiceToneDirective: 'Caller is warm and positive. Match their upbeat energy and smoothly guide them to confirm their order.'
    };
  }
  return {
    emotion: 'neutral',
    label: '🙂 Calm / Inquiring',
    voiceToneDirective: 'Caller is calm and curious. Use a warm, trustworthy consultative Sri Lankan tone.'
  };
}

// ─── #4 LIVE MULTI-AGENT DEBATE & RED-TEAM ARENA ─────────────────────────────
async function runMultiAgentDebate({
  db,
  businessId,
  customerMessage,
  detectedLang = 'Singlish',
  getOrderedKeys,
  GEMINI_API_BASE,
  GEMINI_TEXT_MODELS,
  retrieveRelevantDatasetChunks
}) {
  ensureNextGenCollections(db);
  const biz = (businessId && db.getBusiness(businessId)) || db.getActiveBusiness();
  const settings = (biz && db.getTenantSettings(biz.id)) || db.getSettings();
  const datasetSnippet = retrieveRelevantDatasetChunks(biz.dataset || '', customerMessage || '', 10000);
  const startedAt = Date.now();

  const prompt = `You are simulating an internal 3-Agent Executive Debate for "${biz.name || 'Store'}" before replying to a customer.
Customer Message: "${String(customerMessage || '').slice(0, 600)}"
Required Customer Language for Final Reply: ${detectedLang}

OFFICIAL DATASET:
${datasetSnippet || '(No dataset uploaded)'}

Run a fast 3-agent internal debate and output STRICT VALID JSON ONLY (no markdown fences):
{
  "salesAgent": "Sales Closer's pitch idea (1-2 sentences in English explaining conversion angle)",
  "policyGuardian": "Policy & Pricing Guardian's factual audit against dataset & risk check (1-2 sentences in English)",
  "empathyAgent": "Empathy & De-Escalation Specialist's emotional tone critique (1-2 sentences in English)",
  "riskScore": 15,
  "winningStrategy": "Short 5-8 word summary of the consensus strategy",
  "finalReply": "The final customer-ready WhatsApp reply strictly in ${detectedLang} using ONLY accurate facts from the dataset"
}`;

  const keys = getOrderedKeys([
    ...((settings && Array.isArray(settings.geminiApiKeys)) ? settings.geminiApiKeys : []),
    settings && settings.geminiApiKey,
    ...(biz && Array.isArray(biz.geminiApiKeys) ? biz.geminiApiKeys : []),
    biz && biz.geminiApiKey
  ].filter(Boolean));
  let result = null;
  let usedModel = 'local-consensus';

  for (const model of (GEMINI_TEXT_MODELS || ['gemini-3.8-flash', 'gemini-3.5-flash-lite'])) {
    if (result) break;
    for (const key of keys) {
      try {
        const url = `${GEMINI_API_BASE || 'https://generativelanguage.googleapis.com'}/v1beta/models/${model}:generateContent`;
        const bodyObj = {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.5, maxOutputTokens: 1200, responseMimeType: 'application/json' }
        };
        if (/-flash/i.test(model)) bodyObj.generationConfig.thinkingConfig = { thinkingBudget: 0 };
        let r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(bodyObj),
          signal: AbortSignal.timeout(12000)
        });
        let d = await r.json();
        if (d.error && d.error.code === 400 && bodyObj.generationConfig.thinkingConfig) {
          delete bodyObj.generationConfig.thinkingConfig;
          r = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify(bodyObj),
            signal: AbortSignal.timeout(12000)
          });
          d = await r.json();
        }
        if (d.error) {
          if (d.error.code === 404 || d.error.status === 'NOT_FOUND') break;
          continue;
        }
        const txt = (d?.candidates?.[0]?.content?.parts || [])
          .filter(p => p && !p.thought && typeof p.text === 'string')
          .map(p => p.text)
          .join('')
          .trim();
        if (txt) {
          const obj = JSON.parse(txt.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
          if (obj && obj.finalReply) {
            result = obj;
            usedModel = model;
            break;
          }
        }
      } catch (_) {}
    }
  }

  if (!result) {
    const isBargain = /(adu|discount|expensive|wadi|cheap)/i.test(customerMessage || '');
    const isAngry = /(scam|horu|angry|damage|late|refund|worst)/i.test(customerMessage || '');
    result = {
      salesAgent: isBargain
        ? 'Highlight total value and quality guarantee rather than cutting floor price; guide toward best package.'
        : 'Answer clearly with dataset pricing and ask a warm closing question to lock in the order.',
      policyGuardian: 'Verified: quote strictly dataset prices only; do not invent unauthorized discounts or fake delivery timelines.',
      empathyAgent: isAngry
        ? 'Lead with sincere apology, calm reassurance, and immediate human manager follow-up.'
        : 'Maintain respectful, warm Sri Lankan hospitality matching the customer script.',
      riskScore: isAngry ? 72 : (isBargain ? 35 : 12),
      winningStrategy: isAngry ? 'Empathetic De-Escalation + Fast Resolution' : 'Value-Led Dataset-Accurate Closing',
      finalReply: detectedLang === 'English'
        ? `Thank you for reaching out to ${biz.name}! We value your inquiry and guarantee 100% genuine quality at our official rates. Please let us know how you would like to proceed and we will assist you right away. 😊`
        : (detectedLang === 'Singlish'
          ? `Bohoma sthuthi ${biz.name} ekka sambanda unata! Api oyata 100% hoda quality ekak ekka ape official mila ganan walata udaw karanna sudanam. Oyata mona wistharayada danaganna one kiyanna! 😊`
          : `ස්තූතියි ${biz.name} වෙත සම්බන්ධ වූවාට! අපගේ නිල මිල ගණන් සහ උසස් තත්ත්වයේ සේවාව සමඟ ඔබට කඩිනමින් සහය වීමට අපි සූදානම්. ඔබට අවශ්‍ය විස්තරය දන්වන්න. 😊`)
    };
  }

  const record = {
    id: 'deb_' + crypto.randomBytes(4).toString('hex'),
    businessId: biz.id,
    customerMessage: String(customerMessage || '').slice(0, 300),
    detectedLang,
    model: usedModel,
    latencyMs: Date.now() - startedAt,
    ...result,
    createdAt: new Date().toISOString()
  };

  db.data.agentDebateLogs.unshift(record);
  if (db.data.agentDebateLogs.length > 50) {
    db.data.agentDebateLogs = db.data.agentDebateLogs.slice(0, 50);
  }
  db.save();
  return record;
}

// ─── #5 AUTONOMOUS COMPETITOR PRICE MONITOR ──────────────────────────────────
async function scanCompetitorMonitor(monitor, ourProducts = []) {
  const safeUrl = await assertPublicHttpUrl(monitor.url);
  const res = await fetch(safeUrl, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; OmniSixMarketIntel/1.0)',
      'Accept': 'text/html,application/xhtml+xml,text/plain'
    },
    signal: AbortSignal.timeout(10000)
  });
  const html = (await res.text()).slice(0, 120000);
  const titleMatch = html.match(/<title[^>]*>([^<]{1,140})<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : monitor.name;

  const visible = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

  const priceMatches = [];
  for (const m of visible.matchAll(/(?:Rs\.?|LKR|රු\.?)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.\d{1,2})?|[0-9]{3,7})/gi)) {
    const num = parseFloat(m[1].replace(/,/g, ''));
    if (num >= 100 && num <= 5000000) priceMatches.push(num);
    if (priceMatches.length >= 25) break;
  }

  const uniquePrices = [...new Set(priceMatches)].sort((a, b) => a - b);
  const lowestPrice = uniquePrices.length ? uniquePrices[0] : null;
  const highestPrice = uniquePrices.length ? uniquePrices[uniquePrices.length - 1] : null;
  const ourBasePrice = Number(monitor.ourPriceLkr || 0) || (ourProducts[0]?.price ? Number(ourProducts[0].price) : 0);

  let priceAlert = 'Synced — No price drop detected';
  let suggestedCounter = 'Maintain current pricing and highlight 24/7 AI support & fast delivery.';
  if (lowestPrice && monitor.lastLowestPrice && lowestPrice < monitor.lastLowestPrice) {
    priceAlert = `🔻 Competitor dropped price from Rs. ${monitor.lastLowestPrice.toLocaleString()} to Rs. ${lowestPrice.toLocaleString()}!`;
    suggestedCounter = `Offer a limited-time bonus or match within 5% (e.g. Rs. ${Math.round(lowestPrice * 1.02).toLocaleString()} with VIP support).`;
  } else if (lowestPrice && ourBasePrice && lowestPrice < ourBasePrice) {
    const diff = ourBasePrice - lowestPrice;
    priceAlert = `⚠️ Competitor lower by Rs. ${diff.toLocaleString()} (Rs. ${lowestPrice.toLocaleString()} vs your Rs. ${ourBasePrice.toLocaleString()})`;
    suggestedCounter = `Emphasize superior quality/warranty or introduce a value bundle around Rs. ${Math.round(ourBasePrice * 0.95).toLocaleString()}.`;
  } else if (lowestPrice && ourBasePrice && lowestPrice >= ourBasePrice) {
    priceAlert = `✅ You beat competitor by Rs. ${(lowestPrice - ourBasePrice).toLocaleString()}!`;
    suggestedCounter = 'Highlight your price advantage clearly in WhatsApp replies and ads.';
  } else if (!lowestPrice) {
    priceAlert = `Scanned (HTTP ${res.status}) — No explicit LKR/Rs. price tags visible in static HTML`;
  }

  return {
    httpStatus: res.status,
    pageTitle,
    detectedPrices: uniquePrices.slice(0, 10),
    lowestPrice,
    highestPrice,
    priceAlert,
    suggestedCounter,
    scannedAt: new Date().toISOString()
  };
}

// ─── #6 VISUAL NO-CODE AI AGENT WORKFLOW ENGINE ───────────────────────────────
function evaluateWorkflowsForEvent(db, { businessId, trigger, text = '', detectedLang = 'Sinhala', intentScore = 0, isVip = false, customerPhone = '' }) {
  ensureNextGenCollections(db);
  const matchedActions = [];
  const activeFlows = db.data.aiWorkflows.filter(
    wf => wf && wf.active !== false && (!wf.businessId || wf.businessId === businessId) && wf.trigger === trigger
  );

  for (const wf of activeFlows) {
    let condPass = true;
    const cond = wf.condition || 'always';
    const condVal = String(wf.conditionValue || '').trim().toLowerCase();

    if (cond === 'intent_gt_80') condPass = Number(intentScore) >= 80;
    else if (cond === 'intent_gt_60') condPass = Number(intentScore) >= 60;
    else if (cond === 'lang_singlish') condPass = detectedLang === 'Singlish';
    else if (cond === 'lang_sinhala') condPass = detectedLang === 'Sinhala';
    else if (cond === 'lang_english') condPass = detectedLang === 'English';
    else if (cond === 'vip_customer') condPass = Boolean(isVip);
    else if (cond === 'keyword_match') {
      condPass = condVal ? String(text || '').toLowerCase().includes(condVal) : false;
    }

    if (condPass) {
      wf.runCount = (wf.runCount || 0) + 1;
      wf.lastRunAt = new Date().toISOString();
      matchedActions.push({
        workflowId: wf.id,
        workflowName: wf.name,
        action: wf.action,
        actionValue: wf.actionValue || '',
        customerPhone
      });
    }
  }

  if (matchedActions.length > 0) db.save();
  return matchedActions;
}

module.exports = {
  ensureNextGenCollections,
  captureHumanReplyLearning,
  computeChatIntentRadar,
  detectVoiceEmotion,
  runMultiAgentDebate,
  scanCompetitorMonitor,
  evaluateWorkflowsForEvent,
  assertPublicHttpUrl
};
