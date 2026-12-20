const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVER_DIR = path.resolve(__dirname, '..');
const {
  matchFlowTrigger,
  processContinuousFlow,
  sanitizeSteps
} = require(path.join(SERVER_DIR, 'continuousFlowEngine.js'));

function makeMockDb(flows = []) {
  return {
    data: { customFlows: flows, activeFlowSessions: {} },
    saved: 0,
    getCustomFlows(bizId) {
      return this.data.customFlows.filter(f => !bizId || f.businessId === bizId);
    },
    save() {
      this.saved += 1;
    }
  };
}

test('Continuous Flows #1: Multi-step branching, variable capture, interpolation, and completion', () => {
  const db = makeMockDb([
    {
      id: 'FLOW-1',
      businessId: 'biz_a',
      name: 'Order Booking',
      trigger: 'order, buy',
      matchType: 'contains',
      priority: 10,
      ttlMinutes: 30,
      isActive: true,
      steps: [
        {
          id: 's1',
          type: 'buttons',
          text: 'Hi {{name}}! Welcome to {{store}}:',
          captureVar: 'choice',
          options: [
            { key: '1', label: 'New Order', nextStepId: 's2' },
            { key: '2', label: 'Human Agent', nextStepId: 's4' }
          ]
        },
        {
          id: 's2',
          type: 'question',
          text: 'What item do you want?',
          captureVar: 'item',
          nextStepId: 's3'
        },
        {
          id: 's3',
          type: 'message',
          text: 'Confirmed: {{item}} for {{name}} ({{choice}})!',
          nextStepId: 'end'
        },
        {
          id: 's4',
          type: 'human_handoff',
          text: 'Connecting human agent...',
          nextStepId: 'end'
        }
      ]
    }
  ]);

  // Step 1: trigger
  const r1 = processContinuousFlow({
    db,
    businessId: 'biz_a',
    customerPhone: '94771234567',
    customerName: 'Nimal',
    storeName: 'OmniSix',
    messageText: 'I want to order'
  });
  assert.equal(r1.handled, true);
  assert.equal(r1.waitingForInput, true);
  assert.match(r1.reply, /Hi Nimal! Welcome to OmniSix/);
  assert.match(r1.reply, /1️⃣ New Order/);

  // Step 2: invalid choice re-prompts cleanly
  const bad = processContinuousFlow({
    db,
    businessId: 'biz_a',
    customerPhone: '94771234567',
    customerName: 'Nimal',
    storeName: 'OmniSix',
    messageText: '99'
  });
  assert.equal(bad.handled, true);
  assert.equal(bad.waitingForInput, true);
  assert.equal(bad.stepId, 's1');

  // Step 2: choose option 1 -> s2
  const r2 = processContinuousFlow({
    db,
    businessId: 'biz_a',
    customerPhone: '94771234567',
    customerName: 'Nimal',
    storeName: 'OmniSix',
    messageText: '1'
  });
  assert.equal(r2.handled, true);
  assert.equal(r2.stepId, 's2');
  assert.match(r2.reply, /What item do you want/);

  // Step 3: answer question -> s3 auto-completes
  const r3 = processContinuousFlow({
    db,
    businessId: 'biz_a',
    customerPhone: '94771234567',
    customerName: 'Nimal',
    storeName: 'OmniSix',
    messageText: '2x Black Hoodie'
  });
  assert.equal(r3.handled, true);
  assert.equal(r3.completed, true);
  assert.match(r3.reply, /Confirmed: 2x Black Hoodie for Nimal \(New Order\)!/);
  assert.equal(Object.keys(db.data.activeFlowSessions).length, 0);
  assert.equal(db.data.customFlows[0].triggerCount, 1);
  assert.equal(db.data.customFlows[0].completedCount, 1);
});

