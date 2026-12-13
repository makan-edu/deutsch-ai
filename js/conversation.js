/**
 * conversation.js — Free conversation mode (rule-based, no API, no keys).
 *
 * The character speaks first with a fixed intro, then replies to the
 * student's German using simple rules: greetings, "Ich verstehe nicht",
 * per-topic canned replies, gentle verb corrections, and encouragement
 * on every good attempt. All speech goes through window.App.speak when
 * the shell provides it, otherwise straight to speechSynthesis (de-DE).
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
        utter.voice = voices[i];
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
      replyIndex: {}        // per-topic round-robin index into TOPIC_REPLIES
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
      setStatus('speaking');
      var parts = opts.parts || [{ text: de, lineId: opts.lineId, rate: opts.rate }];
      function done() { setStatus('your-turn'); }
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

    // ------------------------------------------------------- reply engine
    function handleStudent(rawText) {
      var norm = normalize(rawText);
      var words = norm.split(' ').filter(Boolean);

      // 1) "Ich verstehe nicht" — repeat last message slower + simpler + Arabic.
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

      // 2) Greeting — greet back + ask a simple question about the topic.
      var isGreeting = words.some(function (w) { return GREETING_WORDS.indexOf(w) !== -1; });
      if (isGreeting) {
        var q = nextTopicReply();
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

      // 3) Gentle correction: no verb in the sentence.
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

      // 4) Per-topic reply (cycles 2–3 canned replies per topic).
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

      // 5) Generic fallback.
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
    TOPIC_REPLIES: TOPIC_REPLIES
  };
})(typeof window !== 'undefined' ? window : globalThis);
