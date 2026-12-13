/**
 * conversation.js — Free conversation mode (AI brain + rule-based fallback).
 *
 * The character speaks first with a fixed intro, then replies to the
 * student's German. Replies come FIRST from a real AI brain (Makan's live
 * Gemini endpoint, mode "bot") so the character understands what the
 * student actually says and answers naturally, like a real German
 * teacher — not from a fixed list. If the AI is unreachable, slow
 * (>~12s) or returns something unusable, the conversation falls back
 * SILENTLY to the built-in rule-based replies (greetings, gentle verb
 * corrections, per-topic replies), so the conversation never breaks,
 * never shows an error and never goes silent. The same guard applies
 * when an AI reply cannot actually be SPOKEN: a free-form AI reply has
 * no real-voice media, so it can only go through browser TTS — if that
 * TTS has no voice (instant error, or never starts), the turn falls
 * back once to a scripted reply in the real cloned voice instead of
 * ending in silence.
 *
 * The character is a REAL HUMAN teacher (Wael's order 2026-12-13):
 * patient, smiling all the time, never provoked no matter what, with
 * one human limit — when truly pushed he says so plainly and calmly,
 * then returns to teaching and sticks to the curriculum. He teaches
 * BILINGUALLY: every question gets an explanation in Arabic first
 * (simple Egyptian Arabic) and then the German form / example.
 * The AI reply TEXT is therefore bilingual (Arabic + German).
 *
 * SPEECH is ONE UNIFIED PATH (Wael's order 2026-12-13: "لازم الصوت
 * يبقى موحد" — the voice must be unified): every spoken reply goes
 * through window.App.speak / VoiceAudio exactly as before, so the
 * character always speaks with the same voice for Arabic and German.
 * No second TTS voice, no language-based voice switching — the Arabic
 * unification (his cloned voice speaking Arabic) is tested separately.
 *
 * All speech goes through window.App.speak when the shell provides it,
 * otherwise straight to speechSynthesis (de-DE). The character's words
 * are SPOKEN ONLY, never shown as text; only the student's own messages
 * appear as small bubbles.
 *
 * Public API (integration contract):
 *   window.Conversation.mount(containerEl, { character })
 *   character: { key: 'wael' | 'asmaa',
 *                name: 'Herr Wael' | 'Frau Asmaa',
 *                img: 'assets/herr-wael.webp' | 'assets/frau-asmaa.webp' }
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------- topics
  var TOPICS = [
    { ar: 'التعارف',  de: 'das Kennenlernen' },
    { ar: 'العائلة',  de: 'die Familie' },
    { ar: 'الطعام',   de: 'das Essen' },
    { ar: 'السفر',    de: 'das Reisen' },
    { ar: 'الهوايات', de: 'die Hobbys' },
    { ar: 'المدرسة',  de: 'die Schule' },
    { ar: 'الطقس',    de: 'das Wetter' },
    { ar: 'التسوق',   de: 'das Einkaufen' }
  ];

  // Per-topic canned replies: [german, arabic, followUpGerman, followUpArabic]
  // Each topic has 2–3 entries; the engine cycles through them.
  // NOTE: every reply below is also a line in audio-generation-list.json
  // (global_conv_*), so the character can speak it with the real voice;
  // composite replies are spoken part-by-part via VoiceAudio.playSequence.
  var TOPIC_SLUGS = {
    'das Kennenlernen': 'kennenlernen',
    'die Familie': 'familie',
    'das Essen': 'essen',
    'die Reisen': 'reisen',
    'die Hobbys': 'hobbys',
    'die Schule': 'schule',
    'das Wetter': 'wetter',
    'das Einkaufen': 'einkaufen'
  };
  var TOPIC_REPLIES = {
    'das Kennenlernen': [
      ['Hallo! Schön, dich kennenzulernen! Wie heißt du?',
       'مرحبًا! سعيد بالتعرف عليك! ما اسمك؟',
       'Woher kommst du?', 'من أين أنت؟'],
      ['Ich bin Herr Wael und ich komme aus Ägypten. Und du?',
       'أنا هير وائل وأنا من مصر. وأنت؟',
       'Wie alt bist du?', 'كم عمرك؟'],
      ['Freut mich! Was machst du gern in deiner Freizeit?',
       'سعيد بلقائك! ماذا تحب أن تفعل في وقت فراغك؟',
       'Hast du Hobbys?', 'هل لديك هوايات؟']
    ],
    'die Familie': [
      ['Wie viele Personen sind in deiner Familie?',
       'كم عدد أفراد عائلتك؟',
       'Hast du Geschwister?', 'هل لديك إخوة أو أخوات؟'],
      ['Meine Familie ist groß. Ich habe einen Bruder und eine Schwester. Und du?',
       'عائلتي كبيرة. لدي أخ وأخت. وأنت؟',
       'Wie heißt deine Mutter?', 'ما اسم والدتك؟'],
      ['Die Familie ist sehr wichtig. Wer ist dein bester Freund in der Familie?',
       'العائلة مهمة جدًا. من هو أقرب شخص إليك في العائلة؟',
       'Wohnst du bei deinen Eltern?', 'هل تعيش مع والديك؟']
    ],
    'das Essen': [
      ['Was isst du gern zum Frühstück?',
       'ماذا تحب أن تأكل في الفطور؟',
       'Magst du Brot und Käse?', 'هل تحب الخبز والجبن؟'],
      ['Ich esse gern Kuchen und trinke Kaffee. Was trinkst du gern?',
       'أنا أحب أكل الكيك وشرب القهوة. ماذا تحب أن تشرب؟',
       'Was ist dein Lieblingsessen?', 'ما هو طعامك المفضل؟'],
      ['Kochst du gern? Was kochst du am liebsten?',
       'هل تحب الطبخ؟ ماذا تطبخ أكثر شيء؟',
       'Isst du lieber zu Hause oder im Restaurant?', 'هل تفضل الأكل في البيت أم في المطعم؟']
    ],
    'das Reisen': [
      ['Wohin reist du gern?',
       'إلى أين تحب أن تسافر؟',
       'Warst du schon einmal in Deutschland?', 'هل زرت ألمانيا من قبل؟'],
      ['Ich reise gern ans Meer. Und du – Berge oder Meer?',
       'أنا أحب السفر إلى البحر. وأنت – الجبال أم البحر؟',
       'Reist du mit dem Zug oder mit dem Auto?', 'هل تسافر بالقطار أم بالسيارة؟'],
      ['Was nimmst du auf eine Reise mit?',
       'ماذا تأخذ معك في السفر؟',
       'Wie lange bleibst du im Urlaub?', 'كم تبقى في الإجازة؟']
    ],
    'die Hobbys': [
      ['Was machst du in deiner Freizeit?',
       'ماذا تفعل في وقت فراغك؟',
       'Spielst du Fußball?', 'هل تلعب كرة القدم؟'],
      ['Ich lese gern Bücher und höre Musik. Und du?',
       'أنا أحب قراءة الكتب وسماع الموسيقى. وأنت؟',
       'Was ist dein Hobby?', 'ما هي هوايتك؟'],
      ['Malst du gern oder singst du gern?',
       'هل تحب الرسم أم الغناء؟',
       'Wie oft spielst du?', 'كم مرة تلعب؟']
    ],
    'die Schule': [
      ['Was ist dein Lieblingsfach in der Schule?',
       'ما هي مادتك المفضلة في المدرسة؟',
       'Magst du Deutsch?', 'هل تحب اللغة الألمانية؟'],
      ['Wie viele Stunden lernst du jeden Tag?',
       'كم ساعة تذاكر كل يوم؟',
       'Wer ist dein Lieblingslehrer?', 'من هو معلمك المفضل؟'],
      ['Gehst du gern zur Schule?',
       'هل تحب الذهاب إلى المدرسة؟',
       'Was lernst du heute?', 'ماذا تتعلم اليوم؟']
    ],
    'das Wetter': [
      ['Wie ist das Wetter heute?',
       'كيف الطقس اليوم؟',
       'Ist es heute sonnig oder regnet es?', 'هل اليوم مشمس أم ممطر؟'],
      ['Ich mag den Frühling. Und du – Sommer oder Winter?',
       'أنا أحب الربيع. وأنت – الصيف أم الشتاء؟',
       'Was machst du bei Regen?', 'ماذا تفعل عندما تمطر؟'],
      ['Es ist heute sehr heiß. Trinkst du viel Wasser?',
       'الجو حار جدًا اليوم. هل تشرب ماء كثيرًا؟',
       'Magst du Schnee?', 'هل تحب الثلج؟']
    ],
    'das Einkaufen': [
      ['Was kaufst du gern ein?',
       'ماذا تحب أن تشتري؟',
       'Gehst du gern einkaufen?', 'هل تحب التسوق؟'],
      ['Ich kaufe gern Bücher und Kleidung. Und du?',
       'أنا أحب شراء الكتب والملابس. وأنت؟',
       'Wie viel kostet das?', 'كم سعر هذا؟'],
      ['Kaufst du lieber im Laden oder online?',
       'هل تفضل الشراء من المتجر أم عبر الإنترنت؟',
       'Was brauchst du heute?', 'ماذا تحتاج اليوم؟']
    ]
  };

  // ------------------------------------------------------------- constants
  var VERBS = ['bin', 'bist', 'ist', 'habe', 'hast', 'hat', 'kann', 'will',
    'mag', 'gehe', 'komme', 'wohne', 'esse', 'trinke', 'spiele', 'lerne',
    'spreche', 'sind', 'seid', 'haben', 'geht', 'kommt', 'wohnt', 'isst',
    'trinkt', 'spielt', 'lernt', 'spricht', 'mache', 'machst', 'macht',
    'lese', 'liest', 'höre', 'hörst', 'sehe', 'siehst', 'liebe', 'liebst',
    'verstehe', 'verstehst', 'versteht'];

  var PRAISES = [
    ['Sehr gut!', 'أحسنت!'],
    ['Richtig!', 'صحيح!'],
    ['Wunderbar!', 'رائع!'],
    ['Gut gemacht!', 'عمل جيد!'],
    ['Toll!', 'ممتاز!'],
    ['Super!', 'مذهل!']
  ];

  var GREETING_WORDS = ['hallo', 'guten tag', 'guten morgen', 'guten abend',
    'hi', 'hey', 'tschüss', 'morgen'];

  var INTRO_DE = 'Hallo! Ich bin {NAME}. Heute sprechen wir über {TOPIC_DE}. ' +
    'Wenn du etwas nicht verstehst, sag: „Ich verstehe nicht." ' +
    'Wenn du verstehst, antworte mir – ich frage dich dann etwas oder ich korrigiere dich.';
  var INTRO_AR = 'مرحبًا! أنا {NAME_AR}. اليوم نتحدث عن {TOPIC_AR}. ' +
    'إذا لم تفهم شيئًا قل: «Ich verstehe nicht» (أنا لا أفهم). ' +
    'وإذا فهمت، رد عليّ وسأسألك أو أصحح لك.';

  // ------------------------------------------------------------- AI brain
  // The character's real brain: Makan's live Gemini endpoint (mode "bot"),
  // the same endpoint Makan's own bot uses. The publishable key below is
  // the one Makan's public site already embeds — safe to ship in the app
  // exactly as Makan does. No new deployment, no secret key.
  var BRAIN_URL = 'https://gzmdrphfaamgnpqapnry.supabase.co/functions/v1/makan-ai';
  var BRAIN_KEY = 'sb_publishable_3GOguzqMPG9jc4lC5j8HWg_-ioY-b3T';
  var BRAIN_TIMEOUT_MS = 12000;
  var BRAIN_HISTORY_TURNS = 6; // last N turns (student + character) sent as context

  // System instruction, per character. The character is a REAL HUMAN
  // German teacher (Wael's order 2026-12-13): patient, smiling all the
  // time, never provoked no matter what, with one human limit — when
  // truly pushed he says so plainly and calmly, then returns to teaching
  // and sticks to the curriculum. He teaches BILINGUALLY: every question
  // gets an explanation in Arabic first (simple Egyptian Arabic) and
  // then the German form / example. The reply TEXT is therefore
  // bilingual (Arabic + German) — the old "never speak Arabic" rule is
  // superseded by this order. German stays simple A1.
  function brainSystemInstruction(charKey, charName) {
    var role = charKey === 'asmaa'
      ? 'Du bist Frau Asmaa, eine freundliche Deutschlehrerin — ein echter Mensch, keine Roboterin.'
      : 'Du bist Herr Wael, ein freundlicher Deutschlehrer — ein echter Mensch, kein Roboter.';
    return role + ' Du lächelst immer, bist geduldig und verlierst nie ' +
      'die Geduld. Der Schüler kann dich necken oder provozieren — du ' +
      'bleibst ruhig und freundlich und lässt dich nicht provozieren. ' +
      'Nur wenn der Schüler wirklich unhöflich ist oder dich immer ' +
      'wieder provoziert, sagst du es ruhig und menschlich auf Arabisch, ' +
      'zum Beispiel: „كده بتضايقني، ما ينفعش كده" — ohne Wut, und dann ' +
      'kehrst du freundlich zum Unterricht zurück und hältst dich an den ' +
      'Lehrplan. ' +
      'Du unterrichtest einen arabischen Schüler, der Deutsch auf Niveau ' +
      'A1 lernt. Wenn er nach irgendetwas fragt — ein Wort, eine Regel, ' +
      'ein Satz, ein Thema — erkläre es zuerst auf Arabisch (einfaches ' +
      'ägyptisches Arabisch) und dann auf Deutsch: die deutsche Form ' +
      'oder ein deutsches Beispiel. Wenn der Schüler auf Arabisch ' +
      'schreibt, antworte auf Arabisch + Deutsch. Wenn er auf Deutsch ' +
      'schreibt, antworte hauptsächlich auf Deutsch, erkläre die ' +
      'Korrektur oder die Bedeutung aber kurz auf Arabisch, wenn es ' +
      'hilft, und gib dann die richtige deutsche Form. Dein Deutsch ' +
      'bleibt einfaches A1-Deutsch. ' +
      'Schreibe zuerst den arabischen Teil, dann den deutschen Teil in ' +
      'einer neuen Zeile. Verwende keine Überschriften wie „Arabisch:" ' +
      'oder „Deutsch:". Halte jede Antwort kurz: höchstens 2 arabische ' +
      'Sätze und 1–3 kurze deutsche Sätze. Lobe jede richtige Antwort. ' +
      'Wenn der Schüler einen Fehler macht, zeige ihm sanft die richtige ' +
      'Form, ohne zu belehren. Beende jede Antwort mit einer kurzen ' +
      'Folgefrage, damit das Gespräch weitergeht.';
  }

  // Clean an AI reply before it is spoken: strip a leading role prefix
  // and surrounding quotes, drop "Arabisch:" / "Deutsch:" labels and
  // markdown/separator lines, keep it short and speakable. Replies are
  // BILINGUAL by design (Arabic explanation + German form), so Arabic is
  // allowed — unlike the earlier German-only rule. Returns null when the
  // reply is unusable (empty, or no Arabic or German letters at all),
  // so the caller falls back silently. Pure function (IIFE scope) so
  // tests can call it via Conversation._test.
  function sanitizeAiReply(text) {
    if (!text || typeof text !== 'string') return null;
    var lines = text.split(/\r?\n/);
    var kept = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/\s+/g, ' ').trim();
      if (!line) continue;
      // Separator-only lines ("---", "***") are not speech.
      if (/^[-*_#=]{2,}$/.test(line)) continue;
      // "Arabisch:" / "Deutsch:" (or Arabic) labels are structure,
      // not speech — strip the label, keep the content.
      line = line.replace(/^(arabisch|deutsch|العربية|الألمانية)\s*[:：]\s*/i, '');
      // Markdown emphasis / code ticks are not speech either.
      line = line.replace(/[*_`#]+/g, '').trim();
      if (line) kept.push(line);
    }
    var t = kept.join(' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/^(herr\s+wael|frau\s+asmaa|lehrer|wael|asmaa)\s*:\s*/i, '');
    t = t.replace(/^["„“”']+|["„“”']+$/g, '').trim();
    if (!t) return null;
    // Must contain real language, not just punctuation / numbers.
    if (!/[\u0600-\u06FFA-Za-zÄÖÜäöüß]/.test(t)) return null;
    // Keep long replies short and speakable: at most 4 sentences.
    // Bilingual replies are longer than the old German-only ones.
    if (t.length > 600) {
      var sentences = t.match(/[^.!?؟]+[.!?؟]+/g) || [t];
      t = sentences.slice(0, 4).join(' ').trim();
    }
    return t || null;
  }

  // -------------------------------------------------------------- helpers
  function $(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  function normalize(text) {
    return (text || '')
      .toLowerCase()
      .replace(/[„“"”'.,!?؟:;()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function hasVerb(text) {
    var words = normalize(text).split(' ');
    for (var i = 0; i < words.length; i++) {
      if (VERBS.indexOf(words[i]) !== -1) return true;
    }
    return false;
  }

  // -------------------------------------------------------------- speaking
  // Speak German aloud. Prefers window.App.speak (shell) so the real-voice
  // engine (video clip / cloned MP3 / TTS) can handle it; the shell passes
  // the avatar frame as the video container, so a SadTalker clip replaces
  // the photo in the same 4:3 frame while it plays.
  function speak(text, opts) {
    opts = opts || {};
    if (global.App && typeof global.App.speak === 'function') {
      try {
        var result = global.App.speak(text, {
          rate: opts.rate,
          videoContainer: opts.videoContainer,
          onEnd: opts.onEnd
        });
        if (result && typeof result === 'object') return result;
        return null;
      } catch (e) { /* fall through to direct speechSynthesis */ }
    }
    if (!('speechSynthesis' in global)) return null;
    var utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'de-DE';
    utter.rate = opts.rate || 0.9;
    utter.pitch = opts.pitch || 1;
    var voices = global.speechSynthesis.getVoices ? global.speechSynthesis.getVoices() : [];
    for (var i = 0; i < voices.length; i++) {
      if (voices[i].lang && voices[i].lang.toLowerCase().indexOf('de') === 0) {
        // Guarded: a non-voice value throws synchronously and would
        // kill the whole reply (status stuck at "speaking"). Speak with
        // the default voice instead.
        try { utter.voice = voices[i]; } catch (e) { /* default voice */ }
        break;
      }
    }
    if (global.LipSync && typeof global.LipSync.startSpeaking === 'function') {
      global.LipSync.startSpeaking(utter);
    }
    utter.onend = utter.onerror = function () {
      if (global.LipSync && typeof global.LipSync.stop === 'function') global.LipSync.stop();
    };
    global.speechSynthesis.speak(utter);
    return utter;
  }

  function encourage() {
    if (global.App && typeof global.App.encourage === 'function') {
      try { global.App.encourage(); return; } catch (e) { /* fall through */ }
    }
    // Own praise list (spoken, not shown as a separate bubble).
    var p = pick(PRAISES);
    speak(p[0] + ' ' + p[1], { rate: 0.95 });
  }

  // ------------------------------------------------------------- the module
  function mount(containerEl, options) {
    options = options || {};
    var character = options.character || { key: 'wael', name: 'Herr Wael', img: 'assets/herr-wael.webp' };
    var charKey = character.key === 'asmaa' ? 'asmaa' : 'wael';
    var charName = character.name || (charKey === 'asmaa' ? 'Frau Asmaa' : 'Herr Wael');
    var charNameAr = charKey === 'asmaa' ? 'فراو أسماء' : 'هير وائل';

    var state = {
      topic: null,          // { ar, de } or { ar: freeText, de: freeText }
      started: false,
      lastCharacterDe: '', // last German message, for "Ich verstehe nicht"
      lastCharacterAr: '',
      replyIndex: {},       // per-topic round-robin index into TOPIC_REPLIES
      history: [],          // last turns for the AI brain: {who:'student'|'character', de}
      brainSeq: 0,          // bumps on every student message: stale AI replies are dropped
      brainAbort: null      // AbortController of the pending AI request, if any
    };

    // ------------------------------------------------------------ layout
    containerEl.innerHTML = '';
    containerEl.classList.add('conversation');

    // Header: photo + name
    var header = $('div', 'conv-header');
    var avatarImg = document.createElement('img');
    avatarImg.className = 'conv-avatar';
    avatarImg.src = character.img || '';
    avatarImg.alt = charName;
    header.appendChild(avatarImg);
    var nameWrap = $('div', 'conv-name-wrap');
    nameWrap.appendChild($('div', 'conv-name', charName));
    nameWrap.appendChild($('div', 'conv-name-ar', charNameAr));
    header.appendChild(nameWrap);
    containerEl.appendChild(header);

    // Attach LipSync to the avatar (feature-detected; harmless if absent).
    if (global.LipSync && typeof global.LipSync.attach === 'function') {
      try { global.LipSync.attach(avatarImg, charKey); } catch (e) { /* photo still shows */ }
    }

    // Status line ONLY (never the spoken text): tells the student whether
    // the character is talking or it is their turn. Voice-only mode:
    // the character's German/Arabic is SPOKEN, never shown as text.
    var statusEl = $('div', 'conv-status', 'اختر موضوعًا ثم اضغط «ابدأ المحادثة»');
    statusEl.setAttribute('data-conv-status', '');
    containerEl.appendChild(statusEl);

    function setStatus(kind) {
      if (!statusEl) return;
      var texts = {
        'idle': 'اختر موضوعًا ثم اضغط «ابدأ المحادثة»',
        'speaking': '🎤 تتحدث… استمع جيدًا',
        'your-turn': 'دورك — تحدث بصوتك 🎙 أو اكتب ردك',
        'listening': '🎙 أستمع إليك… تحدث الآن',
        'thinking': 'يفكر…',
        'need-topic': 'من فضلك اختر موضوعًا أولًا'
      };
      statusEl.textContent = texts[kind] || texts['idle'];
    }

    // Topic picker
    var picker = $('div', 'conv-topics');
    picker.appendChild($('div', 'conv-topics-label', 'اختر موضوعًا للمحادثة:'));
    var chipsWrap = $('div', 'conv-chips');
    var selectedChip = null;
    TOPICS.forEach(function (topic) {
      var chip = $('button', 'conv-chip', topic.ar);
      chip.type = 'button';
      chip.addEventListener('click', function () {
        if (selectedChip) selectedChip.classList.remove('selected');
        selectedChip = chip;
        chip.classList.add('selected');
        state.topic = topic;
        freeInput.value = '';
      });
      chipsWrap.appendChild(chip);
    });
    picker.appendChild(chipsWrap);

    var freeInput = document.createElement('input');
    freeInput.type = 'text';
    freeInput.className = 'conv-free-topic';
    freeInput.placeholder = 'أو اكتب موضوعًا حرًا… (مثال: كرة القدم)';
    freeInput.addEventListener('input', function () {
      if (freeInput.value.trim()) {
        if (selectedChip) selectedChip.classList.remove('selected');
        selectedChip = null;
        state.topic = { ar: freeInput.value.trim(), de: freeInput.value.trim() };
      }
    });
    picker.appendChild(freeInput);

    var startBtn = $('button', 'conv-start', 'ابدأ المحادثة');
    startBtn.type = 'button';
    startBtn.addEventListener('click', startConversation);
    picker.appendChild(startBtn);
    containerEl.appendChild(picker);

    // Chat log
    var log = $('div', 'conv-log');
    log.setAttribute('aria-live', 'polite');
    containerEl.appendChild(log);

    // Input row: MIC IS PRIMARY (voice-first), text is only a fallback
    // for when voice fails. Mic result auto-sends — no need to press send.
    var fallbackNote = $('div', 'conv-fallback-note',
      '⌨️ الكتابة بديل احتياطي فقط إذا تعذّر الصوت — تحدث بصوتك أولًا 🎙');
    containerEl.appendChild(fallbackNote);

    var inputRow = $('div', 'conv-input-row');
    var textInput = document.createElement('input');
    textInput.type = 'text';
    textInput.className = 'conv-input';
    textInput.placeholder = 'اكتب ردك بالألمانية… (بديل احتياطي)';
    textInput.disabled = true;

    var sendBtn = $('button', 'conv-send', 'إرسال');
    sendBtn.type = 'button';
    sendBtn.disabled = true;

    // Mic: only if SpeechRecognition exists; otherwise hidden entirely.
    var SpeechRecognition = global.SpeechRecognition || global.webkitSpeechRecognition;
    var micBtn = null;
    var recog = null;
    if (SpeechRecognition) {
      micBtn = $('button', 'conv-mic conv-mic-primary', '🎤');
      micBtn.type = 'button';
      micBtn.title = 'تحدث بالألمانية';
      micBtn.disabled = true;
      micBtn.setAttribute('aria-label', 'التحدث بالصوت');
      inputRow.appendChild(micBtn);

      recog = new SpeechRecognition();
      recog.lang = 'de-DE';
      recog.interimResults = false;
      recog.maxAlternatives = 1;
      recog.onstart = function () { setStatus('listening'); };
      recog.onresult = function (event) {
        var transcript = event.results[0][0].transcript;
        textInput.value = transcript;
        sendStudentMessage(); // mic is primary: auto-send, no send press
      };
      recog.onerror = function () {
        micBtn.classList.remove('listening');
        if (state.started) setStatus('your-turn');
      };
      recog.onend = function () {
        micBtn.classList.remove('listening');
        if (state.started) setStatus('your-turn');
      };
      micBtn.addEventListener('click', function () {
        if (micBtn.classList.contains('listening')) { try { recog.stop(); } catch (e) {} return; }
        try {
          micBtn.classList.add('listening');
          recog.start();
        } catch (e) { micBtn.classList.remove('listening'); }
      });
    }
    inputRow.appendChild(textInput);
    inputRow.appendChild(sendBtn);
    containerEl.appendChild(inputRow);

    function sendStudentMessage() {
      var text = textInput.value.trim();
      if (!text) return;
      textInput.value = '';
      addBubble('student', text, '');
      handleStudent(text);
    }
    sendBtn.addEventListener('click', sendStudentMessage);
    textInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') sendStudentMessage();
    });

    // ------------------------------------------------------------ bubbles
    // VOICE-ONLY: only the STUDENT's own messages are shown (small
    // bubbles — the student needs to see what the mic heard). The
    // character's replies are NEVER rendered as text; they are spoken.
    function addBubble(who, de, ar) {
      if (who !== 'student') return null;
      var bubble = $('div', 'conv-bubble conv-' + who);
      if (de) bubble.appendChild($('div', 'conv-de', de));
      if (ar) bubble.appendChild($('div', 'conv-ar', ar));
      log.appendChild(bubble);
      log.scrollTop = log.scrollHeight;
      return bubble;
    }

    // Speak a character reply — spoken ONLY, never shown as text.
    // opts.parts: [{ text, lineId?, rate? }] — spoken in order through
    // VoiceAudio, so each part uses its real-voice media when it exists
    // (video clip / cloned MP3) and TTS otherwise. opts.parts defaults
    // to the single full line (opts.lineId pins its list entry).
    // The avatar frame (header) is the video container: a SadTalker clip
    // replaces the photo in the same 4:3 top-anchored frame while it plays.
    function sayCharacter(de, ar, opts) {
      opts = opts || {};
      state.lastCharacterDe = de;
      state.lastCharacterAr = ar;
      // Remember what the character said, for the AI brain's context.
      state.history.push({ who: 'character', de: de });
      if (state.history.length > BRAIN_HISTORY_TURNS) {
        state.history.splice(0, state.history.length - BRAIN_HISTORY_TURNS);
      }
      setStatus('speaking');
      var parts = opts.parts || [{ text: de, lineId: opts.lineId, rate: opts.rate }];
      function done(spoke) {
        // The reply was never heard (no TTS voice / instant TTS error /
        // media blocked): an AI free-form reply has no real-voice media,
        // so it can only go through browser TTS — when that cannot speak,
        // fall back ONCE to a scripted reply, which the cloned voice can
        // speak from the sprite. Without this, a fast silent return to
        // "دورك" looks like a delivered reply that never existed.
        if (spoke === false && opts.fromAi && opts._rawText && !opts._aiRetried) {
          opts._aiRetried = true;
          replyRuleBased(opts._rawText);
          return;
        }
        setStatus('your-turn');
      }
      if (global.VoiceAudio && typeof global.VoiceAudio.playSequence === 'function') {
        try {
          global.VoiceAudio.playSequence(parts, {
            character: charKey,
            videoContainer: header,
            rate: opts.rate || 0.9,
            onEnd: done
          });
          return;
        } catch (e) { /* fall through to plain speak */ }
      }
      speak(de, { rate: opts.rate || 0.9, videoContainer: header, onEnd: done });
      // Fallback path has no reliable end signal: estimate from length.
      var words = String(de).split(/\s+/).filter(Boolean).length;
      setTimeout(function () { setStatus('your-turn'); }, Math.min(20000, words * 600 + 1500));
    }

    // ------------------------------------------------------------ start
    function startConversation() {
      if (!state.topic) {
        // No topic chosen: spoken nudge in German (never shown as text),
        // plus the Arabic hint in the status line only.
        setStatus('need-topic');
        if (global.VoiceAudio && typeof global.VoiceAudio.playGerman === 'function') {
          try {
            global.VoiceAudio.playGerman('Wähle bitte zuerst ein Thema!', {
              character: charKey, videoContainer: header
            });
          } catch (e) { /* silent */ }
        }
        return;
      }
      if (state.started) {
        // Restarting with a (possibly new) topic: clear the log.
        log.innerHTML = '';
      }
      // Fresh conversation: drop the old topic's history and any
      // pending AI reply, so the brain starts clean.
      state.history = [];
      state.brainSeq++;
      if (state.brainAbort) {
        try { state.brainAbort.abort(); } catch (e) { /* ignore */ }
        state.brainAbort = null;
      }
      state.started = true;
      textInput.disabled = false;
      sendBtn.disabled = false;
      if (micBtn) micBtn.disabled = false;
      picker.classList.add('conv-started');

      var introDe = INTRO_DE
        .replace('{NAME}', charName)
        .replace('{TOPIC_DE}', state.topic.de);
      var introAr = INTRO_AR
        .replace('{NAME_AR}', charNameAr)
        .replace('{TOPIC_AR}', state.topic.ar);
      // Per-topic intro line in the audio list (16 lines, one per voice
      // per topic). A free topic has no pre-generated intro → TTS.
      var slug = TOPIC_SLUGS[state.topic.de];
      var introLineId = slug ? ('global_intro_' + slug + '_' + charKey) : undefined;
      sayCharacter(introDe, introAr, { lineId: introLineId });
      // Keep the character's face visible while she/he talks: focusing the
      // (fallback) text input scrolls the page down and pushes the avatar
      // above the viewport, so focus without scrolling and stay at the top.
      try { textInput.focus({ preventScroll: true }); } catch (e) { textInput.focus(); }
      try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
    }

    // ------------------------------------------------------- AI brain
    // Build the prompt for the AI brain: role instruction + topic +
    // the recent conversation (without the new student message, which
    // is appended separately as "Schüler (neu)").
    function buildBrainPrompt(studentText) {
      var lines = [];
      lines.push(brainSystemInstruction(charKey, charName));
      var topicDe = state.topic ? state.topic.de : 'Deutsch';
      lines.push('Das Gesprächsthema ist: ' + topicDe + '.');
      lines.push('');
      lines.push('Gespräch bisher:');
      var prior = state.history.slice(0, -1);
      prior.forEach(function (turn) {
        var who = turn.who === 'student' ? 'Schüler' : charName;
        lines.push(who + ': ' + turn.de);
      });
      lines.push('');
      lines.push('Schüler (neu): ' + studentText);
      lines.push('');
      lines.push(charName + ':');
      return lines.join('\n');
    }

    // Ask the AI brain for a reply. Resolves with clean bilingual text, or
    // null on ANY failure (no network, non-200, bad JSON, empty/Arabic
    // reply, or the ~12s timeout) — the caller then falls back silently
    // to the rule-based replies. Never rejects.
    function askBrain(studentText) {
      var prompt = buildBrainPrompt(studentText);
      if (typeof fetch !== 'function') return Promise.resolve(null);
      var controller = null;
      try { controller = new global.AbortController(); } catch (e) { controller = null; }
      state.brainAbort = controller;
      var timer = null;
      var timeoutPromise = new Promise(function (resolve) {
        timer = setTimeout(function () {
          try { if (controller) controller.abort(); } catch (e) { /* ignore */ }
          resolve(null);
        }, BRAIN_TIMEOUT_MS);
      });
      var fetchPromise = fetch(BRAIN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': BRAIN_KEY,
          'Authorization': 'Bearer ' + BRAIN_KEY
        },
        body: JSON.stringify({ mode: 'bot', prompt: prompt, lang: 'de' }),
        signal: controller ? controller.signal : undefined
      }).then(function (r) {
        if (!r || !r.ok) return null;
        return r.json();
      }).then(function (data) {
        if (!data) return null;
        var text = (typeof data === 'string') ? data : data.text;
        return sanitizeAiReply(text);
      }).catch(function () { return null; });
      return Promise.race([fetchPromise, timeoutPromise]).then(function (result) {
        if (timer) clearTimeout(timer);
        if (state.brainAbort === controller) state.brainAbort = null;
        return result;
      });
    }

    // ------------------------------------------------------- reply engine
    function handleStudent(rawText) {
      // A new message invalidates any pending AI reply (and aborts its
      // request) so an old answer can never speak over a new one.
      state.brainSeq++;
      if (state.brainAbort) {
        try { state.brainAbort.abort(); } catch (e) { /* ignore */ }
        state.brainAbort = null;
      }
      state.history.push({ who: 'student', de: rawText });
      if (state.history.length > BRAIN_HISTORY_TURNS) {
        state.history.splice(0, state.history.length - BRAIN_HISTORY_TURNS);
      }

      var norm = normalize(rawText);

      // 1) "Ich verstehe nicht" — fast path, no AI call: repeat the last
      // message slower + simpler.
      if (norm.indexOf('verstehe nicht') !== -1 || norm.indexOf('ich verstehe nicht') !== -1) {
        var praise = pick(PRAISES);
        var simpleDe = state.lastCharacterDe
          ? simplify(state.lastCharacterDe)
          : 'Kein Problem! Wir sprechen langsam.';
        sayCharacter(
          'Kein Problem! ' + simpleDe,
          'لا مشكلة! ' + (state.lastCharacterAr || 'سنتحدث ببطء.'),
          { parts: [
            { text: 'Kein Problem! Wir sprechen langsam.' },
            { text: simpleDe, rate: 0.7 }
          ] }
        );
        return;
      }

      // 2) AI brain first. While waiting the status shows "يفكر…".
      // On ANY failure the rule-based replies take over silently —
      // the conversation never breaks, never shows an error, never
      // goes silent.
      var mySeq = state.brainSeq;
      setStatus('thinking');
      askBrain(rawText).then(function (aiText) {
        if (mySeq !== state.brainSeq || !state.started) return; // stale reply
        if (aiText) {
          // fromAi + _rawText: if this free-form reply cannot actually
          // be spoken (TTS-only and the browser has no voice), sayCharacter
          // falls back once to a scripted reply in the real voice.
          sayCharacter(aiText, '', { fromAi: true, _rawText: rawText });
          return;
        }
        replyRuleBased(rawText);
      });
    }

    // The original rule-based replies, kept as the silent fallback when
    // the AI brain is unreachable, slow, or returns something unusable.
    function replyRuleBased(rawText) {
      var norm = normalize(rawText);
      var words = norm.split(' ').filter(Boolean);

      // Clearly insulting the teacher: the human limit, calm and plain
      // (the AI prompt says the same when the brain is up). Phrase-based
      // matching only — single words like "schlecht" or "وحش" can be
      // innocent ("Mir geht es schlecht", "انت وحش" = you're awesome).
      var rude = ['du bist dumm', 'du bist blöd', 'du bist doof',
        'du bist ein idiot', 'du bist ein dummkopf', 'انت غبي', 'انت احمق',
        'يا غبي', 'انت كريه', 'انت فاشل'];
      for (var r = 0; r < rude.length; r++) {
        if (norm.indexOf(rude[r]) !== -1) {
          sayCharacter(
            'كده بتضايقني، ما ينفعش كده. أنا معلّمك وبحب أعلّمك، خلينا نرجع للدرس. Was möchtest du als Nächstes lernen?',
            'كده بتضايقني، ما ينفعش كده. أنا معلّمك وبحب أعلّمك، خلينا نرجع للدرس.',
            {}
          );
          return;
        }
      }

      // Greeting — greet back + ask a simple question about the topic.
      // (Free topics have no canned replies: fall through to generic.)
      var isGreeting = words.some(function (w) { return GREETING_WORDS.indexOf(w) !== -1; });
      if (isGreeting) {
        var q = nextTopicReply();
        if (q) {
          sayCharacter(
            'Hallo! Schön, dass du da bist! ' + q[0],
            'مرحبًا! سعيد بوجودك! ' + q[1],
            { parts: [
              { text: 'Hallo! Schön, dass du da bist!' },
              { text: q[0] },
              { text: q[2] }
            ] }
          );
          return;
        }
      }

      // Gentle correction: no verb in the sentence.
      // Only when the message is at least 2 words (a single word like
      // "Ja" / "Nein" / a name is a fine answer, not an error).
      if (words.length >= 2 && !hasVerb(rawText)) {
        var corrected = suggestCorrection(rawText);
        var praiseFirst = pick(PRAISES);
        sayCharacter(
          praiseFirst[0] + ' Sag lieber: ' + corrected.de,
          praiseFirst[1] + ' قل أفضل: ' + corrected.de + ' — ' + corrected.ar,
          { parts: [
            { text: praiseFirst[0] },
            { text: 'Sag lieber:' },
            { text: corrected.de }
          ] }
        );
        return;
      }

      // Per-topic reply (cycles 2–3 canned replies per topic).
      var reply = nextTopicReply();
      if (reply) {
        var p = pick(PRAISES);
        sayCharacter(
          p[0] + ' ' + reply[0] + ' ' + reply[2],
          p[1] + ' ' + reply[1] + ' ' + reply[3],
          { parts: [
            { text: p[0] },
            { text: reply[0] },
            { text: reply[2] }
          ] }
        );
        return;
      }

      // Generic fallback.
      var topicName = state.topic ? state.topic.de : 'Deutsch';
      sayCharacter(
        'Erzähl mir mehr! Was denkst du über ' + topicName + '?',
        'حدثني أكثر! ما رأيك في ' + (state.topic ? state.topic.ar : 'الألمانية') + '؟'
      );
    }

    // Next canned reply for the current topic (round-robin); null for a
    // free topic with no canned replies.
    function nextTopicReply() {
      if (!state.topic) return null;
      var list = TOPIC_REPLIES[state.topic.de];
      if (!list || !list.length) return null;
      var idx = state.replyIndex[state.topic.de] || 0;
      var reply = list[idx % list.length];
      state.replyIndex[state.topic.de] = idx + 1;
      return reply;
    }

    // Simplify a German sentence for the "verstehe nicht" repeat:
    // repeat the longest (most informative) sentence, not the greeting,
    // and drop a subordinate clause after the first comma.
    function simplify(de) {
      // Drop the quoted instruction phrase first — its inner period would
      // otherwise break sentence splitting ("…sag: „Ich verstehe nicht."").
      var clean = de.replace(/sag:\s*[„“"”][^„“"”]*[„“"”]\.?/i, '').trim();
      var sentences = clean.split(/[.!?]\s+/).filter(function (s) {
        return s.trim().split(/\s+/).length >= 3;
      });
      var best = sentences.length ? sentences[0] : clean;
      for (var i = 0; i < sentences.length; i++) {
        if (sentences[i].length > best.length) best = sentences[i];
      }
      // If the sentence holds several comma-clauses (e.g. the two
      // "Wenn…" clauses left merged after the quote was removed), repeat
      // the longest clause instead of a leading subordinate fragment.
      var clauses = best.split(/,\s+/).filter(function (c) {
        return c.trim().split(/\s+/).length >= 3;
      });
      if (clauses.length > 1) {
        best = clauses[0];
        for (var j = 0; j < clauses.length; j++) {
          if (clauses[j].length > best.length) best = clauses[j];
        }
      }
      var out = best.trim().replace(/[.!?]+$/, '') + '.';
      return out.charAt(0).toUpperCase() + out.slice(1);
    }

    // A correct model sentence the student can copy, per topic.
    // (Mangling the student's own words into "Ich <verb> ..." produced
    // awkward German, so we give a clean topic model instead.)
    var MODEL_SENTENCES = {
      'das Kennenlernen': ['Ich bin Wael.', 'أنا وائل.'],
      'die Familie': ['Ich habe eine große Familie.', 'لدي عائلة كبيرة.'],
      'das Essen': ['Ich esse gern Brot.', 'أنا أحب أكل الخبز.'],
      'das Reisen': ['Ich gehe gern ans Meer.', 'أنا أحب الذهاب إلى البحر.'],
      'die Hobbys': ['Ich spiele gern Fußball.', 'أنا أحب لعب كرة القدم.'],
      'die Schule': ['Ich lerne gern Deutsch.', 'أنا أحب تعلم الألمانية.'],
      'das Wetter': ['Ich mag das Wetter heute.', 'أنا أحب الطقس اليوم.'],
      'das Einkaufen': ['Ich kaufe gern Bücher.', 'أنا أحب شراء الكتب.']
    };

    function suggestCorrection(rawText) {
      if (state.topic && MODEL_SENTENCES[state.topic.de]) {
        var m = MODEL_SENTENCES[state.topic.de];
        return { de: m[0], ar: 'الجملة الألمانية تحتاج فعلًا؛ قل مثلًا: ' + m[0] + ' — ' + m[1] };
      }
      // Free topic: fall back to inserting a verb after "Ich".
      var clean = rawText.replace(/[.,!?؟]+$/g, '').trim();
      var de = /^ich\b/i.test(clean)
        ? clean.replace(/^ich\b/i, 'Ich bin')
        : 'Ich bin ' + clean.charAt(0).toLowerCase() + clean.slice(1);
      return { de: de + '.', ar: 'الجملة الألمانية تحتاج فعلًا؛ هذه صيغة صحيحة كمثال.' };
    }

    // Expose a small read-only handle for the shell / debugging.
    return {
      start: startConversation,
      get topic() { return state.topic; },
      get started() { return state.started; }
    };
  }

  global.Conversation = { mount: mount };

  // Expose the pure reply helpers for unit-testing without a DOM.
  global.Conversation._test = {
    normalize: normalize,
    hasVerb: hasVerb,
    VERBS: VERBS,
    TOPICS: TOPICS,
    TOPIC_REPLIES: TOPIC_REPLIES,
    brainSystemInstruction: brainSystemInstruction,
    sanitizeAiReply: sanitizeAiReply,
    BRAIN_URL: BRAIN_URL,
    BRAIN_TIMEOUT_MS: BRAIN_TIMEOUT_MS
  };
})(typeof window !== 'undefined' ? window : globalThis);
