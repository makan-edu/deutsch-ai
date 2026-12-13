/**
 * lipsync.js — SIMULATED lip sync for the Deutsch-AI app.
 *
 * HONEST LIMITATION (read this before assuming it is real lip sync):
 * This is SIMULATED lip sync. It is driven by speechSynthesis word-boundary
 * events (utterance.onboundary) and, when those are unavailable, by a timer
 * that pulses the mouth overlay at a speaking-like rhythm. The audio produced
 * by window.speechSynthesis CANNOT be routed through the Web Audio API in
 * browsers, so there is no access to the real audio amplitude or phonemes —
 * true audio-driven lip sync is not possible with the Web Speech API alone.
 * The effect is a subtle mouth pulse + gentle head bob that reads as
 * "the character is talking" while the real photo stays the star.
 *
 * Public API (integration contract):
 *   window.LipSync.attach(imgEl, characterKey)   // 'wael' | 'asmaa'
 *   window.LipSync.startSpeaking(utterance)      // a SpeechSynthesisUtterance
 *   window.LipSync.stop()
 */
(function (global) {
  'use strict';

  // Mouth overlay position per character (percent of the image).
  // Tuned to the avatar photos: Herr Wael's mouth sits a touch lower
  // than Frau Asmaa's in their framing.
  var MOUTH_POS = {
    wael:  { top: 48, left: 50, width: 18 },
    asmaa: { top: 62, left: 50, width: 18 }
  };

  var state = {
    img: null,
    wrap: null,
    mouth: null,
    characterKey: 'wael',
    fallbackTimer: null,
    bobbing: false,
    speaking: false
  };

  var STYLE_ID = 'lipsync-styles';

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      '.avatar-wrap { position: relative; display: inline-block; line-height: 0; }',
      /* NOTE: do NOT set width/height here. The image keeps its authored
         size (e.g. .lesson-avatar 84px, or natural size capped by the
         global max-width). A width:100% rule here would outrank
         .lesson-avatar and collapse an unloaded image to a few px. */
      '.avatar-wrap img { display: block; }',
      /* Subtle head bob while speaking: small translateY + scale oscillation. */
      '.avatar-wrap.lipsync-speaking { animation: lipsync-bob 0.9s ease-in-out infinite; }',
      '@keyframes lipsync-bob {',
      '  0%, 100% { transform: translateY(0) scale(1); }',
      '  50% { transform: translateY(-2px) scale(1.008); }',
      '}',
      /* Mouth overlay: a small rounded dark bar, low opacity so it reads as a
         shadow under the real mouth, NOT a cartoon mouth drawn on the photo. */
      '.lipsync-mouth {',
      '  position: absolute;',
      '  height: 2.2%;',
      '  border-radius: 999px;',
      '  background: rgba(0, 0, 0, 0.28);',
      '  transform: translateX(-50%) scaleY(0.35);',
      '  transform-origin: center;',
      '  pointer-events: none;',
      '  transition: transform 90ms ease-out;',
      '}',
      '.lipsync-mouth.lipsync-open { transform: translateX(-50%) scaleY(1); }'
    ].join('\n');
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  }

  /**
   * Wrap the avatar <img> in a positioned container and add the mouth overlay.
   * Safe to call again on the same image (re-uses the existing wrapper).
   */
  function attach(imgEl, characterKey) {
    if (!imgEl || !imgEl.parentNode) return null;
    injectStyles();

    var key = (characterKey === 'asmaa') ? 'asmaa' : 'wael';
    state.characterKey = key;

    // Already attached to this image: just update the mouth position.
    if (state.img === imgEl && state.wrap && state.mouth) {
      positionMouth(key);
      return state.wrap;
    }

    // Detach from a previous image first.
    stop();
    if (state.wrap && state.wrap.parentNode) {
      // Unwrap: put the old image back where the wrapper was.
      state.wrap.parentNode.insertBefore(state.img, state.wrap);
      state.wrap.parentNode.removeChild(state.wrap);
    }

    var wrap = document.createElement('div');
    wrap.className = 'avatar-wrap';
    imgEl.parentNode.insertBefore(wrap, imgEl);
    wrap.appendChild(imgEl);

    // Pin the wrapper to the size the layout gave the image BEFORE wrapping
    // (e.g. the 84px circular lesson avatar). Without this, the injected
    // ".avatar-wrap img { width: 100% }" rule (higher specificity than
    // .lesson-avatar) lets the image grow past its authored size and squeeze
    // neighbouring content. Use computed style, not the bounding rect: the
    // rect can be ~0 if the photo has not finished loading yet, while the
    // authored CSS size is stable. Skip pinning when there is no authored
    // pixel size (chat avatar) — it already renders correctly.
    var cs = window.getComputedStyle ? window.getComputedStyle(imgEl) : null;
    var cw = cs ? parseFloat(cs.width) : 0;
    var ch = cs ? parseFloat(cs.height) : 0;
    if (cw > 0 && ch > 0) {
      wrap.style.width = cw + 'px';
      wrap.style.height = ch + 'px';
      wrap.style.flexShrink = '0';
      imgEl.style.width = '100%';
      imgEl.style.height = '100%';
      imgEl.style.objectFit = 'cover';
    }

    var mouth = document.createElement('div');
    mouth.className = 'lipsync-mouth';
    mouth.setAttribute('aria-hidden', 'true');
    wrap.appendChild(mouth);

    state.img = imgEl;
    state.wrap = wrap;
    state.mouth = mouth;
    positionMouth(key);
    return wrap;
  }

  function positionMouth(key) {
    var pos = MOUTH_POS[key] || MOUTH_POS.wael;
    if (!state.mouth) return;
    state.mouth.style.top = pos.top + '%';
    state.mouth.style.left = pos.left + '%';
    state.mouth.style.width = pos.width + '%';
  }

  function pulseMouth() {
    if (!state.mouth) return;
    state.mouth.classList.add('lipsync-open');
    // Close again quickly so each pulse reads as one syllable/word.
    setTimeout(function () {
      if (state.mouth) state.mouth.classList.remove('lipsync-open');
    }, 110);
  }

  function startBob() {
    if (state.wrap) state.wrap.classList.add('lipsync-speaking');
    state.bobbing = true;
  }

  function stopBob() {
    if (state.wrap) state.wrap.classList.remove('lipsync-speaking');
    state.bobbing = false;
  }

  function clearFallbackTimer() {
    if (state.fallbackTimer !== null) {
      clearInterval(state.fallbackTimer);
      state.fallbackTimer = null;
    }
  }

  /**
   * Start the simulated lip sync for one utterance.
   * If the utterance fires onboundary word events, pulse on each word.
   * Otherwise fall back to interval pulsing (~120ms) while speaking.
   * The caller (conversation.js / App.speak) is responsible for calling
   * stop() on utterance.onend / onerror.
   */
  function startSpeaking(utterance) {
    if (!state.wrap || !state.mouth) return;
    stop(); // reset any previous run
    state.speaking = true;
    startBob();

    var boundarySeen = false;

    if (utterance && typeof utterance === 'object') {
      var prevBoundary = utterance.onboundary;
      utterance.onboundary = function (event) {
        boundarySeen = true;
        // Only pulse on word boundaries, not on sentence/mark boundaries.
        if (!event || event.name === 'word' || !event.name) pulseMouth();
        if (typeof prevBoundary === 'function') prevBoundary.call(utterance, event);
      };
      // If no boundary event arrives shortly after speaking starts,
      // the fallback timer below keeps the mouth moving anyway.
    }

    // Fallback: interval pulsing while speaking. It starts immediately and
    // is cleared as soon as a real word boundary arrives, so on browsers
    // that DO fire onboundary we never double-pulse.
    state.fallbackTimer = setInterval(function () {
      if (!state.speaking) { clearFallbackTimer(); return; }
      if (boundarySeen) { clearFallbackTimer(); return; }
      pulseMouth();
    }, 120);
  }

  /** Stop all animation and reset the mouth to closed. */
  function stop() {
    state.speaking = false;
    clearFallbackTimer();
    stopBob();
    if (state.mouth) state.mouth.classList.remove('lipsync-open');
  }

  global.LipSync = {
    attach: attach,
    startSpeaking: startSpeaking,
    stop: stop,
    // Exposed for debugging / tests only.
    _state: state,
    _isSimulated: true
  };
})(typeof window !== 'undefined' ? window : globalThis);
