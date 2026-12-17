// OmniSix AI — Commercial SaaS Power UI (Admin & Client Portal)
// Powers:
// 1. Portal Bank Slip Upload + Gemini Vision Auto-Check in Plan Upgrade Modal
// 2. Admin 1-Click Subscription Renewal & Bank Slip Approval Queue (+30d / +365d + Slip Viewer)
// 3. Native Mobile & Desktop Web Push Background Alerts (VAPID Subscribe / Test / Unsubscribe)
// 4. 1-Click Per-Store Full Backup (.json), Restore/Merge, and Admin 1-Click Store Clone

(function (global) {
  'use strict';

  const isAdminPage = /\/admin|\/super-admin|\/dashboard/i.test(location.pathname);

  function byId(id) {
    return document.getElementById(id);
  }

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg, kind) {
    if (typeof global.showToast === 'function') {
      global.showToast(msg, kind || 'success');
    } else {
      alert(msg);
    }
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read selected file'));
      reader.readAsDataURL(file);
    });
  }

  // ─── 1. Portal Plan Upgrade Modal Bank Slip Upload Enhancement ─────────────
  function enhancePortalUpgradeModal() {
    const modal = byId('modal-upgrade-request');
    if (!modal || modal.dataset.powerUpgraded === '1') return;
    const form = modal.querySelector('form');
    if (!form) return;
    modal.dataset.powerUpgraded = '1';

    const extraWrap = document.createElement('div');
    extraWrap.innerHTML = `
      <div style="margin-bottom:12px;">
        <label style="font-size:0.75rem;color:#94a3b8;display:block;margin-bottom:4px;">Billing Period (කාල සීමාව):</label>
        <select id="upgrade-duration-days" style="width:100%;background:#07080c;border:1px solid rgba(255,255,255,0.16);color:#fff;padding:8px 12px;border-radius:8px;font-size:0.85rem;">
          <option value="30" selected>30 Days — Monthly Subscription</option>
          <option value="90">90 Days — 3 Months</option>
          <option value="365">365 Days — 1 Year (Save 2 Months!)</option>
        </select>
      </div>
      <div style="margin-bottom:14px;">
        <label style="font-size:0.75rem;color:#34d399;font-weight:700;display:block;margin-bottom:4px;">Upload Bank Transfer Receipt / Slip (Gemini Vision AI Auto-Verify):</label>
        <input type="file" id="upgrade-slip-file" accept="image/*" style="width:100%;background:#07080c;border:1px dashed rgba(16,185,129,0.45);color:#cbd5e1;padding:8px 10px;border-radius:8px;font-size:0.8rem;" />
      </div>
    `;
    const submitRow = form.lastElementChild;
    form.insertBefore(extraWrap, submitRow);

    global.submitUpgradeRequest = async function (e) {
      if (e) e.preventDefault();
      const planId = byId('upgrade-plan-id')?.value || 'pro';
      const clientPhone = byId('upgrade-client-phone')?.value?.trim() || '';
      const notes = byId('upgrade-notes')?.value?.trim() || '';
      const durationDays = parseInt(byId('upgrade-duration-days')?.value || '30', 10) || 30;
      const slipInput = byId('upgrade-slip-file');
      const submitBtn = form.querySelector('button[type="submit"]');
      const origTxt = submitBtn ? submitBtn.textContent : 'Submit Upgrade Request';

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Uploading & AI Verifying...';
      }
      try {
        let slipDataUrl = '';
        let slipMimeType = '';
        if (slipInput && slipInput.files && slipInput.files[0]) {
          slipMimeType = slipInput.files[0].type || 'image/jpeg';
          slipDataUrl = await readFileAsDataUrl(slipInput.files[0]);
        }
        const res = await fetch('/api/subscription/request-upgrade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId, clientPhone, notes, durationDays, slipDataUrl, slipMimeType })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data?.error || 'Failed to submit upgrade request');
        }
        toast(data.message || 'Upgrade request submitted!', 'success');
        if (typeof global.closeUpgradeRequestModal === 'function') global.closeUpgradeRequestModal();
      } catch (err) {
        toast(err.message || 'Upgrade request error', 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = origTxt;
        }
      }
    };
  }

  // ─── 2. Admin Subscription Renewals & Bank Slips 1-Click Approval Queue ────
  function injectAdminRenewalQueue() {
    if (!isAdminPage) return;
    const licSection = byId('tab-licenses');
    if (!licSection || byId('admin-sub-requests-card')) return;

    const card = document.createElement('div');
    card.id = 'admin-sub-requests-card';
    card.style.cssText = 'background:#0c0c10;border:1px solid rgba(16,185,129,0.28);border-radius:14px;padding:16px 18px;margin-bottom:20px;';
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-size:0.96rem;font-weight:800;color:#f8fafc;">💰 SaaS Plan Renewals &amp; Bank Slips Approval Queue</span>
          <span id="admin-sub-pending-badge" style="font-size:0.72rem;font-weight:800;padding:3px 9px;border-radius:999px;background:rgba(16,185,129,0.16);color:#34d399;border:1px solid rgba(16,185,129,0.34);">0 Pending</span>
        </div>
        <button type="button" class="btn-secondary" onclick="window.SaasPowerUI.loadSubscriptionQueue()" style="padding:6px 12px;font-size:0.78rem;">Refresh Queue</button>
      </div>
      <div id="admin-sub-requests-list" style="font-size:0.82rem;color:#94a3b8;">Loading subscription requests...</div>
    `;
    licSection.insertBefore(card, licSection.firstElementChild);

    // Also add Clone Store quick bar inside Stores Hub (#tab-stores)
    const storesSec = byId('tab-stores');
    if (storesSec && !byId('admin-clone-store-bar')) {
      const cloneBar = document.createElement('div');
      cloneBar.id = 'admin-clone-store-bar';
      cloneBar.style.cssText = 'background:#0c0c10;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:12px 15px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;';
      cloneBar.innerHTML = `
        <div style="font-size:0.82rem;color:#cbd5e1;">
          <strong>🧬 1-Click Store Cloner:</strong> දැනට සකසා ඇති Active Store එකේ Dataset, Products, AI Settings සහ Working Hours නව Client Store එකකට තත්පරයෙන් Clone කරන්න.
        </div>
        <button type="button" class="btn-secondary" onclick="window.SaasPowerUI.promptCloneActiveStore()" style="padding:7px 14px;font-size:0.8rem;border-color:rgba(16,185,129,0.4);color:#34d399;">🧬 Clone Active Store</button>
      `;
      storesSec.insertBefore(cloneBar, storesSec.firstElementChild);
    }
  }

  async function loadSubscriptionQueue() {
    if (!isAdminPage) return;
    injectAdminRenewalQueue();
    const listEl = byId('admin-sub-requests-list');
    const badgeEl = byId('admin-sub-pending-badge');
    if (!listEl) return;

    try {
      const res = await fetch('/api/admin/subscription-requests');
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.ok) return;
      const reqs = Array.isArray(data.requests) ? data.requests : [];
      const pendingCount = reqs.filter((r) => r.status === 'Pending').length;
      if (badgeEl) {
        badgeEl.textContent = `${pendingCount} Pending`;
        badgeEl.style.background = pendingCount > 0 ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.14)';
        badgeEl.style.color = pendingCount > 0 ? '#fbbf24' : '#34d399';
      }

      if (reqs.length === 0) {
        listEl.innerHTML = `<div style="padding:10px 0;color:#64748b;">No plan upgrade or renewal requests yet.</div>`;
        return;
      }

      listEl.innerHTML = reqs.slice(0, 15).map((r) => {
        const vv = r.visionVerification;
        const aiTag = vv
          ? (vv.isBankSlip
              ? `<span style="color:#34d399;font-weight:700;">🤖 AI Verified Slip: ${escHtml(vv.bankName)} Rs.${Number(vv.amount || 0).toLocaleString()} (Ref: ${escHtml(vv.referenceNumber)})</span>`
              : `<span style="color:#fbbf24;">⚠️ AI Unverified Image</span>`)
          : (r.hasSlip ? `<span style="color:#38bdf8;">📎 Slip Attached</span>` : `<span style="color:#64748b;">No slip uploaded</span>`);
        const statusColor = r.status === 'Approved' ? '#34d399' : (r.status === 'Rejected' ? '#fda4af' : '#fbbf24');

        return `
          <div style="border-top:1px solid rgba(255,255,255,0.06);padding:11px 0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <div>
              <div style="font-weight:700;color:#f1f5f9;">
                ${escHtml(r.storeName || r.businessId)} → <span style="color:#34d399;">${escHtml(r.planName)}</span> (${Number(r.durationDays || 30)}d)
                <span style="margin-left:8px;font-size:0.72rem;color:${statusColor};">[${escHtml(r.status)}]</span>
              </div>
              <div style="font-size:0.76rem;color:#94a3b8;margin-top:3px;">
                📞 ${escHtml(r.clientPhone || 'N/A')} · ${aiTag} ${r.notes ? ' · 📝 ' + escHtml(r.notes) : ''}
              </div>
            </div>
            <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap;">
              ${r.hasSlip ? `<button type="button" class="btn-secondary" onclick="window.SaasPowerUI.viewRenewalSlip('${escHtml(r.id)}')" style="padding:5px 10px;font-size:0.75rem;">👁️ View Slip</button>` : ''}
              ${r.status === 'Pending' ? `
                <button type="button" class="btn-primary" onclick="window.SaasPowerUI.approveRenewal('${escHtml(r.id)}', ${Number(r.durationDays || 30)})" style="padding:6px 12px;font-size:0.76rem;">✅ Approve (+${Number(r.durationDays || 30)}d)</button>
                <button type="button" class="btn-secondary" onclick="window.SaasPowerUI.rejectRenewal('${escHtml(r.id)}')" style="padding:5px 10px;font-size:0.75rem;color:#fda4af;">✕ Reject</button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');
    } catch (_) {}
  }

  async function viewRenewalSlip(reqId) {
    try {
      const res = await fetch(`/api/admin/subscription-requests/${encodeURIComponent(reqId)}/slip`);
      const data = await res.json();
      if (!res.ok || !data.ok || !data.slipDataUrl) {
        toast(data?.error || 'Slip not available', 'error');
        return;
      }
      const safeDataUrl = String(data.slipDataUrl || '').trim();
      if (!/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(safeDataUrl)) {
        toast('Invalid or unsafe bank slip image format', 'error');
        return;
      }
      const win = window.open('', '_blank', 'width=640,height=780');
      if (win) {
        try { win.opener = null; } catch (_) {}
        const doc = win.document;
        doc.title = `Bank Slip ${String(reqId || '')}`;
        doc.body.setAttribute('style', 'margin:0;background:#09090b;color:#fff;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;padding:16px;');
        doc.body.textContent = '';
        const h3 = doc.createElement('h3');
        h3.style.margin = '0 0 12px';
        h3.textContent = `Bank Transfer Receipt (${String(reqId || '')})`;
        const img = doc.createElement('img');
        img.src = safeDataUrl;
        img.alt = 'Bank Transfer Receipt';
        img.setAttribute('style', 'max-width:100%;border-radius:10px;border:1px solid #27272a;');
        doc.body.appendChild(h3);
        doc.body.appendChild(img);
      }
    } catch (e) {
      toast('Error opening slip: ' + e.message, 'error');
    }
  }

  async function approveRenewal(reqId, defaultDays) {
    const daysInput = prompt('Activate & extend store license by how many days?', String(defaultDays || 30));
    if (!daysInput) return;
    const durationDays = parseInt(daysInput, 10) || 30;
    try {
      const res = await fetch(`/api/admin/subscription-requests/${encodeURIComponent(reqId)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ durationDays })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        toast(data?.error || 'Approval failed', 'error');
        return;
      }
      toast(`Approved! License ${data.license?.key || ''} extended by ${durationDays} days & WhatsApp receipt sent.`, 'success');
      loadSubscriptionQueue();
      if (typeof global.loadLicenses === 'function') global.loadLicenses();
      if (typeof global.loadBusinesses === 'function') global.loadBusinesses();
    } catch (e) {
      toast('Approve error: ' + e.message, 'error');
    }
  }

  async function rejectRenewal(reqId) {
    const reason = prompt('Reason for rejecting this request (optional):', '');
    if (reason === null) return;
    try {
      const res = await fetch(`/api/admin/subscription-requests/${encodeURIComponent(reqId)}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason })
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        toast('Request rejected.', 'success');
        loadSubscriptionQueue();
      }
    } catch (_) {}
  }

  async function promptCloneActiveStore() {
    const newName = prompt('අලුතින් සාදන Clone Store එකේ නම ඇතුළත් කරන්න (New Store Name):');
    if (!newName || !newName.trim()) return;
    const newPhone = prompt('නව Store Owner ගේ WhatsApp දුරකථන අංකය (Optional, e.g. 0771234567):', '') || '';
    try {
      const res = await fetch('/api/admin/store/clone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newName: newName.trim(), newPhone: newPhone.trim(), planTier: 'pro' })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        toast(data?.error || 'Store clone failed', 'error');
        return;
      }
      toast(`Cloned "${data.business.name}" (${data.stats?.productsRestored || 0} products copied)!`, 'success');
      if (typeof global.loadBusinesses === 'function') global.loadBusinesses();
    } catch (e) {
      toast('Clone error: ' + e.message, 'error');
    }
  }

  // ─── 3 & 4. Settings Card: Web Push Notifications + 1-Click Store Backup ──
  function injectSettingsPowerCard() {
    const settingsSec = byId('tab-settings');
    if (!settingsSec || byId('saas-power-settings-card')) return;

    const card = document.createElement('div');
    card.id = 'saas-power-settings-card';
    card.style.cssText = 'background:#0c0c10;border:1px solid rgba(16,185,129,0.26);border-radius:14px;padding:18px;margin-top:20px;';
    card.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:18px;">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <span style="font-size:0.93rem;font-weight:800;color:#f8fafc;">🔔 Native Background Push Alerts</span>
            <span id="sp-push-badge" style="font-size:0.72rem;font-weight:700;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,0.07);color:#94a3b8;">Checking...</span>
          </div>
          <p style="font-size:0.78rem;color:var(--text-secondary);line-height:1.5;margin-bottom:12px;">
            Browser එක හෝ Phone එක lock කර තිබුණද අලුත් <strong>Orders</strong>, <strong>Bank Slips</strong> සහ <strong>Human Agent</strong> පණිවිඩ Native Push Notification ලෙස ලබාගන්න.
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="sp-btn-push-enable" class="btn-primary" onclick="window.SaasPowerUI.enableWebPush()" style="padding:8px 14px;font-size:0.8rem;">Enable Push Alerts</button>
            <button type="button" class="btn-secondary" onclick="window.SaasPowerUI.testWebPush()" style="padding:8px 12px;font-size:0.8rem;">Send Test Alert</button>
          </div>
        </div>

        <div>
          <div style="font-size:0.93rem;font-weight:800;color:#f8fafc;margin-bottom:6px;">💾 1-Click Full Store Backup &amp; Restore</div>
          <p style="font-size:0.78rem;color:var(--text-secondary);line-height:1.5;margin-bottom:12px;">
            ඔබේ Store එකේ Products, Dataset, AI Settings, Working Hours, Orders සහ Contacts සියල්ලම එක click එකකින් Backup (.json) කරගන්න හෝ Restore කරන්න.
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="btn-primary" onclick="window.SaasPowerUI.downloadStoreBackup()" style="padding:8px 14px;font-size:0.8rem;">⬇ Download Store Backup</button>
            <label class="btn-secondary" style="padding:8px 12px;font-size:0.8rem;cursor:pointer;margin:0;">
              ⬆ Restore Backup (.json)
              <input type="file" accept=".json,application/json" style="display:none;" onchange="window.SaasPowerUI.restoreStoreBackupFile(this)" />
            </label>
          </div>
        </div>
      </div>
    `;
    settingsSec.appendChild(card);
    refreshPushBadge();
  }

  async function refreshPushBadge() {
    const badge = byId('sp-push-badge');
    const btn = byId('sp-btn-push-enable');
    if (!badge) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in global)) {
      badge.textContent = 'Unsupported Browser';
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        badge.textContent = 'Active on This Device';
        badge.style.background = 'rgba(16,185,129,0.16)';
        badge.style.color = '#34d399';
        if (btn) btn.textContent = 'Re-Sync Push Alerts';
      } else {
        badge.textContent = 'Off on This Device';
        badge.style.background = 'rgba(245,158,11,0.15)';
        badge.style.color = '#fbbf24';
      }
    } catch (_) {
      badge.textContent = 'Ready';
    }
  }

  async function enableWebPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in global)) {
      toast('This browser does not support Web Push notifications.', 'error');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        toast('Please allow Notification permission in your browser settings.', 'error');
        return;
      }
      const keyRes = await fetch('/api/push/vapid-public-key');
      const keyData = await keyRes.json();
      if (!keyData || !keyData.publicKey) throw new Error('VAPID public key unavailable');

      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
      });

      const saveRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON ? sub.toJSON() : sub })
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok || !saveData.ok) throw new Error(saveData?.error || 'Subscription save failed');

      await refreshPushBadge();
      toast('🔔 Native Background Push Alerts enabled on this device!', 'success');
    } catch (e) {
      toast('Push setup error: ' + e.message, 'error');
    }
  }

  async function testWebPush() {
    try {
      const res = await fetch('/api/push/test', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.ok) {
        if (data.sent > 0) {
          toast(`Test push notification sent to ${data.sent} device(s)!`, 'success');
        } else {
          toast('Click "Enable Push Alerts" on this device first.', 'error');
        }
      }
    } catch (e) {
      toast('Test push failed: ' + e.message, 'error');
    }
  }

  async function downloadStoreBackup() {
    try {
      const res = await fetch('/api/store/backup');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || 'Backup download failed');
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const fnMatch = /filename="([^"]+)"/.exec(disp);
      const fileName = fnMatch ? fnMatch[1] : `omnisix_store_backup_${new Date().toISOString().slice(0, 10)}.json`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast('💾 Store Backup downloaded!', 'success');
    } catch (e) {
      toast('Backup error: ' + e.message, 'error');
    }
  }

  async function restoreStoreBackupFile(inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !parsed.store) throw new Error('Invalid OmniSix Store Backup JSON file.');
      const replace = confirm('Merge backup into current store? Click OK to safely MERGE, or Cancel to abort.');
      if (!replace) return;

      const res = await fetch('/api/store/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup: parsed, mode: 'merge' })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data?.error || 'Restore failed');
      toast(`Restored! Products: ${data.stats?.productsRestored || 0}, Leads: ${data.stats?.leadsRestored || 0}`, 'success');
      setTimeout(() => location.reload(), 900);
    } catch (e) {
      toast('Restore failed: ' + e.message, 'error');
    } finally {
      inputEl.value = '';
    }
  }

  // ─── 5. Instant Auto-Save & Top Save Bar for AI Persona / Voice Settings ──
  let autoSaveTimer = null;
  function wireInstantAiSettingsSync() {
    const settingsSec = byId('tab-settings');
    if (!settingsSec || settingsSec.dataset.instantSyncWired === '1') return;
    settingsSec.dataset.instantSyncWired = '1';

    // Inject convenient top "Save Settings" action button beside heading
    const firstH2 = settingsSec.querySelector('h2');
    if (firstH2 && !byId('sp-top-save-settings-btn')) {
      const topBar = document.createElement('div');
      topBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:6px;';
      firstH2.parentNode.insertBefore(topBar, firstH2);
      topBar.appendChild(firstH2);

      const btnWrap = document.createElement('div');
      btnWrap.style.cssText = 'display:flex;align-items:center;gap:8px;';
      btnWrap.innerHTML = `
        <span id="sp-autosave-status" style="font-size:0.74rem;font-weight:600;color:#34d399;display:none;">✓ Synced Live</span>
        <button type="button" id="sp-top-save-settings-btn" class="btn-primary" style="padding:7px 14px;font-size:0.8rem;" onclick="const f=document.getElementById('settings-form'); if(f) f.requestSubmit();">💾 Save Settings</button>
      `;
      topBar.appendChild(btnWrap);
    }

    const coreFields = [
      'setting-ai-name',
      'setting-ai-persona',
      'setting-voice-profile',
      'setting-voice-style',
      'setting-voice-tts-quality',
      'setting-voice-reply-mode',
      'setting-lang-mode'
    ];

    const flushQuickSave = async () => {
      const payload = {};
      const nameEl = byId('setting-ai-name');
      const personaEl = byId('setting-ai-persona');
      const voiceEl = byId('setting-voice-profile');
      const styleEl = byId('setting-voice-style');
      const qualEl = byId('setting-voice-tts-quality');
      const modeEl = byId('setting-voice-reply-mode');
      const langEl = byId('setting-lang-mode');

      if (nameEl && nameEl.value.trim()) payload.aiName = nameEl.value.trim();
      if (personaEl && personaEl.value) payload.aiPersona = personaEl.value;
      if (voiceEl && voiceEl.value) payload.voiceProfile = voiceEl.value;
      if (styleEl && styleEl.value) payload.voiceStyle = styleEl.value;
      if (qualEl && qualEl.value) payload.voiceTtsQuality = qualEl.value;
      if (modeEl && modeEl.value) payload.voiceReplyMode = modeEl.value;
      if (langEl && langEl.value) payload.languageReplyMode = langEl.value;

      if (Object.keys(payload).length === 0) return;

      const badge = byId('sp-autosave-status');
      if (badge) {
        badge.style.display = 'inline';
        badge.style.color = '#38bdf8';
        badge.textContent = '⟳ Syncing...';
      }
      try {
        const res = await fetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (res.ok && data && data.ok) {
          if (payload.voiceProfile && typeof global.updateActiveVoiceBadge === 'function') {
            global.updateActiveVoiceBadge(payload.voiceProfile);
          }
          if (badge) {
            badge.style.color = '#34d399';
            badge.textContent = '✓ Live Applied';
          }
        }
      } catch (_) {
        if (badge) badge.style.display = 'none';
      }
    };

    coreFields.forEach((id) => {
      const el = byId(id);
      if (!el) return;
      el.addEventListener('change', () => {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = setTimeout(flushQuickSave, 180);
      });
    });
  }

  function init() {
    enhancePortalUpgradeModal();
    injectSettingsPowerCard();
    wireInstantAiSettingsSync();
    if (isAdminPage) {
      injectAdminRenewalQueue();
      setTimeout(loadSubscriptionQueue, 1200);
    }
  }

  global.SaasPowerUI = {
    init,
    loadSubscriptionQueue,
    viewRenewalSlip,
    approveRenewal,
    rejectRenewal,
    promptCloneActiveStore,
    enableWebPush,
    testWebPush,
    downloadStoreBackup,
    restoreStoreBackupFile
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