test('Continuous Flows #2: Human handoff, AI handoff, escape word cancel, and priority/regex matching', () => {
  const db = makeMockDb([
    {
      id: 'F-LOW',
      businessId: 'biz_b',
      trigger: 'help',
      matchType: 'contains',
      priority: 1,
      isActive: true,
      response: 'Low priority fallback'
    },
    {
      id: 'F-HIGH',
      businessId: 'biz_b',
      trigger: '^help\\s+now$',
      matchType: 'regex',
      priority: 10,
      isActive: true,
      steps: [
        { id: 'h1', type: 'human_handoff', text: 'Escalating to human!' }
      ]
    },
    {
      id: 'F-MENU',
      businessId: 'biz_b',
      trigger: 'start',
      matchType: 'exact',
      priority: 5,
      isActive: true,
      steps: [
        {
          id: 'm1',
          type: 'buttons',
          text: 'Choose:',
          options: [{ key: '1', label: 'AI Info', nextStepId: 'm2' }]
        },
        { id: 'm2', type: 'ai_handoff', text: 'Passing to AI', nextStepId: 'end' }
      ]
    }
  ]);

  assert.equal(matchFlowTrigger(db.data.customFlows, 'help now').id, 'F-HIGH');

  const h = processContinuousFlow({
    db, businessId: 'biz_b', customerPhone: '94770001111', messageText: 'help now'
  });
  assert.equal(h.action, 'mute_for_human');
  assert.equal(h.completed, true);

  // Start menu then cancel with '0'
  const m1 = processContinuousFlow({
    db, businessId: 'biz_b', customerPhone: '94770002222', messageText: 'start'
  });
  assert.equal(m1.waitingForInput, true);
  const cancelled = processContinuousFlow({
    db, businessId: 'biz_b', customerPhone: '94770002222', messageText: '0'
  });
  assert.equal(cancelled.handled, false);
  assert.equal(cancelled.cancelled, true);

  // Start menu then pick AI handoff
  processContinuousFlow({
    db, businessId: 'biz_b', customerPhone: '94770003333', messageText: 'start'
  });
  const ai = processContinuousFlow({
    db, businessId: 'biz_b', customerPhone: '94770003333', messageText: '1'
  });
  assert.equal(ai.action, 'ai_handoff');
  assert.equal(ai.completed, true);
});

test('Continuous Flows #3: sanitizeSteps bounds sizes & admin/portal load flows-studio.js', () => {
  const cleaned = sanitizeSteps([{ id: 's1', type: 'bad_type', text: 'Hello', captureVar: 'my var!', options: [] }]);
  assert.equal(cleaned[0].type, 'message');
  assert.equal(cleaned[0].captureVar, 'myvar');

  const adminHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'admin.html'), 'utf8');
  const portalHtml = fs.readFileSync(path.join(SERVER_DIR, 'public', 'portal.html'), 'utf8');
  assert.ok(adminHtml.includes('/flows-studio.js'), 'admin.html must load flows-studio.js');
  assert.ok(portalHtml.includes('/flows-studio.js'), 'portal.html must load flows-studio.js');
});

test('Continuous Flows #4: image, create_order, and webhook steps sanitize HTTPS URLs and emit sideEffects', () => {
  const cleaned = sanitizeSteps([
    { id: 'i1', type: 'image', text: 'Product Photo', mediaUrl: 'https://cdn.example.com/a.jpg' },
    { id: 'o1', type: 'create_order', text: 'Order saved!' },
    { id: 'w1', type: 'webhook', text: '', webhookUrl: 'http://insecure.local/hook' },
    { id: 'w2', type: 'webhook', text: '', webhookUrl: 'https://hooks.example.com/order' }
  ]);
  assert.equal(cleaned[0].mediaUrl, 'https://cdn.example.com/a.jpg');
  assert.equal(cleaned[2].webhookUrl, '', 'Insecure HTTP webhook must be stripped');
  assert.equal(cleaned[3].webhookUrl, 'https://hooks.example.com/order');

  const db = makeMockDb([
    {
      id: 'FLOW-FX',
      businessId: 'biz_fx',
      trigger: 'buynow',
      matchType: 'contains',
      isActive: true,
      steps: cleaned
    }
  ]);

  const out = processContinuousFlow({
    db,
    businessId: 'biz_fx',
    customerPhone: '94779990001',
    customerName: 'Amal',
    messageText: 'buynow'
  });
  assert.equal(out.handled, true);
  assert.equal(out.completed, true);
  assert.equal(out.sideEffects.length, 3);
  assert.equal(out.sideEffects[0].type, 'image');
  assert.equal(out.sideEffects[1].type, 'create_order');
  assert.equal(out.sideEffects[2].type, 'webhook');
});
