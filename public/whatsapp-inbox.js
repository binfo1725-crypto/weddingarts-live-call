/* ═══════════════════════════════════════════════════════════════════════════
   OmniSix AI — WhatsApp Web & Native Mobile Inbox Controller (whatsapp-inbox.js)
   Upgrades icons, speech bubble metadata (double-ticks), avatar hues,
   composer toolbar layout, mobile full-screen active chat & overflow menu.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  if (window.__omniSixWaInboxLoaded) return;
  window.__omniSixWaInboxLoaded = true;

  const WA_SVGS = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="width:20px;height:20px;"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="currentColor" style="width:18px;height:18px;transform:translateX(1px);"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
    product: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
    zap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor" style="width:19px;height:19px;"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
    chevLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
    chevRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    doubleTick: '<svg class="wa-double-tick" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>'
  };

  function enhanceStaticChrome() {
    const inbox = document.getElementById('tab-inbox');
    if (!inbox || inbox.dataset.waEnhanced === '1') return;
    inbox.dataset.waEnhanced = '1';

    // Clean sidebar heading text ("Chats")
    const accountsTop = inbox.querySelector('.chat-accounts-top > span');
    if (accountsTop) {
      accountsTop.className = 'wa-sidebar-title';
      accountsTop.textContent = 'Chats';
    }

    // Wrap WhatsApp line tabs in horizontal scroll shell with < > arrows + mouse wheel support
    const accountTabs = document.getElementById('chat-account-tabs');
    if (accountTabs && !accountTabs.parentElement.classList.contains('wa-tabs-scroll-shell')) {
      const shell = document.createElement('div');
      shell.className = 'wa-tabs-scroll-shell';

      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.id = 'wa-tabs-prev-btn';
      prevBtn.className = 'wa-tabs-scroll-btn wa-hidden';
      prevBtn.title = 'Scroll numbers left';
      prevBtn.setAttribute('aria-label', 'Scroll WhatsApp numbers left');
      prevBtn.innerHTML = WA_SVGS.chevLeft;

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.id = 'wa-tabs-next-btn';
      nextBtn.className = 'wa-tabs-scroll-btn wa-hidden';
      nextBtn.title = 'Scroll numbers right';
      nextBtn.setAttribute('aria-label', 'Scroll WhatsApp numbers right');
      nextBtn.innerHTML = WA_SVGS.chevRight;

      accountTabs.parentNode.insertBefore(shell, accountTabs);
      shell.appendChild(prevBtn);
      shell.appendChild(accountTabs);
      shell.appendChild(nextBtn);

      function syncTabsScrollButtons() {
        const overflow = accountTabs.scrollWidth > accountTabs.clientWidth + 2;
        prevBtn.classList.toggle('wa-hidden', !overflow);
        nextBtn.classList.toggle('wa-hidden', !overflow);
        if (overflow) {
          prevBtn.disabled = accountTabs.scrollLeft <= 2;
          nextBtn.disabled = accountTabs.scrollLeft + accountTabs.clientWidth >= accountTabs.scrollWidth - 2;
        }
      }
      window.__omniSixSyncWaTabsScroll = syncTabsScrollButtons;

      prevBtn.onclick = () => accountTabs.scrollBy({ left: -180, behavior: 'smooth' });
      nextBtn.onclick = () => accountTabs.scrollBy({ left: 180, behavior: 'smooth' });
      accountTabs.addEventListener('scroll', syncTabsScrollButtons, { passive: true });
      accountTabs.addEventListener('wheel', (e) => {
        if (accountTabs.scrollWidth > accountTabs.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          accountTabs.scrollLeft += e.deltaY;
          syncTabsScrollButtons();
        }
      }, { passive: false });
      window.addEventListener('resize', syncTabsScrollButtons);
      new MutationObserver(() => requestAnimationFrame(syncTabsScrollButtons)).observe(accountTabs, { childList: true });
      requestAnimationFrame(syncTabsScrollButtons);
    }

    // Back arrow SVG button
    inbox.querySelectorAll('.mobile-back-to-chats').forEach((btn) => {
      btn.innerHTML = WA_SVGS.back;
      btn.setAttribute('aria-label', 'Back to Chats');
    });

    // Clean WhatsApp composer placeholder & circular send/mic buttons
    const replyInput = document.getElementById('chat-reply-input');
    if (replyInput) replyInput.placeholder = 'Message';

    const sendBtn = inbox.querySelector('.chat-send-btn');
    if (sendBtn) {
      sendBtn.innerHTML = WA_SVGS.send;
      sendBtn.setAttribute('aria-label', 'Send message');
    }

    const voiceBtn = document.getElementById('btn-chat-voice');
    if (voiceBtn) {
      let updatingVoiceBtn = false;
      function syncVoiceButtonState() {
        if (updatingVoiceBtn) return;
        updatingVoiceBtn = true;
        try {
          const rawTxt = (voiceBtn.textContent || '').trim();
          if (/^⏹\s*\d+s$/i.test(rawTxt) && voiceBtn.classList.contains('recording')) {
            return;
          }
          const m = rawTxt.match(/stop\s*\((\d+s)\)/i);
          if (m) {
            voiceBtn.className = 'wa-footer-icon-btn recording';
            voiceBtn.textContent = '⏹ ' + m[1];
          } else if (!voiceBtn.querySelector('svg') || /voice/i.test(rawTxt)) {
            voiceBtn.className = 'wa-footer-icon-btn';
            voiceBtn.style.background = '';
            voiceBtn.style.color = '';
            voiceBtn.innerHTML = WA_SVGS.mic;
          }
        } finally {
          updatingVoiceBtn = false;
        }
      }
      voiceBtn.setAttribute('aria-label', 'Record Voice Note');
      syncVoiceButtonState();
      if (!voiceBtn.dataset.waObserved) {
        voiceBtn.dataset.waObserved = '1';
        new MutationObserver(syncVoiceButtonState).observe(voiceBtn, { childList: true, characterData: true, subtree: true });
      }
    }

    // Reorder & iconify left attachment controls cleanly inside .chat-footer
    const footer = inbox.querySelector('.chat-footer');
    if (footer && replyInput) {
      const imgBtn = footer.querySelector('button[onclick*="inbox-custom-image-file"]');
      const prodBtn = footer.querySelector('button[onclick*="openSendPhotoModal"]');
      if (imgBtn) {
        imgBtn.className = 'wa-footer-icon-btn';
        imgBtn.removeAttribute('style');
        imgBtn.innerHTML = WA_SVGS.image;
        footer.insertBefore(imgBtn, replyInput);
      }
      if (prodBtn) {
        prodBtn.className = 'wa-footer-icon-btn';
        prodBtn.removeAttribute('style');
        prodBtn.innerHTML = WA_SVGS.product;
        footer.insertBefore(prodBtn, replyInput);
      }

      if (!document.getElementById('wa-toggle-snippets-btn')) {
        const snipBtn = document.createElement('button');
        snipBtn.type = 'button';
        snipBtn.id = 'wa-toggle-snippets-btn';
        snipBtn.className = 'wa-footer-icon-btn';
        snipBtn.title = 'Quick Replies & AI Co-Pilot';
        snipBtn.setAttribute('aria-label', 'Quick Replies');
        snipBtn.innerHTML = WA_SVGS.zap;
        snipBtn.onclick = () => {
          const bar = document.getElementById('canned-snippets-bar');
          if (bar) bar.classList.toggle('wa-snippets-visible');
        };
        footer.insertBefore(snipBtn, replyInput);
      }
    }

    // Clean contact header name styling so full name & phone have generous room
    const activeNameEl = document.getElementById('chat-active-name');
    if (activeNameEl) {
      activeNameEl.style.maxWidth = 'none';
    }

    function compactTakeoverLabel() {
      const takeoverBtn = document.getElementById('btn-takeover-toggle');
      if (!takeoverBtn) return;
      const isMuted = takeoverBtn.classList.contains('active-human') || /resume/i.test(takeoverBtn.textContent || '');
      const span = takeoverBtn.querySelector('span');
      const targetText = isMuted ? 'Resume AI' : 'Takeover';
      if (span && span.textContent !== targetText) {
        span.textContent = targetText;
      }
    }

    // Build WhatsApp Web unified header actions across BOTH PC & Mobile:
    // [Takeover pill] [Search icon] [⋮ Popover (Notes, Blacklist, Delete)]
    const actionsWrap = inbox.querySelector('.chat-header-actions');
    if (actionsWrap && !document.getElementById('wa-mob-more-btn')) {
      const popover = document.createElement('div');
      popover.id = 'wa-mob-tools-popover';

      const searchBtn = document.getElementById('btn-toggle-msg-search');
      if (searchBtn) {
        searchBtn.className = 'wa-header-icon-btn';
        searchBtn.innerHTML = WA_SVGS.search;
        searchBtn.setAttribute('aria-label', 'Search messages');
        searchBtn.title = 'Search in chat';
      }

      const tools = Array.from(actionsWrap.querySelectorAll('.btn-chat-tool')).filter((t) => t.id !== 'btn-toggle-msg-search');
      const takeoverBtn = document.getElementById('btn-takeover-toggle');

      tools.forEach((t) => {
        if (t.parentElement !== popover) popover.appendChild(t);
        t.addEventListener('click', () => {
          actionsWrap.classList.remove('wa-actions-open');
        });
      });

      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.id = 'wa-mob-more-btn';
      moreBtn.className = 'wa-header-icon-btn';
      moreBtn.title = 'Chat Options';
      moreBtn.setAttribute('aria-label', 'Chat Options');
      moreBtn.innerHTML = WA_SVGS.more;
      moreBtn.onclick = (e) => {
        e.stopPropagation();
        actionsWrap.classList.toggle('wa-actions-open');
      };

      if (takeoverBtn) {
        actionsWrap.appendChild(takeoverBtn);
        compactTakeoverLabel();
        new MutationObserver(compactTakeoverLabel).observe(takeoverBtn, { childList: true, attributes: true, attributeFilter: ['class'] });
      }
      if (searchBtn) {
        actionsWrap.appendChild(searchBtn);
      }
      actionsWrap.appendChild(moreBtn);
      actionsWrap.appendChild(popover);

      document.addEventListener('click', (e) => {
        if (!actionsWrap.contains(e.target)) {
          actionsWrap.classList.remove('wa-actions-open');
        }
      });
    }

    // Clean welcome empty state
    const emptyText = inbox.querySelector('#chat-messages-box .empty-state > div:last-child');
    if (emptyText) {
      emptyText.innerHTML = '<strong style="display:block;font-size:0.95rem;margin-bottom:4px;">OmniSix WhatsApp Inbox</strong><span style="opacity:0.75;font-size:0.8rem;">Select a chat to view messages or take over replies</span>';
    }
  }

  function decorateChatList() {
    const list = document.getElementById('inbox-chat-list');
    if (!list) return;
    list.querySelectorAll('.chat-item').forEach((item) => {
      if (item.dataset.waDecorated === '1') return;
      item.dataset.waDecorated = '1';
      const avatar = item.querySelector('.chat-item-avatar');
      if (avatar) {
        const ch = (avatar.textContent || 'C').trim().charCodeAt(0) || 67;
        avatar.setAttribute('data-wa-hue', String(ch % 6));
      }
      if (item.querySelector('.unread-pill')) {
        item.classList.add('has-unread');
      }
    });
  }

  function decorateMessages() {
    const box = document.getElementById('chat-messages-box');
    if (!box) return;
    box.querySelectorAll('.msg-bubble').forEach((bubble) => {
      if (bubble.dataset.waStyled === '1') return;
      bubble.dataset.waStyled = '1';

      const children = Array.from(bubble.children);
      if (children.length > 0 && children[0].tagName === 'DIV') {
        const txt = (children[0].textContent || '').trim().toUpperCase();
        if (txt === 'CUSTOMER' || txt === 'OMNISIX AI' || txt === 'LIVE AGENT') {
          children[0].classList.add('wa-msg-sender');
          if (txt === 'CUSTOMER') children[0].style.display = 'none';
        }
      }

      const last = children[children.length - 1];
      if (last && last.tagName === 'DIV') {
        last.classList.add('wa-msg-meta');
        if ((bubble.classList.contains('ai') || bubble.classList.contains('agent')) && !last.querySelector('.wa-double-tick')) {
          last.insertAdjacentHTML('beforeend', WA_SVGS.doubleTick);
        }
      }
    });
  }

  function wrapInboxNavigation() {
    if (typeof window.selectChat === 'function' && !window.__omniSixWaWrappedSelect) {
      const origSelect = window.selectChat;
      window.selectChat = function (chatId, fromPoll) {
        const res = origSelect.apply(this, arguments);
        if (!fromPoll && window.innerWidth <= 991) {
          document.querySelector('#tab-inbox .chat-sidebar')?.classList.add('mobile-hidden');
          document.querySelector('#tab-inbox .chat-main')?.classList.remove('mobile-hidden');
          document.body.classList.add('wa-mobile-chat-open');
          document.querySelector('#tab-inbox .chat-header-actions')?.classList.remove('wa-actions-open');
        }
        const takeoverSpan = document.querySelector('#btn-takeover-toggle span');
        if (takeoverSpan) {
          takeoverSpan.textContent = takeoverSpan.textContent.includes('Resume') ? 'Resume AI' : 'Takeover';
        }
        decorateMessages();
        return res;
      };
      window.__omniSixWaWrappedSelect = true;
    }

    if (typeof window.mobileBackToChats === 'function' && !window.__omniSixWaWrappedBack) {
      const origBack = window.mobileBackToChats;
      window.mobileBackToChats = function () {
        const res = origBack.apply(this, arguments);
        document.querySelector('#tab-inbox .chat-sidebar')?.classList.remove('mobile-hidden');
        document.querySelector('#tab-inbox .chat-main')?.classList.add('mobile-hidden');
        document.body.classList.remove('wa-mobile-chat-open');
        document.querySelector('#tab-inbox .chat-header-actions')?.classList.remove('wa-actions-open');
        return res;
      };
      window.__omniSixWaWrappedBack = true;
    }

    if (typeof window.showTab === 'function' && !window.__omniSixWaWrappedShowTab) {
      const origShowTab = window.showTab;
      window.showTab = function (tabName) {
        if (tabName !== 'inbox') {
          document.body.classList.remove('wa-mobile-chat-open');
        }
        const res = origShowTab.apply(this, arguments);
        if (tabName === 'inbox' && typeof window.__omniSixSyncWaTabsScroll === 'function') {
          requestAnimationFrame(window.__omniSixSyncWaTabsScroll);
        }
        return res;
      };
      window.__omniSixWaWrappedShowTab = true;
    }
  }

  function initObservers() {
    let chatListRafPending = false;
    function scheduleDecorateChatList() {
      if (chatListRafPending) return;
      chatListRafPending = true;
      requestAnimationFrame(() => {
        chatListRafPending = false;
        decorateChatList();
      });
    }

    let msgBoxRafPending = false;
    function scheduleDecorateMessages() {
      if (msgBoxRafPending) return;
      msgBoxRafPending = true;
      requestAnimationFrame(() => {
        msgBoxRafPending = false;
        decorateMessages();
      });
    }

    const list = document.getElementById('inbox-chat-list');
    if (list && !list.dataset.waObserved) {
      list.dataset.waObserved = '1';
      new MutationObserver(scheduleDecorateChatList).observe(list, { childList: true });
      decorateChatList();
    }

    const box = document.getElementById('chat-messages-box');
    if (box && !box.dataset.waObserved) {
      box.dataset.waObserved = '1';
      new MutationObserver(scheduleDecorateMessages).observe(box, { childList: true });
      decorateMessages();
    }
  }

  function boot() {
    enhanceStaticChrome();
    wrapInboxNavigation();
    initObservers();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
