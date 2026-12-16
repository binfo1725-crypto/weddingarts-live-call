/* ═══════════════════════════════════════════════════════════════════════════
   OmniSix AI — Granular Delivery, Courier/COD & Bank Deposit Editor
   Shared across Admin Panel & Customer Portal for manual per-store editing.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  if (window.__omniSixDeliverySettingsUiLoaded) return;
  window.__omniSixDeliverySettingsUiLoaded = true;

  function injectStyles() {
    if (document.getElementById('omnisix-delivery-ui-styles')) return;
    const style = document.createElement('style');
    style.id = 'omnisix-delivery-ui-styles';
    style.textContent = `
      .ds-card {
        background: #0d1017;
        border: 1px solid rgba(16, 185, 129, 0.24);
        border-radius: 12px;
        padding: 14px;
        margin-top: 12px;
        box-sizing: border-box;
      }
      .ds-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 10px;
      }
      .ds-title {
        margin: 0;
        font-size: 0.88rem;
        font-weight: 700;
        color: #f4f4f5;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .ds-mode-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 12px;
      }
      .ds-pill-btn {
        background: #141923;
        border: 1px solid rgba(255, 255, 255, 0.12);
        color: #cbd5e1;
        border-radius: 8px;
        padding: 6px 10px;
        font-size: 0.74rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .ds-pill-btn:hover {
        border-color: rgba(16, 185, 129, 0.5);
        color: #fff;
      }
      .ds-pill-btn.active {
        background: rgba(16, 185, 129, 0.18);
        border-color: #10b981;
        color: #34d399;
      }
      .ds-checks-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
        gap: 8px;
        margin-bottom: 12px;
      }
      .ds-check-item {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #121620;
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 9px;
        padding: 8px 10px;
        cursor: pointer;
        font-size: 0.76rem;
        font-weight: 600;
        color: #e4e4e7;
        user-select: none;
      }
      .ds-check-item input {
        accent-color: #10b981;
        width: 16px;
        height: 16px;
        margin: 0;
        flex-shrink: 0;
      }
      .ds-fees-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        margin-bottom: 10px;
      }
      @media (max-width: 560px) {
        .ds-fees-grid {
          grid-template-columns: 1fr;
        }
      }
      .ds-field {
        margin-bottom: 10px;
      }
      .ds-label {
        display: block;
        font-size: 0.72rem;
        font-weight: 600;
        color: #94a3b8;
        margin-bottom: 4px;
      }
      .ds-input,
      .ds-textarea {
        width: 100%;
        box-sizing: border-box;
        background: #141923;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 8px;
        color: #f8fafc;
        padding: 7px 10px;
        font-size: 0.8rem;
        font-family: inherit;
      }
      .ds-textarea {
        min-height: 68px;
        resize: vertical;
      }
      .ds-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }
      .ds-status-hint {
        font-size: 0.73rem;
        color: #94a3b8;
      }
      .ds-save-btn {
        background: #10b981;
        color: #042f1e;
        border: none;
        border-radius: 8px;
        padding: 8px 14px;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
      }
      .ds-save-btn:hover {
        background: #059669;
        color: #fff;
      }
      html[data-pro-theme="light"] .ds-card {
        background: #f8fafc;
        border-color: #cbd5e1;
      }
      html[data-pro-theme="light"] .ds-title,
      html[data-pro-theme="light"] .ds-check-item {
        color: #0f172a;
      }
      html[data-pro-theme="light"] .ds-check-item,
      html[data-pro-theme="light"] .ds-pill-btn,
      html[data-pro-theme="light"] .ds-input,
      html[data-pro-theme="light"] .ds-textarea {
        background: #ffffff;
        border-color: #cbd5e1;
        color: #0f172a;
      }
    `;
    document.head.appendChild(style);
  }

  function updateModePillsAndHints() {
    const masterEl = document.getElementById('setting-delivery-details');
    const codEl = document.getElementById('setting-courier-cod-enabled');
    const bankEl = document.getElementById('setting-bank-deposit-enabled');
    const feesEl = document.getElementById('setting-delivery-fees-visible');
    const addrEl = document.getElementById('setting-address-collection-enabled');
    const hintEl = document.getElementById('ds-live-mode-hint');
    const bankWrap = document.getElementById('ds-bank-details-wrap');
    const feesWrap = document.getElementById('ds-fees-section-wrap');

    const masterOn = masterEl ? masterEl.checked : true;
    const codOn = masterOn && (codEl ? codEl.checked : true);
    const bankOn = masterOn && (bankEl ? bankEl.checked : true);
    const feesOn = masterOn && (feesEl ? feesEl.checked : true);

    let activePreset = 'none';
    if (codOn && bankOn) activePreset = 'both';
    else if (codOn) activePreset = 'courier_cod';
    else if (bankOn) activePreset = 'bank_deposit';

    document.querySelectorAll('.ds-pill-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-ds-mode') === activePreset);
    });

    if (bankWrap) bankWrap.style.opacity = bankOn ? '1' : '0.45';
    if (feesWrap) feesWrap.style.opacity = (codOn && feesOn) ? '1' : '0.45';

    if (hintEl) {
      if (!masterOn || (!codOn && !bankOn)) {
        hintEl.textContent = '⏸️ Delivery & Payment OFF — Orders refer directly to Owner WhatsApp.';
      } else if (codOn && bankOn) {
        hintEl.textContent = '🟢 Courier (COD) + Bank Deposit දෙකම සක්‍රීයයි.';
      } else if (codOn) {
        hintEl.textContent = '🚚 Courier / Cash on Delivery (COD) පමණක් සක්‍රීයයි.';
      } else {
        hintEl.textContent = '🏦 Bank Deposit / Bank Transfer පමණක් සක්‍රීයයි.';
      }
    }

    if (addrEl && !masterOn) {
      addrEl.parentElement && (addrEl.parentElement.style.opacity = '0.5');
    } else if (addrEl && addrEl.parentElement) {
      addrEl.parentElement.style.opacity = '1';
    }
  }

  function applyDeliveryModePreset(mode) {
    const masterEl = document.getElementById('setting-delivery-details');
    const codEl = document.getElementById('setting-courier-cod-enabled');
    const bankEl = document.getElementById('setting-bank-deposit-enabled');
    const feesEl = document.getElementById('setting-delivery-fees-visible');
    const addrEl = document.getElementById('setting-address-collection-enabled');

    if (mode === 'none') {
      if (masterEl) masterEl.checked = false;
      if (codEl) codEl.checked = false;
      if (bankEl) bankEl.checked = false;
      if (typeof window.syncDeliveryDetailsUi === 'function') window.syncDeliveryDetailsUi(false);
    } else if (mode === 'courier_cod') {
      if (masterEl) masterEl.checked = true;
      if (codEl) codEl.checked = true;
      if (bankEl) bankEl.checked = false;
      if (feesEl) feesEl.checked = true;
      if (addrEl) addrEl.checked = true;
      if (typeof window.syncDeliveryDetailsUi === 'function') window.syncDeliveryDetailsUi(true);
    } else if (mode === 'bank_deposit') {
      if (masterEl) masterEl.checked = true;
      if (codEl) codEl.checked = false;
      if (bankEl) bankEl.checked = true;
      if (typeof window.syncDeliveryDetailsUi === 'function') window.syncDeliveryDetailsUi(true);
    } else {
      if (masterEl) masterEl.checked = true;
      if (codEl) codEl.checked = true;
      if (bankEl) bankEl.checked = true;
      if (feesEl) feesEl.checked = true;
      if (addrEl) addrEl.checked = true;
      if (typeof window.syncDeliveryDetailsUi === 'function') window.syncDeliveryDetailsUi(true);
    }
    updateModePillsAndHints();
  }

  function renderDeliveryEditor() {
    injectStyles();
    const root = document.getElementById('delivery-settings-editor-root');
    if (!root || (root.dataset.rendered === '1' && root.querySelector('.ds-card'))) return;
    root.dataset.rendered = '1';

    root.innerHTML = `
      <div class="ds-card">
        <div class="ds-head">
          <h4 class="ds-title">🚚 Courier / Bank Deposit &amp; Delivery Details Editor</h4>
        </div>

        <div class="ds-mode-pills">
          <button type="button" class="ds-pill-btn" data-ds-mode="both">🚚 + 🏦 Courier (COD) &amp; Bank Deposit</button>
          <button type="button" class="ds-pill-btn" data-ds-mode="courier_cod">🚚 Courier / COD Only</button>
          <button type="button" class="ds-pill-btn" data-ds-mode="bank_deposit">🏦 Bank Deposit Only</button>
          <button type="button" class="ds-pill-btn" data-ds-mode="none">📞 All OFF (Owner Direct)</button>
        </div>

        <div class="ds-checks-grid">
          <label class="ds-check-item">
            <input type="checkbox" id="setting-courier-cod-enabled" checked>
            <span>🚚 Courier / Cash on Delivery (COD)</span>
          </label>
          <label class="ds-check-item">
            <input type="checkbox" id="setting-bank-deposit-enabled" checked>
            <span>🏦 Bank Deposit / Transfer</span>
          </label>
          <label class="ds-check-item">
            <input type="checkbox" id="setting-delivery-fees-visible" checked>
            <span>💰 Show Delivery Fees</span>
          </label>
          <label class="ds-check-item">
            <input type="checkbox" id="setting-address-collection-enabled" checked>
            <span>📍 Collect Name &amp; Address</span>
          </label>
        </div>

        <div id="ds-fees-section-wrap" class="ds-fees-grid">
          <div>
            <label class="ds-label">Colombo Fee (Rs.)</label>
            <input type="number" id="setting-delivery-fee-colombo" class="ds-input" min="0" value="350">
          </div>
          <div>
            <label class="ds-label">Suburbs Fee (Rs.)</label>
            <input type="number" id="setting-delivery-fee-suburbs" class="ds-input" min="0" value="400">
          </div>
          <div>
            <label class="ds-label">Outstation Fee (Rs.)</label>
            <input type="number" id="setting-delivery-fee-outstation" class="ds-input" min="0" value="450">
          </div>
        </div>

        <div class="ds-field">
          <label class="ds-label">🚚 Delivery Policy / Courier Timeframe (Manually Editable)</label>
          <input type="text" id="setting-delivery-policy-text" class="ds-input" placeholder="උදා: දිවයින පුරා දින 2-3ක් ඇතුළත කුරියර් මගින් ගෙදරටම ගෙන්වා ගත හැක.">
        </div>

        <div id="ds-bank-details-wrap" class="ds-field">
          <label class="ds-label">🏦 Bank Deposit / Account Details (Manually Editable)</label>
          <textarea id="setting-bank-deposit-details" class="ds-textarea" placeholder="Bank: Commercial Bank&#10;Account No: 8001234567&#10;Name: Store Name&#10;Branch: Colombo"></textarea>
        </div>

        <div class="ds-field" style="margin-bottom:0;">
          <label class="ds-label">📝 Custom Delivery / Order Note for AI (Optional)</label>
          <input type="text" id="setting-custom-delivery-note" class="ds-input" placeholder="උදා: Orders confirm වීමට පෙර advance Rs. 500 deposit කළ යුතුය / Free delivery over Rs. 5,000">
        </div>

        <div class="ds-footer">
          <span id="ds-live-mode-hint" class="ds-status-hint">🟢 Courier (COD) + Bank Deposit දෙකම සක්‍රීයයි.</span>
          <button type="button" id="ds-quick-save-btn" class="ds-save-btn">💾 Save Delivery &amp; Payment Details</button>
        </div>
      </div>
    `;

    root.querySelectorAll('.ds-pill-btn').forEach((btn) => {
      btn.onclick = () => applyDeliveryModePreset(btn.getAttribute('data-ds-mode'));
    });

    ['setting-courier-cod-enabled', 'setting-bank-deposit-enabled', 'setting-delivery-fees-visible', 'setting-address-collection-enabled'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', () => {
          const masterEl = document.getElementById('setting-delivery-details');
          const codEl = document.getElementById('setting-courier-cod-enabled');
          const bankEl = document.getElementById('setting-bank-deposit-enabled');
          if (masterEl && codEl && bankEl) {
            if (codEl.checked || bankEl.checked) {
              masterEl.checked = true;
            } else {
              masterEl.checked = false;
            }
          }
          updateModePillsAndHints();
        });
      }
    });

    const masterEl = document.getElementById('setting-delivery-details');
    if (masterEl && !masterEl.__dsBound) {
      masterEl.__dsBound = true;
      masterEl.addEventListener('change', updateModePillsAndHints);
    }

    const saveBtn = document.getElementById('ds-quick-save-btn');
    if (saveBtn) {
      saveBtn.onclick = async () => {
        const origLabel = saveBtn.textContent;
        saveBtn.disabled = true;
        saveBtn.textContent = '⏳ Saving...';
        try {
          const payload = window.collectDeliverySettingsPayload();
          const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          const data = await res.json();
          if (data && data.ok) {
            if (typeof window.syncDeliveryDetailsUi === 'function') {
              window.syncDeliveryDetailsUi(payload.isDeliveryDetailsEnabled);
            }
            if (typeof window.showToast === 'function') {
              window.showToast('✅ Delivery & Payment Details saved!', 'success');
            }
          } else if (typeof window.showToast === 'function') {
            window.showToast('❌ ' + (data?.error || 'Save failed'), 'error');
          }
        } catch (err) {
          if (typeof window.showToast === 'function') {
            window.showToast('❌ Error: ' + err.message, 'error');
          }
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = origLabel;
        }
      };
    }

    updateModePillsAndHints();
  }

  window.populateDeliverySettingsUI = function (settings, biz) {
    renderDeliveryEditor();
    const s = settings || {};
    const b = biz || {};
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = val !== false; };
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val != null ? String(val) : ''; };

    setChk('setting-delivery-details', s.isDeliveryDetailsEnabled !== false);
    setChk('setting-courier-cod-enabled', s.isCourierCodEnabled !== false);
    setChk('setting-bank-deposit-enabled', s.isBankDepositEnabled !== false);
    setChk('setting-delivery-fees-visible', s.isDeliveryFeesVisible !== false);
    setChk('setting-address-collection-enabled', s.isAddressCollectionEnabled !== false);

    setVal('setting-delivery-fee-colombo', s.deliveryFeeColombo ?? 350);
    setVal('setting-delivery-fee-suburbs', s.deliveryFeeSuburbs ?? 400);
    setVal('setting-delivery-fee-outstation', s.deliveryFeeOutstation ?? 450);
    setVal('setting-delivery-policy-text', s.deliveryPolicyText || b.deliveryPolicy || '');
    setVal('setting-bank-deposit-details', s.bankDepositDetails || b.bankDetails || '');
    setVal('setting-custom-delivery-note', s.customDeliveryNote || '');
    updateModePillsAndHints();
  };

  window.collectDeliverySettingsPayload = function () {
    renderDeliveryEditor();
    const getChk = (id, def = true) => { const el = document.getElementById(id); return el ? Boolean(el.checked) : def; };
    const getVal = (id) => { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
    const getNum = (id, def) => {
      const el = document.getElementById(id);
      const n = el ? Number(el.value) : NaN;
      return Number.isFinite(n) && n >= 0 ? n : def;
    };

    const masterOn = getChk('setting-delivery-details', true);
    const codOn = getChk('setting-courier-cod-enabled', true);
    const bankOn = getChk('setting-bank-deposit-enabled', true);

    return {
      isDeliveryDetailsEnabled: masterOn && (codOn || bankOn),
      isCourierCodEnabled: codOn,
      isBankDepositEnabled: bankOn,
      isDeliveryFeesVisible: getChk('setting-delivery-fees-visible', true),
      isAddressCollectionEnabled: getChk('setting-address-collection-enabled', true),
      deliveryFeeColombo: getNum('setting-delivery-fee-colombo', 350),
      deliveryFeeSuburbs: getNum('setting-delivery-fee-suburbs', 400),
      deliveryFeeOutstation: getNum('setting-delivery-fee-outstation', 450),
      deliveryPolicyText: getVal('setting-delivery-policy-text'),
      bankDepositDetails: getVal('setting-bank-deposit-details'),
      customDeliveryNote: getVal('setting-custom-delivery-note')
    };
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderDeliveryEditor);
  } else {
    renderDeliveryEditor();
  }
})();
