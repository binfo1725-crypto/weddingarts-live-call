(function (global) {
  'use strict';

  const GEMINI_VOICES = [
    // Female Studio Voices (14) — Top Super-Natural Picks First
    { name: 'Sulafat', gender: 'female', style: 'Warm', label: 'Sulafat — Warm & Friendly Natural (⭐ Recommended)', recommended: true },
    { name: 'Leda', gender: 'female', style: 'Youthful', label: 'Leda — Youthful & Soft Natural (⭐ Recommended)', recommended: true },
    { name: 'Vindemiatrix', gender: 'female', style: 'Gentle', label: 'Vindemiatrix — Gentle & Caring (⭐ Recommended)', recommended: true },
    { name: 'Aoede', gender: 'female', style: 'Breezy', label: 'Aoede — Breezy & Conversational (⭐ Recommended)', recommended: true },
    { name: 'Despina', gender: 'female', style: 'Smooth', label: 'Despina — Smooth & Velvet (⭐ Recommended)', recommended: true },
    { name: 'Zephyr', gender: 'female', style: 'Bright', label: 'Zephyr — Bright & Welcoming', recommended: false },
    { name: 'Callirrhoe', gender: 'female', style: 'Easy-going', label: 'Callirrhoe — Easy-going & Relaxed', recommended: false },
    { name: 'Autonoe', gender: 'female', style: 'Bright', label: 'Autonoe — Bright & Expressive', recommended: false },
    { name: 'Kore', gender: 'female', style: 'Firm', label: 'Kore — Firm & Confident', recommended: false },
    { name: 'Erinome', gender: 'female', style: 'Clear', label: 'Erinome — Clear & Articulate', recommended: false },
    { name: 'Laomedeia', gender: 'female', style: 'Upbeat', label: 'Laomedeia — Upbeat & Energetic', recommended: false },
    { name: 'Achernar', gender: 'female', style: 'Soft', label: 'Achernar — Soft & Polite', recommended: false },
    { name: 'Gacrux', gender: 'female', style: 'Mature', label: 'Gacrux — Mature & Trustworthy', recommended: false },
    { name: 'Pulcherrima', gender: 'female', style: 'Forward', label: 'Pulcherrima — Forward & Direct', recommended: false },
    // Male Studio Voices (16) — Top Super-Natural Picks First
    { name: 'Achird', gender: 'male', style: 'Friendly', label: 'Achird — Friendly & Approachable (⭐ Recommended)', recommended: true },
    { name: 'Puck', gender: 'male', style: 'Upbeat', label: 'Puck — Upbeat & Youthful (⭐ Recommended)', recommended: true },
    { name: 'Algieba', gender: 'male', style: 'Smooth', label: 'Algieba — Smooth & Calm (⭐ Recommended)', recommended: true },
    { name: 'Enceladus', gender: 'male', style: 'Breathy', label: 'Enceladus — Breathy & Warm (⭐ Recommended)', recommended: true },
    { name: 'Umbriel', gender: 'male', style: 'Easy-going', label: 'Umbriel — Easy-going & Calm', recommended: false },
    { name: 'Zubenelgenubi', gender: 'male', style: 'Casual', label: 'Zubenelgenubi — Casual & Chill', recommended: false },
    { name: 'Iapetus', gender: 'male', style: 'Clear', label: 'Iapetus — Clear & Steady', recommended: false },
    { name: 'Charon', gender: 'male', style: 'Informative', label: 'Charon — Informative & Deep', recommended: false },
    { name: 'Fenrir', gender: 'male', style: 'Excitable', label: 'Fenrir — Excitable & Dynamic', recommended: false },
    { name: 'Orus', gender: 'male', style: 'Firm', label: 'Orus — Firm & Authoritative', recommended: false },
    { name: 'Alnilam', gender: 'male', style: 'Firm', label: 'Alnilam — Firm & Confident', recommended: false },
    { name: 'Schedar', gender: 'male', style: 'Even', label: 'Schedar — Even & Balanced', recommended: false },
    { name: 'Rasalgethi', gender: 'male', style: 'Informative', label: 'Rasalgethi — Informative & Crisp', recommended: false },
    { name: 'Sadachbia', gender: 'male', style: 'Lively', label: 'Sadachbia — Lively & Cheerful', recommended: false },
    { name: 'Sadaltager', gender: 'male', style: 'Knowledgeable', label: 'Sadaltager — Knowledgeable Mentor', recommended: false },
    { name: 'Algenib', gender: 'male', style: 'Gravelly', label: 'Algenib — Gravelly & Deep', recommended: false }
  ];

  function populateVoiceSelect(selectEl, selectedValue) {
    if (!selectEl) return;
    const currentVal = String(selectedValue || selectEl.value || 'Leda').trim() || 'Leda';
    selectEl.innerHTML = '';

    const femaleGroup = document.createElement('optgroup');
    femaleGroup.label = '👩 Female Studio Voices (14)';
    const maleGroup = document.createElement('optgroup');
    maleGroup.label = '👨 Male Studio Voices (16)';

    let matchedName = '';
    for (const v of GEMINI_VOICES) {
      const opt = document.createElement('option');
      opt.value = v.name;
      opt.textContent = v.label;
      if (v.name.toLowerCase() === currentVal.toLowerCase()) {
        matchedName = v.name;
      }
      if (v.gender === 'female') femaleGroup.appendChild(opt);
      else maleGroup.appendChild(opt);
    }

    selectEl.appendChild(femaleGroup);
    selectEl.appendChild(maleGroup);
    selectEl.value = matchedName || 'Leda';
  }

  async function previewVoice({
    voiceId = 'setting-voice-profile',
    styleId = 'setting-voice-style',
    qualityId = 'setting-voice-tts-quality',
    langId = 'setting-voice-preview-lang',
    btnId = 'btn-preview-voice',
    playerWrapId = 'voice-preview-player-wrap'
  } = {}) {
    const voiceEl = document.getElementById(voiceId);
    const styleEl = document.getElementById(styleId);
    const qualityEl = document.getElementById(qualityId);
    const langEl = document.getElementById(langId);
    const btn = document.getElementById(btnId);
    const wrap = document.getElementById(playerWrapId);

    const voice = voiceEl?.value || 'Leda';
    const voiceStyle = styleEl?.value || 'super_natural';
    const voiceTtsQuality = qualityEl?.value || 'flash_hd';
    const lang = langEl?.value || 'si';
    const aiPersona = document.getElementById('setting-ai-persona')?.value || '';
    const aiName = document.getElementById('setting-ai-name')?.value?.trim() || '';

    const origLabel = btn ? btn.textContent : '🔊 Preview Voice';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Generating Voice...';
    }
    if (wrap) {
      wrap.style.display = 'block';
      wrap.innerHTML = '<div style="font-size:0.78rem;color:#94a3b8;">Synthesizing super-natural sample...</div>';
    }

    try {
      const res = await fetch('/api/voice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice, voiceStyle, voiceTtsQuality, aiPersona, aiName, lang })
      });
      const data = await res.json();
      if (!wrap) return data;

      wrap.innerHTML = '';
      if (!data || !data.ok) {
        const errDiv = document.createElement('div');
        errDiv.style.cssText = 'font-size:0.8rem;color:#fda4af;';
        errDiv.textContent = data?.error || 'Voice preview failed.';
        wrap.appendChild(errDiv);
        return data;
      }

      const meta = document.createElement('div');
      meta.style.cssText = 'font-size:0.76rem;color:#34d399;margin-bottom:6px;font-weight:600;';
      meta.textContent = `🎙️ ${data.voice} · ${data.voiceStyle} · ${data.voiceTtsQuality === 'pro_studio' ? 'Pro Studio' : 'Flash HD'}${data.cached ? ' · Cached ⚡' : ''} (${data.latencyMs || 0}ms)`;
      wrap.appendChild(meta);

      const sample = document.createElement('div');
      sample.style.cssText = 'font-size:0.8rem;color:#e2e8f0;margin-bottom:8px;';
      sample.textContent = data.sampleText || '';
      wrap.appendChild(sample);

      if (data.audioBase64) {
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.autoplay = true;
        audio.src = `data:${data.mimeType || 'audio/ogg; codecs=opus'};base64,${data.audioBase64}`;
        audio.style.cssText = 'width:100%;max-width:360px;height:36px;';
        wrap.appendChild(audio);
      } else {
        const warn = document.createElement('div');
        warn.style.cssText = 'font-size:0.78rem;color:#fbbf24;';
        warn.textContent = 'Gemini TTS keys are busy or not configured yet. Add a Gemini API key and try again.';
        wrap.appendChild(warn);
      }
      return data;
    } catch (e) {
      if (wrap) {
        wrap.style.display = 'block';
        wrap.innerHTML = '';
        const errDiv = document.createElement('div');
        errDiv.style.cssText = 'font-size:0.8rem;color:#fda4af;';
        errDiv.textContent = 'Preview error: ' + (e?.message || 'Network error');
        wrap.appendChild(errDiv);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    }
  }

  const PERSONA_TO_VOICE_STYLE = {
    FRIENDLY_CUSTOMER_CARE: 'super_natural',
    LUXURY_EXECUTIVE: 'luxury_calm',
    ENERGETIC_SALES: 'cheerful_sales',
    DIRECT_CRISP: 'crisp_clear'
  };

  function bindPersonaToVoiceStyleSync() {
    const personaEl = document.getElementById('setting-ai-persona');
    const styleEl = document.getElementById('setting-voice-style');
    if (!personaEl || !styleEl || personaEl.dataset.voiceStyleBound === '1') return;
    personaEl.dataset.voiceStyleBound = '1';
    personaEl.addEventListener('change', () => {
      const mapped = PERSONA_TO_VOICE_STYLE[personaEl.value];
      if (mapped && styleEl.value !== mapped) {
        styleEl.value = mapped;
      }
    });
  }

  function autoPopulateAll() {
    populateVoiceSelect(document.getElementById('setting-voice-profile'));
    populateVoiceSelect(document.getElementById('sim-voice-profile'));
    bindPersonaToVoiceStyleSync();
  }

  global.GeminiVoicesUI = {
    GEMINI_VOICES,
    populateVoiceSelect,
    previewVoice,
    autoPopulateAll
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoPopulateAll);
  } else {
    autoPopulateAll();
  }
})(typeof window !== 'undefined' ? window : globalThis);
