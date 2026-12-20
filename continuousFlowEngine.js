// ─── OmniSix AI — Continuous Multi-Step Custom Keyword Flow Engine ───────────
// Supports single-step legacy flows AND modern stateful multi-step continuous flows
// with branching options, variable capture, TTL expiry, escape words, and AI/human handoff.

const NUMBER_EMOJIS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
const ESCAPE_WORDS_RE = /^(?:cancel|exit|stop|quit|reset|back to ai|menu|0|ඉවත්|නවත්වන්න)$/i;

function normalizeText(text) {
  return String(text || '').toLowerCase().trim();
}

function safeRegexTest(pattern, input) {
  if (!pattern || typeof pattern !== 'string' || pattern.length > 160) return false;
  try {
    const re = new RegExp(pattern, 'i');
    return re.test(String(input || '').slice(0, 500));
  } catch (_) {
    return false;
  }
}

function matchFlowTrigger(flows, text) {
  const clean = normalizeText(text);
  if (!clean || !Array.isArray(flows) || flows.length === 0) return null;

  const sorted = flows
    .filter(f => f && f.isActive !== false && f.trigger)
    .slice()
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));

  for (const flow of sorted) {
    const matchType = String(flow.matchType || 'contains').toLowerCase();
    const triggers = String(flow.trigger)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    for (const trig of triggers) {
      const trigLow = trig.toLowerCase();
      if (matchType === 'exact' && clean === trigLow) return flow;
      if (matchType === 'starts_with' && clean.startsWith(trigLow)) return flow;
      if (matchType === 'regex' && safeRegexTest(trig, text)) return flow;
      if ((matchType === 'contains' || !['exact', 'starts_with', 'regex'].includes(matchType)) && clean.includes(trigLow)) {
        return flow;
      }
    }
  }
  return null;
}

function interpolateFlowText(template, vars = {}) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
    const val = vars[key];
    return val !== undefined && val !== null && String(val).length > 0 ? String(val) : '';
  });
}

function formatStepMessage(step, vars = {}) {
  if (!step) return '';
  let out = interpolateFlowText(step.text || '', vars).trim();
  if (step.type === 'buttons' && Array.isArray(step.options) && step.options.length > 0) {
    const lines = step.options
      .filter(opt => opt && (opt.label || opt.key))
      .map((opt, idx) => {
        const badge = NUMBER_EMOJIS[idx] || `${idx + 1}.`;
        const lbl = interpolateFlowText(opt.label || opt.key || '', vars).trim();
        return `${badge} ${lbl}`;
      });
    if (lines.length > 0 && !lines.some(l => out.includes(l))) {
      out += (out ? '\n\n' : '') + lines.join('\n');
    }
  }
  return out.trim();
}

function findNextStepByIdOrIndex(steps, currentIdx, nextStepId) {
  if (!Array.isArray(steps) || steps.length === 0) return null;
  if (nextStepId === 'end' || nextStepId === '__END__') return null;
  if (nextStepId) {
    const found = steps.find(s => s && s.id === nextStepId);
    if (found) return found;
  }
  return steps[currentIdx + 1] || null;
}

function getSessionStore(db) {
  if (!db || !db.data) return {};
  if (!db.data.activeFlowSessions || typeof db.data.activeFlowSessions !== 'object') {
    db.data.activeFlowSessions = {};
  }
  return db.data.activeFlowSessions;
}

function getSessionKey(businessId, customerPhone) {
  const bId = String(businessId || 'default').trim();
  const cleanPhone = String(customerPhone || 'guest').replace(/\D/g, '') || String(customerPhone || 'guest').trim();
  return `${bId}::${cleanPhone}`;
}

function pruneExpiredSessions(store, now = Date.now()) {
  let dirty = false;
  for (const [k, s] of Object.entries(store)) {
    if (!s || (s.expiresAt && s.expiresAt <= now)) {
      delete store[k];
      dirty = true;
    }
  }
  return dirty;
}

function sanitizeSteps(rawSteps) {
  if (!Array.isArray(rawSteps)) return [];
  const allowedTypes = new Set(['message', 'question', 'buttons', 'image', 'create_order', 'webhook', 'ai_handoff', 'human_handoff']);
  const safeHttps = (u) => {
    const s = String(u || '').trim().slice(0, 500);
    return /^https:\/\//i.test(s) ? s : '';
  };
  return rawSteps
    .slice(0, 20)
    .map((s, idx) => {
      if (!s || typeof s !== 'object') return null;
      const type = allowedTypes.has(s.type) ? s.type : 'message';
      const options = Array.isArray(s.options)
        ? s.options
            .slice(0, 9)
            .map((o, oIdx) => ({
              key: String(o?.key || (oIdx + 1)).trim().slice(0, 20),
              label: String(o?.label || '').trim().slice(0, 80),
              nextStepId: o?.nextStepId ? String(o.nextStepId).trim().slice(0, 40) : ''
            }))
            .filter(o => o.label || o.key)
        : [];
      return {
        id: String(s.id || `s${idx + 1}`).trim().slice(0, 40),
        type,
        text: String(s.text || '').trim().slice(0, 2000),
        captureVar: s.captureVar ? String(s.captureVar).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32) : '',
        nextStepId: s.nextStepId ? String(s.nextStepId).trim().slice(0, 40) : '',
        mediaUrl: type === 'image' ? safeHttps(s.mediaUrl) : '',
        webhookUrl: type === 'webhook' ? safeHttps(s.webhookUrl) : '',
        options
      };
    })
    .filter(Boolean);
}

