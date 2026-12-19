// ─── OmniSix AI — Long-Term Customer Memory, Smart Dataset RAG & Auto Lead Scoring ─
// Zero external dependencies. Works seamlessly across Sinhala, Singlish, Tamil, Tanglish & English.

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from',
  'eka', 'ekak', 'mata', 'oya', 'oyage', 'ape', 'eka', 'me', 'meka', 'meke', 'kiyada', 'keeyada',
  'thiyenawada', 'puluwanda', 'ona', 'one', 'karanna', 'denna', 'please', 'hi', 'hello', 'hey'
]);

/**
 * #1 Per-Customer Long-Term AI Memory
 * Synthesizes a repeat customer's profile from orders, chat history, and saved memory notes.
 */
function buildCustomerMemoryProfile(db, businessId, customerPhone, chat = null) {
  const cleanPhone = String(customerPhone || '').replace(/\D/g, '');
  if (!cleanPhone && !customerPhone) return null;

  const orders = (businessId && db && typeof db.getOrders === 'function')
    ? (db.getOrders(businessId) || []).filter(o => {
        const op = String(o.customerPhone || '').replace(/\D/g, '');
        return op && cleanPhone && (op === cleanPhone || op.endsWith(cleanPhone.slice(-9)) || cleanPhone.endsWith(op.slice(-9)));
      })
    : [];

  const totalSpentLKR = orders.reduce((sum, o) => {
    const val = parseFloat(String(o.amount || '0').replace(/[^0-9.]/g, '')) || 0;
    return sum + val;
  }, 0);

  const pastItems = [...new Set(orders.map(o => o.item).filter(Boolean))].slice(0, 5);
  const lastAddress = (orders.find(o => o.address && String(o.address).trim().length > 4)?.address || '').trim();
  const latestOrder = orders[0] || null;

  const targetChat = chat || (db && typeof db.getChat === 'function' ? db.getChat(customerPhone, businessId || null) : null);
  const realName = [
    latestOrder?.customerName,
    targetChat?.customerName
  ].find(n => n && n !== 'Customer' && !/^\+?\d+$/.test(String(n).trim())) || '';

  return {
    phone: cleanPhone || String(customerPhone),
    name: realName,
    orderCount: orders.length,
    totalSpentLKR,
    isVip: orders.length >= 2 || totalSpentLKR >= 15000,
    pastItems,
    lastAddress,
    lastOrderStatus: latestOrder ? latestOrder.status : null,
    lastOrderId: latestOrder ? latestOrder.id : null,
    messageCount: targetChat && Array.isArray(targetChat.messages) ? targetChat.messages.length : 0
  };
}

function buildCustomerMemoryPromptBlock(profile, deliveryEnabled = true) {
  if (!profile) return '';
  if (profile.orderCount === 0 && !profile.name && !profile.lastAddress) return '';

  const lines = [];
  if (profile.name) lines.push(`• Customer Name: ${profile.name}`);
  if (profile.orderCount > 0) {
    lines.push(`• Repeat Customer: YES (${profile.orderCount} past order(s), Total Spent: Rs. ${profile.totalSpentLKR.toLocaleString()}${profile.isVip ? ' — VIP CUSTOMER' : ''})`);
  }
  if (profile.pastItems.length > 0) {
    lines.push(`• Previously Ordered Items: ${profile.pastItems.join(', ')}`);
  }
  if (deliveryEnabled && profile.lastAddress) {
    lines.push(`• Saved Delivery Address: ${profile.lastAddress} (confirm if they want delivery to the same address instead of making them retype it)`);
  }
  if (profile.lastOrderId && profile.lastOrderStatus) {
    lines.push(`• Latest Order: #${profile.lastOrderId} (${profile.lastOrderStatus})`);
  }

  if (lines.length === 0) return '';
  return `\n--- 🧠 CUSTOMER LONG-TERM MEMORY ---\n${lines.join('\n')}\n👉 Use this memory naturally (e.g., greet returning/VIP customers warmly and avoid re-asking already known info).\n--- END CUSTOMER LONG-TERM MEMORY ---\n`;
}

