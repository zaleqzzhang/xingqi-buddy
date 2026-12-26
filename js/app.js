/* 星奇伙伴 — 主应用交互控制 */
(function () {
  'use strict';
  window.XQ = window.XQ || {};

  var MODES = ['explore', 'english', 'tutor', 'buddy'];
  var STORAGE_KEY = 'xingqi_settings';
  var HISTORY_KEY = 'xingqi_history_v1';

  var defaultSettings = {
    name: '',
    grade: 3,
    rate: 1,
    eyeCare: true,
    autoListen: true,
    autoSpeak: true,
    mode: 'explore',
    view: 'page',
    stars: 0,
    exploredCount: 0,
    badges: [],
    llmBaseUrl: '',
    llmApiKey: '',
    llmModel: '',
    ttsModel: '',
    ttsVoice: ''
  };

  var settings = loadJSON(STORAGE_KEY, {});
  Object.keys(defaultSettings).forEach(function (k) {
    if (settings[k] === undefined) settings[k] = defaultSettings[k];
  });
  var historyStore = loadJSON(HISTORY_KEY, { explore: [], english: [], tutor: [], buddy: [] });

  var currentMode = 'explore';
  var currentView = 'page';
  var sessions = {};
  var deferredInstallPrompt = null;
  var isListeningInline = false;
  var isListeningVoice = false;
  var inlineFinalBuffer = '';
  var voiceTurnToken = 0;
  var currentTopicCategory = 'all';
  var mathQuiz = null;
  var eyeCareTimer = null;
  var continuousEnabled = true;
  var autoListenChain = 0;
  var lastInteractionHadFinalSpeech = false;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : JSON.parse(JSON.stringify(fallback));
    } catch (e) { return JSON.parse(JSON.stringify(fallback)); }
  }

  function saveSettings() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (e) {}
  }

  function saveHistory() {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(historyStore)); } catch (e) {}
  }

  function getModeData(mode) {
    var m = (window.XQ.KNOWLEDGE && XQ.KNOWLEDGE.modes) || {};
    return m[mode] || m.explore || {};
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function toast(msg, duration) {
    var box = $('#toast-container');
    if (!box) return;
    var el = document.createElement('div');
    el.className = 'toast-item';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { el.classList.add('show'); }, 20);
    setTimeout(function () {
      el.classList.remove('show');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
    }, duration || 2800);
  }

  // ---------------- 弹窗 ----------------
  function openModal(id) {
    var m = document.getElementById(id);
    var backdrop = $('#modal-backdrop');
    if (!m) return;
    closeDrawer();
    $all('.modal-card').forEach(function (el) { el.hidden = true; });
    m.hidden = false;
    m.classList.add('show');
    if (backdrop) backdrop.hidden = false;
  }

  function closeModals() {
    $all('.modal-card').forEach(function (el) { el.hidden = true; el.classList.remove('show'); });
    var backdrop = $('#modal-backdrop');
    if (backdrop) backdrop.hidden = true;
  }

  function openDrawer() {
    var p = $('#explore-panel');
    var scrim = $('#panel-scrim');
    if (p) p.classList.add('open');
    if (scrim) scrim.hidden = false;
  }

  function closeDrawer() {
    var p = $('#explore-panel');
    var scrim = $('#panel-scrim');
    if (p) p.classList.remove('open');
    if (scrim) scrim.hidden = true;
  }

  // ---------------- 星星与徽章 ----------------
  var BADGES = [
    { id: 'hello', icon: '🌟', name: '初次见面', desc: '和星奇第一次对话', test: function (s) { return s.exploredCount >= 1; } },
    { id: 'curious', icon: '🔭', name: '好奇宝宝', desc: '探索 8 个问题', test: function (s) { return s.exploredCount >= 8; } },
    { id: 'star20', icon: '✨', name: '星光收集者', desc: '收集 20 颗小星星', test: function (s) { return s.stars >= 20; } },
    { id: 'english', icon: '🦉', name: '英语小达人', desc: '开口练一次英语', test: function (s) { return s.badgeFlags && s.badgeFlags.english; } },
    { id: 'math', icon: '🧮', name: '解题小能手', desc: '认真思考一道数学题', test: function (s) { return s.badgeFlags && s.badgeFlags.math; } },
    { id: 'allmode', icon: '🚀', name: '全能小明星', desc: '体验全部四种模式', test: function (s) { return s.badgeFlags && s.badgeFlags.modes && s.badgeFlags.modes.length >= 4; } },
    { id: 'star60', icon: '🏆', name: '宇宙小博士', desc: '收集 60 颗小星星', test: function (s) { return s.stars >= 60; } }
  ];

  function awardStars(n, flagKey, silent) {
    var prev = settings.stars;
    settings.stars = (settings.stars || 0) + n;
    settings.exploredCount = (settings.exploredCount || 0) + (n > 0 ? 1 : 0);
    if (flagKey) {
      settings.badgeFlags = settings.badgeFlags || {};
      if (flagKey === 'explore' || flagKey === 'english' || flagKey === 'tutor' || flagKey === 'buddy') {
        settings.badgeFlags.modes = settings.badgeFlags.modes || [];
        if (settings.badgeFlags.modes.indexOf(flagKey) === -1) settings.badgeFlags.modes.push(flagKey);
      } else {
        settings.badgeFlags[flagKey] = true;
      }
    }
    var starEl = $('#star-count');
    if (starEl) {
      starEl.textContent = settings.stars;
      starEl.classList.remove('pop');
      void starEl.offsetWidth;
      starEl.classList.add('pop');
    }
    var newOnes = [];
    BADGES.forEach(function (b) {
      if (settings.badges.indexOf(b.id) === -1 && b.test(settings)) {
        settings.badges.push(b.id);
        newOnes.push(b);
      }
    });
    saveSettings();
    renderRewards();
    if (!silent && newOnes.length) {
      toast('🎉 解锁新徽章：' + newOnes[0].icon + ' ' + newOnes[0].name + '！');
    } else if (!silent && Math.floor(prev / 10) !== Math.floor(settings.stars / 10)) {
      toast('⭐ 太棒啦！已经收集 ' + settings.stars + ' 颗小星星！');
    }
  }

  function renderRewards() {
    var box = $('#panel-rewards');
    if (!box) return;
    var level = Math.floor((settings.stars || 0) / 20) + 1;
    var titles = ['星际小萌新', '星球小卫士', '银河探索家', '宇宙小博士', '传奇星船长'];
    var title = titles[Math.min(titles.length - 1, level - 1)];
    var pct = ((settings.stars || 0) % 20) * 5;
    var html = '<div class="progress-card">' +
      '<div class="progress-top"><strong>Lv.' + level + ' · ' + escapeHtml(title) + '</strong><span>⭐ ' + (settings.stars || 0) + '</span></div>' +
      '<div class="progress-track"><div class="progress-fill" style="width:' + Math.max(5, pct) + '%"></div></div>' +
      '<p class="progress-tip">再聊 ' + (20 - ((settings.stars || 0) % 20)) + ' 颗星星能量就能升级啦！已一起探索 ' + (settings.exploredCount || 0) + ' 次。</p>' +
      '</div>';
    html += '<h4 class="section-mini-title">我的荣誉徽章 (' + (settings.badges || []).length + '/' + BADGES.length + ')</h4><div id="badge-grid" class="badge-grid">';
    BADGES.forEach(function (b) {
      var unlocked = (settings.badges || []).indexOf(b.id) !== -1;
      html += '<div class="badge-item ' + (unlocked ? 'unlocked' : 'locked') + '" title="' + escapeHtml(b.desc) + '">' +
        '<span class="badge-emoji">' + b.icon + '</span><span class="badge-name">' + escapeHtml(b.name) + '</span></div>';
    });
    html += '</div>';
    box.innerHTML = html;
    var sc = $('#star-count');
    if (sc) sc.textContent = settings.stars || 0;
  }

  // ---------------- 消息与卡片渲染 ----------------
  function cardHtml(card) {
    if (!card) return '';
    var html = '<div class="content-card type-' + escapeHtml(card.type || 'topic') + '">';
    if (card.image) html += '<img class="card-cover" src="' + escapeHtml(card.image) + '" alt="' + escapeHtml(card.title || '') + '" loading="lazy" onerror="this.style.display=\'none\'">';
    html += '<div class="card-body">';
    if (card.emoji || card.title) {
      html += '<div class="card-title">' + (card.emoji ? '<span class="card-emoji">' + escapeHtml(card.emoji) + '</span> ' : '') + escapeHtml(card.title || '') + '</div>';
    }
    if (card.subtitle) html += '<div class="card-subtitle">' + escapeHtml(card.subtitle) + '</div>';
    if (Array.isArray(card.items) && card.items.length) {
      html += '<div class="card-items">';
      card.items.slice(0, 10).forEach(function (it) {
        var label = typeof it === 'object' ? (it.label || '') : '';
        var value = typeof it === 'object' ? (it.value || '') : String(it);
        html += '<div class="card-item"><span class="item-label">' + escapeHtml(label) + '</span><span class="item-value">' + escapeHtml(value) + '</span></div>';
      });
      html += '</div>';
    }
    if (card.highlight) html += '<div class="card-highlight">💡 ' + escapeHtml(card.highlight) + '</div>';
    if (card.sourceUrl) html += '<a class="card-source" href="' + escapeHtml(card.sourceUrl) + '" target="_blank" rel="noopener">查看百科原文 ↗</a>';
    html += '</div></div>';
    return html;
  }

  function appendMessage(role, text, opts) {
    opts = opts || {};
    var box = $('#chat-messages');
    if (!box) return null;
    var row = document.createElement('div');
    row.className = 'message-row ' + (role === 'user' ? 'user' : 'ai');

    if (role !== 'user') {
      var av = document.createElement('img');
      av.className = 'msg-avatar';
      av.src = opts.avatar || (currentMode === 'english' ? './assets/images/mode-english.webp' : './assets/images/mascot-main.webp');
      av.alt = '星奇';
      row.appendChild(av);
    }

    var bubble = document.createElement('div');
    bubble.className = 'bubble ' + (role === 'user' ? 'user' : 'ai');
    bubble.style.whiteSpace = 'pre-line';

    if (opts.imageUrl) {
      var img = document.createElement('img');
      img.src = opts.imageUrl;
      img.alt = '上传的题目图片';
      img.className = 'user-upload-img';
      bubble.appendChild(img);
    }

    var txtSpan = document.createElement('div');
    txtSpan.className = 'bubble-text';
    txtSpan.textContent = text || '';
    bubble.appendChild(txtSpan);

    if (opts.card) bubble.insertAdjacentHTML('beforeend', cardHtml(opts.card));

    if (role !== 'user') {
      var actions = document.createElement('div');
      actions.className = 'message-actions';
      var spk = document.createElement('button');
      spk.type = 'button';
      spk.className = 'speak-msg-btn';
      spk.setAttribute('aria-label', '朗读这条回复');
      spk.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg><span>朗读</span>';
      spk.addEventListener('click', function () {
        playReplyText(opts.speakText || text, opts.mode || currentMode, false);
      });
      var cp = document.createElement('button');
      cp.type = 'button';
      cp.className = 'copy-msg-btn';
      cp.textContent = '复制';
      cp.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { toast('已复制到剪贴板'); }, function () { toast('复制失败'); });
        }
      });
      actions.appendChild(spk);
      actions.appendChild(cp);
      bubble.appendChild(actions);

      if (Array.isArray(opts.suggestions) && opts.suggestions.length) {
        var sugBox = document.createElement('div');
        sugBox.className = 'msg-suggestions';
        opts.suggestions.slice(0, 4).forEach(function (s) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'suggestion-chip';
          b.textContent = s;
          b.addEventListener('click', function () { handleUserText(s, 'suggestion'); });
          sugBox.appendChild(b);
        });
        bubble.appendChild(sugBox);
      }
    }

    row.appendChild(bubble);
    box.appendChild(row);
    while (box.children.length > 80) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;

    if (!opts.noSave) {
      var list = historyStore[currentMode] || (historyStore[currentMode] = []);
      list.push({
        role: role,
        text: text,
        speakText: opts.speakText || text,
        card: role !== 'user' ? (opts.card || null) : null,
        suggestions: role !== 'user' ? (opts.suggestions || []) : []
      });
      if (list.length > 40) list.splice(0, list.length - 40);
      saveHistory();
    }
    return row;
  }

  function starterSparkHtml(mode) {
    var cardsByMode = {
      explore: [
        { title: '太阳系八大行星', sub: '星际远航第一站', img: './assets/images/topic-solar.webp', prompt: '太阳系有几颗行星？' },
        { title: '恐龙的秘密', sub: '穿越亿万年史前', img: './assets/images/topic-dinosaur.webp', prompt: '恐龙为什么灭绝？' },
        { title: '深海奇观', sub: '潜入万米蓝色王国', img: './assets/images/topic-ocean.webp', prompt: '给我讲讲海洋' },
        { title: '神秘的宇宙黑洞', sub: '连光也跑不掉？', img: './assets/images/topic-blackhole.webp', prompt: '黑洞是什么？' }
      ],
      english: [
        { title: '友好打招呼', sub: 'Hello! 自我介绍', img: './assets/images/en-greeting.webp', prompt: '我想练习打招呼' },
        { title: '餐厅点餐', sub: "I'd like...", img: './assets/images/en-restaurant.webp', prompt: '我想练习餐厅点餐' },
        { title: '逛动物园', sub: 'Panda & Giraffe', img: './assets/images/en-zoo.webp', prompt: '我想练习逛动物园' },
        { title: '太空之旅', sub: 'Space Adventure', img: './assets/images/en-space.webp', prompt: '我想练习太空话题' }
      ],
      tutor: [
        { title: '鸡兔同笼妙解', sub: '假设法巧解难题', img: './assets/images/mode-tutor.webp', prompt: '鸡兔同笼，共有10个头，28只脚，鸡和兔各几只？' },
        { title: '面积周长闯关', sub: '几何图形不再混', img: './assets/images/topic-pyramid.webp', prompt: '一个长方形长12厘米，宽5厘米，面积是多少？' },
        { title: '古诗接龙', sub: '你一句我一句', img: './assets/images/topic-greatwall.webp', prompt: '我们来玩古诗接龙吧' },
        { title: '成语智慧', sub: '画蛇添足的道理', img: './assets/images/topic-rainforest.webp', prompt: '画蛇添足是什么意思？' }
      ],
      buddy: [
        { title: '爆笑冷笑话', sub: '今日快乐源泉', img: './assets/images/mode-buddy.webp', prompt: '给我讲个笑话' },
        { title: '脑洞急转弯', sub: '考考你的小脑筋', img: './assets/images/en-weather.webp', prompt: '出个脑筋急转弯' },
        { title: '猜数字挑战', sub: '1 到 20 的心灵感应', img: './assets/images/en-shopping.webp', prompt: '我们来玩猜数字吧' },
        { title: '成语故事会', sub: '轻松学古人智慧', img: './assets/images/en-space.webp', prompt: '讲个成语故事' }
      ]
    };
    var cards = cardsByMode[mode] || cardsByMode.explore;
    var h = '<div class="starter-spark"><div class="starter-spark-head"><span>✨ 点一张卡片，马上开始今天的奇妙之旅</span><span>点图片直接聊</span></div><div class="starter-grid">';
    cards.forEach(function (c) {
      h += '<button type="button" class="starter-card" data-starter-prompt="' + escapeHtml(c.prompt) + '">' +
        '<img src="' + c.img + '" alt="' + escapeHtml(c.title) + '" loading="eager">' +
        '<div class="starter-card-txt"><strong>' + escapeHtml(c.title) + '</strong><small>' + escapeHtml(c.sub) + '</small></div></button>';
    });
    h += '</div></div>';
    return h;
  }

  function renderHistoryForMode() {
    var box = $('#chat-messages');
    if (box) box.innerHTML = '';
    var items = historyStore[currentMode] || [];
    if (!items.length) {
      var g = window.XQ.Engine.getGreeting(currentMode);
      var rowEl = appendMessage('ai', g, { speakText: g, suggestions: getQuickPromptsForMode(currentMode).slice(0, 3).map(function (p) { return p.prompt; }) });
      if (rowEl) {
        var bub = rowEl.querySelector('.bubble');
        if (bub) bub.insertAdjacentHTML('beforeend', starterSparkHtml(currentMode));
      }
      return;
    }
    items.slice(-24).forEach(function (m) {
      appendMessage(m.role, m.text, {
        speakText: m.speakText,
        card: m.card,
        suggestions: m.suggestions,
        noSave: true
      });
    });
  }

  function getQuickPromptsForMode(mode) {
    return getModeData(mode).quickPrompts || [];
  }

  function renderQuickPrompts() {
    var box = $('#quick-prompts');
    if (!box) return;
    box.innerHTML = '';
    getQuickPromptsForMode(currentMode).forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = (p.icon ? p.icon + ' ' : '') + p.label;
      b.title = p.prompt;
      b.addEventListener('click', function () { handleUserText(p.prompt, 'quick'); });
      box.appendChild(b);
    });

    var vBox = $('#voice-topic-suggestions');
    if (vBox) {
      vBox.innerHTML = '';
      getQuickPromptsForMode(currentMode).slice(0, 3).forEach(function (p) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.textContent = p.icon ? (p.icon + ' ' + p.label) : p.label;
        b.addEventListener('click', function () { handleUserText(p.prompt, 'voice-chip'); });
        vBox.appendChild(b);
      });
    }
  }

  // ---------------- 模式与视图切换 ----------------
  function setMode(mode, opts) {
    if (MODES.indexOf(mode) === -1) return;
    opts = opts || {};
    var changed = currentMode !== mode;
    window.XQ.Voice.stopSpeaking();
    if (isListeningInline || isListeningVoice) stopAllListening();

    currentMode = mode;
    settings.mode = mode;
    saveSettings();
    document.body.dataset.mode = mode;

    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', { explore: '#6c5ce7', english: '#ff7675', tutor: '#00b894', buddy: '哈喽！我是小同桌星宝，你的同桌好朋友！今天学校有什么好玩的事想跟我分享吗？' }[mode]);
    }

    $all('[data-mode-target]').forEach(function (b) {
      var active = b.getAttribute('data-mode-target') === mode;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    var md = getModeData(mode);
    var heroImg = $('#mode-hero-img');
    if (heroImg) {
      heroImg.src = md.image || ('./assets/images/mode-' + mode + '.webp');
      heroImg.alt = md.name || '';
    }
    var t = $('#mode-title'); if (t) t.textContent = md.name || mode;
    var sub = $('#mode-subtitle'); if (sub) sub.textContent = md.tagline || md.description || '';
    var badge = $('#voice-badge-label');
    var voiceCfg = window.XQ.Voice.getModeVoiceConfig(mode);
    if (badge) badge.textContent = '🎙 ' + (md.voice && md.voice.label ? md.voice.label : voiceCfg.label || '星奇');
    var vp = $('#voice-mode-pill'); if (vp) vp.textContent = md.name || mode;
    var vsBg = $('#voice-stage-bg-img');
    if (vsBg) vsBg.src = md.image || './assets/images/hero-panorama.webp';

    var recLang = $('#voice-rec-lang');
    if (recLang && opts.syncRecLang !== false) {
      if (mode === 'english') recLang.value = 'en-US';
      else recLang.value = 'zh-CN';
    }

    if (mode !== 'tutor') mathQuiz = null;
    sessions[mode] = window.XQ.Engine.createSession(mode);
    renderHistoryForMode();
    renderQuickPrompts();
    renderPanelTopics();

    if (opts.speakGreeting && (changed || opts.forceSpeak)) {
      var greeting = window.XQ.Engine.getGreeting(mode);
      updateVoiceLines(opts.speakGreetingText || '', greeting);
      if (currentView === 'voice') {
        $('#voice-state-label') && ($('#voice-state-label').textContent = md.name + ' · 已切换音色');
        playReplyText(greeting, mode, false);
      } else if (opts.speakInPage) {
        playReplyText(greeting, mode, false);
      }
    } else if (currentView === 'voice') {
      var greet = window.XQ.Engine.getGreeting(mode);
      var aiLine = $('#voice-ai-line');
      if (aiLine && (!aiLine.textContent || changed)) aiLine.textContent = greet;
    }

    settings.badgeFlags = settings.badgeFlags || {};
    settings.badgeFlags.modes = settings.badgeFlags.modes || [];
    if (settings.badgeFlags.modes.indexOf(mode) === -1) settings.badgeFlags.modes.push(mode);
    saveSettings();
  }

  function setView(view, opts) {
    if (view !== 'voice' && view !== 'page') view = 'page';
    opts = opts || {};
    var prev = currentView;
    currentView = view;
    document.body.dataset.view = view;

    var pv = $('#page-view');
    var vv = $('#voice-view');
    if (pv) { pv.hidden = view !== 'page'; pv.classList.toggle('active', view === 'page'); }
    if (vv) { vv.hidden = view !== 'voice'; vv.classList.toggle('active', view === 'voice'); }
    var bp = $('#view-page-btn');
    var bv = $('#view-voice-btn');
    if (bp) { bp.classList.toggle('active', view === 'page'); bp.setAttribute('aria-selected', view === 'page' ? 'true' : 'false'); }
    if (bv) { bv.classList.toggle('active', view === 'voice'); bv.setAttribute('aria-selected', view === 'voice' ? 'true' : 'false'); }

    if (prev !== view) {
      if (view === 'voice') {
        stopAllListening();
        var line = '我现在切换到语音陪伴啦！点下面的大麦克风跟我说话，想聊什么随便说～';
        updateVoiceLines('', line);
        setVoiceStageState('idle', '点下面的大麦克风，开始说话');
        if (opts.speak !== false) playReplyText(window.XQ.Engine.getGreeting(currentMode), currentMode, false);
      } else {
        stopAllListening();
        window.XQ.Voice.stopSpeaking();
        setVoiceStageState('idle', '已切回图文模式');
      }
    }
  }

  function updateVoiceLines(userText, aiText) {
    var u = $('#voice-user-line');
    var a = $('#voice-ai-line');
    if (u && userText !== undefined) u.textContent = userText || '（你的语音会实时显示在这里）';
    if (a && aiText !== undefined) a.textContent = aiText || '';
  }

  function setVoiceStageState(stateName, label) {
    var stage = $('#voice-avatar-stage');
    if (stage) stage.setAttribute('data-state', stateName);
    var mascotOrb = $('#mascot-orb');
    if (mascotOrb) mascotOrb.setAttribute('data-state', stateName);
    var lbl = $('#voice-state-label');
    if (lbl && label) lbl.textContent = label;
    document.body.classList.toggle('voice-speaking', stateName === 'speaking');
  }

  function playReplyText(speakText, mode, allowAutoListen) {
    var myTurn = ++voiceTurnToken;
    setVoiceStageState('speaking', currentView === 'voice' ? '星奇正在说话 · 点左侧按钮可打断' : '星奇正在朗读…');
    window.XQ.Voice.speak(speakText, {
      mode: mode,
      rate: settings.rate || 1
    }).then(function () {
      if (myTurn !== voiceTurnToken) return;
      if (currentView !== 'voice') {
        setVoiceStageState('idle', '');
        return;
      }
      setVoiceStageState('idle', '点击大麦克风，接着聊');
      if (allowAutoListen && settings.autoListen && continuousEnabled && settings.autoSpeak !== false && autoListenChain < 8) {
        autoListenChain++;
        setTimeout(function () {
          if (myTurn !== voiceTurnToken) return;
          if (currentView === 'voice' && !window.XQ.Voice.getState().speaking && !isListeningVoice && document.visibilityState === 'visible') {
            startVoiceListening(true);
          }
        }, 550);
      }
    }, function () {
      if (myTurn === voiceTurnToken) setVoiceStageState('idle', '点大麦克风跟我说话');
    });
  }

  // ---------------- 核心对话流 ----------------
  function shouldTryOnlineWiki(text, res) {
    if (navigator.onLine === false) return false;
    var intent = res && res.meta && res.meta.intent;
    if (intent && ['math', 'joke', 'riddle', 'poem', 'idiom', 'english', 'emotion', 'switch', 'greeting', 'chat'].indexOf(intent) !== -1) return false;
    if (res && res.card && res.card.type === 'topic' && res.meta && res.meta.matchedId) return false;
    return /[?？为什么什么是|介绍|讲讲|告诉|是谁|哪里|哪个国家|什么]/.test(text) && text.length >= 4 && text.length <= 40;
  }

  function extractSearchKeyword(text) {
    var k = String(text || '')
      .replace(/^(请问|我想知道|想知道|告诉我|给我讲讲|给我介绍一下|介绍一下|讲讲|说一说|说说|你知道|你知道什么是|什么是|什么叫|为什么|为啥)/, '')
      .replace(/(是什么|为什么|怎么回事|是啥|是谁|在哪里|是什么呀|为什么呀|呢|吗|呀|啊|[?？!！。]+$)+$/g, '')
      .replace(/[“”"'‘’]/g, '')
      .trim();
    if (k.indexOf('的') !== -1 && k.length > 8) k = k.split('的')[k.split('的').length - 1];
    return k.slice(0, 12);
  }

  function wikiEnrich(text) {
    var kw = extractSearchKeyword(text);
    if (!kw || kw.length < 2) return Promise.resolve(null);
    var url = 'https://zh.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=' + encodeURIComponent(kw) +
      '&gsrlimit=4&prop=extracts%7Cpageimages%7Cinfo&exintro=1&explaintext=1&piprop=thumbnail&pithumbsize=640&inprop=url&redirects=1&variant=zh-cn&format=json&origin=*';
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 3200);
    return fetch(url, { signal: ctrl.signal })
      .then(function (r) { clearTimeout(timer); return r.ok ? r.json() : null; })
      .then(function (data) {
        clearTimeout(timer);
        if (!data || !data.query || !data.query.pages) return null;
        var pages = Object.keys(data.query.pages).map(function (k) { return data.query.pages[k]; });
        var blocked = /政治|主席|总统|党|政变|战争|屠杀|性|裸体|自杀|枪|毒品|赌博|色情/;
        var kwChars = kw.split('').filter(function (c) { return /[\u4e00-\u9fa5A-Za-z]/.test(c); });
        for (var i = 0; i < pages.length; i++) {
          var p = pages[i];
          var title = p.title || '';
          var extract = (p.extract || '').replace(/\n+/g, ' ').trim();
          if (!extract || blocked.test(title) || blocked.test(extract.slice(0, 200))) continue;
          var overlap = kwChars.filter(function (c) { return title.indexOf(c) !== -1; }).length;
          if (kwChars.length >= 2 && overlap / kwChars.length < 0.5) continue;
          // 提取适合孩子的前两三个句子
          var sentences = extract.match(/[^。！？]+[。！？]?/g) || [extract];
          var chosen = '';
          for (var j = 0; j < sentences.length && chosen.length < 220; j++) {
            var s = sentences[j].replace(/（英语：[^）]{1,40}）/g, '').replace(/\([^)]{1,60}\)/g, '').trim();
            if (s) chosen += s;
          }
          if (chosen.length > 250) chosen = chosen.slice(0, 245) + '……';
          if (chosen.length < 20) continue;
          var outText = '这个问题很有趣！我查了百科资料，给你讲讲「' + title + '」：\n\n' + chosen + '\n\n小朋友还想继续深挖哪一个小细节呢？';
          return {
            text: outText,
            speakText: chosen,
            mood: 'excited',
            card: {
              type: 'topic',
              title: title,
              subtitle: '在线百科 · 精选科普',
              image: (p.thumbnail && p.thumbnail.source) || './assets/images/mode-explore.webp',
              emoji: '🔎',
              items: [],
              highlight: '资料来自维基百科（繁简自动转换），仅供参考，和家长一起探索更有趣哦',
              sourceUrl: p.fullurl || ''
            },
            suggestions: [title + '还有哪些有趣的知识？', '换个百科话题聊聊', '给我讲个相关的小故事'],
            action: null,
            meta: { intent: 'knowledge', wiki: true }
          };
        }
        return null;
      })
      .catch(function () { clearTimeout(timer); return null; });
  }

  function canUseLlm() {
    return Boolean(settings.llmBaseUrl && settings.llmModel && (settings.llmApiKey || /127\.0\.0\.1|localhost/.test(settings.llmBaseUrl)));
  }

  function llmReply(text, localRes, history) {
    var md = getModeData(currentMode);
    var gradeText = ['学前大班', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级'][Number(settings.grade)] || '小学';
    var sys = '你是「星奇伙伴」中的儿童 AI 伙伴，当前角色是「' + (md.name || '') + '」：' + (md.description || md.tagline || '') + '\n' +
      '你正在和一名' + gradeText + '的小学生' + (settings.name ? '「' + settings.name + '」' : '') + '聊天。要求：\n' +
      '1. 语言温暖亲切、口语化、用具体比喻，不说教，像大朋友/好老师。\n' +
      '2. 长度控制在 120~260 字以内（用 2~3 个自然段，段间换行），绝不用 markdown 星号或井号标题。\n' +
      '3. 英语外教模式要以简短地道英语为主并附中文小提示；作业辅导先启发思路再讲解，不直接代写全部答案。\n' +
      '4. 内容积极健康，绝不涉及暴力、色情、自伤、赌博、个人隐私信息；如孩子遇到危险或不适，温柔提醒寻求家长/老师帮助。';

    var msgs = [{ role: 'system', content: sys }];
    (history || []).slice(-6).forEach(function (h) {
      if (h && (h.role === 'user' || h.role === 'assistant') && h.content) msgs.push({ role: h.role, content: String(h.content).slice(0, 600) });
    });
    msgs.push({ role: 'user', content: text });

    var base = settings.llmBaseUrl.replace(/\/+$/, '');
    var url = /\/chat\/completions$/i.test(base) ? base : (/\/v1$/i.test(base) ? base + '/chat/completions' : base + '/v1/chat/completions');
    var headers = { 'Content-Type': 'application/json' };
    if (settings.llmApiKey) headers['Authorization'] = 'Bearer ' + settings.llmApiKey;
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 9000);
    return fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ model: settings.llmModel, messages: msgs, temperature: 0.8, max_tokens: 700 }),
      signal: ctrl.signal
    }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('llm ' + r.status);
      return r.json();
    }).then(function (d) {
      clearTimeout(timer);
      var content = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
      if (!content || !content.trim()) return null;
      content = content.replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim();
      return {
        text: content,
        speakText: content.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ''),
        mood: 'happy',
        card: null,
        suggestions: localRes.suggestions || getQuickPromptsForMode(currentMode).slice(0, 3).map(function (p) { return p.prompt; }),
        action: null,
        meta: { intent: 'llm' }
      };
    }).catch(function () { clearTimeout(timer); return null; });
  }

  function runMathQuizStep(input) {
    if (!mathQuiz) return false;
    var nums = String(input).match(/\d+(?:\.\d+)?/g);
    if (/不玩|退出|停止/.test(input)) { mathQuiz = null; return false; }
    if (!nums) {
      var hintText = '写一个数字答案就可以啦！题目是：' + mathQuiz.a + ' ' + mathQuiz.opText + ' ' + mathQuiz.b + ' = ?';
      appendMessage('ai', hintText, { suggestions: ['告诉我答案', '不玩口算了'] });
      playReplyText(hintText, currentMode, false);
      return true;
    }
    var guess = Number(nums[nums.length - 1]);
    if (guess === mathQuiz.ans) {
      mathQuiz.score++;
      mathQuiz.total++;
      awardStars(3, 'math');
      if (mathQuiz.total >= 5) {
        var doneText = '太棒了！本轮 5 道口算全部完成，答对了 ' + mathQuiz.score + ' 题！你获得了一颗计算小勋章的能量，休息一下再继续吧！';
        mathQuiz = null;
        appendMessage('ai', doneText, { suggestions: ['再来一轮口算', '出一道鸡兔同笼', '讲个数学笑话'] });
        playReplyText(doneText, currentMode, true);
        return true;
      }
      nextMathQuizQuestion('回答正确！🎉 太棒了！');
    } else {
      mathQuiz.total++;
      nextMathQuizQuestion('差一点点！再想想：' + mathQuiz.a + ' ' + mathQuiz.opText + ' ' + mathQuiz.b + ' 应该等于多少呢？你可以用手指或草稿纸算一算～');
    }
    return true;
  }

  function nextMathQuizQuestion(prefix) {
    var ops = [
      { op: '+', text: '加', fn: function (a, b) { return a + b; }, range: 30 },
      { op: '-', text: '减', fn: function (a, b) { return a - b; }, range: 30 },
      { op: '×', text: '乘', fn: function (a, b) { return a * b; }, range: 9 }
    ];
    var o = ops[Math.floor(Math.random() * ops.length)];
    var a = Math.floor(Math.random() * o.range) + (o.op === '×' ? 2 : 2);
    var b = Math.floor(Math.random() * o.range) + (o.op === '×' ? 2 : 2);
    if (o.op === '-' && b > a) { var tmp = a; a = b; b = tmp; }
    var ans = o.fn(a, b);
    mathQuiz.a = a; mathQuiz.b = b; mathQuiz.ans = ans; mathQuiz.opText = o.text;
    var text = (prefix ? prefix + '\n\n' : '') + '第 ' + (mathQuiz.total + 1) + ' 题（共 5 题）：\n' + a + ' ' + o.op + ' ' + b + ' = ？\n\n直接说出或输入你的答案吧！';
    appendMessage('ai', text, { card: { type: 'quiz', emoji: '🧮', title: '口算大闯关', subtitle: '第 ' + (mathQuiz.total + 1) + '/5 题', items: [{ label: '算一算', value: a + ' ' + o.op + ' ' + b + ' = ?' }], highlight: '当前已答对 ' + mathQuiz.score + ' 题' }, suggestions: ['不玩口算了', '给我一点提示'] });
    playReplyText(text, currentMode, true);
  }

  function handleUserText(text, source) {
    text = String(text || '').trim();
    if (!text) return;
    window.XQ.Voice.stopSpeaking();
    voiceTurnToken++;

    if (mathQuiz) {
      if (runMathQuizStep(text)) return;
    }

    appendMessage('user', text);
    updateVoiceLines(text, '星奇正在认真思考…');
    if (source !== 'silent-ui') {
      var orb = $('#mascot-orb');
      if (orb) orb.setAttribute('data-mood', 'thinking');
    }

    var session = sessions[currentMode] || (sessions[currentMode] = window.XQ.Engine.createSession(currentMode));
    var localRes;
    try {
      localRes = window.XQ.Engine.handleInput(text, session, { name: settings.name, grade: settings.grade });
    } catch (err) {
      console.error('Engine error', err);
      localRes = { text: '哎呀，我刚刚打了个小喷嚏走神啦！你可以换个说法再跟我说一次吗？', speakText: '哎呀，我刚刚打了个小喷嚏走神啦！你可以换个说法再跟我说一次吗？', suggestions: getQuickPromptsForMode(currentMode).slice(0, 3).map(function (p) { return p.prompt; }), action: null, meta: {} };
    }

    // 处理动作指令（模式切换 / 视图切换）
    if (localRes.action) {
      var act = localRes.action;
      if (act.type === 'switchMode' && MODES.indexOf(act.mode) !== -1) {
        toast('已切换到「' + getModeData(act.mode).name + '」模式');
        setMode(act.mode, { speakGreeting: true });
        return;
      }
      if (act.type === 'switchView' && act.view) {
        toast(act.view === 'voice' ? '已打开语音陪伴模式' : '已返回图文陪聊模式');
        setView(act.view, { speak: true });
        return;
      }
    }

    if (text.indexOf('口算') !== -1 && text.length <= 10) {
      mathQuiz = { score: 0, total: 0 };
      nextMathQuizQuestion('好呀！口算大闯关开始！答对一题得 3 颗小星星！');
      return;
    }

    var typing = $('#typing-indicator');
    if (typing) typing.hidden = false;
    if (currentView === 'voice') setVoiceStageState('thinking', '星奇正在想怎么回答…');

    var finishWith = function (res) {
      if (typing) typing.hidden = true;
      var replyText = res.text || '我在听呢，我们接着聊！';
      var speakText = res.speakText || replyText.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');
      var suggestions = (res.suggestions && res.suggestions.length) ? res.suggestions : getQuickPromptsForMode(currentMode).slice(0, 3).map(function (p) { return p.prompt; });

      appendMessage('ai', replyText, { speakText: speakText, card: res.card || null, suggestions: suggestions });
      updateVoiceLines('', replyText);
      var mood = res.mood || 'happy';
      var orb = $('#mascot-orb');
      if (orb) orb.setAttribute('data-mood', mood);

      var flagKey = currentMode === 'tutor' || (res.meta && res.meta.intent === 'math') ? 'math'
        : currentMode === 'english' ? 'english' : currentMode;
      awardStars(2, flagKey, false);

      if (settings.autoSpeak !== false || currentView === 'voice') {
        playReplyText(speakText, currentMode, currentView === 'voice');
      } else {
        setVoiceStageState('idle', '点击大麦克风，接着聊');
      }
    };

    var preferOnline = canUseLlm() && ['knowledge', 'chat', 'english', 'emotion'].indexOf((localRes.meta && localRes.meta.intent) || '') !== -1;
    if (preferOnline) {
      var history = (historyStore[currentMode] || []).slice(0, -1).map(function (m) { return { role: m.role === 'user' ? 'user' : 'assistant', content: m.text }; });
      llmReply(text, localRes, history).then(function (r) { finishWith(r || localRes); });
      return;
    }
    if (shouldTryOnlineWiki(text, localRes)) {
      wikiEnrich(text).then(function (r) { finishWith(r || localRes); });
      return;
    }
    setTimeout(function () { finishWith(localRes); }, 360);
  }

  // ---------------- 语音识别控制 ----------------
  function getRecLang() {
    var sel = $('#voice-rec-lang');
    if (currentMode === 'english' && (!sel || sel.value === 'zh-CN')) return 'en-US';
    return sel ? sel.value : (currentMode === 'english' ? 'en-US' : 'zh-CN');
  }

  function updateMicButtonsUI() {
    var active = isListeningInline || isListeningVoice;
    var inlineBtn = $('#mic-inline-btn');
    var voiceBtn = $('#voice-mic-btn');
    if (inlineBtn) {
      inlineBtn.classList.toggle('recording', active);
      inlineBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    if (voiceBtn) voiceBtn.classList.toggle('recording', isListeningVoice);
  }

  function startInlineListening() {
    if (window.XQ.Voice.getState().listening) {
      window.XQ.Voice.stopListening();
      isListeningInline = false;
      updateMicButtonsUI();
      return;
    }
    window.XQ.Voice.stopSpeaking();
    voiceTurnToken++;
    inlineFinalBuffer = '';
    var input = $('#chat-input');
    var hint = $('#input-hint');
    var ok = window.XQ.Voice.startListening({
      lang: currentMode === 'english' ? 'en-US' : getRecLang(),
      continuous: false,
      silenceMs: 4500,
      onResult: function (text, isFinal) {
        inlineFinalBuffer = text;
        if (input) input.value = text;
        if (isFinal) inlineFinalBuffer = text;
      },
      onState: function (st) {
        if (st === 'listening') {
          isListeningInline = true;
          updateMicButtonsUI();
          if (hint) hint.textContent = '🎙 正在听你说…说完自动发送，再点一次麦克风可立即结束';
        }
      },
      onError: function (code) { handleRecError(code); },
      onEnd: function (finalText) {
        isListeningInline = false;
        updateMicButtonsUI();
        if (hint) hint.textContent = '支持普通话/英语语音输入 · 说出“切换到英语模式”试试';
        var toSend = (finalText || inlineFinalBuffer || (input ? input.value : '')).trim();
        if (input && toSend) input.value = '';
        inlineFinalBuffer = '';
        if (toSend) handleUserText(toSend, 'inline-voice');
      }
    });
    if (!ok) toast('当前浏览器不支持语音识别，请用 Chrome、Edge 或 Safari 打开，或直接打字聊天哦', 4000);
    updateMicButtonsUI();
  }

  function startVoiceListening(fromAuto) {
    if (!fromAuto) autoListenChain = 0;
    if (isListeningVoice || window.XQ.Voice.getState().listening) {
      window.XQ.Voice.stopListening();
      isListeningVoice = false;
      updateMicButtonsUI();
      return;
    }
    window.XQ.Voice.stopSpeaking();
    voiceTurnToken++;
    var interim = '';
    var gotResult = false;
    var ok = window.XQ.Voice.startListening({
      lang: getRecLang(),
      continuous: false,
      silenceMs: 6000,
      onResult: function (text, isFinal) {
        interim = text;
        gotResult = true;
        updateVoiceLines(text, '我在认真听，说完就回答你～');
      },
      onState: function (st) {
        if (st === 'listening') {
          isListeningVoice = true;
          updateMicButtonsUI();
          setVoiceStageState('listening', '正在听你说话 · 说完停一下我就回答');
        }
      },
      onError: function (code) {
        isListeningVoice = false;
        updateMicButtonsUI();
        setVoiceStageState('idle', '点大麦克风再试一次');
        handleRecError(code);
      },
      onEnd: function (finalText) {
        isListeningVoice = false;
        updateMicButtonsUI();
        var toSend = (finalText || interim || '').trim();
        setVoiceStageState('idle', '点击大麦克风，继续聊');
        if (toSend) handleUserText(toSend, 'voice');
        else if (!fromAuto) toast('没有听清哦，靠近麦克风再试一次吧～');
      }
    });
    if (!ok) {
      toast('当前浏览器不支持语音识别，可点击下方「键盘输入」或直接打字聊天', 4000);
      var drawer = $('#voice-keyboard-drawer');
      if (drawer) drawer.hidden = false;
    }
    updateMicButtonsUI();
  }

  function stopAllListening() {
    if (isListeningInline || isListeningVoice || window.XQ.Voice.getState().listening) {
      window.XQ.Voice.stopListening();
    }
    isListeningInline = false;
    isListeningVoice = false;
    updateMicButtonsUI();
  }

  function handleRecError(code) {
    var msg = '';
    if (code === 'not-allowed' || code === 'service-not-allowed') msg = '麦克风权限被拒绝了，请在浏览器地址栏允许麦克风权限哦';
    else if (code === 'no-speech') msg = '没有听到声音哦，靠近麦克风大声一点试试';
    else if (code === 'network') msg = '语音识别网络连接繁忙，可以稍后再试或直接打字';
    else if (code === 'unsupported') msg = '当前浏览器不支持语音识别（推荐 Chrome / Edge / Safari），已为您保留键盘输入';
    else if (code !== 'aborted') msg = '语音输入暂时没成功，可以直接打字和我聊～';
    if (msg) {
      toast(msg, 3600);
      if (currentView === 'voice') {
        var line = $('#voice-ai-line');
        if (line) line.textContent = msg;
      }
    }
  }

  // ---------------- 右侧灵感与工具面板 ----------------
  function renderPanelTopics() {
    var pane = $('#panel-topics');
    if (!pane || !window.XQ.KNOWLEDGE) return;
    var K = window.XQ.KNOWLEDGE;
    var html = '';

    if (currentMode === 'explore' || currentMode === 'tutor') {
      var cats = [
        { id: 'all', name: '全部' },
        { id: 'space', name: '天文宇宙' },
        { id: 'geo', name: '地理奇观' },
        { id: 'history', name: '历史人文' },
        { id: 'nature', name: '自然动物' },
        { id: 'science', name: '科学生活' }
      ];
      html += '<div class="cat-filter-row">';
      cats.forEach(function (c) {
        html += '<button type="button" class="cat-chip' + (currentTopicCategory === c.id ? ' active' : '') + '" data-cat="' + c.id + '">' + c.name + '</button>';
      });
      html += '</div><div class="topic-card-list">';
      var list = (K.topics || []).filter(function (t) {
        if (currentTopicCategory !== 'all') return t.category === currentTopicCategory;
        if (K.featuredTopics && K.featuredTopics.indexOf(t.id) !== -1) return true;
        return false;
      });
      if (list.length < 8) {
        (K.topics || []).forEach(function (t) {
          if (list.indexOf(t) === -1 && (currentTopicCategory === 'all' || t.category === currentTopicCategory) && list.length < 14) list.push(t);
        });
      }
      list.slice(0, 14).forEach(function (t) {
        html += '<button type="button" class="topic-card" data-topic-prompt="' + escapeHtml('给我讲讲' + t.title + '（' + t.subtitle + '）') + '">' +
          '<div class="topic-cover-wrap"><img class="card-cover" src="' + escapeHtml(t.image) + '" alt="' + escapeHtml(t.title) + '" loading="lazy"><span class="topic-emoji">' + escapeHtml(t.emoji || '✨') + '</span></div>' +
          '<div class="topic-info"><div class="topic-title">' + escapeHtml(t.title) + '</div><div class="topic-sub">' + escapeHtml(t.subtitle || '') + '</div></div>' +
          '</button>';
      });
      html += '</div>';
    } else if (currentMode === 'english') {
      var scenarios = (K.english && K.english.scenarios) || [];
      html += '<p class="panel-section-desc">选择一个生活场景，和 Miss Star 外教开始实景对话吧！</p><div class="topic-card-list">';
      scenarios.forEach(function (sc) {
        html += '<button type="button" class="topic-card" data-english-scenario="' + escapeHtml(sc.zhTitle || sc.title) + '">' +
          '<div class="topic-cover-wrap"><img class="card-cover" src="' + escapeHtml(sc.image) + '" alt="' + escapeHtml(sc.zhTitle || sc.title) + '" loading="lazy"><span class="topic-emoji">' + escapeHtml(sc.emoji || '🗣') + '</span></div>' +
          '<div class="topic-info"><div class="topic-title">' + escapeHtml(sc.zhTitle || sc.title) + '</div><div class="topic-sub">' + escapeHtml(sc.title) + ' · ' + escapeHtml(sc.level || '基础') + '</div></div>' +
          '</button>';
      });
      html += '</div>';
    } else {
      var buddyCards = [
        { icon: '😂', title: '爆笑冷笑话', sub: '保证笑到肚子疼', prompt: '讲一个超级好笑的笑话', color: 'linear-gradient(135deg,#ff9a8b,#ff6a88)' },
        { icon: '🧩', title: '脑筋急转弯', sub: '考考你的脑洞', prompt: '来一个脑筋急转弯', color: 'linear-gradient(135deg,#a18cd1,#fbc2eb)' },
        { icon: '🔢', title: '数字猜猜乐', sub: '1 到 20 之间的秘密', prompt: '我们来玩猜数字游戏，你心里想一个 1 到 20 的数字让我猜，或者我想一个你来猜', color: 'linear-gradient(135deg,#4facfe,#00f2fe)' },
        { icon: '📜', title: '成语故事会', sub: '听故事学道理', prompt: '讲一个有趣的成语故事', color: 'linear-gradient(135deg,#43e97b,#38f9d7)' },
        { icon: '💭', title: '心情悄悄话', sub: '开心难过都可以说', prompt: '今天我想和你聊聊我的心里话', color: 'linear-gradient(135deg,#ffecd2,#fcb69f)' },
        { icon: '🚀', title: '聊聊大梦想', sub: '长大后想做什么？', prompt: '我们聊聊长大后想做什么吧，星奇，你的梦想是什么？', color: 'linear-gradient(135deg,#667eea,#764ba2)' }
      ];
      html += '<p class="panel-section-desc">同学桃桃陪你放松 10 分钟，想聊什么都可以～</p><div class="buddy-card-list">';
      buddyCards.forEach(function (c) {
        html += '<button type="button" class="buddy-fun-card" data-prompt="' + escapeHtml(c.prompt) + '">' +
          '<span class="buddy-icon" style="background:' + c.color + '">' + c.icon + '</span>' +
          '<span class="buddy-text"><strong>' + c.title + '</strong><small>' + c.sub + '</small></span><span class="buddy-arrow">→</span></button>';
      });
      html += '</div>';
    }

    html += '<div class="panel-tip-card">💡 <b>小秘诀：</b>不用打字！直接说出「切换到英语模式」「给我讲个笑话」也能听懂哦！</div>';
    pane.innerHTML = html;

    $all('.cat-chip', pane).forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentTopicCategory = btn.getAttribute('data-cat');
        renderPanelTopics();
      });
    });
    $all('[data-topic-prompt]', pane).forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (currentMode !== 'explore') setMode('explore');
        closeDrawer();
        handleUserText(btn.getAttribute('data-topic-prompt'), 'topic-card');
      });
    });
    $all('[data-english-scenario]', pane).forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (currentMode !== 'english') setMode('english');
        closeDrawer();
        handleUserText('我想练习' + btn.getAttribute('data-english-scenario') + '场景', 'english-card');
      });
    });
    $all('[data-prompt]', pane).forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeDrawer();
        handleUserText(btn.getAttribute('data-prompt'), 'buddy-card');
      });
    });
  }

  function renderPanelTools() {
    var pane = $('#panel-tools');
    if (!pane) return;
    var tools = [
      { id: 'joke', icon: '😂', name: '讲笑话', sub: '逗你一笑', mode: 'buddy', prompt: '给我讲个笑话' },
      { id: 'riddle', icon: '🧠', name: '脑筋急转弯', sub: '脑洞大开', mode: 'buddy', prompt: '出个脑筋急转弯给我猜' },
      { id: 'idiom', icon: '📚', name: '成语故事', sub: '寓言智慧', mode: 'buddy', prompt: '讲一个成语故事' },
      { id: 'poem', icon: '🖋', name: '古诗接龙', sub: '你一句我一句', mode: 'tutor', prompt: '我们来玩古诗接龙吧' },
      { id: 'math', icon: '🧮', name: '口算挑战', sub: '5 题赢星星', mode: 'tutor', prompt: '开始口算挑战' },
      { id: 'shadow', icon: '🦉', name: '英语跟读', sub: '外教纠音', mode: 'english', prompt: '练习跟读英语句子' },
      { id: 'eye', icon: '👀', name: '护眼放松', sub: '20 秒远眺', action: 'eye' },
      { id: 'space', icon: '🌌', name: '宇宙盲盒', sub: '随机冷知识', mode: 'explore', prompt: '随机给我一个宇宙冷知识盲盒' }
    ];
    pane.innerHTML = '<div class="tool-grid">' + tools.map(function (t) {
      return '<button type="button" class="tool-card" data-tool="' + t.id + '">' +
        '<span class="tool-icon">' + t.icon + '</span><strong>' + t.name + '</strong><small>' + t.sub + '</small></button>';
    }).join('') + '</div><p class="panel-section-desc" style="margin-top:14px">所有工具都可以在语音通话模式里直接说指令启动哦！</p>';

    $all('.tool-card', pane).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var t = tools.find(function (x) { return x.id === btn.getAttribute('data-tool'); });
        if (!t) return;
        if (t.action === 'eye') { triggerEyeCare(); closeDrawer(); return; }
        if (t.mode && currentMode !== t.mode) setMode(t.mode);
        closeDrawer();
        if (t.id === 'math') {
          mathQuiz = { score: 0, total: 0 };
          appendMessage('user', '开始口算挑战');
          nextMathQuizQuestion('好呀！口算大闯关开始！答对一题得 3 颗小星星！');
        } else {
          handleUserText(t.prompt, 'tool');
        }
      });
    });
  }

  function triggerEyeCare() {
    var el = $('#eye-care-reminder');
    if (el) el.hidden = false;
    if (eyeCareTimer) clearTimeout(eyeCareTimer);
    if (settings.eyeCare) {
      eyeCareTimer = setTimeout(triggerEyeCare, 20 * 60 * 1000);
    }
  }

  // ---------------- 图片上传 ----------------
  function setupImageUpload() {
    var btn = $('#upload-image-btn');
    var input = $('#image-input');
    if (!btn || !input) return;
    btn.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      if (!/^image\//.test(file.type)) { toast('请选择图片文件哦'); return; }
      if (file.size > 8 * 1024 * 1024) { toast('图片有点大啦，选一张 8MB 以内的题目照片吧'); return; }
      var reader = new FileReader();
      reader.onload = function (ev) {
        var dataUrl = ev.target.result;
        appendMessage('user', '我上传了一张题目/书本照片 📷', { imageUrl: dataUrl });
        var reply = '我看到你上传的图片啦！不过为了保护你的隐私，照片只保存在这台设备上，我暂时没法直接“看清”里面的字。\n\n你可以把题目里的关键词或数字直接打字/语音发给我（比如“长12厘米宽5厘米面积是多少”），我马上用老师的方法一步步带你思考！';
        appendMessage('ai', reply, {
          suggestions: ['鸡兔同笼，10个头28只脚怎么算？', '长方形长12宽5面积是多少？', '帮我复习今天学的古诗'],
          speakText: '我看到你上传的图片啦！你可以把题目里的关键词或数字打字或读给我听，我马上一步步带你思考！'
        });
        if (currentView === 'voice') updateVoiceLines('', reply);
        playReplyText('我看到你上传的图片啦！你可以把题目里的数字或关键词打字或读给我听，我马上一步步带你思考！', currentMode, false);
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------------- PWA 安装与桌面小组件 ----------------
  function setupPWA() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      var btn = $('#install-app-btn');
      if (btn) btn.classList.add('ready-install');
    });
    window.addEventListener('appinstalled', function () {
      toast('🎉 星奇伙伴已安装到桌面！以后点图标就能直接找我玩啦', 4000);
      deferredInstallPrompt = null;
    });
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    updateOnlineStatus();
  }

  function updateOnlineStatus() {
    var el = $('#online-status');
    if (!el) return;
    if (navigator.onLine === false) {
      el.textContent = '离线陪伴中';
      el.classList.add('offline');
    } else {
      el.textContent = '在线陪伴';
      el.classList.remove('offline');
    }
  }

  function installAppFlow() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(function (choice) {
        if (choice.outcome === 'accepted') toast('正在把星奇伙伴安装到桌面…');
        deferredInstallPrompt = null;
      });
      return;
    }
    var hint = $('#install-hint-dynamic');
    if (hint) {
      var ua = navigator.userAgent || '';
      var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isIOS) hint.textContent = '检测到你正在使用 iPhone/iPad：请点击 Safari 底部的「分享」图标，再选「添加到主屏幕」即可生成 App 图标。';
      else if (/Mac/.test(navigator.platform)) hint.textContent = '检测到你正在使用 Mac：Chrome/Edge 点地址栏右侧的安装图标；Safari 点菜单「文件 → 添加到程序坞」。';
      else hint.textContent = '提示：如果地址栏没有出现安装图标，可点击浏览器右上角菜单「⋮」→「保存并分享 / 更多工具」→「安装星奇伙伴」。';
    }
    openModal('install-modal');
  }

  function openPipWindow() {
    if (window.documentPictureInPicture) {
      // 必须在用户点击同步栈内直接调用，保留 transient activation
      window.documentPictureInPicture.requestWindow({ width: 380, height: 580 }).then(function (pipWin) {
        buildPipContent(pipWin);
      }).catch(function (err) {
        fallbackPopupWidget();
      });
    } else {
      fallbackPopupWidget();
    }
  }

  function buildPipContent(pipWin) {
    var doc = pipWin.document;
    doc.open();
    doc.write('<!DOCTYPE html><html lang="zh-CN" data-mode="' + currentMode + '"><head><meta charset="utf-8"><title>星奇小组件 · 置顶陪聊</title>' +
      '<meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="widget-page" data-mode="' + currentMode + '">' +
      '<header class="widget-header"><div class="widget-brand"><img src="' + new URL('./assets/images/mascot-main.webp', location.href).href + '" alt=""><span>星奇小组件</span></div><div id="widget-clock"></div></header>' +
      '<nav class="widget-modes"><button data-widget-mode="explore">🔭</button><button data-widget-mode="english">🗣</button><button data-widget-mode="tutor">🧮</button><button data-widget-mode="buddy">😄</button></nav>' +
      '<div id="widget-mascot" class="widget-mascot"><img src="' + new URL('./assets/images/mascot-main.webp', location.href).href + '" alt="星奇"></div>' +
      '<div id="widget-log" class="widget-log"></div>' +
      '<div id="widget-chips" class="widget-chips"></div>' +
      '<div class="widget-input-bar"><button id="widget-mic-btn" title="语音">🎙</button><input id="widget-input" placeholder="和星奇说点什么…"><button id="widget-send">➤</button></div>' +
      '</body></html>');
    doc.close();

    // 内联同源样式表
    $all('link[rel="stylesheet"], style').forEach(function (node) {
      if (node.tagName === 'STYLE') {
        var st = doc.createElement('style');
        st.textContent = node.textContent;
        doc.head.appendChild(st);
      } else {
        var link = doc.createElement('link');
        link.rel = 'stylesheet';
        link.href = node.href;
        doc.head.appendChild(link);
      }
    });

    var files = ['js/knowledge.js', 'js/engine.js', 'js/voice.js', 'js/widget.js'];
    var loadNext = function (i) {
      if (i >= files.length) {
        // 同步当前模式，但不清空开场白
        var btn = doc.querySelector('[data-widget-mode="' + currentMode + '"]');
        if (btn) btn.classList.add('active');
        return;
      }
      var s = doc.createElement('script');
      s.src = new URL('./' + files[i], location.href).href;
      s.onload = function () { loadNext(i + 1); };
      doc.body.appendChild(s);
    };
    loadNext(0);
    pipWin.addEventListener('pagehide', function () { toast('置顶小组件已关闭'); });
  }

  function fallbackPopupWidget() {
    var w = window.open('./widget.html', 'xingqi_widget_' + Date.now(), 'width=390,height=580,menubar=no,toolbar=no,status=no,resizable=yes,scrollbars=yes');
    if (w) {
      toast('已打开星奇独立小组件窗口！你可以把它拖到屏幕角落边做事边聊～', 3600);
    } else {
      toast('浏览器拦截了弹出窗口，请点击地址栏右侧允许弹出窗口，或直接使用「打开独立小组件窗口」链接');
    }
  }

  function downloadShortcut() {
    var widgetUrl = new URL('./widget.html', location.href).href;
    var ua = navigator.userAgent || '';
    var isMac = /Mac/.test(navigator.platform || '') || /Macintosh/.test(ua);
    var content, filename, type;
    if (isMac) {
      filename = '星奇伙伴小组件.webloc';
      type = 'application/xml';
      content = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>URL</key><string>' + widgetUrl.replace(/&/g, '&amp;') + '</string></dict></plist>';
    } else {
      filename = '星奇伙伴小组件.url';
      type = 'text/plain;charset=utf-8';
      content = '[InternetShortcut]\r\nURL=' + widgetUrl + '\r\nIconFile=' + new URL('./assets/icons/icon-192.png', location.href).href + '\r\nIconIndex=0\r\n';
    }
    var blob = new Blob([content], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1000);
    toast(isMac ? '已下载 Mac 网页快捷方式 .webloc，把它拖到桌面双击即可直达小组件！' : '已下载桌面快捷方式 .url，把它放到电脑桌面双击即可直达小组件！', 4500);
  }

  // ---------------- 星空画布 ----------------
  function initStarfield() {
    var canvas = $('#starfield');
    if (!canvas || !canvas.getContext) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var ctx = canvas.getContext('2d');
    var stars = [];
    var shooting = null;
    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      stars = [];
      var count = Math.min(110, Math.floor(window.innerWidth * window.innerHeight / 12000));
      for (var i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: Math.random() * 1.4 + 0.4,
          p: Math.random() * Math.PI * 2,
          s: Math.random() * 0.02 + 0.006
        });
      }
    }
    resize();
    window.addEventListener('resize', resize);
    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (var i = 0; i < stars.length; i++) {
        var st = stars[i];
        st.p += st.s;
        var alpha = 0.25 + (Math.sin(st.p) + 1) * 0.28;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,248,220,' + alpha.toFixed(2) + ')';
        ctx.fill();
      }
      if (!shooting && Math.random() < 0.0025) {
        shooting = { x: Math.random() * canvas.width * 0.7 + canvas.width * 0.2, y: Math.random() * canvas.height * 0.3, life: 1 };
      }
      if (shooting) {
        shooting.x += 11; shooting.y += 6; shooting.life -= 0.025;
        if (shooting.life <= 0) shooting = null;
        else {
          var g = ctx.createLinearGradient(shooting.x, shooting.y, shooting.x - 90, shooting.y - 48);
          g.addColorStop(0, 'rgba(255,255,255,' + shooting.life + ')');
          g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(shooting.x, shooting.y);
          ctx.lineTo(shooting.x - 90, shooting.y - 48);
          ctx.stroke();
        }
      }
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }

  // ---------------- 家长设置 ----------------
  function populateSettingsForm() {
    if ($('#child-name-input')) $('#child-name-input').value = settings.name || '';
    if ($('#grade-select')) $('#grade-select').value = String(settings.grade);
    if ($('#speech-rate-input')) $('#speech-rate-input').value = settings.rate || 1;
    if ($('#eye-care-toggle')) $('#eye-care-toggle').checked = Boolean(settings.eyeCare);
    if ($('#auto-listen-toggle')) $('#auto-listen-toggle').checked = Boolean(settings.autoListen);
    if ($('#llm-base-url')) $('#llm-base-url').value = settings.llmBaseUrl || '';
    if ($('#llm-api-key')) $('#llm-api-key').value = settings.llmApiKey || '';
    if ($('#llm-model')) $('#llm-model').value = settings.llmModel || '';
    if ($('#tts-model')) $('#tts-model').value = settings.ttsModel || '';
    if ($('#tts-voice')) $('#tts-voice').value = settings.ttsVoice || '';
  }

  function saveSettingsFromForm(closeAfter) {
    settings.name = ($('#child-name-input') ? $('#child-name-input').value : settings.name).trim().slice(0, 12);
    settings.grade = Number($('#grade-select') ? $('#grade-select').value : settings.grade);
    settings.rate = Number($('#speech-rate-input') ? $('#speech-rate-input').value : settings.rate) || 1;
    settings.eyeCare = Boolean($('#eye-care-toggle') && $('#eye-care-toggle').checked);
    settings.autoListen = Boolean($('#auto-listen-toggle') && $('#auto-listen-toggle').checked);
    settings.llmBaseUrl = ($('#llm-base-url') ? $('#llm-base-url').value : '').trim();
    settings.llmApiKey = ($('#llm-api-key') ? $('#llm-api-key').value : '').trim();
    settings.llmModel = ($('#llm-model') ? $('#llm-model').value : '').trim();
    settings.ttsModel = ($('#tts-model') ? $('#tts-model').value : '').trim();
    settings.ttsVoice = ($('#tts-voice') ? $('#tts-voice').value : '').trim();

    window.XQ.Voice.configure({
      rate: settings.rate,
      ttsBaseUrl: settings.llmBaseUrl,
      ttsApiKey: settings.llmApiKey,
      ttsModel: settings.ttsModel,
      ttsVoice: settings.ttsVoice
    });
    saveSettings();
    if (settings.eyeCare) triggerEyeCare();
    else if (eyeCareTimer) clearTimeout(eyeCareTimer);
    toast('✅ 设置已保存');
    if (closeAfter !== false) closeModals();
  }

  // ---------------- 事件绑定 ----------------
  function bindEvents() {
    $all('[data-mode-target]').forEach(function (b) {
      b.addEventListener('click', function () {
        var target = b.getAttribute('data-mode-target');
        if (target === currentMode) {
          if (currentView === 'voice') previewCurrentVoice();
          return;
        }
        setMode(target, { speakGreeting: true });
        if (currentView === 'page') {
          // 页面模式下首次点击新模式也播放一小段模式问候，让孩子直观听出音色变化
          var lastMsgs = historyStore[currentMode] || [];
          var last = lastMsgs[lastMsgs.length - 1];
          if (last && last.role === 'ai') playReplyText(last.speakText || last.text, currentMode, false);
        }
      });
    });

    $all('[data-view-target]').forEach(function (b) {
      b.addEventListener('click', function () { setView(b.getAttribute('data-view-target'), { speak: true }); });
    });

    var exitBtn = $('#voice-exit-btn');
    if (exitBtn) exitBtn.addEventListener('click', function () { setView('page'); });

    var chatBoxEl = $('#chat-messages');
    if (chatBoxEl) {
      chatBoxEl.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-starter-prompt]') : null;
        if (btn) handleUserText(btn.getAttribute('data-starter-prompt'), 'starter');
      });
    }
    var form = $('#chat-form');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = $('#chat-input');
        var val = input ? input.value : '';
        if (input) input.value = '';
        handleUserText(val, 'form');
      });
    }

    var micInline = $('#mic-inline-btn');
    if (micInline) micInline.addEventListener('click', startInlineListening);
    var voiceMic = $('#voice-mic-btn');
    if (voiceMic) voiceMic.addEventListener('click', function () { startVoiceListening(false); });

    var interruptBtn = $('#voice-interrupt-btn');
    if (interruptBtn) {
      interruptBtn.addEventListener('click', function () {
        voiceTurnToken++;
        window.XQ.Voice.stopSpeaking();
        stopAllListening();
        setVoiceStageState('idle', '已暂停 · 点大麦克风继续聊');
      });
    }

    var contBtn = $('#voice-continuous-btn');
    if (contBtn) {
      continuousEnabled = contBtn.getAttribute('aria-pressed') !== 'false';
      contBtn.addEventListener('click', function () {
        continuousEnabled = !continuousEnabled;
        contBtn.setAttribute('aria-pressed', continuousEnabled ? 'true' : 'false');
        contBtn.classList.toggle('active', continuousEnabled);
        toast(continuousEnabled ? '已开启连续对话：星奇说完会自动听你接话' : '已关闭自动接话：每次点麦克风说话');
      });
    }

    var autoSpeak = $('#auto-speak-toggle');
    if (autoSpeak) {
      autoSpeak.checked = settings.autoSpeak !== false;
      autoSpeak.addEventListener('change', function () {
        settings.autoSpeak = autoSpeak.checked;
        if (!autoSpeak.checked) window.XQ.Voice.stopSpeaking();
        saveSettings();
      });
    }

    var recLang = $('#voice-rec-lang');
    if (recLang) recLang.addEventListener('change', function () { toast('识别语言已切换：' + recLang.options[recLang.selectedIndex].text); });

    var kbToggle = $('#voice-keyboard-toggle');
    var kbDrawer = $('#voice-keyboard-drawer');
    if (kbToggle && kbDrawer) {
      kbToggle.addEventListener('click', function () {
        kbDrawer.hidden = !kbDrawer.hidden;
        if (!kbDrawer.hidden && $('#voice-text-input')) $('#voice-text-input').focus();
      });
    }
    function sendVoiceKb() {
      var inp = $('#voice-text-input');
      if (!inp || !inp.value.trim()) return;
      var v = inp.value;
      inp.value = '';
      handleUserText(v, 'voice-kb');
    }
    var vSend = $('#voice-text-send');
    if (vSend) vSend.addEventListener('click', sendVoiceKb);
    var vInput = $('#voice-text-input');
    if (vInput) vInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sendVoiceKb(); } });

    // 顶部按钮
    var installBtn = $('#install-app-btn');
    if (installBtn) installBtn.addEventListener('click', installAppFlow);
    var installMini = $('#install-mini-card');
    if (installMini) installMini.addEventListener('click', installAppFlow);
    var widgetBtn = $('#widget-open-btn');
    if (widgetBtn) widgetBtn.addEventListener('click', function () { openModal('widget-modal'); });
    var parentBtn = $('#parent-settings-btn');
    if (parentBtn) parentBtn.addEventListener('click', function () { populateSettingsForm(); openModal('settings-modal'); });
    var panelToggle = $('#panel-toggle-btn');
    if (panelToggle) panelToggle.addEventListener('click', function () {
      var p = $('#explore-panel');
      if (p && p.classList.contains('open')) closeDrawer(); else openDrawer();
    });
    var scrim = $('#panel-scrim');
    if (scrim) scrim.addEventListener('click', closeDrawer);

    var backdrop = $('#modal-backdrop');
    if (backdrop) backdrop.addEventListener('click', closeModals);
    $all('[data-close-modal]').forEach(function (b) {
      b.addEventListener('click', closeModals);
    });

    var pipBtn = $('#widget-pip-btn');
    if (pipBtn) pipBtn.addEventListener('click', function () { openPipWindow(); closeModals(); });
    var widgetLink = $('#widget-window-link');
    if (widgetLink) widgetLink.addEventListener('click', function (e) {
      e.preventDefault();
      fallbackPopupWidget();
      closeModals();
    });
    var dlBtn = $('#widget-download-btn');
    if (dlBtn) dlBtn.addEventListener('click', downloadShortcut);

    var saveBtn = $('#save-settings-btn');
    if (saveBtn) saveBtn.addEventListener('click', function () { saveSettingsFromForm(true); });
    var basicSave = $('#save-basic-settings-btn');
    if (basicSave) basicSave.addEventListener('click', function () { saveSettingsFromForm(true); });
    var clearBtn = $('#clear-data-btn');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      historyStore = { explore: [], english: [], tutor: [], buddy: [] };
      saveHistory();
      renderHistoryForMode();
      toast('本机聊天记录已清除');
      closeModals();
    });

    var eyeDismiss = $('#eye-care-dismiss');
    if (eyeDismiss) eyeDismiss.addEventListener('click', function () { $('#eye-care-reminder').hidden = true; });

    // 右侧面板 tabs
    $all('.panel-tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var target = tab.getAttribute('data-panel-tab');
        $all('.panel-tab').forEach(function (t) { t.classList.toggle('active', t === tab); });
        [['topics', 'panel-topics'], ['tools', 'panel-tools'], ['rewards', 'panel-rewards']].forEach(function (pair) {
          var pane = document.getElementById(pair[1]);
          if (pane) {
            pane.hidden = pair[0] !== target;
            pane.classList.toggle('active', pair[0] === target);
          }
        });
      });
    });

    var orb = $('#mascot-orb');
    if (orb) orb.addEventListener('click', function () { previewCurrentVoice(); });

    // 键盘快捷键：Escape 关闭弹窗/停止朗读
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeModals();
        closeDrawer();
        window.XQ.Voice.stopSpeaking();
      }
    });

    window.addEventListener('xq:voice-state', function (e) {
      var st = e.detail && e.detail.state;
      if (st === 'speaking' && currentView === 'voice') setVoiceStageState('speaking', '星奇正在说话 · 点停止可打断');
    });

    window.addEventListener('beforeunload', function () { window.XQ.Voice.stopSpeaking(); });
  }

  function previewCurrentVoice() {
    var samples = {
      explore: '嗨！我是星奇！宇宙里还有好多秘密等着我们一起发现呢！',
      english: "Hello! I'm Miss Star! Don't be shy. Let's speak English together!",
      tutor: '你好，我是知夏老师。遇到难题不用怕，我们一起找线索，一步一步来！',
      buddy: '哈喽！我是小同桌\u661f\u5b9d，你的同桌好朋友！今天学校有什么好玩的事想跟我分享吗？'
    };
    updateVoiceLines('', samples[currentMode]);
    if (currentView === 'voice') updateVoiceLines('', samples[currentMode]);
    playReplyText(samples[currentMode], currentMode, false);
  }

  // ---------------- 启动 ----------------
  function boot() {
    if (!window.XQ.KNOWLEDGE || !window.XQ.Engine || !window.XQ.Voice) {
      setTimeout(boot, 100);
      return;
    }
    var params = new URLSearchParams(location.search);
    var paramMode = params.get('mode');
    var initialMode = MODES.indexOf(paramMode) !== -1 ? paramMode : (MODES.indexOf(settings.mode) !== -1 ? settings.mode : 'explore');
    var paramView = params.get('view');
    var initialView = paramView === 'voice' || paramView === 'page' ? paramView : 'page';

    window.XQ.Voice.init({
      rate: settings.rate || 1,
      ttsBaseUrl: settings.llmBaseUrl,
      ttsApiKey: settings.llmApiKey,
      ttsModel: settings.ttsModel,
      ttsVoice: settings.ttsVoice
    });
    window.XQ.Voice.loadManifest();

    MODES.forEach(function (m) { sessions[m] = window.XQ.Engine.createSession(m); });
    renderPanelTools();
    renderRewards();
    bindEvents();
    setupImageUpload();
    setupPWA();
    initStarfield();

    currentMode = initialMode;
    setMode(initialMode, { speakGreeting: false });
    setView(initialView, { speak: false });
    if (settings.eyeCare) {
      eyeCareTimer = setTimeout(triggerEyeCare, 20 * 60 * 1000);
    }
    window.XQ.App = { handleUserText: handleUserText, setMode: setMode, setView: setView, openModal: openModal };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
