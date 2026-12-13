/**
 * audio.js — Real-voice audio/video engine for the Deutsch-AI app.
 *
 * Plays a German line in this order, silently falling through on failure:
 *   1. SadTalker video clip (precise lip sync) — only when the line has
 *      needs_video=true AND the caller gave a videoContainer to show it in.
 *      The video's own audio IS the speech.
 *   2. Cloned-voice MP3 (assets/audio/...) with the simulated LipSync
 *      mouth animation driven by a timer while it plays.
 *   3. Browser German TTS (speechSynthesis) with the simulated LipSync.
 *
 * The MP3/MP4 files do not exist yet (generated on Colab next). Every
 * attempt fails silently (console.warn only) and the engine always ends
 * in a clean state: no stuck "speaking" UI, photo restored, LipSync off.
 * Only one line plays at a time — starting a new line stops the current
 * audio / video / TTS.
 *
 * Lookup: audio-generation-list.json (440 lines) is fetched at boot and
 * indexed by line_id and by exact german_text. If the fetch fails, the
 * engine still works in TTS-only mode.
 *
 * File conventions (from the list):
 *   audio: assets/audio/a1/<lesson>/<line_id>_<voice>.mp3
 *          assets/audio/global/<line_id>_<voice>.mp3
 *   video: assets/video/a1/<lesson>/<line_id>_<voice>.mp4
 *          assets/video/global/<line_id>_<voice>.mp4
 *
 * Public API:
 *   window.VoiceAudio.playGerman(text, opts)
 *     opts: { lineId, character ('wael'|'asmaa'), rate,
 *             videoContainer (element to show a video clip in),
 *             onEnd (called once, on natural end only) }
 *   window.VoiceAudio.playSequence(parts, opts)
 *     parts: [{ text, lineId?, rate? }...] — played in order.
 *   window.VoiceAudio.stop()
 *   window.VoiceAudio.lookup(text) -> entry | null
 *   window.VoiceAudio.hasMedia(lineId) -> boolean
 *   window.VoiceAudio.ready (Promise — resolves when the list loads/fails)
 */