/**
 * #2 Smart Dataset Chunk Retrieval (Lightweight Local RAG for Large Catalogs)
 * When dataset <= maxChars, returns full dataset unchanged.
 * When dataset > maxChars, splits into sections and selects the highest-scoring chunks for the customer's query.
 */
function retrieveRelevantDatasetChunks(rawDataset, userMessage = '', maxChars = 4500) {
  const text = String(rawDataset || '').trim();
  if (!text || text.length <= maxChars) return text;

  // Split by section headers or double-newlines into ~500-900 char chunks
  const rawBlocks = text.split(/\n{2,}|(?=^===|^#{1,3}\s|^---)/m).map(b => b.trim()).filter(Boolean);
  const chunks = [];
  let buffer = '';
  for (const block of rawBlocks) {
    if ((buffer.length + block.length + 2) <= 750) {
      buffer = buffer ? `${buffer}\n\n${block}` : block;
    } else {
      if (buffer) chunks.push(buffer);
      buffer = block.length > 1000 ? block.slice(0, 1000) : block;
    }
  }
  if (buffer) chunks.push(buffer);
  if (chunks.length <= 2) return text.slice(0, maxChars);

  const queryLower = String(userMessage || '').toLowerCase();
  const tokens = queryLower
    .split(/[\s,.;:!?()[\]{}"'`/\\|]+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2 && !STOP_WORDS.has(t));

  const scored = chunks.map((chunk, idx) => {
    const lower = chunk.toLowerCase();
    let score = idx === 0 ? 100 : 0; // Always include store header/overview chunk
    if (queryLower.length >= 4 && lower.includes(queryLower)) score += 25;
    for (const tok of tokens) {
      if (lower.includes(tok)) {
        score += 6;
        if (/rs\.?|lkr|price|මිල|රු\./i.test(lower)) score += 2;
      }
    }
    return { idx, chunk, score };
  });

  scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));

  const selected = [];
  let totalLen = 0;
  for (const item of scored) {
    if (totalLen + item.chunk.length + 2 > maxChars && selected.length > 0) continue;
    selected.push(item);
    totalLen += item.chunk.length + 2;
    if (totalLen >= maxChars) break;
  }

  selected.sort((a, b) => a.idx - b.idx);
  return selected.map(s => s.chunk).join('\n\n');
}

/**
 * #3 AI Auto-Lead Scoring & Smart Inbox Tags
 */
function computeChatLeadScoreAndTag(chat, memoryProfile = null) {
  const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
  const recentCustomerText = msgs
    .filter(m => m && m.sender === 'customer')
    .slice(-5)
    .map(m => String(m.text || ''))
    .join(' ')
    .toLowerCase();

  if (chat?.isEscalated || /horu|scam|police|case|damage|kedila|kadila|wada na|angry|worst/i.test(recentCustomerText)) {
    return { leadScore: 95, smartTag: '😡 Urgent', smartTagColor: '#f43f5e' };
  }

  if (
    memoryProfile?.lastOrderStatus === 'Pending Payment' ||
    /\bslip\b|receipt|gewwa|damma|bank|transfer|account number/i.test(recentCustomerText)
  ) {
    return { leadScore: 88, smartTag: '💳 Slip Pending', smartTagColor: '#f59e0b' };
  }

  if (/order|ganna|buy|confirm|\bcod\b|cash on delivery|price|keeyada|kiyada|මිල|කීයද|discount|package/i.test(recentCustomerText)) {
    return { leadScore: 85, smartTag: '🔥 Hot Buyer', smartTagColor: '#10b981' };
  }

  if (/track|tracking|courier|koombiyo|domex|prompt|fardar|koheda|parcel|deliver/i.test(recentCustomerText)) {
    return { leadScore: 72, smartTag: '🚚 Tracking', smartTagColor: '#3b82f6' };
  }

  if (memoryProfile && memoryProfile.isVip) {
    return { leadScore: 82, smartTag: '👑 VIP Repeat', smartTagColor: '#8b5cf6' };
  }

  return { leadScore: Math.min(60, 25 + msgs.length * 4), smartTag: '💬 Inquiry', smartTagColor: '#71717a' };
}

module.exports = {
  buildCustomerMemoryProfile,
  buildCustomerMemoryPromptBlock,
  retrieveRelevantDatasetChunks,
  computeChatLeadScoreAndTag
};