function processContinuousFlow({
  db,
  businessId,
  customerPhone,
  customerName = 'Customer',
  storeName = 'Our Store',
  messageText = '',
  persist = true,
  sessionsMap = null,
  flowsOverride = null
}) {
  const now = Date.now();
  const cleanText = String(messageText || '').trim();
  if (!cleanText) return { handled: false };

  const store = sessionsMap || getSessionStore(db);
  pruneExpiredSessions(store, now);

  const flows = Array.isArray(flowsOverride)
    ? flowsOverride
    : (db && typeof db.getCustomFlows === 'function' ? db.getCustomFlows(businessId) : []);

  const sessionKey = getSessionKey(businessId, customerPhone);
  const existingSession = store[sessionKey];

  const baseVars = {
    name: (customerName && customerName !== 'Customer') ? customerName : 'Friend',
    phone: String(customerPhone || ''),
    store: storeName || 'Our Store',
    input: cleanText
  };

  // Helper to run chained auto-advance steps ('message', 'image', 'create_order', 'webhook') up to 6 hops
  const advanceFromStep = (flow, startStep, vars, collectedReplies = [], activeSessionObj = null) => {
    const steps = flow.steps || [];
    const sideEffects = [];
    let current = startStep;
    let hops = 0;

    while (current && hops < 6) {
      hops += 1;
      const rendered = formatStepMessage(current, vars);
      if (rendered) collectedReplies.push(rendered);

      if (current.type === 'image' && current.mediaUrl) {
        sideEffects.push({ type: 'image', mediaUrl: current.mediaUrl, caption: rendered || '' });
      } else if (current.type === 'create_order') {
        sideEffects.push({ type: 'create_order', vars: { ...vars } });
      } else if (current.type === 'webhook' && current.webhookUrl) {
        sideEffects.push({ type: 'webhook', webhookUrl: current.webhookUrl, vars: { ...vars } });
      }

      const cIdx = steps.findIndex(s => s && s.id === current.id);

      if (current.type === 'human_handoff') {
        delete store[sessionKey];
        flow.completedCount = (Number(flow.completedCount) || 0) + 1;
        if (persist && db && typeof db.save === 'function') db.save();
        return {
          handled: true,
          reply: collectedReplies.join('\n\n'),
          flowId: flow.id,
          flowName: flow.name || flow.trigger,
          stepId: current.id,
          completed: true,
          action: 'mute_for_human',
          sideEffects,
          vars: { ...vars }
        };
      }

      if (current.type === 'ai_handoff') {
        delete store[sessionKey];
        flow.completedCount = (Number(flow.completedCount) || 0) + 1;
        if (persist && db && typeof db.save === 'function') db.save();
        return {
          handled: collectedReplies.length > 0,
          reply: collectedReplies.join('\n\n'),
          flowId: flow.id,
          flowName: flow.name || flow.trigger,
          stepId: current.id,
          completed: true,
          action: 'ai_handoff',
          sideEffects,
          vars: { ...vars }
        };
      }

      if (current.type === 'question' || current.type === 'buttons') {
        const ttlMs = Math.max(5, Math.min(24 * 60, Number(flow.ttlMinutes) || 30)) * 60 * 1000;
        const nextSess = activeSessionObj || {
          flowId: flow.id,
          businessId,
          customerPhone: String(customerPhone || ''),
          startedAt: now,
          vars: {}
        };
        nextSess.stepId = current.id;
        nextSess.vars = { ...vars };
        nextSess.updatedAt = now;
        nextSess.expiresAt = now + ttlMs;
        store[sessionKey] = nextSess;
        if (persist && db && typeof db.save === 'function') db.save();
        return {
          handled: true,
          reply: collectedReplies.join('\n\n'),
          flowId: flow.id,
          flowName: flow.name || flow.trigger,
          stepId: current.id,
          completed: false,
          waitingForInput: true,
          sideEffects,
          vars: { ...vars }
        };
      }

      // Auto-advance 'message', 'image', 'create_order', 'webhook' steps
      const nextStep = findNextStepByIdOrIndex(steps, cIdx, current.nextStepId);
      if (!nextStep) {
        delete store[sessionKey];
        flow.completedCount = (Number(flow.completedCount) || 0) + 1;
        if (persist && db && typeof db.save === 'function') db.save();
        return {
          handled: true,
          reply: collectedReplies.join('\n\n'),
          flowId: flow.id,
          flowName: flow.name || flow.trigger,
          stepId: current.id,
          completed: true,
          sideEffects,
          vars: { ...vars }
        };
      }
      current = nextStep;
    }

    // Safety finish if hop cap reached
    delete store[sessionKey];
    if (persist && db && typeof db.save === 'function') db.save();
    return {
      handled: collectedReplies.length > 0 || sideEffects.length > 0,
      reply: collectedReplies.join('\n\n'),
      flowId: flow.id,
      flowName: flow.name || flow.trigger,
      completed: true,
      sideEffects,
      vars: { ...vars }
    };
  };

  // 1. Continue an existing active flow session if customer is mid-flow
  if (existingSession) {
    if (ESCAPE_WORDS_RE.test(cleanText)) {
      delete store[sessionKey];
      if (persist && db && typeof db.save === 'function') db.save();
      return {
        handled: false,
        cancelled: true,
        flowId: existingSession.flowId
      };
    }

    const activeFlow = flows.find(f => f && f.id === existingSession.flowId && f.isActive !== false);
    if (activeFlow && Array.isArray(activeFlow.steps) && activeFlow.steps.length > 0) {
      const currentIdx = activeFlow.steps.findIndex(s => s && s.id === existingSession.stepId);
      const currentStep = currentIdx >= 0 ? activeFlow.steps[currentIdx] : null;
      if (currentStep) {
        const mergedVars = { ...baseVars, ...(existingSession.vars || {}), input: cleanText };
        let nextStep = null;

        if (currentStep.type === 'buttons' && Array.isArray(currentStep.options) && currentStep.options.length > 0) {
          const low = normalizeText(cleanText);
          const matchedOpt = currentStep.options.find((opt, idx) => {
            if (!opt) return false;
            const num = String(idx + 1);
            const optKey = normalizeText(opt.key);
            const optLbl = normalizeText(opt.label);
            return low === num || (optKey && low === optKey) || (optLbl && (low === optLbl || low.includes(optLbl)));
          });

          if (matchedOpt) {
            if (currentStep.captureVar) {
              mergedVars[currentStep.captureVar] = matchedOpt.label || matchedOpt.key || cleanText;
            }
            nextStep = findNextStepByIdOrIndex(activeFlow.steps, currentIdx, matchedOpt.nextStepId || currentStep.nextStepId);
          } else {
            // Unrecognized button choice — re-prompt cleanly once if no explicit default next step
            const retryPrompt = `කරුණාකර පහත අංකයකින් තෝරන්න (හෝ *0* එවා ඉවත් වන්න):\n\n${formatStepMessage(currentStep, mergedVars)}`;
            existingSession.vars = mergedVars;
            existingSession.updatedAt = now;
            if (persist && db && typeof db.save === 'function') db.save();
            return {
              handled: true,
              reply: retryPrompt,
              flowId: activeFlow.id,
              flowName: activeFlow.name || activeFlow.trigger,
              stepId: currentStep.id,
              waitingForInput: true,
              vars: mergedVars
            };
          }
        } else {
          if (currentStep.captureVar) {
            mergedVars[currentStep.captureVar] = cleanText;
          }
          nextStep = findNextStepByIdOrIndex(activeFlow.steps, currentIdx, currentStep.nextStepId);
        }

        if (!nextStep) {
          delete store[sessionKey];
          activeFlow.completedCount = (Number(activeFlow.completedCount) || 0) + 1;
          if (persist && db && typeof db.save === 'function') db.save();
          return {
            handled: false,
            completed: true,
            flowId: activeFlow.id,
            vars: mergedVars
          };
        }

        return advanceFromStep(activeFlow, nextStep, mergedVars, [], existingSession);
      }
    }
    // Stale/deleted flow -> clean up session and fall through
    delete store[sessionKey];
  }

  // 2. Match a new flow trigger
  const matchedFlow = matchFlowTrigger(flows, cleanText);
  if (!matchedFlow) return { handled: false };

  matchedFlow.triggerCount = (Number(matchedFlow.triggerCount) || 0) + 1;

  // Modern multi-step continuous flow
  if (Array.isArray(matchedFlow.steps) && matchedFlow.steps.length > 0) {
    return advanceFromStep(matchedFlow, matchedFlow.steps[0], { ...baseVars }, [], null);
  }

  // Legacy single-step flow (100% backwards compatible)
  const singleReply = interpolateFlowText(matchedFlow.response || '', baseVars).trim();
  if (!singleReply) return { handled: false };
  matchedFlow.completedCount = (Number(matchedFlow.completedCount) || 0) + 1;
  if (persist && db && typeof db.save === 'function') db.save();
  return {
    handled: true,
    reply: singleReply,
    flowId: matchedFlow.id,
    flowName: matchedFlow.name || matchedFlow.trigger,
    completed: true,
    vars: { ...baseVars }
  };
}

module.exports = {
  matchFlowTrigger,
  interpolateFlowText,
  formatStepMessage,
  sanitizeSteps,
  processContinuousFlow,
  getSessionKey,
  pruneExpiredSessions
};
