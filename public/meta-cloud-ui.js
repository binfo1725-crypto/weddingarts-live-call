(function (global) {
  'use strict';

  function byId(id) {
    return document.getElementById(id);
  }

  function setStatusPill(cfg, verification) {
    const pill = byId('mc-status-pill');
    const detail = byId('mc-verified-meta');
    if (!pill) return;

    const info = (verification && verification.ok ? verification : null) || (cfg && cfg.verifiedInfo) || null;
    if (cfg && cfg.enabled && cfg.phoneNumberId && cfg.hasToken) {
      if (info && (info.displayPhoneNumber || info.verifiedName)) {
        pill.textContent = 'Connected & Verified';
        pill.style.background = 'rgba(16,185,129,0.16)';
        pill.style.color = '#34d399';
        pill.style.borderColor = 'rgba(16,185,129,0.38)';
      } else {
        pill.textContent = 'Configured (Click Test)';
        pill.style.background = 'rgba(56,189,248,0.14)';
        pill.style.color = '#38bdf8';
        pill.style.borderColor = 'rgba(56,189,248,0.34)';
      }
    } else {
      pill.textContent = 'Not Connected';
      pill.style.background = 'rgba(245,158,11,0.14)';
      pill.style.color = '#fbbf24';
      pill.style.borderColor = 'rgba(245,158,11,0.34)';
    }

    if (detail) {
      if (info && (info.displayPhoneNumber || info.verifiedName)) {
        const parts = [
          info.verifiedName || 'Meta Business',
          info.displayPhoneNumber || '',
          info.qualityRating ? `Quality: ${info.qualityRating}` : '',
          `Graph ${cfg?.graphVersion || 'v22.0'}`
        ].filter(Boolean);
        detail.textContent = parts.join(' · ');
      } else {
        detail.textContent = 'Graph API v22.0 · Enter Phone Number ID & System User Token below';
      }
    }
  }

  function showFeedback(targetId, ok, msg) {
    const el = byId(targetId);
    if (!el) return;
    el.style.display = 'block';
    el.style.borderRadius = '10px';
    el.style.padding = '10px 13px';
    el.style.fontSize = '0.82rem';
    el.style.fontWeight = '600';
    if (ok) {
      el.style.background = 'rgba(16,185,129,0.12)';
      el.style.border = '1px solid rgba(16,185,129,0.34)';
      el.style.color = '#34d399';
    } else {
      el.style.background = 'rgba(244,63,94,0.12)';
      el.style.border = '1px solid rgba(244,63,94,0.34)';
      el.style.color = '#fda4af';
    }
    el.textContent = String(msg || '');
  }

  function renderHub(root) {
    if (!root || root.dataset.rendered === '1') return;
    root.dataset.rendered = '1';
    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:20px;">
        <div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h2 style="font-family:'Space Grotesk',sans-serif;font-size:1.35rem;font-weight:800;margin:0;">Official Meta WhatsApp Cloud API</h2>
            <span id="mc-status-pill" style="font-size:0.74rem;font-weight:700;padding:4px 11px;border-radius:999px;border:1px solid rgba(245,158,11,0.34);background:rgba(245,158,11,0.14);color:#fbbf24;">Not Connected</span>
          </div>
          <p id="mc-verified-meta" style="font-size:0.82rem;color:var(--text-secondary);margin-top:5px;">
            Graph API v22.0 · Ban-free Official Meta Business API connection with Auto-Reply, Voice Notes, Images &amp; Webhooks
          </p>
        </div>
        <button type="button" class="btn-secondary" onclick="window.MetaCloudUI.loadConfig()" style="padding:8px 14px;font-size:0.8rem;">Refresh Status</button>
      </div>

      <!-- Webhook Callback & Verify Token Card -->
      <div style="background:#0c0c10;border:1px solid rgba(16,185,129,0.28);border-radius:14px;padding:16px 18px;margin-bottom:18px;">
        <div style="font-size:0.86rem;font-weight:700;color:#34d399;margin-bottom:10px;">
          1. Meta Developer Webhook Configuration (Meta Dashboard එකට දමන්න)
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;">
          <div>
            <label class="form-label" style="font-size:0.75rem;">Callback URL (HTTPS Webhook Endpoint)</label>
            <div style="display:flex;gap:8px;align-items:center;">
              <input type="text" id="mc-webhook-url" class="form-input" readonly style="font-family:'JetBrains Mono',monospace;font-size:0.78rem;flex:1;" value="https://omnisixai.onrender.com/api/webhook/meta" />
              <button type="button" class="btn-secondary" onclick="window.MetaCloudUI.copyField('mc-webhook-url','Webhook URL')" style="padding:8px 12px;font-size:0.78rem;white-space:nowrap;">Copy</button>
            </div>
          </div>
          <div>
            <label class="form-label" style="font-size:0.75rem;">Verify Token (Webhook Verification Token)</label>
            <div style="display:flex;gap:8px;align-items:center;">
              <input type="text" id="mc-verify-token" class="form-input" style="font-family:'JetBrains Mono',monospace;font-size:0.78rem;flex:1;" value="omnisix_meta_verify_2026" />
              <button type="button" class="btn-secondary" onclick="window.MetaCloudUI.generateVerifyToken()" style="padding:8px 10px;font-size:0.76rem;white-space:nowrap;" title="Generate secure random token">New</button>
              <button type="button" class="btn-secondary" onclick="window.MetaCloudUI.copyField('mc-verify-token','Verify Token')" style="padding:8px 12px;font-size:0.78rem;white-space:nowrap;">Copy</button>
            </div>
          </div>
        </div>
        <div style="font-size:0.75rem;color:var(--text-muted);margin-top:8px;">
          Meta App Dashboard → WhatsApp → Configuration → Webhook Fields යටතේ <strong>messages</strong> field එක <strong>Subscribe</strong> කරන්න.
        </div>
      </div>

      <!-- Main Grid: Credentials + Live Test Message -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px;margin-bottom:18px;">
        <div style="background:#0c0c10;border:1px solid var(--card-border);border-radius:14px;padding:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <span style="font-size:0.92rem;font-weight:700;">2. Official Meta API Credentials</span>
            <label style="display:inline-flex;align-items:center;gap:7px;font-size:0.8rem;font-weight:700;color:#34d399;cursor:pointer;">
              <input type="checkbox" id="mc-enabled" checked style="width:16px;height:16px;accent-color:#10b981;" />
              <span>Enable Meta Cloud API</span>
            </label>
          </div>

          <div class="form-group">
            <label class="form-label">Phone Number ID <span style="color:#f43f5e;">*</span></label>
            <input type="text" id="mc-phone-number-id" class="form-input" placeholder="e.g. 524891034561289" style="font-family:'JetBrains Mono',monospace;font-size:0.82rem;" />
          </div>

          <div class="form-group">
            <label class="form-label">WhatsApp Business Account ID (WABA ID — Optional)</label>
            <input type="text" id="mc-waba-id" class="form-input" placeholder="e.g. 481209348120934" style="font-family:'JetBrains Mono',monospace;font-size:0.82rem;" />
          </div>

          <div class="form-group">
            <label class="form-label">Permanent System User Access Token <span style="color:#f43f5e;">*</span></label>
            <input type="password" id="mc-token" class="form-input" placeholder="EAAG..." autocomplete="off" style="font-family:'JetBrains Mono',monospace;font-size:0.82rem;" />
            <small style="font-size:0.73rem;color:var(--text-muted);display:block;margin-top:4px;">AES-256-GCM encrypted at rest. Business Settings → System Users වලින් Permanent Token එකක් ගන්න.</small>
          </div>

          <div class="form-group">
            <label class="form-label">Meta App Secret (Webhook Security Signature)</label>
            <input type="password" id="mc-app-secret" class="form-input" placeholder="32-character App Secret (recommended for Production)" autocomplete="off" style="font-family:'JetBrains Mono',monospace;font-size:0.82rem;" />
            <small style="font-size:0.73rem;color:var(--text-muted);display:block;margin-top:4px;">Meta App Dashboard → App Settings → Basic → App Secret (Live incoming webhooks verify කිරීමට අවශ්‍යයි).</small>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
            <button type="button" id="mc-btn-save" class="btn-primary" onclick="window.MetaCloudUI.saveConfig()" style="padding:10px 16px;font-size:0.84rem;">Save &amp; Verify Connection</button>
            <button type="button" id="mc-btn-test" class="btn-secondary" onclick="window.MetaCloudUI.testConnection()" style="padding:10px 14px;font-size:0.84rem;">Test Connection</button>
          </div>
          <div id="mc-save-feedback" style="display:none;margin-top:12px;"></div>
        </div>

        <div style="display:flex;flex-direction:column;gap:16px;">
          <div style="background:#0c0c10;border:1px solid var(--card-border);border-radius:14px;padding:18px;">
            <div style="font-size:0.92rem;font-weight:700;margin-bottom:6px;">3. Send Live Test WhatsApp Message</div>
            <p style="font-size:0.78rem;color:var(--text-secondary);margin-bottom:14px;">
              Meta Cloud API හරහා කෙලින්ම WhatsApp පණිවිඩයක් යවා සජීවීව පරීක්ෂා කරන්න (Official Test Number හෝ ඔබේ අංකයට).
            </p>
            <div class="form-group">
              <label class="form-label">Recipient WhatsApp Number</label>
              <input type="tel" id="mc-test-phone" class="form-input" placeholder="0771234567 or 94771234567" />
            </div>
            <div class="form-group">
              <label class="form-label">Test Message Text</label>
              <textarea id="mc-test-message" class="form-textarea" style="min-height:74px;">Ayubowan! OmniSix AI Official Meta WhatsApp Cloud API is now connected and live 24/7.</textarea>
            </div>
            <button type="button" id="mc-btn-send-test" class="btn-primary" onclick="window.MetaCloudUI.sendTestMessage()" style="padding:10px 16px;font-size:0.84rem;">Send Test WhatsApp Message</button>
            <div id="mc-test-feedback" style="display:none;margin-top:12px;"></div>
          </div>

          <div style="background:#0c0c10;border:1px solid var(--card-border);border-radius:14px;padding:16px 18px;">
            <div style="font-size:0.86rem;font-weight:700;color:#e2e8f0;margin-bottom:8px;">4. Quick Official Connection Guide</div>
            <ol style="padding-left:18px;font-size:0.79rem;color:var(--text-secondary);line-height:1.68;">
              <li><a href="https://developers.facebook.com/apps" target="_blank" rel="noopener" style="color:#34d399;font-weight:600;">developers.facebook.com</a> හි Business App එකක් සාදා <strong>WhatsApp</strong> product එක Add කරන්න.</li>
              <li><strong>API Setup</strong> වෙතින් <strong>Phone Number ID</strong> සහ <strong>System User Permanent Token</strong> මෙහි ඇතුළත් කර <strong>Save &amp; Verify</strong> click කරන්න.</li>
              <li><strong>WhatsApp → Configuration → Webhook</strong> තුළ ඉහත <strong>Callback URL</strong> සහ <strong>Verify Token</strong> ඇතුළත් කර Verify කරන්න.</li>
              <li>Webhook Fields වල <strong>messages</strong> subscribe කළ සැණින් AI Auto-Replies, Bank Slips, PDF Invoices සහ Voice Notes 24/7 ක්‍රියාත්මක වේ!</li>
            </ol>
          </div>
        </div>
      </div>

      <!-- 5. Official Meta Message Templates Manager (24-Hour Outbound Window) -->
      <div style="background:#0c0c10;border:1px solid var(--card-border);border-radius:14px;padding:18px;margin-bottom:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
          <div>
            <div style="font-size:0.94rem;font-weight:700;">5. Approved Meta Message Templates (24h Outbound &amp; Broadcasts)</div>
            <p style="font-size:0.78rem;color:var(--text-secondary);margin-top:3px;">
              පැය 24කට පසු පාරිභෝගිකයන්ට යවන Follow-ups, OTP හෝ Broadcasts සඳහා Meta Approved Templates (WABA ID මඟින්) Sync කර යවන්න.
            </p>
          </div>
          <button type="button" id="mc-btn-sync-tpl" class="btn-secondary" onclick="window.MetaCloudUI.syncTemplates()" style="padding:8px 14px;font-size:0.8rem;">Sync Meta Templates</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;">
          <div>
            <label class="form-label" style="font-size:0.76rem;">Approved Template Name</label>
            <select id="mc-tpl-select" class="form-input" onchange="window.MetaCloudUI.onTemplateSelect()" style="font-size:0.82rem;">
              <option value="hello_world" data-lang="en_US" data-vars="0" data-body="Welcome and congratulations! (Default Meta Test Template)">hello_world (en_US · Default)</option>
            </select>
          </div>
          <div>
            <label class="form-label" style="font-size:0.76rem;">Language Code</label>
            <input type="text" id="mc-tpl-lang" class="form-input" value="en_US" placeholder="en_US" style="font-family:'JetBrains Mono',monospace;font-size:0.82rem;" />
          </div>
          <div>
            <label class="form-label" style="font-size:0.76rem;">Recipient WhatsApp Number</label>
            <input type="tel" id="mc-tpl-phone" class="form-input" placeholder="0771234567 or 94771234567" />
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-top:10px;">
          <div>
            <label class="form-label" style="font-size:0.76rem;">Body Variables ({{1}}, {{2}} — comma separated)</label>
            <input type="text" id="mc-tpl-vars" class="form-input" placeholder="e.g. Kasun, #ORD-1024" style="font-size:0.82rem;" />
          </div>
          <div>
            <label class="form-label" style="font-size:0.76rem;">Header Image HTTPS URL (Optional)</label>
            <input type="url" id="mc-tpl-header-img" class="form-input" placeholder="https://..." style="font-size:0.82rem;" />
          </div>
        </div>
        <div id="mc-tpl-preview" style="font-size:0.78rem;color:var(--text-muted);background:#09090b;border:1px solid rgba(255,255,255,0.06);border-radius:9px;padding:9px 12px;margin-top:10px;">
          Template Preview: Welcome and congratulations! (Default Meta Test Template)
        </div>
        <div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <button type="button" id="mc-btn-send-tpl" class="btn-primary" onclick="window.MetaCloudUI.sendTemplateMessage()" style="padding:9px 16px;font-size:0.83rem;">Send Approved Template</button>
        </div>
        <div id="mc-tpl-feedback" style="display:none;margin-top:12px;"></div>
      </div>
    `;
  }

  function syncSettingsTabInputs(cfg) {
    if (!cfg) return;
    const sEn = byId('setting-meta-enabled');
    const sPid = byId('setting-meta-phone-id');
    const sTok = byId('setting-meta-token');
    const sVTok = byId('setting-meta-verify-token');
    if (sEn) sEn.checked = !!cfg.enabled;
    if (sPid) sPid.value = cfg.phoneNumberId || '';
    if (sTok) sTok.value = cfg.token || '';
    if (sVTok) sVTok.value = cfg.verifyToken || 'omnisix_meta_verify_2026';
  }

  async function loadConfig() {
    const root = byId('meta-cloud-hub-root');
    if (root) renderHub(root);
    try {
      const res = await fetch('/api/meta-cloud/config');
      const data = await res.json();
      if (!data || !data.ok || !data.config) return;
      const cfg = data.config;
      if (byId('mc-webhook-url') && cfg.webhookUrl) byId('mc-webhook-url').value = cfg.webhookUrl;
      if (byId('mc-verify-token')) byId('mc-verify-token').value = cfg.verifyToken || 'omnisix_meta_verify_2026';
      if (byId('mc-enabled')) byId('mc-enabled').checked = !!cfg.enabled;
      if (byId('mc-phone-number-id')) byId('mc-phone-number-id').value = cfg.phoneNumberId || '';
      if (byId('mc-waba-id')) byId('mc-waba-id').value = cfg.wabaId || '';
      if (byId('mc-token')) byId('mc-token').value = cfg.token || '';
      if (byId('mc-app-secret')) byId('mc-app-secret').value = cfg.appSecret || '';
      setStatusPill(cfg, null);
      syncSettingsTabInputs(cfg);
    } catch (_) {}
  }

  async function saveConfig() {
    const btn = byId('mc-btn-save');
    const orig = btn ? btn.textContent : 'Save & Verify Connection';
    if (btn) { btn.disabled = true; btn.textContent = 'Saving & Verifying...'; }
    try {
      const payload = {
        enabled: byId('mc-enabled')?.checked !== false,
        phoneNumberId: byId('mc-phone-number-id')?.value?.trim() || '',
        wabaId: byId('mc-waba-id')?.value?.trim() || '',
        verifyToken: byId('mc-verify-token')?.value?.trim() || 'omnisix_meta_verify_2026',
        token: byId('mc-token')?.value?.trim() || '',
        appSecret: byId('mc-app-secret')?.value?.trim() || '',
        verifyNow: true
      };
      const res = await fetch('/api/meta-cloud/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showFeedback('mc-save-feedback', false, data?.error || 'Failed to save Meta Cloud config.');
        return;
      }
      const cfg = data.config || {};
      if (byId('mc-token') && cfg.token !== undefined) byId('mc-token').value = cfg.token;
      if (byId('mc-app-secret') && cfg.appSecret !== undefined) byId('mc-app-secret').value = cfg.appSecret;
      setStatusPill(cfg, data.verification);
      syncSettingsTabInputs(cfg);

      if (data.verification) {
        if (data.verification.ok) {
          showFeedback('mc-save-feedback', true, `Connected & Verified: ${data.verification.verifiedName || 'Meta WhatsApp'} (${data.verification.displayPhoneNumber || cfg.phoneNumberId})`);
        } else {
          showFeedback('mc-save-feedback', false, `Settings saved, but Meta Graph API verification returned: ${data.verification.error}`);
        }
      } else {
        showFeedback('mc-save-feedback', true, 'Meta Cloud API configuration saved securely.');
      }
    } catch (e) {
      showFeedback('mc-save-feedback', false, 'Save error: ' + (e?.message || 'Network error'));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = orig; }
    }
  }

  async function testConnection() {
    const btn = byId('mc-btn-test');
    const orig = btn ? btn.textContent : 'Test Connection';
    if (btn) { btn.disabled = true; btn.textContent = 'Testing Meta API...'; }
    try {
      const res = await fetch('/api/meta-cloud/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumberId: byId('mc-phone-number-id')?.value?.trim() || '',
          token: byId('mc-token')?.value?.trim() || ''
        })
      });
      const data = await res.json();
      const v = data?.verification;
      if (data.ok && v && v.ok) {
        setStatusPill({ enabled: true, phoneNumberId: v.id, hasToken: true, verifiedInfo: v, graphVersion: v.graphVersion }, v);
        showFeedback('mc-save-feedback', true, `Verified via Meta ${v.graphVersion || 'v22.0'}: ${v.verifiedName || 'WhatsApp Business'} (${v.displayPhoneNumber || v.id}) · Quality: ${v.qualityRating || 'GREEN'}`);
      } else {
        showFeedback('mc-save-feedback', false, v?.error || data?.error || 'Meta verification failed. Check Phone Number ID & Token.');
      }
    } catch (e) {
      showFeedback('mc-save-feedback', false, 'Test error: ' + (e?.message || 'Network error'));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = orig; }
    }
  }

  async function sendTestMessage() {
    const btn = byId('mc-btn-send-test');
    const orig = btn ? btn.textContent : 'Send Test WhatsApp Message';
    const toPhone = byId('mc-test-phone')?.value?.trim() || '';
    const message = byId('mc-test-message')?.value?.trim() || '';
    if (!toPhone) {
      showFeedback('mc-test-feedback', false, 'Enter a valid recipient WhatsApp number first (e.g. 0771234567).');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = 'Sending via Meta Graph API...'; }
    try {
      const res = await fetch('/api/meta-cloud/send-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toPhone,
          message,
          phoneNumberId: byId('mc-phone-number-id')?.value?.trim() || '',
          token: byId('mc-token')?.value?.trim() || ''
        })
      });
      const data = await res.json();
      if (data.ok) {
        showFeedback('mc-test-feedback', true, `Delivered to +${data.to} via Meta Cloud API! Message ID: ${data.id || 'accepted'}`);
      } else {
        showFeedback('mc-test-feedback', false, data?.error || 'Meta API rejected the test message.');
      }
    } catch (e) {
      showFeedback('mc-test-feedback', false, 'Send error: ' + (e?.message || 'Network error'));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = orig; }
    }
  }

  function copyField(inputId, label) {
    const val = byId(inputId)?.value || '';
    if (!val) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(() => {
        if (typeof window.showToast === 'function') window.showToast(`${label} copied!`, 'success');
      }).catch(() => {});
    }
  }

  function generateVerifyToken() {
    const rand = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
    const input = byId('mc-verify-token');
    if (input) input.value = `omnisix_meta_${rand}`;
  }

  let syncedTemplates = [];

  async function syncTemplates() {
    const btn = byId('mc-btn-sync-tpl');
    const orig = btn ? btn.textContent : 'Sync Meta Templates';
    if (btn) { btn.disabled = true; btn.textContent = 'Syncing from Meta...'; }
    try {
      const res = await fetch('/api/meta-cloud/templates');
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showFeedback('mc-tpl-feedback', false, data?.error || 'Failed to sync Meta templates. Save WABA ID & Token first.');
        return;
      }
      syncedTemplates = Array.isArray(data.templates) ? data.templates : [];
      const sel = byId('mc-tpl-select');
      if (sel) {
        sel.innerHTML = '';
        if (syncedTemplates.length === 0) {
          const opt = document.createElement('option');
          opt.value = 'hello_world';
          opt.dataset.lang = 'en_US';
          opt.dataset.body = 'Default hello_world template';
          opt.textContent = 'hello_world (en_US)';
          sel.appendChild(opt);
        } else {
          syncedTemplates.forEach((t) => {
            const opt = document.createElement('option');
            opt.value = t.name;
            opt.dataset.lang = t.language || 'en_US';
            opt.dataset.body = t.bodyText || '';
            opt.dataset.vars = String(t.variableCount || 0);
            opt.textContent = `${t.name} (${t.language} · ${t.status})`;
            sel.appendChild(opt);
          });
        }
        onTemplateSelect();
      }
      showFeedback('mc-tpl-feedback', true, `Synced ${syncedTemplates.length} official template(s) from Meta WABA!`);
    } catch (e) {
      showFeedback('mc-tpl-feedback', false, 'Template sync error: ' + (e?.message || 'Network error'));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = orig; }
    }
  }

  function onTemplateSelect() {
    const sel = byId('mc-tpl-select');
    if (!sel || !sel.selectedOptions || !sel.selectedOptions[0]) return;
    const opt = sel.selectedOptions[0];
    if (byId('mc-tpl-lang') && opt.dataset.lang) byId('mc-tpl-lang').value = opt.dataset.lang;
    if (byId('mc-tpl-preview')) {
      byId('mc-tpl-preview').textContent = 'Template Preview: ' + (opt.dataset.body || opt.value);
    }
  }

  async function sendTemplateMessage() {
    const btn = byId('mc-btn-send-tpl');
    const orig = btn ? btn.textContent : 'Send Approved Template';
    const to = byId('mc-tpl-phone')?.value?.trim() || '';
    const templateName = byId('mc-tpl-select')?.value?.trim() || '';
    const languageCode = byId('mc-tpl-lang')?.value?.trim() || 'en_US';
    const rawVars = byId('mc-tpl-vars')?.value?.trim() || '';
    const headerImageUrl = byId('mc-tpl-header-img')?.value?.trim() || '';
    if (!to) {
      showFeedback('mc-tpl-feedback', false, 'Enter recipient WhatsApp number first.');
      return;
    }
    const bodyParameters = rawVars ? rawVars.split(',').map((s) => s.trim()).filter(Boolean) : [];
    if (btn) { btn.disabled = true; btn.textContent = 'Sending Template...'; }
    try {
      const res = await fetch('/api/meta-cloud/send-template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, templateName, languageCode, bodyParameters, headerImageUrl })
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        showFeedback('mc-tpl-feedback', true, `Template "${templateName}" delivered! Message ID: ${data.id || 'accepted'}`);
      } else {
        showFeedback('mc-tpl-feedback', false, data?.error || 'Meta rejected the template send.');
      }
    } catch (e) {
      showFeedback('mc-tpl-feedback', false, 'Template send error: ' + (e?.message || 'Network error'));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = orig; }
    }
  }

  global.MetaCloudUI = {
    loadConfig,
    saveConfig,
    testConnection,
    sendTestMessage,
    syncTemplates,
    onTemplateSelect,
    sendTemplateMessage,
    copyField,
    generateVerifyToken
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      const root = byId('meta-cloud-hub-root');
      if (root) renderHub(root);
    });
  } else {
    const root = byId('meta-cloud-hub-root');
    if (root) renderHub(root);
  }
})(typeof window !== 'undefined' ? window : globalThis);
