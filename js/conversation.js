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
 * corrections, per-topic replies), so the conversation never breaks
 * and never shows an error.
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
 * CHATBOT (Wael's order 2026-12-14: "خليه شات بوت و الغي موضوع الشخص
 * اللي بيتكلم" — make it a chatbot, cancel the talking person): both
 * sides appear as chat bubbles and the teacher's reply TEXT IS VISIBLE
 * (the old voice-only / no-text rule is reversed). No video, no
 * lip-sync, no animation.
 *
 * CLONED-VOICE-ONLY (Wael 2026-12-14, repeated complaint "الصوت بيتغير
 * بعد ما برد" / "اللي بيرد بيرد ف الشات بصوت مختلف"): what is heard
 * is ALWAYS Herr Wael's / Frau Asmaa's cloned voice — greeting, topic
 * openers, scripted fallback, encouragement. Free-form AI replies are
 * text + «رد كده» card only, no voice, no «اسمع» button. Generic
 * device TTS never speaks (single switch: CLONED_VOICE_ONLY in
 * js/audio.js). Interim until unified voice-cloning TTS is approved.
 *
 * GUIDED REPLIES (Wael's feedback 2026-12-14: "انا عايز البوت يرشح كل
 * جملة و يعلمه يرد ازاى"): the teacher guides sentence by sentence —
 * one German sentence/question, brief Arabic explanation, and a model
 * reply the student can say himself. The model reply renders as a
 * distinct tappable «رد كده» card under the bubble; tapping it speaks
 * the model sentence, it never auto-sends. AI replies carry the model
 * in a final [[SAG: ... | ...]] marker line that is parsed out and
 * never shown raw; scripted fallback replies carry models too.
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

  // Guided model replies, parallel to TOPIC_REPLIES (same topic, same
  // index): [germanModel, arabicMeaning]. The model directly answers the
  // teacher's question; personal details stay as ___ for the student to
  // fill in himself. Shown on the tappable «رد كده» card.
  var TOPIC_MODELS = {
    'das Kennenlernen': [
      ['Ich heiße ___.', 'أنا اسمي ___.'],
      ['Ich komme aus ___.', 'أنا من ___.'],
      ['Ich spiele gern Fußball.', 'أنا أحب ألعب كرة القدم.']
    ],
    'die Familie': [
      ['Meine Familie hat ___ Personen.', 'عائلتي فيها ___ أفراد.'],
      ['Ich habe einen Bruder und eine Schwester.', 'عندي أخ واحد وأخت واحدة.'],
      ['Meine Mutter heißt ___.', 'اسم والدتي ___.']
    ],
    'das Essen': [
      ['Ich esse gern ___ zum Frühstück.', 'أنا أحب آكل ___ في الفطور.'],
      ['Ich trinke gern ___.', 'أنا أحب أشرب ___.'],
      ['Ich koche gern ___.', 'أنا أحب أطبخ ___.']
    ],
    'das Reisen': [
      ['Ich reise gern nach ___.', 'أنا أحب أسافر إلى ___.'],
      ['Ich mag das Meer.', 'أنا أحب البحر.'],
      ['Ich nehme meine Tasche mit.', 'أنا آخذ شنطتي معي.']
    ],
    'die Hobbys': [
      ['Ich spiele gern Fußball.', 'أنا أحب ألعب كرة القدم.'],
      ['Ich lese gern Bücher.', 'أنا أحب أقرأ الكتب.'],
      ['Ich male gern.', 'أنا أحب أرسم.']
    ],
    'die Schule': [
      ['Mein Lieblingsfach ist Deutsch.', 'مادتي المفضلة هي الألمانية.'],
      ['Ich lerne jeden Tag zwei Stunden.', 'أنا أذاكر ساعتين كل يوم.'],
      ['Ja, ich gehe gern zur Schule.', 'نعم، أنا أحب أذهب إلى المدرسة.']
    ],
    'das Wetter': [
      ['Heute ist es sonnig.', 'اليوم الجو مشمس.'],
      ['Ich mag den Sommer.', 'أنا أحب الصيف.'],
      ['Ich trinke viel Wasser.', 'أنا أشرب ماء كثيرًا.']
    ],
    'das Einkaufen': [
      ['Ich kaufe gern Bücher ein.', 'أنا أحب أشتري الكتب.'],
      ['Ich kaufe gern Bücher.', 'أنا أحب أشتري الكتب.'],
      ['Ich brauche heute Brot.', 'أنا أحتاج خبزًا اليوم.']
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
      'oder „Deutsch:". Halte jede Antwort kurz: höchstens 3 arabische ' +
      'Sätze und 1–3 kurze deutsche Sätze. ' +
      // Guided replies (Wael 2026-12-14): sentence by sentence, teach
      // the student HOW to reply with a model answer.
      'Führe den Schüler Satz für Satz: Präsentiere in jeder Antwort ' +
      'nur EINEN kurzen deutschen Satz oder EINE kurze deutsche Frage ' +
      'auf A1-Niveau, erkläre ihn kurz zuerst auf Arabisch, und bringe ' +
      'dem Schüler bei, wie er antworten kann: Gib ihm eine einfache ' +
      'Modellantwort, die direkt auf deine Frage antwortet, und lade ' +
      'ihn auf Arabisch ein, sie mit dem Mikrofon zu sagen oder zu ' +
      'tippen. Persönliche Angaben (Name, Stadt, Alter, Essen …) ' +
      'bleiben in der Modellantwort als ___ offen, damit er sie selbst ' +
      'einsetzt. Stelle nie mehr als eine Frage. Wenn der Schüler ' +
      'antwortet, lobe jede richtige Antwort, zeige bei einem Fehler ' +
      'sanft die richtige Form, ohne zu belehren, und gehe dann zum ' +
      'nächsten Satz. Wenn er nach einem Wort oder einer Regel fragt, ' +
      'beantworte die Frage und benutze das Wort sofort in einem ' +
      'geführten Satz mit Modellantwort. ' +
      'Beende JEDE Antwort mit genau einer letzten Zeile in exakt ' +
      'diesem Format: [[SAG: <deutsche Modellantwort> | <arabische ' +
      'Bedeutung>]] — zum Beispiel: [[SAG: Ich heiße ___. | أنا اسمي ' +
      '___.]]. Schreibe nach dieser Zeile nichts mehr. Diese Zeile ist ' +
      'nur für die App: Sie wird dem Schüler als Karte gezeigt, nicht ' +
      'vorgelesen, also wiederhole die Modellantwort nicht zusätzlich ' +
      'im Text darüber.';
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

  // Parse a guided AI reply: extract the final model-answer marker
  //   [[SAG: Ich heiße ___ | أنا اسمي ___]]
  // into { de, ar }, strip EVERY marker (valid, duplicate, or broken)
  // from the text so raw markers can never reach the student, then run
  // the remaining text through sanitizeAiReply. Blanks (___) in the
  // body are protected from the markdown stripper. Returns
  // { text, suggestion|null }, or null when the reply is unusable.
  // A reply whose marker is missing/broken still shows its bubble,
  // just without a suggestion card. Pure function for tests.
  function parseGuidedReply(raw) {
    if (!raw || typeof raw !== 'string') return null;
    var suggestion = null;
    var markerRe = /\[\[\s*(?:SAG|ANTWORT|رد)\s*:\s*([^\]|]+?)(?:\s*\|\s*([^\]]+?))?\s*\]\]/gi;
    var m;
    while ((m = markerRe.exec(raw)) !== null) {
      var de = String(m[1] || '').replace(/\s+/g, ' ').trim()
        .replace(/^["„“”']+|["„“”']+$/g, '').trim();
      var ar = String(m[2] || '').replace(/\s+/g, ' ').trim()
        .replace(/^["„“”']+|["„“”']+$/g, '').trim();
      // A usable model is a short German sentence; the Arabic meaning
      // is optional and dropped if it is not Arabic.
      if (de.length >= 2 && de.length <= 140 && /[A-Za-zÄÖÜäöüß]/.test(de)) {
        suggestion = {
          de: de,
          ar: (ar.length <= 140 && /[\u0600-\u06FF]/.test(ar)) ? ar : ''
        };
      }
    }
    var text = raw.replace(markerRe, ' ');
    // Any other [[...]] block, and any unterminated [[ tail, is
    // structure the student must never see.
    text = text.replace(/\[\[[\s\S]*?\]\]/g, ' ');
    text = text.replace(/\[\[[\s\S]*$/, ' ');
    text = text.replace(/_{3,}/g, '\uE000');
    var clean = sanitizeAiReply(text);
    if (!clean) return null;
    clean = clean.replace(/\uE000/g, '___');
    return { text: clean, suggestion: suggestion };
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
  // CLONED-VOICE-ONLY: speech goes through the shell / VoiceAudio
  // engine, which plays a cloned-voice clip when the exact line has
  // one and stays silent otherwise. There is deliberately NO direct
  // speechSynthesis path here anymore — generic device TTS must never
  // speak in the chat (Wael 2026-12-14).
  function speak(text, opts) {
    opts = opts || {};
    if (global.App && typeof global.App.speak === 'function') {
      try {
        global.App.speak(text, { rate: opts.rate, onEnd: opts.onEnd });
        return null;
      } catch (e) { /* fall through to silent */ }
    }
    if (typeof opts.onEnd === 'function') {
      try { opts.onEnd(false); } catch (e) { /* ignore */ }
    }
    return null;
  }

  function encourage() {
    if (global.App && typeof global.App.encourage === 'function') {
      try { global.App.encourage(); return; } catch (e) { /* fall through */ }
    }
    // Own praise list — German praise only, an exact cloned-voice line.
    var p = pick(PRAISES);
    speak(p[0], { rate: 0.95 });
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
      brainAbort: null,     // AbortController of the pending AI request, if any
      muted: false          // voice mute toggle (persisted); text always shows
    };

    try { state.muted = global.localStorage.getItem('daw-chat-muted') === '1'; } catch (e) { state.muted = false; }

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
    nameWrap.appendChild($('div', 'conv-name-ar', charNameAr + ' — مدرّس ألمانية'));
    header.appendChild(nameWrap);
    var headerBtns = $('div', 'conv-header-btns');
    var muteBtn = $('button', 'conv-header-btn conv-mute-btn', '');
    muteBtn.type = 'button';
    function renderMuteBtn() {
      muteBtn.textContent = state.muted ? '🔇' : '🔊';
      muteBtn.title = state.muted ? 'تشغيل الصوت' : 'كتم الصوت';
      muteBtn.setAttribute('aria-label', muteBtn.title);
      muteBtn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
    }
    renderMuteBtn();
    muteBtn.addEventListener('click', function () {
      state.muted = !state.muted;
      try { global.localStorage.setItem('daw-chat-muted', state.muted ? '1' : '0'); } catch (e) { /* ignore */ }
      renderMuteBtn();
      if (state.muted) {
        // Stop whatever is playing right now; the text stays on screen.
        try { if (global.VoiceAudio) global.VoiceAudio.stop(); } catch (e) { /* ignore */ }
        try { if (global.speechSynthesis) global.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
        if (state.started) setStatus('your-turn');
      }
    });
    headerBtns.appendChild(muteBtn);
    header.appendChild(headerBtns);
    containerEl.appendChild(header);

    // Status line: tells the student whether the teacher is replying or
    // it is their turn. The reply text itself shows in the chat bubbles.
    var statusEl = $('div', 'conv-status', 'اضغط الميكروفون واتكلم 🎤');
    statusEl.setAttribute('data-conv-status', '');
    containerEl.appendChild(statusEl);

    function setStatus(kind) {
      if (!statusEl) return;
      var texts = {
        'idle': 'اضغط الميكروفون واتكلم 🎤',
        'speaking': '🔊 يرد عليك الآن…',
        'your-turn': 'دورك — اكتب ردك أو تحدث بصوتك 🎙',
        'listening': '🎙 أستمع إليك… تحدث الآن',
        'thinking': 'يكتب…',
        'need-topic': 'اتكلم عن أي موضوع تحبه'
      };
      statusEl.textContent = texts[kind] || texts['idle'];
    }

    // Optional topic suggestion chips INSIDE the chat (Wael 2026-12-14:
    // no blocking topic step — choose Herr/Frau, then talk right away).
    // Tapping a chip makes the teacher open that topic; ignoring the
    // chips and just talking works equally.
    var picker = $('div', 'conv-topics');
    picker.appendChild($('div', 'conv-topics-label', 'مواضيع مقترحة (اختياري):'));
    var chipsWrap = $('div', 'conv-chips');
    var selectedChip = null;
    TOPICS.forEach(function (topic) {
      var chip = $('button', 'conv-chip', topic.ar);
      chip.type = 'button';
      chip.addEventListener('click', function () {
        if (selectedChip) selectedChip.classList.remove('selected');
        selectedChip = chip;
        chip.classList.add('selected');
        openTopic(topic);
      });
      chipsWrap.appendChild(chip);
    });
    picker.appendChild(chipsWrap);
    containerEl.appendChild(picker);

    // Chat log
    var log = $('div', 'conv-log');
    log.setAttribute('aria-live', 'polite');
    containerEl.appendChild(log);

    // Voice-first input row: big mic is PRIMARY (tap to talk, auto-send
    // when speech ends); typing is a secondary fallback.
    var fallbackNote = $('div', 'conv-fallback-note',
      '🎤 اضغط الميكروفون واتكلم — أو اكتب رسالتك هنا');
    containerEl.appendChild(fallbackNote);

    var inputRow = $('div', 'conv-input-row');
    var textInput = document.createElement('input');
    textInput.type = 'text';
    textInput.className = 'conv-input';
    textInput.placeholder = 'أو اكتب هنا…';
    textInput.disabled = false;

    var sendBtn = $('button', 'conv-send', 'إرسال');
    sendBtn.type = 'button';
    sendBtn.disabled = false;

    // Mic: only if SpeechRecognition exists; otherwise hidden entirely.
    var SpeechRecognition = global.SpeechRecognition || global.webkitSpeechRecognition;
    var micBtn = null;
    var recog = null;
    if (SpeechRecognition) {
      micBtn = $('button', 'conv-mic conv-mic-primary', '🎤');
      micBtn.type = 'button';
      micBtn.title = 'تحدث بالألمانية';
      micBtn.disabled = false;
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
      addBubble('student', text);
      handleStudent(text);
    }
    sendBtn.addEventListener('click', sendStudentMessage);
    textInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') sendStudentMessage();
    });

    // ------------------------------------------------------------ bubbles
    // Chatbot bubbles for BOTH sides. The teacher's reply text is
    // VISIBLE (Arabic explanation first, then the German form — the
    // persona's teaching order); the teacher's photo sits beside every
    // teacher bubble. Per-sentence direction: an Arabic sentence renders
    // RTL, a German sentence LTR, so mixed replies read naturally inside
    // the Arabic RTL page.
    function isArabicText(t) {
      var m = String(t || '').match(/[\u0600-\u06FFA-Za-zÄÖÜäöüß]/);
      return !!m && /[\u0600-\u06FF]/.test(m[0]);
    }
    function renderBubbleText(bubble, text) {
      var sentences = String(text || '').match(/[^.!?؟\n]+[.!?؟]?/g) || [String(text || '')];
      sentences.forEach(function (sentence) {
        var t = sentence.replace(/\s+/g, ' ').trim();
        if (!t) return;
        var line = $('div', 'conv-line', t);
        line.dir = isArabicText(t) ? 'rtl' : 'ltr';
        bubble.appendChild(line);
      });
    }
    function scrollChatToEnd(el) {
      // The page scrolls (sticky input row); bring the newest bubble
      // into view above the input row.
      try {
        requestAnimationFrame(function () {
          (el || log.lastElementChild || log).scrollIntoView({ behavior: 'smooth', block: 'end' });
        });
      } catch (e) { log.scrollTop = log.scrollHeight; }
    }
    function addBubble(who, text, replayParts, suggestion) {
      var row = $('div', 'conv-row conv-row-' + who);
      if (who === 'character') {
        var av = document.createElement('img');
        av.className = 'conv-bubble-avatar';
        av.src = character.img || '';
        av.alt = charName;
        row.appendChild(av);
      }
      var wrap = $('div', 'conv-bubble-wrap');
      var bubble = $('div', 'conv-bubble conv-' + who);
      renderBubbleText(bubble, text);
      if (who === 'character' && replayParts && replayParts.length) {
        // Tap-to-hear: replay this reply's voice (also the obvious
        // affordance if the browser blocked greeting autoplay).
        var replayBtn = $('button', 'conv-replay', '🔊 اسمع');
        replayBtn.type = 'button';
        replayBtn.setAttribute('aria-label', 'اسمع الرد بصوت المدرّس');
        replayBtn.addEventListener('click', function () {
          if (global.VoiceAudio && typeof global.VoiceAudio.playSequence === 'function') {
            try {
              global.VoiceAudio.playSequence(replayParts, { character: charKey, rate: 0.9 });
            } catch (e) { /* silent */ }
          }
        });
        bubble.appendChild(replayBtn);
      }
      wrap.appendChild(bubble);
      if (who === 'character' && suggestion && suggestion.de) {
        // Guided model reply («رد كده»): a distinct card under the
        // bubble showing exactly what to say. CLONED-VOICE-ONLY:
        // tapping it speaks the model sentence ONLY when a cloned
        // clip exists for that exact line; otherwise no device TTS —
        // the card flashes an honest «قولها انت بصوت عالي» hint
        // instead of faking playback. It never fills the input and
        // never auto-sends; the student still says or types it
        // himself. An explicit tap plays even when muted, like the
        // 🔊 اسمع button.
        var hasClip = !!(global.VoiceAudio &&
          typeof global.VoiceAudio.hasClonedAudio === 'function' &&
          global.VoiceAudio.hasClonedAudio(suggestion.de, { character: charKey }));
        var sugBtn = $('button', 'conv-suggestion' + (hasClip ? ' has-voice' : ' no-voice'));
        sugBtn.type = 'button';
        sugBtn.setAttribute('aria-label', 'رد كده: ' + suggestion.de +
          (hasClip ? ' — اضغط عشان تسمعها بصوت المدرّس' : ' — قولها بصوت عالي'));
        var sugLabel = $('span', 'conv-suggestion-label',
          hasClip ? '💡 رد كده — اضغط عشان تسمعها 🔊' : '💡 رد كده — قولها بصوت عالي 🎤');
        var sugDe = $('span', 'conv-suggestion-de', suggestion.de);
        sugDe.dir = 'ltr';
        sugBtn.appendChild(sugLabel);
        sugBtn.appendChild(sugDe);
        if (suggestion.ar) {
          var sugAr = $('span', 'conv-suggestion-ar', suggestion.ar);
          sugAr.dir = 'rtl';
          sugBtn.appendChild(sugAr);
        }
        var sugHint = $('span', 'conv-suggestion-hint', 'قولها بالمايك 🎤 أو اكتبها بنفسك');
        sugBtn.appendChild(sugHint);
        var hintTimer = null;
        sugBtn.addEventListener('click', function () {
          if (hasClip && global.VoiceAudio &&
              typeof global.VoiceAudio.playSequence === 'function') {
            sugBtn.classList.add('speaking');
            try {
              global.VoiceAudio.playSequence([{ text: suggestion.de }], {
                character: charKey, rate: 0.85,
                onEnd: function () { sugBtn.classList.remove('speaking'); }
              });
              return;
            } catch (e) { sugBtn.classList.remove('speaking'); }
          }
          // No cloned clip for this exact line: honest visual feedback,
          // never device TTS, never fake playback.
          sugBtn.classList.add('hint-flash');
          sugHint.textContent = 'قولها انت بصوت عالي 🎤';
          if (hintTimer) clearTimeout(hintTimer);
          hintTimer = setTimeout(function () {
            sugBtn.classList.remove('hint-flash');
            sugHint.textContent = 'قولها بالمايك 🎤 أو اكتبها بنفسك';
          }, 2500);
        });
        wrap.appendChild(sugBtn);
      }
      row.appendChild(wrap);
      log.appendChild(row);
      scrollChatToEnd(row);
      return row;
    }

    // Typing indicator (three dots in a teacher bubble) while the AI
    // brain generates; removed the moment the reply bubble lands.
    var typingRow = null;
    function showTyping() {
      hideTyping();
      typingRow = $('div', 'conv-row conv-row-character conv-typing-row');
      var av = document.createElement('img');
      av.className = 'conv-bubble-avatar';
      av.src = character.img || '';
      av.alt = charName;
      typingRow.appendChild(av);
      var bubble = $('div', 'conv-bubble conv-character conv-typing');
      bubble.setAttribute('aria-label', 'يكتب الآن');
      for (var i = 0; i < 3; i++) bubble.appendChild($('span', 'conv-dot'));
      typingRow.appendChild(bubble);
      log.appendChild(typingRow);
      scrollChatToEnd(typingRow);
    }
    function hideTyping() {
      if (typingRow && typingRow.parentNode) typingRow.parentNode.removeChild(typingRow);
      typingRow = null;
    }

    // What the student READS for a reply: Arabic explanation first, then
    // the German form. AI replies already arrive as one bilingual text
    // (ar empty). Scripted replies carry de + ar separately; when one
    // already contains the other, show the fuller one only.
    function displayText(de, ar) {
      if (!ar) return de;
      if (!de) return ar;
      if (de.indexOf(ar) !== -1) return de;
      if (ar.indexOf(de) !== -1) return ar;
      return ar + '\n' + de;
    }

    // Show a teacher reply as a chat bubble, and speak ONLY its
    // cloned-voice parts (unless muted). CLONED-VOICE-ONLY:
    // opts.parts are filtered to exact lines with a cloned clip —
    // greeting, topic openers, scripted fallback, encouragement keep
    // the teacher's real voice; any part without a clip is text-only.
    // opts.noVoice (free-form AI replies): no voice at all and no
    // «اسمع» button — bubble + suggestion card only. The bubble text
    // always shows, muted or not, heard or not.
    function clonedParts(parts) {
      if (!global.VoiceAudio ||
          typeof global.VoiceAudio.hasClonedAudio !== 'function') return [];
      return (parts || []).filter(function (part) {
        return part && part.text && global.VoiceAudio.hasClonedAudio(part.text, {
          lineId: part.lineId, character: charKey
        });
      });
    }
    function sayCharacter(de, ar, opts) {
      opts = opts || {};
      // The cloned-clip decision needs the audio list; if it is still
      // loading (first moments after boot), wait for it so the
      // greeting keeps its voice and its «اسمع» button. ready
      // resolves on failure too — this never hangs.
      if (!opts._readyWaited && global.VoiceAudio &&
          typeof global.VoiceAudio.isListLoaded === 'function' &&
          !global.VoiceAudio.isListLoaded() && global.VoiceAudio.ready) {
        opts._readyWaited = true;
        global.VoiceAudio.ready.then(function () { sayCharacter(de, ar, opts); });
        return;
      }
      hideTyping();
      state.lastCharacterDe = de;
      state.lastCharacterAr = ar;
      // Remember what the teacher said, for the AI brain's context —
      // including the model answer he gave, so the next turn can
      // praise/correct against it and move to the next sentence.
      var historyText = de;
      if (opts.suggestion && opts.suggestion.de) {
        historyText += '\nModellantwort für den Schüler: ' + opts.suggestion.de;
      }
      state.history.push({ who: 'character', de: historyText });
      if (state.history.length > BRAIN_HISTORY_TURNS) {
        state.history.splice(0, state.history.length - BRAIN_HISTORY_TURNS);
      }
      var parts = opts.noVoice ? []
        : clonedParts(opts.parts || [{ text: de, lineId: opts.lineId, rate: opts.rate }]);
      addBubble('character', displayText(de, ar), parts, opts.suggestion);
      if (state.muted || !parts.length) { setStatus('your-turn'); return; }
      setStatus('speaking');
      function done() { setStatus('your-turn'); }
      if (global.VoiceAudio && typeof global.VoiceAudio.playSequence === 'function') {
        try {
          global.VoiceAudio.playSequence(parts, {
            character: charKey,
            rate: opts.rate || 0.9,
            onEnd: done
          });
          return;
        } catch (e) { /* silent: text is already on screen */ }
      }
      done();
    }

    // ------------------------------------------------------------ start
    // Voice chat starts IMMEDIATELY on mount (Wael 2026-12-14: choose
    // Herr/Frau, then "يبدأ يتكلم معاه" — start talking right away).
    // The teacher greets first BY VOICE (cloned greeting clips) with its
    // bubble; free conversation about anything from the first message.
    // The student has just tapped the teacher/chat, so autoplay is
    // normally permitted; if blocked, the bubble + 🔊 اسمع button cover it.
    function startConversation() {
      state.started = true;
      state.topic = null;
      sayCharacter(
        'Hallo! Schön, dass du da bist! Hallo! Schön, dich kennenzulernen! Wie heißt du?',
        'مرحبًا! سعيد بوجودك! هنتعلم جملة جملة، وأنا هعلمك ترد إزاي كل مرة. سؤالي معناه: ما اسمك؟ جرّب ترد كده وحط اسمك مكان النقط.',
        { parts: [
          { text: 'Hallo! Schön, dass du da bist!', lineId: 'global_greet1' },
          { text: 'Hallo! Schön, dich kennenzulernen! Wie heißt du?', lineId: 'global_conv_kennenlernen_r1a' }
        ],
        suggestion: { de: 'Ich heiße ___.', ar: 'أنا اسمي ___.' } }
      );
    }

    // Optional chip: the teacher opens that topic (cloned-voice lines).
    function openTopic(topic) {
      state.topic = topic;
      var reply = nextTopicReply();
      if (!reply) return;
      sayCharacter(
        reply[0] + ' ' + reply[2],
        reply[1] + ' ' + reply[3] + ' جرّب ترد كده 👇',
        { parts: [{ text: reply[0] }, { text: reply[2] }],
          suggestion: reply[4] ? { de: reply[4], ar: reply[5] || '' } : null }
      );
    }

    // ------------------------------------------------------- AI brain
    // Build the prompt for the AI brain: role instruction + topic +
    // the recent conversation (without the new student message, which
    // is appended separately as "Schüler (neu)").
    function buildBrainPrompt(studentText) {
      var lines = [];
      lines.push(brainSystemInstruction(charKey, charName));
      if (state.topic) {
        lines.push('Das Gesprächsthema ist: ' + state.topic.de + '.');
      } else {
        lines.push('Freies Gespräch: Der Schüler kann über alles sprechen, was er möchte.');
      }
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

    // Ask the AI brain for a reply. Resolves with { text, suggestion }
    // (clean bilingual text + parsed model answer, possibly null), or
    // null on ANY failure (no network, non-200, bad JSON, empty reply,
    // or the ~12s timeout) — the caller then falls back silently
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
        return parseGuidedReply(text);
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
          ],
          suggestion: { de: 'Ich verstehe nicht.', ar: 'أنا لا أفهم.' } }
        );
        return;
      }

      // 2) AI brain first. While waiting the status shows "يفكر…".
      // On ANY failure the rule-based replies take over silently —
      // the conversation never breaks, never shows an error, never
      // goes silent.
      var mySeq = state.brainSeq;
      setStatus('thinking');
      showTyping();
      askBrain(rawText).then(function (aiReply) {
        if (mySeq !== state.brainSeq || !state.started) return; // stale reply
        if (aiReply && aiReply.text) {
          // The reply text shows in its bubble whether or not the voice
          // is heard — no silent-reply fallback needed anymore. The
          // parsed model answer renders as the «رد كده» card.
          sayCharacter(aiReply.text, '', { suggestion: aiReply.suggestion, noVoice: true });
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
            { suggestion: { de: 'Ich möchte Deutsch lernen.', ar: 'أنا أريد أن أتعلم الألمانية.' } }
          );
          return;
        }
      }

      // Greeting — greet back + ask a simple question about the topic.
      // (Free topics have no canned replies: fall through to generic.)
      var isGreeting = words.some(function (w) { return GREETING_WORDS.indexOf(w) !== -1; });
      if (isGreeting && !state.topic) {
        sayCharacter(
          'Hallo! Schön, dass du da bist! Wie geht es dir?',
          'مرحبًا! سعيد بوجودك! كيف حالك؟ جرّب ترد كده 👇',
          { parts: [
            { text: 'Hallo! Schön, dass du da bist!', lineId: 'global_greet1' },
            { text: 'Wie geht es dir?' }
          ],
          suggestion: { de: 'Mir geht es gut, danke.', ar: 'أنا بخير، شكرًا.' } }
        );
        return;
      }
      if (isGreeting) {
        var q = nextTopicReply();
        if (q) {
          sayCharacter(
            'Hallo! Schön, dass du da bist! ' + q[0],
            'مرحبًا! سعيد بوجودك! ' + q[1] + ' جرّب ترد كده 👇',
            { parts: [
              { text: 'Hallo! Schön, dass du da bist!' },
              { text: q[0] },
              { text: q[2] }
            ],
            suggestion: q[4] ? { de: q[4], ar: q[5] || '' } : null }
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
          ],
          suggestion: { de: corrected.de, ar: corrected.modelAr || '' } }
        );
        return;
      }

      // Per-topic reply (cycles 2–3 canned replies per topic).
      var reply = nextTopicReply();
      if (reply) {
        var p = pick(PRAISES);
        sayCharacter(
          p[0] + ' ' + reply[0] + ' ' + reply[2],
          p[1] + ' ' + reply[1] + ' ' + reply[3] + ' جرّب ترد كده 👇',
          { parts: [
            { text: p[0] },
            { text: reply[0] },
            { text: reply[2] }
          ],
          suggestion: reply[4] ? { de: reply[4], ar: reply[5] || '' } : null }
        );
        return;
      }

      // Generic fallback.
      var topicName = state.topic ? state.topic.de : 'Deutsch';
      sayCharacter(
        'Erzähl mir mehr! Was denkst du über ' + topicName + '?',
        'حدثني أكثر! ما رأيك؟ جرّب ترد كده 👇',
        { suggestion: {
          de: 'Ich finde ' + topicName + ' interessant.',
          ar: 'أنا أرى أن هذا الموضوع ممتع.'
        } }
      );
    }

    // Next canned reply for the current topic (round-robin); null for a
    // free topic with no canned replies. The guided model answer rides
    // along at [4]/[5] (German model + Arabic meaning).
    function nextTopicReply() {
      if (!state.topic) return null;
      var list = TOPIC_REPLIES[state.topic.de];
      if (!list || !list.length) return null;
      var idx = state.replyIndex[state.topic.de] || 0;
      var reply = list[idx % list.length].slice();
      var models = TOPIC_MODELS[state.topic.de] || [];
      var model = models[idx % list.length];
      if (model) { reply[4] = model[0]; reply[5] = model[1]; }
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
        return { de: m[0], modelAr: m[1],
          ar: 'الجملة الألمانية تحتاج فعلًا؛ قل مثلًا: ' + m[0] + ' — ' + m[1] };
      }
      // Free topic: fall back to inserting a verb after "Ich".
      var clean = rawText.replace(/[.,!?؟]+$/g, '').trim();
      var de = /^ich\b/i.test(clean)
        ? clean.replace(/^ich\b/i, 'Ich bin')
        : 'Ich bin ' + clean.charAt(0).toLowerCase() + clean.slice(1);
      return { de: de + '.', modelAr: 'قولها كده بالظبط.',
        ar: 'الجملة الألمانية تحتاج فعلًا؛ هذه صيغة صحيحة كمثال.' };
    }

    // Straight into the voice chat: teacher greets first.
    startConversation();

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
    TOPIC_MODELS: TOPIC_MODELS,
    brainSystemInstruction: brainSystemInstruction,
    sanitizeAiReply: sanitizeAiReply,
    parseGuidedReply: parseGuidedReply,
    BRAIN_URL: BRAIN_URL,
    BRAIN_TIMEOUT_MS: BRAIN_TIMEOUT_MS
  };
})(typeof window !== 'undefined' ? window : globalThis);
