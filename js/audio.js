/**
 * audio.js — Real-voice audio/video engine for the Deutsch-AI app.
 *
 * Plays a German line in this order, silently falling through on failure:
 *   1. SadTalker video clip (precise lip sync) — only when the line has
 *      needs_video=true AND the caller gave a videoContainer to show it in.
 *      The video's own audio IS the speech.
 *   2. Cloned-voice MP3 — FIRST from the per-voice audio sprite
 *      (assets/audio/sprite_wael.mp3 / sprite_asmaa.mp3, segments listed
 *      in assets/audio/sprites.json), played by seeking one shared
 *      <audio> element per voice to the segment and stopping exactly at
 *      its end, with the simulated LipSync mouth animation driven by a
 *      timer while it plays. If the sprite is unavailable or the line
 *      has no segment, falls back to the per-line MP3 file
 *      (assets/audio/.../<line_id>_<voice>.mp3).
 *   3. Browser German TTS (speechSynthesis) — DISABLED while
 *      CLONED_VOICE_ONLY is true (Wael 2026-12-14: the voice must never
 *      change mid-chat; what is heard is always the cloned voice,
 *      everything else is text). Flip the flag to re-enable generic TTS
 *      in this one place once unified voice-cloning TTS is approved.
 *
 * Every attempt fails silently (console.warn only) and the engine always
 * ends in a clean state: no stuck "speaking" UI, photo restored, LipSync
 * off. Only one line plays at a time — starting a new line stops the
 * current audio / video / TTS.
 *
 * Lookup: audio-generation-list.json (440 lines) is fetched at boot and
 * indexed by line_id and by exact german_text. If the fetch fails, the
 * engine still works in TTS-only mode. sprites.json (863 segments) is
 * fetched the same way; if it fails, the per-line MP3 files are used.
 *
 * File conventions (from the list):
 *   sprite: assets/audio/sprite_<voice>.mp3 + assets/audio/sprites.json
 *   audio: assets/audio/a1/<lesson>/<line_id>_<voice>.mp3
 *          assets/audio/global/<line_id>_<voice>.mp3
 *   video: assets/video/a1/<lesson>/<line_id>_<voice>.mp4
 *          assets/video/global/<line_id>_<voice>.mp4
 *
 * Public API:
 *   window.VoiceAudio.playGerman(text, opts)
 *     opts: { lineId, character ('wael'|'asmaa'), rate,
 *             videoContainer (element to show a video clip in),
 *             onEnd (called once, on natural end only, with `spoke`:
 *             true only if something was actually heard — a media
 *             element fired 'playing' or a TTS utterance fired
 *             'onstart'; false when the reply ended unheard, e.g. a
 *             voiceless browser's instant TTS error) }
 *   window.VoiceAudio.playSequence(parts, opts)
 *     parts: [{ text, lineId?, rate? }...] — played in order.
 *   window.VoiceAudio.stop()
 *   window.VoiceAudio.lookup(text) -> entry | null
 *   window.VoiceAudio.hasMedia(lineId) -> boolean
 *   window.VoiceAudio.hasClonedAudio(text, {lineId, character}) -> boolean
 *   window.VoiceAudio.CLONED_VOICE_ONLY (boolean flag)
 *   window.VoiceAudio.ready (Promise — resolves when the list loads/fails)
 */
