/* App shell for "اتكلم ألمانى مع هير وائل" — Speak German with Herr Wael.
 * Hash routing, progress in localStorage, speech, exercise engine.
 * Depends on (all optional, guarded): window.CURRICULUM (js/data.js),
 * window.LipSync (js/lipsync.js), window.Conversation (js/conversation.js).
 */
(function () {
  'use strict';

  var PROGRESS_KEY = 'daw-progress-v1';
  var TOTAL_LESSONS_PER_LEVEL = 24;
  var LEVELS = ['A1', 'A2', 'B1'];

  var CHARACTERS = {
    wael: { key: 'wael', name: 'Herr Wael', ar: 'هير وائل', img: 'assets/herr-wael.webp', role: 'مدرّس اللغة الألمانية' },
    asmaa: { key: 'asmaa', name: 'Frau Asmaa', ar: 'فراو أسماء', img: 'assets/frau-asmaa.webp', role: 'مدرّسة اللغة الألمانية' }
  };

  var PRAISES = [
    { de: 'Richtig! Sehr gut!', ar: 'أحسنت! إجابة صحيحة!' },
    { de: 'Wunderbar!', ar: 'ممتاز! رائع!' },
    { de: 'Genau!', ar: 'صحيح تمامًا!' },
    { de: 'Super gemacht!', ar: 'عمل رائع!' },
    { de: 'Fantastisch!', ar: 'مذهل! أحسنت!' },
    { de: 'Toll! Weiter so!', ar: 'رائع! واصل على هذا المستوى!' },
    { de: 'Prima! Sehr gut!', ar: 'ممتاز! أحسنت!' },
    { de: 'Bravo! Das war richtig!', ar: 'برافو! إجابة صحيحة!' }
  ];

  /* ---------------- State ---------------- */

  function todayStr() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function loadProgress() {
    var def = { character: 'wael', completed: {}, score: 0, streak: 0, lastDay: '' };
    try {
      var raw = localStorage.getItem(PROGRESS_KEY);
      if (!raw) return def;
      var parsed = JSON.parse(raw);
      return {
        character: parsed.character || 'wael',
        completed: parsed.completed || {},
        score: typeof parsed.score === 'number' ? parsed.score : 0,
        streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
        lastDay: parsed.lastDay || ''
      };
    } catch (e) {
      return def;
    }
  }

  function saveProgress() {
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(state.progress)); } catch (e) { /* storage unavailable */ }
  }

  var state = {
    progress: loadProgress(),
    // exercise state for the currently open lesson: { 'A1-1': { done: {0:true}, tries: {0:1} } }
    exerciseState: {}
  };

  function completedCount(level) {
    var n = 0;
    Object.keys(state.progress.completed).forEach(function (k) {
      if (k.indexOf(level + '-') === 0) n++;
    });
    return n;
  }

  function totalCompleted() {
    return Object.keys(state.progress.completed).length;
  }

  function isCompleted(level, num) {
    return !!state.progress.completed[level + '-' + num];
  }

  function markCompleted(level, num) {
    var key = level + '-' + num;
    if (state.progress.completed[key]) return;
    state.progress.completed[key] = true;
    touchStreak();
    saveProgress();
  }

  // Streak = consecutive days with at least one completed exercise.
  function touchStreak() {
    var today = todayStr();
    if (state.progress.lastDay === today) return;
    var yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    var ym = String(yesterday.getMonth() + 1).padStart(2, '0');
    var yd = String(yesterday.getDate()).padStart(2, '0');
    var yStr = yesterday.getFullYear() + '-' + ym + '-' + yd;
    if (state.progress.lastDay === yStr) {
      state.progress.streak = (state.progress.streak || 0) + 1;
    } else {
      state.progress.streak = 1;
    }
    state.progress.lastDay = today;
  }

  function addScore(points) {
    state.progress.score = (state.progress.score || 0) + points;
    saveProgress();
  }

  function setCharacter(key) {
    if (!CHARACTERS[key]) return;
    state.progress.character = key;
    saveProgress();
  }

  function currentCharacter() {
    return CHARACTERS[state.progress.character] || CHARACTERS.wael;
  }

  /* ---------------- Helpers ---------------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* Escape, then wrap Latin-script (German) words in a <span class="de-term">
   * so they read clearly inside Arabic sentences (own bidi isolation,
   * teal + bold). The leading [^&A-Za-z;] guard keeps the match out of
   * HTML entities (&amp; &quot; &#39;) produced by esc(). Text unchanged. */
  function escDe(s) {
    return esc(s).replace(/(^|[^&A-Za-z;])([A-Za-zÄÖÜäöüßẞ][A-Za-zÄÖÜäöüßẞ0-9'’\-]*)/g,
      '$1<span class="de-term">$2</span>');
  }

  function getCurriculum() {
    if (typeof window.CURRICULUM !== 'undefined' && window.CURRICULUM) return window.CURRICULUM;
    return null;
  }

  function getLesson(level, num) {
    var cur = getCurriculum();
    if (!cur || !cur[level]) return null;
    for (var i = 0; i < cur[level].length; i++) {
      if (cur[level][i].n === num) return cur[level][i];
    }
    return null;
  }

  function lessonKey(level, num) { return level + '-' + num; }

  var toastTimer = null;
  function showToast(text) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth; // restart animation
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }

  /* ---------------- Speech ---------------- */

  var currentUtterance = null;

  function pickGermanVoice() {
    if (!('speechSynthesis' in window)) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    for (var i = 0; i < voices.length; i++) {
      if (voices[i].lang && voices[i].lang.toLowerCase().indexOf('de-de') === 0) return voices[i];
    }
    for (var j = 0; j < voices.length; j++) {
      if (voices[j].lang && voices[j].lang.toLowerCase().indexOf('de') === 0) return voices[j];
    }
    return null;
  }

  function speak(text, opts) {
    opts = opts || {};
    // Real voices first: VoiceAudio tries video clip, then cloned-voice
    // MP3, then browser TTS — all silently. Falls back to the legacy
    // direct-TTS path below only if the engine is unavailable.
    if (typeof window.VoiceAudio !== 'undefined' && window.VoiceAudio) {
      try {
        window.VoiceAudio.playGerman(text, {
          character: state.progress.character,
          rate: opts.rate,
          videoContainer: opts.videoContainer || lessonVideoStage(),
          onEnd: opts.onEnd
        });
        return null;
      } catch (e) { /* fall through to legacy TTS */ }
    }
    if (!('speechSynthesis' in window) || !text) return null;
    try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    var u = new SpeechSynthesisUtterance(text);
    u.lang = opts.lang || 'de-DE';
    u.rate = typeof opts.rate === 'number' ? opts.rate : 0.9;
    var voice = pickGermanVoice();
    if (voice && u.lang.toLowerCase().indexOf('de') === 0) u.voice = voice;
    currentUtterance = u;
    u.onstart = function () {
      if (typeof window.LipSync !== 'undefined' && window.LipSync && typeof window.LipSync.startSpeaking === 'function') {
        try { window.LipSync.startSpeaking(u); } catch (e) { /* ignore */ }
      }
    };
    var stopLip = function () {
      if (typeof window.LipSync !== 'undefined' && window.LipSync && typeof window.LipSync.stop === 'function') {
        try { window.LipSync.stop(); } catch (e) { /* ignore */ }
      }
    };
    u.onend = stopLip;
    u.onerror = stopLip;
    window.speechSynthesis.speak(u);
    return u;
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
    if (typeof window.LipSync !== 'undefined' && window.LipSync && typeof window.LipSync.stop === 'function') {
      try { window.LipSync.stop(); } catch (e) { /* ignore */ }
    }
  }

  // MUST be called on EVERY correct answer, everywhere.
  function encourage() {
    var p = PRAISES[Math.floor(Math.random() * PRAISES.length)];
    showToast(p.de + ' ' + p.ar);
    // Spoken too, with the real voice when its media exists (the praise
    // lines are global entries in the audio list; video clip when the
    // lesson video stage is on screen, else MP3, else TTS).
    if (typeof window.VoiceAudio !== 'undefined' && window.VoiceAudio) {
      try {
        window.VoiceAudio.playGerman(p.de, {
          character: state.progress.character,
          videoContainer: lessonVideoStage()
        });
      } catch (e) { speak(p.de, { rate: 0.9 }); }
    } else {
      speak(p.de, { rate: 0.9 });
    }
    return p;
  }

  // The inline video stage in the open lesson view (null elsewhere).
  function lessonVideoStage() {
    return document.getElementById('lesson-video-stage');
  }

  // 'a1-01' style slug for a lesson, matching the audio list's line_ids.
  function lessonSlug(level, num) {
    return String(level || 'A1').toLowerCase() + '-' + String(num).padStart(2, '0');
  }

  /* ---------------- Exercise engine ---------------- */

  function normalizeText(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[.,!?؟،;:«»"„“”'’()\-–—]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function similarity(a, b) {
    // Jaccard over word sets, with a containment bonus.
    var aw = normalizeText(a).split(' ').filter(Boolean);
    var bw = normalizeText(b).split(' ').filter(Boolean);
    if (!aw.length || !bw.length) return 0;
    var setA = {};
    aw.forEach(function (w) { setA[w] = true; });
    var inter = 0;
    bw.forEach(function (w) { if (setA[w]) inter++; });
    var union = {};
    aw.concat(bw).forEach(function (w) { union[w] = true; });
    var j = inter / Object.keys(union).length;
    var contain = inter / Math.min(aw.length, bw.length);
    return Math.max(j, contain * 0.8);
  }

  function exState(level, num) {
    var k = lessonKey(level, num);
    if (!state.exerciseState[k]) state.exerciseState[k] = { done: {}, tries: {} };
    return state.exerciseState[k];
  }

  function exerciseDoneCount(level, num, total) {
    var st = exState(level, num);
    var n = 0;
    for (var i = 0; i < total; i++) if (st.done[i]) n++;
    return n;
  }

  function updateLessonProgress(level, num, total) {
    var bar = document.querySelector('[data-progress-bar]');
    var txt = document.querySelector('[data-progress-text]');
    var done = exerciseDoneCount(level, num, total);
    if (bar) bar.style.width = total ? Math.round((done / total) * 100) + '%' : '0%';
    if (txt) txt.textContent = 'تم حل ' + done + ' من ' + total + ' تمارين';
    var finishBtn = document.querySelector('[data-finish-btn]');
    if (finishBtn) {
      var allDone = total > 0 && done === total;
      finishBtn.disabled = !allDone;
    }
  }

  function maybeCompleteLesson(level, num, total) {
    var done = exerciseDoneCount(level, num, total);
    if (total > 0 && done === total) {
      markCompleted(level, num);
      updateLessonProgress(level, num, total);
      var badge = document.querySelector('[data-lesson-done]');
      if (badge) badge.hidden = false;
    }
  }

  function onExerciseCorrect(level, num, idx, total, isNew) {
    var st = exState(level, num);
    var wasDone = !!st.done[idx];
    st.done[idx] = true;
    if (!wasDone) {
      addScore(10);
      touchStreak();
      saveProgress();
    }
    encourage();
    updateLessonProgress(level, num, total);
    maybeCompleteLesson(level, num, total);
  }

  function renderMcq(ex, idx, level, num, total) {
    var st = exState(level, num);
    var done = !!st.done[idx];
    var html = '<div class="exercise" data-ex="' + idx + '">';
    html += '<p class="ex-q" dir="ltr">' + esc(ex.q) + '</p>';
    if (ex.prompt) html += '<p class="ex-prompt">' + esc(ex.prompt) + '</p>';
    html += '<div class="options">';
    (ex.options || []).forEach(function (opt, oi) {
      var cls = 'option-btn';
      if (done && oi === ex.answer) cls += ' correct';
      html += '<button type="button" class="' + cls + '" data-mcq="' + idx + '" data-opt="' + oi + '"' +
        (done ? ' disabled' : '') + '>' + esc(opt) + '</button>';
    });
    html += '</div>';
    html += '<p class="ex-feedback' + (done ? ' good' : '') + '" data-feedback="' + idx + '">' +
      (done ? 'إجابة صحيحة! أحسنت.' : '') + '</p>';
    if (done) html += '<p class="ex-done-badge">تم حل هذا التمرين ✓</p>';
    html += '</div>';
    return html;
  }

  function renderFill(ex, idx, level, num, total) {
    var st = exState(level, num);
    var done = !!st.done[idx];
    var html = '<div class="exercise" data-ex="' + idx + '">';
    html += '<p class="ex-q" dir="ltr">' + esc(ex.q) + '</p>';
    if (ex.hint) html += '<p class="ex-prompt">تلميح: ' + esc(ex.hint) + '</p>';
    html += '<div class="speak-row"><input type="text" class="fill-input" data-fill="' + idx + '" placeholder="اكتب الإجابة هنا…" autocomplete="off"' +
      (done ? ' disabled' : '') + '>';
    html += '<button type="button" class="btn btn-primary" data-fill-check="' + idx + '"' +
      (done ? ' disabled' : '') + '>تحقق</button></div>';
    html += '<p class="ex-feedback' + (done ? ' good' : '') + '" data-feedback="' + idx + '">' +
      (done ? 'إجابة صحيحة! أحسنت.' : '') + '</p>';
    if (done) html += '<p class="ex-done-badge">تم حل هذا التمرين ✓</p>';
    html += '</div>';
    return html;
  }

  function renderSpeak(ex, idx, level, num, total) {
    var st = exState(level, num);
    var done = !!st.done[idx];
    var hasSR = typeof window.SpeechRecognition !== 'undefined' || typeof window.webkitSpeechRecognition !== 'undefined';
    var html = '<div class="exercise" data-ex="' + idx + '">';
    html += '<p class="ex-prompt">' + esc(ex.prompt || 'اقرأ الجملة التالية بصوت عالٍ:') + '</p>';
    html += '<p class="ex-q" dir="ltr">' + esc(ex.sentence) + '</p>';
    if (ex.ar) html += '<p class="ex-prompt">' + esc(ex.ar) + '</p>';
    html += '<div class="model-say-row"><button type="button" class="speak-btn model-say-btn" data-say="' + esc(ex.sentence) + '" aria-label="استمع للنطق الصحيح">🔊</button>' +
      '<span class="model-say-label">استمع للنطق الصحيح</span></div>';
    html += '<div class="speak-row">';
    if (hasSR) {
      html += '<button type="button" class="mic-btn" data-mic="' + idx + '" aria-label="تحدث الآن" ' + (done ? 'disabled' : '') + '>🎙</button>';
    }
    html += '<input type="text" class="speak-input" data-speak-input="' + idx + '" placeholder="أو اكتب الجملة هنا…" autocomplete="off"' +
      (done ? ' disabled' : '') + '>';
    html += '<button type="button" class="btn btn-primary" data-speak-check="' + idx + '"' +
      (done ? ' disabled' : '') + '>تحقق</button></div>';
    html += '<p class="ex-feedback' + (done ? ' good' : '') + '" data-feedback="' + idx + '">' +
      (done ? 'نطق صحيح! أحسنت.' : '') + '</p>';
    if (done) html += '<p class="ex-done-badge">تم حل هذا التمرين ✓</p>';
    html += '</div>';
    return html;
  }

  function renderExercise(ex, idx, level, num, total) {
    if (ex.type === 'mcq') return renderMcq(ex, idx, level, num, total);
    if (ex.type === 'fill') return renderFill(ex, idx, level, num, total);
    if (ex.type === 'speak') return renderSpeak(ex, idx, level, num, total);
    return '';
  }

  function bindExercises(container, lesson, level, num) {
    var total = (lesson.exercises || []).length;

    // MCQ
    container.querySelectorAll('[data-mcq]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = parseInt(btn.getAttribute('data-mcq'), 10);
        var oi = parseInt(btn.getAttribute('data-opt'), 10);
        var ex = lesson.exercises[idx];
        var st = exState(level, num);
        if (st.done[idx]) return;
        var fb = container.querySelector('[data-feedback="' + idx + '"]');
        if (oi === ex.answer) {
          btn.classList.add('correct');
          container.querySelectorAll('[data-mcq="' + idx + '"]').forEach(function (b) { b.disabled = true; });
          if (fb) { fb.textContent = 'إجابة صحيحة! أحسنت.'; fb.className = 'ex-feedback good'; }
          onExerciseCorrect(level, num, idx, total);
        } else {
          st.tries[idx] = (st.tries[idx] || 0) + 1;
          btn.classList.add('wrong');
          btn.disabled = true;
          if (st.tries[idx] >= 2) {
            var correctBtn = container.querySelector('[data-mcq="' + idx + '"][data-opt="' + ex.answer + '"]');
            if (correctBtn) correctBtn.classList.add('correct');
            container.querySelectorAll('[data-mcq="' + idx + '"]').forEach(function (b) { b.disabled = true; });
            if (fb) { fb.textContent = 'الإجابة الصحيحة: ' + (ex.options[ex.answer] || ''); fb.className = 'ex-feedback info'; }
          } else {
            if (fb) { fb.textContent = 'حاول مرة أخرى — أنت قريب!'; fb.className = 'ex-feedback bad'; }
          }
        }
      });
    });

    // Fill
    container.querySelectorAll('[data-fill-check]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = parseInt(btn.getAttribute('data-fill-check'), 10);
        var ex = lesson.exercises[idx];
        var st = exState(level, num);
        if (st.done[idx]) return;
        var input = container.querySelector('[data-fill="' + idx + '"]');
        var fb = container.querySelector('[data-feedback="' + idx + '"]');
        var given = normalizeText(input ? input.value : '');
        var expected = normalizeText(ex.answer);
        if (given && given === expected) {
          if (input) input.disabled = true;
          btn.disabled = true;
          if (fb) { fb.textContent = 'إجابة صحيحة! أحسنت.'; fb.className = 'ex-feedback good'; }
          onExerciseCorrect(level, num, idx, total);
        } else {
          if (fb) { fb.textContent = 'ليست صحيحة بعد — حاول مرة أخرى.'; fb.className = 'ex-feedback bad'; }
        }
      });
    });

    // Speak: text check
    function checkSpeak(idx, said) {
      var ex = lesson.exercises[idx];
      var st = exState(level, num);
      if (st.done[idx]) return;
      var fb = container.querySelector('[data-feedback="' + idx + '"]');
      var sim = similarity(said, ex.sentence);
      var normSaid = normalizeText(said);
      var normTarget = normalizeText(ex.sentence);
      var keyWords = normTarget.split(' ').filter(function (w) { return w.length > 2; });
      var hit = keyWords.filter(function (w) { return normSaid.indexOf(w) !== -1; }).length;
      var ok = sim >= 0.7 || (keyWords.length > 0 && hit / keyWords.length >= 0.7) || normSaid === normTarget;
      if (ok) {
        container.querySelectorAll('[data-speak-input="' + idx + '"], [data-speak-check="' + idx + '"], [data-mic="' + idx + '"]').forEach(function (el) { el.disabled = true; });
        if (fb) { fb.textContent = 'نطق صحيح! أحسنت.'; fb.className = 'ex-feedback good'; }
        onExerciseCorrect(level, num, idx, total);
      } else {
        if (fb) {
          fb.textContent = 'حاول مرة أخرى. الجملة الصحيحة: ' + ex.sentence;
          fb.className = 'ex-feedback bad';
        }
      }
    }

    container.querySelectorAll('[data-speak-check]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = parseInt(btn.getAttribute('data-speak-check'), 10);
        var input = container.querySelector('[data-speak-input="' + idx + '"]');
        checkSpeak(idx, input ? input.value : '');
      });
    });

    // Speak: microphone
    container.querySelectorAll('[data-mic]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = parseInt(btn.getAttribute('data-mic'), 10);
        var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) return;
        var fb = container.querySelector('[data-feedback="' + idx + '"]');
        var rec;
        try { rec = new SR(); } catch (e) { return; }
        rec.lang = 'de-DE';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        btn.classList.add('listening');
        if (fb) { fb.textContent = 'أستمع إليك… تحدث الآن.'; fb.className = 'ex-feedback info'; }
        rec.onresult = function (ev) {
          var said = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
          btn.classList.remove('listening');
          checkSpeak(idx, said);
        };
        rec.onerror = function () {
          btn.classList.remove('listening');
          if (fb) { fb.textContent = 'تعذّر سماعك — جرّب كتابة الجملة.'; fb.className = 'ex-feedback bad'; }
        };
        rec.onend = function () { btn.classList.remove('listening'); };
        try { rec.start(); } catch (e) { btn.classList.remove('listening'); }
      });
    });
  }

  /* ---------------- Screens ---------------- */

  var appEl = null;

  function charPickerHtml() {
    return '<div class="char-picker">' + Object.keys(CHARACTERS).map(function (key) {
      var c = CHARACTERS[key];
      var sel = state.progress.character === key;
      return '<button type="button" class="char-card' + (sel ? ' selected' : '') + '" data-char="' + key + '" aria-pressed="' + sel + '">' +
        '<img src="' + c.img + '" alt="' + esc(c.name) + '" loading="lazy">' +
        '<span class="char-name">' + esc(c.name) + '</span>' +
        '<span class="char-role">' + esc(c.ar) + ' — ' + esc(c.role) + '</span>' +
        '</button>';
    }).join('') + '</div>';
  }

  function renderHome() {
    var c = currentCharacter();
    var html = '<section class="screen hero">' +
      '<img class="hero-avatar" src="' + c.img + '" alt="' + esc(c.name) + '">' +
      '<h1>اتكلم ألمانى مع هير وائل</h1>' +
      '<p class="subtitle">تعلّم الألمانية مع شخصية ذكاء اصطناعي — بالصوت والكتابة، ومع مزامنة الشفايف كأنها تتحدث معك فعلًا.</p>' +
      '</section>' +

      '<h2>اختر شخصيتك</h2>' +
      charPickerHtml() +

      '<div class="card progress-summary" style="margin-top:16px">' +
        '<div><span class="stat-num">' + totalCompleted() + '</span><span class="stat-label">دروس مكتملة</span></div>' +
        '<div><span class="stat-num">' + state.progress.score + '</span><span class="stat-label">النقاط</span></div>' +
        '<div><span class="stat-num">' + state.progress.streak + '</span><span class="stat-label">أيام متتالية</span></div>' +
      '</div>' +

      '<div class="btn-row">' +
        '<a class="btn btn-primary btn-block" href="#/levels">ابدأ التعلم</a>' +
        '<a class="btn btn-accent btn-block" href="#/chat">محادثة حرة مع ' + esc(c.ar) + '</a>' +
      '</div>';
    appEl.innerHTML = html;
    appEl.querySelectorAll('[data-char]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setCharacter(btn.getAttribute('data-char'));
        renderHome();
      });
    });
  }

  function renderLevels() {
    var cur = getCurriculum();
    var html = '<section class="screen">' +
      '<a class="back-link" href="#/">← الرئيسية</a>' +
      '<h1>المستويات</h1>' +
      '<p class="subtitle">اختر المستوى وابدأ من الدرس الأول — كل المستويات مفتوحة.</p>' +
      '<div class="level-grid">';
    LEVELS.forEach(function (lvl) {
      var count = cur && cur[lvl] ? cur[lvl].length : TOTAL_LESSONS_PER_LEVEL;
      var done = completedCount(lvl);
      html += '<a class="level-card" href="#/level/' + lvl + '">' +
        '<span class="level-badge">' + lvl + '</span>' +
        '<span class="level-info"><span class="level-title">المستوى ' + lvl + '</span>' +
        '<span class="level-meta">' + count + ' درسًا • أكملت ' + done + ' من ' + count + '</span></span>' +
        '<span class="level-arrow">‹</span></a>';
    });
    html += '</div></section>';
    appEl.innerHTML = html;
  }

  function renderLessonList(level) {
    var cur = getCurriculum();
    var lessons = cur && cur[level] ? cur[level] : null;
    var html = '<section class="screen">' +
      '<a class="back-link" href="#/levels">← المستويات</a>' +
      '<h1>المستوى ' + esc(level) + '</h1>';
    if (!lessons) {
      html += '<div class="card empty-state">دروس هذا المستوى تُجهَّز الآن — عُد قريبًا.</div></section>';
      appEl.innerHTML = html;
      return;
    }
    html += '<p class="subtitle">أكملت ' + completedCount(level) + ' من ' + lessons.length + ' درسًا.</p><ul class="lesson-list">';
    lessons.forEach(function (lesson) {
      var done = isCompleted(level, lesson.n);
      var shell = lesson.full === false;
      html += '<li><a class="lesson-row' + (done ? ' done' : '') + (shell ? ' shell' : '') + '" href="#/lesson/' + level + '/' + lesson.n + '">' +
        '<span class="lesson-num">' + (done ? '✓' : lesson.n) + '</span>' +
        '<span class="lesson-titles"><span class="de" dir="ltr">' + esc(lesson.title) + (shell ? '<span class="shell-tag">قريبًا</span>' : '') + '</span>' +
        '<span class="ar">' + esc(lesson.ar || '') + '</span></span>' +
        (done ? '<span class="lesson-check">✓</span>' : '') +
        '</a></li>';
    });
    html += '</ul></section>';
    appEl.innerHTML = html;
  }

  function renderLesson(level, num) {
    var lesson = getLesson(level, num);
    var c = currentCharacter();
    if (!lesson) {
      appEl.innerHTML = '<section class="screen error-state"><h1>الدرس غير موجود</h1>' +
        '<p class="subtitle">تأكد من رقم الدرس وحاول مجددًا.</p>' +
        '<a class="btn btn-primary" href="#/level/' + esc(level) + '">عودة إلى دروس ' + esc(level) + '</a></section>';
      return;
    }
    var isShell = lesson.full === false;
    var exercises = lesson.exercises || [];
    var total = exercises.length;
    var doneCount = exerciseDoneCount(level, num, total);
    var isDone = isCompleted(level, num);

    var html = '<section class="screen">';
    html += '<a class="back-link" href="#/level/' + esc(level) + '">← دروس ' + esc(level) + '</a>';

    // Header with avatar
    html += '<div class="lesson-head">' +
      '<img id="lesson-avatar" class="lesson-avatar" src="' + c.img + '" alt="' + esc(c.name) + '">' +
      '<div><h1 dir="ltr">' + esc(lesson.title) + '</h1>' +
      '<p class="ar-title">' + esc(lesson.ar || '') + '</p>' +
      '<p class="meta-line" data-lesson-done ' + (isDone ? '' : 'hidden') + '>✓ درس مكتمل — أحسنت!</p>' +
      '</div></div>';

    // Inline video stage: a line with a SadTalker clip plays its video
    // here (4:3, undistorted) instead of inside the 84px avatar.
    // Hidden until a clip actually plays; the engine hides it again after.
    html += '<div id="lesson-video-stage" class="lesson-video-stage" data-auto-hide="1" hidden></div>';

    // Grammar + goal
    html += '<div class="card">';
    if (lesson.grammar) html += '<p class="meta-line"><strong>القاعدة:</strong> ' + escDe(lesson.grammar) + '</p>';
    if (lesson.goal) html += '<p class="meta-line"><strong>هدف الدرس:</strong> ' + escDe(lesson.goal) + '</p>';
    if (lesson.topic) html += '<p class="meta-line"><strong>الموضوع:</strong> ' + escDe(lesson.topic) + '</p>';
    html += '</div>';

    if (isShell) {
      html += '<div class="notice">المحتوى الكامل لهذا الدرس قريبًا — نعمل على تجهيزه الآن.</div>';
    }

    // Explanation
    if (lesson.explain) {
      html += '<h2>الشرح</h2><div class="card"><p class="explain">' + escDe(lesson.explain) + '</p></div>';
    }

    // Examples
    if (lesson.examples && lesson.examples.length) {
      html += '<h2>أمثلة</h2><div class="card">';
      lesson.examples.forEach(function (ex, i) {
        html += '<div class="example-row"><div class="example-text">' +
          '<span class="de" dir="ltr">' + esc(ex.de) + '</span>' +
          '<span class="ar">' + esc(ex.ar || '') + '</span></div>' +
          '<button type="button" class="speak-btn" data-say="' + esc(ex.de) + '" data-line-id="' + lessonSlug(level, num) + '_ex' + (i + 1) + '" aria-label="استمع">🔊</button></div>';
      });
      html += '</div>';
    }

    // Vocabulary
    if (lesson.vocab && lesson.vocab.length) {
      html += '<h2>مفردات الدرس</h2><div class="card">';
      lesson.vocab.forEach(function (v, i) {
        html += '<div class="vocab-row"><div class="vocab-text">' +
          '<span class="de" dir="ltr">' + esc(v.de) + '</span>' +
          '<span class="ar">' + esc(v.ar || '') + '</span></div>' +
          '<button type="button" class="speak-btn" data-say="' + esc(v.de) + '" data-line-id="' + lessonSlug(level, num) + '_v' + (i + 1) + '" aria-label="استمع">🔊</button></div>';
      });
      html += '</div>';
    }

    // Exercises
    if (total > 0) {
      html += '<h2>التمارين</h2><div class="card">';
      html += '<div class="progress-bar"><span data-progress-bar style="width:' + (total ? Math.round((doneCount / total) * 100) : 0) + '%"></span></div>';
      html += '<p class="progress-text" data-progress-text>تم حل ' + doneCount + ' من ' + total + ' تمارين</p>';
      exercises.forEach(function (ex, i) { html += renderExercise(ex, i, level, num, total); });
      html += '</div>';
    } else if (!isShell) {
      html += '<div class="card empty-state">لا توجد تمارين في هذا الدرس بعد.</div>';
    }

    // Finish + next
    var nextNum = num + 1;
    var hasNext = !!getLesson(level, nextNum);
    html += '<div class="btn-row">';
    if (!isShell && total > 0) {
      html += '<button type="button" class="btn btn-accent btn-block" data-finish-btn ' + (doneCount === total ? '' : 'disabled') + '>أنهيت الدرس ✓</button>';
    }
    if (hasNext) {
      html += '<a class="btn btn-primary btn-block" href="#/lesson/' + level + '/' + nextNum + '">التالي: الدرس ' + nextNum + '</a>';
    } else {
      html += '<a class="btn btn-primary btn-block" href="#/level/' + level + '">عودة إلى دروس ' + esc(level) + '</a>';
    }
    html += '</div></section>';

    appEl.innerHTML = html;

    // Listen buttons — via the real-voice engine (video clip / MP3 / TTS).
    // data-line-id pins the exact list line; if that id is missing from
    // the list (some vocab slots are), the engine falls back to a lookup
    // by the German text, then to TTS.
    appEl.querySelectorAll('[data-say]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        appEl.querySelectorAll('.speak-btn.speaking').forEach(function (b) { b.classList.remove('speaking'); });
        btn.classList.add('speaking');
        var clearSpeaking = function () { btn.classList.remove('speaking'); };
        if (typeof window.VoiceAudio !== 'undefined' && window.VoiceAudio) {
          try {
            window.VoiceAudio.playGerman(btn.getAttribute('data-say'), {
              lineId: btn.getAttribute('data-line-id') || undefined,
              character: state.progress.character,
              videoContainer: document.getElementById('lesson-video-stage'),
              onEnd: clearSpeaking
            });
            return;
          } catch (e) { /* fall through to legacy speak */ }
        }
        speak(btn.getAttribute('data-say'));
        setTimeout(clearSpeaking, 4000);
      });
    });

    // Attach LipSync to the lesson avatar if available
    if (typeof window.LipSync !== 'undefined' && window.LipSync && typeof window.LipSync.attach === 'function') {
      try {
        var avatarEl = document.getElementById('lesson-avatar');
        if (avatarEl) window.LipSync.attach(avatarEl, state.progress.character);
      } catch (e) { /* ignore */ }
    }

    // Exercises
    if (total > 0) bindExercises(appEl, lesson, level, num);

    // Finish button
    var finishBtn = appEl.querySelector('[data-finish-btn]');
    if (finishBtn) {
      finishBtn.addEventListener('click', function () {
        markCompleted(level, num);
        var badge = appEl.querySelector('[data-lesson-done]');
        if (badge) badge.hidden = false;
        encourage();
      });
    }
  }

  function renderChat() {
    var c = currentCharacter();
    var html = '<section class="screen">' +
      '<a class="back-link" href="#/">← الرئيسية</a>' +
      '<h1>محادثة حرة</h1>' +
      '<div class="chat-char-bar"><img src="' + c.img + '" alt="' + esc(c.name) + '">' +
      '<div><strong>' + esc(c.name) + '</strong><br><span class="subtitle">' + esc(c.ar) + ' — تحدث معي بأي موضوع تريده.</span></div></div>' +
      '<div id="chat-root"></div></section>';
    appEl.innerHTML = html;
    var root = document.getElementById('chat-root');
    if (!root) return;
    if (typeof window.Conversation !== 'undefined' && window.Conversation && typeof window.Conversation.mount === 'function') {
      try {
        window.Conversation.mount(root, { character: c });
      } catch (e) {
        root.innerHTML = '<div class="card chat-fallback">وضع المحادثة غير متاح حاليًا — حاول مرة أخرى لاحقًا.</div>';
      }
    } else {
      root.innerHTML = '<div class="card chat-fallback">وضع المحادثة غير متاح حاليًا — حاول مرة أخرى لاحقًا.</div>';
    }
  }

  function renderNotFound() {
    appEl.innerHTML = '<section class="screen error-state"><h1>الصفحة غير موجودة</h1>' +
      '<p class="subtitle">الرابط الذي فتحته غير صحيح.</p>' +
      '<a class="btn btn-primary" href="#/">العودة إلى الرئيسية</a></section>';
  }

  /* ---------------- Router ---------------- */

  function route() {
    var hash = (window.location.hash || '#/').replace(/^#/, '');
    if (hash === '' || hash === '/') { renderHome(); }
    else if (hash === '/levels') { renderLevels(); }
    else if (hash === '/chat') { renderChat(); }
    else {
      var mLevel = hash.match(/^\/level\/(A1|A2|B1)$/);
      var mLesson = hash.match(/^\/lesson\/(A1|A2|B1)\/(\d+)$/);
      if (mLevel) renderLessonList(mLevel[1]);
      else if (mLesson) renderLesson(mLesson[1], parseInt(mLesson[2], 10));
      else renderNotFound();
    }
    window.scrollTo(0, 0);
  }

  /* ---------------- Public API ---------------- */

  window.App = {
    speak: speak,
    stopSpeaking: stopSpeaking,
    encourage: encourage,
    setCharacter: setCharacter,
    getCharacter: function () { return state.progress.character; },
    getProgress: function () { return state.progress; },
    isCompleted: isCompleted,
    markCompleted: markCompleted,
    route: route,
    renderHome: renderHome
  };

  /* ---------------- Boot ---------------- */

  function boot() {
    appEl = document.getElementById('app');
    if (!appEl) return;
    window.addEventListener('hashchange', route);
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = function () { window.speechSynthesis.getVoices(); };
    }
    route();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