(function (global) {
  'use strict';

  var LIST_URL = 'audio-generation-list.json';
  var VIDEO_TIMEOUT_MS = 4000;
  var AUDIO_TIMEOUT_MS = 4000;

  var byId = {};
  var byText = {};
  var listLoaded = false;

  function normKey(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
  }

  var ready = fetch(LIST_URL)
    .then(function (r) {
      if (!r.ok) throw new Error('list HTTP ' + r.status);
      return r.json();
    })
    .then(function (list) {
      (list || []).forEach(function (e) {
        if (!e || !e.line_id) return;
        byId[e.line_id] = e;
        var k = normKey(e.german_text);
        if (k && !byText[k]) byText[k] = e;
      });
      listLoaded = true;
    })
    .catch(function (err) {
      // TTS-only mode: the list is optional, never fatal.
      console.warn('[VoiceAudio] audio list unavailable, TTS-only mode:', err);
      listLoaded = false;
    });

  function lookup(text) {
    var k = normKey(text);
    return (k && byText[k]) || null;
  }

  function resolveEntry(text, lineId) {
    if (lineId && byId[lineId]) return byId[lineId];
    return lookup(text);
  }

  // Full media URL for one line + voice. The 16 intro lines already end
  // in their voice ("global_intro_kennenlernen_wael") — appending the
  // voice again would look for "..._wael_wael.mp3", which will never
  // exist. Every other line_id takes the plain "<id>_<voice>" form.
  function mediaUrl(entry, kind, voice) {
    var folder = kind === 'video' ? 'assets/video/' : 'assets/audio/';
    var ext = kind === 'video' ? '.mp4' : '.mp3';
    var sub = entry.lesson === 'global' ? 'global/' : 'a1/' + entry.lesson + '/';
    var suffix = entry.line_id.slice(-voice.length - 1) === '_' + voice ? '' : '_' + voice;
    return folder + sub + entry.line_id + suffix + ext;
  }

  // Effective voice for a line: 'both' lines use the requested character;
  // a single-voice line (e.g. "Ich bin Herr Wael") always uses its own
  // voice, because the other character's file will never exist.
  function effectiveVoice(entry, character) {
    if (!entry) return character === 'asmaa' ? 'asmaa' : 'wael';
    if (entry.voice === 'wael' || entry.voice === 'asmaa') return entry.voice;
    return character === 'asmaa' ? 'asmaa' : 'wael';
  }

  /* ---------------- current playback ---------------- */

  var seq = 0; // bumped on every stop() so stale async callbacks ignore
  var cur = null; // { token, audio, video, container, timers[], onEnd, finished }

  function lipStop() {
    try {
      if (global.LipSync && typeof global.LipSync.stop === 'function') global.LipSync.stop();
    } catch (e) { /* ignore */ }
  }

  function lipStartTimer() {
    // Simulated mouth pulse while a real audio file plays: LipSync's
    // timer fallback (startSpeaking with a plain object — no
    // speechSynthesis events involved).
    try {
      if (global.LipSync && typeof global.LipSync.startSpeaking === 'function') {
        global.LipSync.startSpeaking({});
      }
    } catch (e) { /* ignore */ }
  }

  function restoreContainer(container) {
    if (!container) return;
    try {
      container.classList.remove('voice-video-active');
      if (container.getAttribute('data-auto-hide') === '1') container.hidden = true;
    } catch (e) { /* ignore */ }
  }

  // Finish the current playback. callEnd=true only on a natural end.
  function complete(callEnd) {
    if (!cur || cur.finished) return;
    cur.finished = true;
    var c = cur;
    cur = null;
    (c.timers || []).forEach(function (t) { clearTimeout(t); });
    try { if (global.speechSynthesis) global.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    try {
      if (c.audio) { c.audio.pause(); c.audio.removeAttribute('src'); c.audio.load(); }
    } catch (e) { /* ignore */ }
    try {
      if (c.video && c.video.parentNode) c.video.parentNode.removeChild(c.video);
      if (c.video) { c.video.removeAttribute('src'); c.video.load(); }
    } catch (e) { /* ignore */ }
    restoreContainer(c.container);
    lipStop();
    if (callEnd && typeof c.onEnd === 'function') {
      try { c.onEnd(); } catch (e) { /* ignore */ }
    }
  }

  function stop() {
    seq++;
    complete(false);
  }

  function newCurrent(opts) {
    var c = {
      token: seq,
      audio: null,
      video: null,
      container: opts.videoContainer || null,
      timers: [],
      onEnd: typeof opts.onEnd === 'function' ? opts.onEnd : null,
      finished: false
    };
    cur = c;
    return c;
  }

  function later(c, ms, fn) {
    var t = setTimeout(function () {
      if (cur === c && !c.finished) fn();
    }, ms);
    c.timers.push(t);
    return t;
  }

  /* ---------------- TTS fallback ---------------- */

  function pickGermanVoice() {
    if (!('speechSynthesis' in global)) return null;
    var voices = [];
    try { voices = global.speechSynthesis.getVoices() || []; } catch (e) { voices = []; }
    var i;
    for (i = 0; i < voices.length; i++) {
      if (voices[i].lang && voices[i].lang.toLowerCase().indexOf('de-de') === 0) return voices[i];
    }
    for (i = 0; i < voices.length; i++) {
      if (voices[i].lang && voices[i].lang.toLowerCase().indexOf('de') === 0) return voices[i];
    }
    return null;
  }

  function playTTS(c, text, rate) {
    if (!('speechSynthesis' in global) || !text) {
      complete(true);
      return;
    }
    var u;
    try {
      global.speechSynthesis.cancel();
      u = new SpeechSynthesisUtterance(text);
    } catch (e) {
      complete(true);
      return;
    }
    u.lang = 'de-DE';
    u.rate = typeof rate === 'number' ? rate : 0.9;
    var voice = pickGermanVoice();
    if (voice) u.voice = voice;
    var done = false;
    function finish() {
      if (done) return;
      done = true;
      complete(true);
    }
    u.onstart = function () {
      try {
        if (global.LipSync && typeof global.LipSync.startSpeaking === 'function') {
          global.LipSync.startSpeaking(u);
        }
      } catch (e) { /* ignore */ }
    };
    u.onend = finish;
    u.onerror = finish;
    // Watchdog: headless / voiceless browsers may never fire onend or
    // onerror — never leave a stuck "speaking" state.
    var words = String(text).split(/\s+/).filter(Boolean).length;
    var est = Math.min(30000, Math.max(3000, (words * 550) / (u.rate || 0.9) + 1500));
    later(c, est, function () {
      try { global.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
      finish();
    });
    try {
      global.speechSynthesis.speak(u);
    } catch (e) {
      finish();
    }
  }

  /* ---------------- MP3 attempt ---------------- */

  function playAudio(c, text, entry, voice, rate) {
    var src = mediaUrl(entry, 'audio', voice);
    var audio;
    try {
      audio = new Audio();
    } catch (e) {
      playTTS(c, text, rate);
      return;
    }
    c.audio = audio;
    audio.preload = 'auto';
    var movedOn = false;
    function fallback() {
      if (movedOn || cur !== c || c.finished) return;
      movedOn = true;
      try { audio.pause(); audio.removeAttribute('src'); } catch (e) { /* ignore */ }
      c.audio = null;
      playTTS(c, text, rate);
    }
    var started = false;
    audio.addEventListener('canplay', function onCanPlay() {
      if (movedOn || cur !== c || c.finished || started) return;
      started = true;
      var p = null;
      try { p = audio.play(); } catch (e) { fallback(); return; }
      if (p && typeof p.catch === 'function') p.catch(function () { fallback(); });
    });
    audio.addEventListener('playing', function () {
      if (cur === c && !c.finished) lipStartTimer();
    });
    audio.addEventListener('ended', function () {
      if (cur === c && !c.finished && !movedOn) complete(true);
    });
    audio.addEventListener('error', function () {
      console.warn('[VoiceAudio] MP3 missing/unplayable, falling back to TTS:', src);
      fallback();
    });
    later(c, AUDIO_TIMEOUT_MS, function () {
      if (!started) {
        console.warn('[VoiceAudio] MP3 load timed out, falling back to TTS:', src);
        fallback();
      }
    });
    try { audio.src = src; } catch (e) { fallback(); }
  }

  /* ---------------- Video attempt ---------------- */

  function playVideo(c, text, entry, voice, rate, onVideoFailed) {
    var src = mediaUrl(entry, 'video', voice);
    var video;
    try {
      video = document.createElement('video');
    } catch (e) {
      onVideoFailed();
      return;
    }
    c.video = video;
    video.className = 'voice-video';
    video.setAttribute('playsinline', '');
    video.preload = 'auto';
    var movedOn = false;
    var shown = false;
    function fallback() {
      if (movedOn || cur !== c || c.finished) return;
      movedOn = true;
      try {
        if (video.parentNode) video.parentNode.removeChild(video);
        video.removeAttribute('src');
      } catch (e) { /* ignore */ }
      if (c.video === video) c.video = null;
      if (shown) restoreContainer(c.container);
      onVideoFailed();
    }
    function showAndPlay() {
      if (movedOn || cur !== c || c.finished || shown) return;
      shown = true;
      var container = c.container;
      if (container) {
        try {
          container.hidden = false;
          container.classList.add('voice-video-active');
          container.appendChild(video);
        } catch (e) { fallback(); return; }
      }
      var p = null;
      try { p = video.play(); } catch (e) { fallback(); return; }
      if (p && typeof p.catch === 'function') p.catch(function () { fallback(); });
    }
    video.addEventListener('canplay', showAndPlay);
    video.addEventListener('loadeddata', showAndPlay);
    video.addEventListener('ended', function () {
      if (cur === c && !c.finished && !movedOn) complete(true);
    });
    video.addEventListener('error', function () {
      console.warn('[VoiceAudio] video missing/unplayable, falling back to audio:', src);
      fallback();
    });
    later(c, VIDEO_TIMEOUT_MS, function () {
      if (!shown) {
        console.warn('[VoiceAudio] video load timed out, falling back to audio:', src);
        fallback();
      }
    });
    try { video.src = src; } catch (e) { fallback(); }
  }

  /* ---------------- Public API ---------------- */

  function playGerman(text, opts) {
    opts = opts || {};
    if (!text) {
      if (typeof opts.onEnd === 'function') { try { opts.onEnd(); } catch (e) { /* ignore */ } }
      return;
    }
    if (!opts._noStop) stop();
    var c = newCurrent(opts);
    var entry = resolveEntry(text, opts.lineId);
    var character = opts.character === 'asmaa' ? 'asmaa' : 'wael';
    var rate = typeof opts.rate === 'number' ? opts.rate : 0.9;

    function tryAudio() {
      if (cur !== c || c.finished) return;
      if (entry) {
        playAudio(c, text, entry, effectiveVoice(entry, character), rate);
      } else {
        playTTS(c, text, rate);
      }
    }

    if (entry && entry.needs_video && c.container) {
      playVideo(c, text, entry, effectiveVoice(entry, character), rate, tryAudio);
    } else {
      tryAudio();
    }
  }

  function playSequence(parts, opts) {
    opts = opts || {};
    if (!parts || !parts.length) {
      if (typeof opts.onEnd === 'function') { try { opts.onEnd(); } catch (e) { /* ignore */ } }
      return;
    }
    stop();
    var idx = 0;
    var mySeq = seq;
    function next() {
      if (mySeq !== seq) return; // stopped by a newer play/stop
      if (idx >= parts.length) {
        if (typeof opts.onEnd === 'function') { try { opts.onEnd(); } catch (e) { /* ignore */ } }
        return;
      }
      var p = parts[idx++];
      playGerman(p.text, {
        _noStop: true,
        lineId: p.lineId,
        character: opts.character,
        rate: typeof p.rate === 'number' ? p.rate : opts.rate,
        videoContainer: opts.videoContainer,
        onEnd: next
      });
    }
    next();
  }

  global.VoiceAudio = {
    playGerman: playGerman,
    playSequence: playSequence,
    stop: stop,
    lookup: lookup,
    hasMedia: function (lineId) { return !!(lineId && byId[lineId]); },
    isListLoaded: function () { return listLoaded; },
    ready: ready
  };
})(typeof window !== 'undefined' ? window : globalThis);