(function (global) {
  'use strict';

  var LIST_URL = 'audio-generation-list.json';
  // CLONED-VOICE-ONLY (Wael 2026-12-14, interim until unified
  // voice-cloning TTS is approved): generic device TTS must NEVER
  // speak — the greeting in his real voice followed by a reply in a
  // different device voice is exactly what he rejected ("الصوت بيتغير
  // بعد ما برد"). Lines without a cloned clip are text-only. This is
  // the single switch: set it to false to restore the TTS fallback.
  var CLONED_VOICE_ONLY = true;
  var SPRITES_URL = 'assets/audio/sprites.json';
  var SPRITE_LOAD_WAIT_MS = 1200;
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

  /* ---------------- sprite index ---------------- */
  // sprites.json maps "<line_id>_<voice>" -> { file, start, dur } into
  // one of the two per-voice sprites (assets/audio/sprite_wael.mp3 /
  // sprite_asmaa.mp3). Fetched at boot like the list; if it fails, the
  // engine uses the per-line MP3 files instead, then TTS.
  var sprites = null;
  var spritesState = 'pending'; // 'pending' | 'loaded' | 'failed'
  var spritesReady = fetch(SPRITES_URL)
    .then(function (r) {
      if (!r.ok) throw new Error('sprites HTTP ' + r.status);
      return r.json();
    })
    .then(function (map) {
      sprites = map || {};
      spritesState = 'loaded';
    })
    .catch(function (err) {
      console.warn('[VoiceAudio] sprites index unavailable, per-file mode:', err);
      sprites = null;
      spritesState = 'failed';
    });

  function resolveEntry(text, lineId) {
    if (lineId && byId[lineId]) return byId[lineId];
    return lookup(text);
  }

  // Full media URL for one line + voice. The file is ALWAYS
  // "<line_id>_<voice>.mp3" — including the 16 conversation-intro lines
  // whose line_id already ends in the voice
  // ("global_intro_kennenlernen_wael" -> "..._wael_wael.mp3" on disk).
  // An earlier suffix guard that skipped appending _<voice> for those
  // lines looked for a file that does not exist and silently fell back
  // to TTS; it is deliberately NOT here.
  function mediaUrl(entry, kind, voice) {
    var folder = kind === 'video' ? 'assets/video/' : 'assets/audio/';
    var ext = kind === 'video' ? '.mp4' : '.mp3';
    var sub = entry.lesson === 'global' ? 'global/' : 'a1/' + entry.lesson + '/';
    return folder + sub + entry.line_id + '_' + voice + ext;
  }

  // Effective voice for a line: 'both' lines use the requested character;
  // a single-voice line (e.g. "Ich bin Herr Wael") always uses its own
  // voice, because the other character's file will never exist.
  function effectiveVoice(entry, character) {
    if (!entry) return character === 'asmaa' ? 'asmaa' : 'wael';
    if (entry.voice === 'wael' || entry.voice === 'asmaa') return entry.voice;
    return character === 'asmaa' ? 'asmaa' : 'wael';
  }

  // True when this exact line has a cloned-voice clip (sprite segment,
  // or the per-line MP3 the engine falls back to) for the character.
  // The chat uses this to decide what may be spoken at all while
  // CLONED_VOICE_ONLY is on: auto-voice, the «اسمع» button, and the
  // suggestion-card tap all key off it. Synchronous: callers that run
  // before the list loads should wait for VoiceAudio.ready first.
  function hasClonedAudio(text, opts) {
    opts = opts || {};
    var entry = resolveEntry(text, opts.lineId);
    // Every list line has a sprite segment for its voice(s), and the
    // per-line MP3 behind it is cloned voice too — list membership is
    // exactly "a cloned clip exists for this line".
    return !!entry;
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
  // onEnd receives `spoke`: true only if something was actually heard
  // (a media element fired 'playing', or a TTS utterance fired
  // 'onstart'). A TTS utterance that errors instantly in a voiceless
  // browser, or a clip that never started, ends with spoke=false, so
  // the caller can tell "reply delivered" from "reply never heard"
  // and fall back to a reply it can actually speak.
  function complete(callEnd) {
    if (!cur || cur.finished) return;
    cur.finished = true;
    var c = cur;
    cur = null;
    (c.timers || []).forEach(function (t) { clearTimeout(t); });
    try { if (global.speechSynthesis) global.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    try {
      if (c.audio) {
        c.audio.pause();
        // Sprite elements are shared per voice and stay loaded so the
        // next segment can seek instantly; only per-line elements and
        // video clips are unloaded here.
        if (!c.isSprite) { c.audio.removeAttribute('src'); c.audio.load(); }
      }
    } catch (e) { /* ignore */ }
    try { if (typeof c.spriteCleanup === 'function') c.spriteCleanup(); } catch (e) { /* ignore */ }
    try {
      if (c.video && c.video.parentNode) c.video.parentNode.removeChild(c.video);
      if (c.video) { c.video.removeAttribute('src'); c.video.load(); }
    } catch (e) { /* ignore */ }
    restoreContainer(c.container);
    lipStop();
    if (callEnd && typeof c.onEnd === 'function') {
      try { c.onEnd(c.spoke); } catch (e) { /* ignore */ }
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
      finished: false,
      isSprite: false,   // c.audio is a shared per-voice sprite element
      segEnd: 0,         // sprite segment end (media time), 0 when unused
      spriteCleanup: null,
      spoke: false       // true once something was actually heard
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
    if (CLONED_VOICE_ONLY) {
      // No cloned clip for this line: stay silent (text-only). The
      // reply ends unheard (spoke=false) — never a different voice.
      complete(true);
      return;
    }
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
    // Guarded: assigning a non-voice value throws synchronously and
    // would kill the whole reply (status stuck at "speaking"). Real
    // browsers only return genuine voices, but never let a bad voice
    // entry break the reply — speak with the default voice instead.
    if (voice) { try { u.voice = voice; } catch (e) { /* default voice */ } }
    var done = false;
    function finish() {
      if (done) return;
      done = true;
      complete(true);
    }
    u.onstart = function () {
      // Speech actually started — the reply is being heard.
      c.spoke = true;
      try {
        if (global.LipSync && typeof global.LipSync.startSpeaking === 'function') {
          global.LipSync.startSpeaking(u);
        }
      } catch (e) { /* ignore */ }
    };
    u.onend = finish;
    u.onerror = finish;
    // Start watchdog: a browser with no voice for the utterance may
    // queue it forever (no onstart, no onerror) — never leave the reply
    // hanging. If speech never started within 3s, end as unheard so
    // the caller can fall back to a reply it can actually speak.
    // (On a real phone onstart normally fires in well under a second.)
    later(c, 3000, function () {
      if (!c.spoke && cur === c && !c.finished) {
        try { global.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
        finish();
      }
    });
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

  /* ---------------- MP3 attempt (sprite-first) ---------------- */

  // One shared <audio> per voice for sprite segments. The element stays
  // loaded (its src is never removed) so consecutive segments seek
  // instantly. The timeupdate/ended guards are attached once per element.
  var spriteEls = {}; // voice -> <audio>

  function spriteEl(voice) {
    var el = spriteEls[voice];
    if (el) return el;
    try {
      el = new Audio();
    } catch (e) {
      return null;
    }
    el.preload = 'auto';
    spriteEls[voice] = el;
    // Backup segment-end guard: the 'playing'-started timer in
    // playSpriteSegment is primary; timeupdate (~4 Hz, driven by the
    // media clock) catches a missed or throttled timer. 'ended' covers a
    // segment that runs into the end of the sprite file.
    el.addEventListener('timeupdate', function () {
      if (!cur || cur.finished || cur.audio !== el || !cur.segEnd) return;
      try {
        if (el.currentTime >= cur.segEnd - 0.03) complete(true);
      } catch (e) { /* ignore */ }
    });
    el.addEventListener('ended', function () {
      if (cur && !cur.finished && cur.audio === el) complete(true);
    });
    return el;
  }

  // Dispatcher: sprite segment first, per-line MP3 second, TTS last
  // (playTTS is the final step inside playFileAudio).
  function playAudio(c, text, entry, voice, rate) {
    var key = entry.line_id + '_' + voice;
    if (spritesState === 'loaded') {
      var seg = sprites && sprites[key];
      if (seg) { playSpriteSegment(c, text, entry, seg, voice, rate); return; }
      playFileAudio(c, text, entry, voice, rate);
      return;
    }
    if (spritesState === 'pending') {
      // Index still loading (first ~second after boot): wait for it
      // briefly, then decide. Never hangs: the cap falls through.
      var decided = false;
      var token = seq;
      var decide = function () {
        if (decided || cur !== c || c.finished || token !== seq) return;
        decided = true;
        if (spritesState === 'loaded' && sprites && sprites[key]) {
          playSpriteSegment(c, text, entry, sprites[key], voice, rate);
        } else {
          playFileAudio(c, text, entry, voice, rate);
        }
      };
      spritesReady.then(decide, decide);
      setTimeout(decide, SPRITE_LOAD_WAIT_MS);
      return;
    }
    playFileAudio(c, text, entry, voice, rate);
  }

  // Play one segment from a per-voice sprite: seek, play, stop exactly
  // at start+dur. Played at natural speed (rate is ignored here, exactly
  // as the old per-line MP3 path ignored it). Any failure falls back to
  // the per-line MP3 file, then TTS.
  function playSpriteSegment(c, text, entry, seg, voice, rate) {
    var src = 'assets/audio/' + seg.file;
    var el = spriteEl(voice);
    if (!el) { playFileAudio(c, text, entry, voice, rate); return; }
    c.audio = el;
    c.isSprite = true;
    c.segEnd = seg.start + seg.dur;
    var movedOn = false;
    var started = false;   // play() was called
    var playing = false;   // 'playing' fired (media clock running)
    var endScheduled = false;
    var listeners = [];
    function on(type, fn, opts) {
      el.addEventListener(type, fn, opts);
      listeners.push([type, fn]);
    }
    function cleanupListeners() {
      for (var i = 0; i < listeners.length; i++) {
        try { el.removeEventListener(listeners[i][0], listeners[i][1]); } catch (e) { /* ignore */ }
      }
      listeners.length = 0;
    }
    c.spriteCleanup = cleanupListeners;
    function fallback() {
      if (movedOn || cur !== c || c.finished) return;
      movedOn = true;
      cleanupListeners();
      try { el.pause(); } catch (e) { /* ignore */ }
      c.audio = null;
      c.isSprite = false;
      playFileAudio(c, text, entry, voice, rate);
    }
    function endSegment() {
      if (cur !== c || c.finished || movedOn) return;
      try { el.pause(); } catch (e) { /* ignore */ }
      complete(true);
    }
    // Seek first (element paused), verify the seek landed, THEN play.
    // Setting currentTime is a silent no-op when the resource is not
    // seekable (e.g. a server that answers Range requests with a plain
    // 200, or a partial cache entry): without the check the element
    // would play the WRONG audio from position 0 and the end timer
    // (computed from the media clock) would hang for minutes. A failed
    // or unconfirmed seek falls back to the per-line MP3, then TTS —
    // never a stuck "speaking" state, never wrong audio.
    function startSegment() {
      if (movedOn || cur !== c || c.finished || started) return;
      started = true;
      var seekDone = false;
      function doPlay() {
        if (seekDone || movedOn || cur !== c || c.finished) return;
        seekDone = true;
        var p = null;
        try {
          p = el.play();
        } catch (e) { fallback(); return; }
        if (p && typeof p.catch === 'function') p.catch(function () { fallback(); });
      }
      var needSeek = true;
      try { needSeek = Math.abs(el.currentTime - seg.start) > 0.5; } catch (e) { needSeek = true; }
      if (!needSeek) { doPlay(); return; }
      on('seeked', function onSeeked() {
        try {
          if (Math.abs(el.currentTime - seg.start) > 1.0) {
            console.warn('[VoiceAudio] sprite seek missed (at ' + el.currentTime + ', want ' + seg.start + '), falling back to per-file');
            fallback();
            return;
          }
        } catch (e) { /* ignore, play anyway */ }
        doPlay();
      }, { once: true });
      try {
        el.currentTime = seg.start;
      } catch (e) { fallback(); return; }
      // Seek never confirmed within 3s -> fall back, never hang.
      later(c, 3000, function () {
        if (!seekDone && !movedOn && cur === c && !c.finished) {
          console.warn('[VoiceAudio] sprite seek unconfirmed, falling back to per-file:', src);
          fallback();
        }
      });
    }
    // 'playing' (once per segment): start the mouth pulses and the exact
    // end timer, measured from the media clock at that moment. The timer
    // is capped at seg.dur + 2s: if the seek ever failed silently and the
    // clock is far from segEnd, the segment still ends on time instead
    // of leaving the player "speaking" for minutes.
    on('playing', function onPlaying() {
      if (movedOn || cur !== c || c.finished || endScheduled) return;
      playing = true;
      endScheduled = true;
      c.spoke = true; // the segment is actually being heard
      lipStartTimer();
      var remainMs = Math.max(150, Math.min((c.segEnd - el.currentTime) * 1000, seg.dur * 1000 + 2000));
      later(c, remainMs, function () { endSegment(); });
    }, { once: true });
    on('error', function onErr() {
      console.warn('[VoiceAudio] sprite failed, falling back to per-file:', src);
      fallback();
    }, { once: true });
    // Stall guard: metadata never arrived, or play() never started the
    // media clock within the load timeout -> fall through, never hang.
    later(c, AUDIO_TIMEOUT_MS, function () {
      if (!movedOn && cur === c && !c.finished && !playing) {
        console.warn('[VoiceAudio] sprite not playable, falling back to per-file:', src);
        fallback();
      }
    });
    try {
      if (el.getAttribute('data-sprite-src') !== src) {
        el.setAttribute('data-sprite-src', src);
        el.src = src;
      }
    } catch (e) { fallback(); return; }
    if (el.readyState >= 1) {
      startSegment();
    } else {
      on('loadedmetadata', function onMeta() {
        startSegment();
      }, { once: true });
    }
  }

  // Per-line MP3 file (assets/audio/.../<line_id>_<voice>.mp3), then TTS.
  function playFileAudio(c, text, entry, voice, rate) {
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
      if (cur === c && !c.finished) { c.spoke = true; lipStartTimer(); }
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
    video.addEventListener('playing', function () {
      if (cur === c && !c.finished) c.spoke = true; // clip audio heard
    });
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
      if (typeof opts.onEnd === 'function') { try { opts.onEnd(false); } catch (e) { /* ignore */ } }
      return;
    }
    if (!opts._noStop) stop();
    if (!listLoaded && !opts._listWaited) {
      // The line index is still loading (first moments after boot):
      // wait for it so a cloned line is recognised as cloned instead
      // of ending silent. ready resolves on failure too — never hangs.
      var waitToken = seq;
      ready.then(function () {
        if (waitToken !== seq) return; // stopped / superseded meanwhile
        opts._listWaited = true;
        opts._noStop = true;
        playGerman(text, opts);
      });
      return;
    }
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

  // onEnd receives `anySpoke`: true when at least one part was actually
  // heard (media 'playing' or TTS 'onstart'). A sequence whose parts all
  // ended unheard reports false, so the caller can fall back to a reply
  // it can actually speak instead of ending in silence.
  function playSequence(parts, opts) {
    opts = opts || {};
    if (!parts || !parts.length) {
      if (typeof opts.onEnd === 'function') { try { opts.onEnd(false); } catch (e) { /* ignore */ } }
      return;
    }
    stop();
    var idx = 0;
    var mySeq = seq;
    var anySpoke = false;
    function next(spoke) {
      if (spoke) anySpoke = true;
      if (mySeq !== seq) return; // stopped by a newer play/stop
      if (idx >= parts.length) {
        if (typeof opts.onEnd === 'function') { try { opts.onEnd(anySpoke); } catch (e) { /* ignore */ } }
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
    hasClonedAudio: hasClonedAudio,
    CLONED_VOICE_ONLY: CLONED_VOICE_ONLY,
    isListLoaded: function () { return listLoaded; },
    ready: ready,
    // Debug hook for verification (mirrors Conversation._test): read-only
    // view of the sprite index, its load state, and the sprite elements.
    // The public API above is unchanged.
    _debug: {
      sprites: function () { return sprites; },
      spritesState: function () { return spritesState; },
      spriteEls: function () { return spriteEls; }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
