/* 星奇伙伴 — 语音引擎：大模型预录 HD 配音 + 可选实时 TTS + 自然语音兜底 + 跨语言语音识别 */
(function () {
  'use strict';
  window.XQ = window.XQ || {};

  var DEFAULT_MODE_VOICES = {
    explore: { mp3Voice: 'clever_boy', label: '星奇·探索队长', rate: 1.0, pitch: 1.06, lang: 'zh-CN', recLang: 'zh-CN' },
    english: { mp3Voice: 'English_Graceful_Lady', label: 'Miss Star 外教', rate: 0.9, pitch: 1.04, lang: 'en-US', recLang: 'en-US' },
    tutor: { mp3Voice: 'presenter_female', label: '知夏老师', rate: 0.96, pitch: 1.02, lang: 'zh-CN', recLang: 'zh-CN' },
    buddy: { mp3Voice: 'lovely_girl', label: '小同桌桃桃', rate: 1.05, pitch: 1.08, lang: 'zh-CN', recLang: 'zh-CN' }
  };

  // 与 tools/gen_audio.py 完全一致的哈希算法（FNV-1a 32bit）
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
  }

  function normalizeText(text) {
    return String(text || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function audioKey(mode, text) {
    var norm = normalizeText(text);
    return (mode || 'explore') + ':' + fnv1a(mode + '|' + norm);
  }

  var settings = {
    rate: 1.0,
    volume: 1.0,
    voiceURI: '',
    ttsBaseUrl: '',
    ttsApiKey: '',
    ttsModel: '',
    ttsVoice: ''
  };

  var manifest = null;
  var manifestPromise = null;
  var prefixIndex = null;
  var currentAudio = null;
  var currentObjectUrl = null;
  var currentSpeakToken = 0;
  var currentUtterance = null;
  var speaking = false;
  var recognition = null;
  var listening = false;
  var manualStopListening = false;
  var recCallbacks = null;
  var recLang = 'zh-CN';
  var recContinuous = false;
  var silenceTimer = null;
  var maxListenTimer = null;
  var voicesCache = [];
  var state = 'idle';

  function loadScriptBase() {
    var path = location.pathname || '/';
    if (path.endsWith('widget.html') || path.endsWith('index.html')) {
      return path.slice(0, path.lastIndexOf('/') + 1);
    }
    return path.endsWith('/') ? path : path + '/';
  }

  function resolveAsset(rel) {
    return new URL(rel, location.href).href;
  }

  function emitState(next) {
    if (state !== next) state = next;
    try {
      window.dispatchEvent(new CustomEvent('xq:voice-state', { detail: { state: state } }));
    } catch (e) {}
  }

  function loadManifest() {
    if (manifest) return Promise.resolve(manifest);
    if (manifestPromise) return manifestPromise;
    manifestPromise = fetch(resolveAsset('./assets/audio/manifest.json'), { cache: 'force-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        manifest = (data && data.entries) ? data.entries : {};
        buildPrefixIndex();
        return manifest;
      })
      .catch(function () {
        manifest = {};
        return manifest;
      });
    return manifestPromise;
  }

  function buildPrefixIndex() {
    prefixIndex = {};
    if (!manifest) return;
    Object.keys(manifest).forEach(function (key) {
      var colon = key.indexOf(':');
      var mode = colon !== -1 ? key.slice(0, colon) : '';
      var e = manifest[key];
      var file = typeof e === 'string' ? e : (e && e.file);
      if (!mode || !file) return;
      // 需要从 rawText 还原：manifest 若存了 text 字段可直接用；否则通过 key 无法反解 FNV 哈希！
      // 因此 manifest 必须保存 text 字段；老数据没有 text 时仅走 audioKey 精确匹配。
      var norm = (e && e.text) ? normalizeText(e.text) : '';
      if (!norm || norm.length < 4) return;
      if (!prefixIndex[mode]) prefixIndex[mode] = new Map();
      var p8 = norm.slice(0, Math.min(8, norm.length));
      var bucket = prefixIndex[mode].get(p8);
      if (!bucket) { bucket = []; prefixIndex[mode].set(p8, bucket); }
      bucket.push({ norm: norm, file: file, voice: (e && e.voice) || '' });
    });
  }

  function matchAtPos(clean, mode, pos, charAt) {
    if (!prefixIndex || !prefixIndex[mode]) return null;
    // 尝试直接取 pos 起 8 字（注意前缀可能从标点开始，调用方负责推进非文字字符）
    var p8 = clean.slice(pos, pos + 8);
    if (p8.length < 4) return null;
    var bucket = prefixIndex[mode].get(p8);
    if (!bucket) return null;
    var best = null;
    for (var i = 0; i < bucket.length; i++) {
      var cand = bucket[i];
      if (cand.norm.length <= (clean.length - pos) && clean.startsWith(cand.norm, pos)) {
        if (!best || cand.norm.length > best.norm.length) best = cand;
      }
    }
    return best;
  }

  // 贪心把任意文本对齐到预录原声片段序列
  function buildHybridPlan(text, mode) {
    var clean = normalizeText(text);
    if (!clean) return [];
    var modesOrder = [mode];
    ['explore', 'english', 'tutor', 'buddy'].forEach(function (m) { if (modesOrder.indexOf(m) === -1) modesOrder.push(m); });

    var queue = [];
    var pos = 0;
    var covered = 0;
    var unmatched = '';

    function flushUnmatched() {
      var u = unmatched.replace(/^[，。、：；！？!?,\s]+|[，、：；\s]+$/g, '').trim();
      unmatched = '';
      if (u) queue.push({ type: 'tts', text: u });
    }

    var stepGuard = 0;
    while (pos < clean.length && stepGuard++ < 2000) {
      var ch = clean[pos];
      if (/^[，。、：；！？!?,\s\-—…「」『』“”"']$/.test(ch)) {
        pos++;
        continue;
      }
      var best = null;
      for (var mIdx = 0; mIdx < modesOrder.length && !best; mIdx++) {
        // 尝试当前偏移及向后偏移最多 0 个字（词间空格已压缩）
        best = matchAtPos(clean, modesOrder[mIdx], pos);
      }
      if (best && best.norm.length >= 5) {
        flushUnmatched();
        queue.push({ type: 'mp3', entry: { file: best.file }, text: best.norm });
        covered += best.norm.length;
        pos += best.norm.length;
        continue;
      }
      // 未命中：向前寻找下一个命中起点（最多找 40 字，避免 O(N^2)）
      unmatched += ch;
      pos++;
      if (unmatched.length > 80) flushUnmatched();
    }
    flushUnmatched();
    queue.ratio = covered / Math.max(1, clean.length);
    queue.covered = covered;
    return queue;
  }

  function lookupPreRecorded(text, preferredMode) {
    if (!manifest) return null;
    var modes = [];
    if (preferredMode) modes.push(preferredMode);
    ['english', 'explore', 'tutor', 'buddy'].forEach(function (m) {
      if (modes.indexOf(m) === -1) modes.push(m);
    });
    for (var i = 0; i < modes.length; i++) {
      var key = audioKey(modes[i], text);
      var entry = manifest[key];
      if (!entry) {
        var trimmed = normalizeText(text).replace(/[。！？!?，,：:；;、.\s]+$/g, '');
        if (trimmed && trimmed !== normalizeText(text)) entry = manifest[audioKey(modes[i], trimmed)];
      }
      if (entry) {
        return {
          file: entry.file || entry,
          mode: modes[i],
          voice: entry.voice || ''
        };
      }
    }
    // 尝试前 180 字的截断版本（用于长文本中预录的核心段落，一般不用，跳过）
    return null;
  }

  function getModeVoiceConfig(mode) {
    var fromK = window.XQ && XQ.KNOWLEDGE && XQ.KNOWLEDGE.modes && XQ.KNOWLEDGE.modes[mode];
    var base = Object.assign({}, DEFAULT_MODE_VOICES[mode] || DEFAULT_MODE_VOICES.explore);
    if (fromK && fromK.voice) {
      Object.keys(fromK.voice).forEach(function (k) {
        if (fromK.voice[k] !== undefined && fromK.voice[k] !== null) base[k] = fromK.voice[k];
      });
    }
    return base;
  }

  function refreshVoices() {
    if (!('speechSynthesis' in window)) return [];
    try { voicesCache = window.speechSynthesis.getVoices() || []; } catch (e) { voicesCache = []; }
    return voicesCache;
  }

  if ('speechSynthesis' in window) {
    refreshVoices();
    window.speechSynthesis.onvoiceschanged = refreshVoices;
  }

  function pickBrowserVoice(lang, preferredPitch) {
    if (!voicesCache.length) refreshVoices();
    var prefix = (lang || 'zh-CN').toLowerCase().slice(0, 2);
    var exact = (lang || '').toLowerCase();
    var candidates = voicesCache.filter(function (v) {
      var vl = (v.lang || '').toLowerCase().replace('_', '-');
      return vl === exact || vl.slice(0, 2) === prefix;
    });
    if (!candidates.length) candidates = voicesCache;
    var preferredNames = preferredPitch >= 1.04
      ? ['tingting', 'xiaoxiao', 'xiaoyi', 'huihui', 'female', 'samantha', 'google uk english female', 'google us english', 'aria', 'jenny', 'natural']
      : ['xiaoxiao', 'tingting', 'yunxi', 'google', 'natural', 'microsoft', 'meijia', 'sinji'];
    var score = function (v) {
      var n = (v.name || '').toLowerCase();
      var s = 0;
      preferredNames.forEach(function (p, idx) {
        if (n.indexOf(p) !== -1) s = Math.max(s, 100 - idx * 4);
      });
      if (/natural|neural|premium|enhanced/.test(n)) s += 25;
      if (v.localService) s += 5;
      return s;
    };
    candidates.sort(function (a, b) { return score(b) - score(a); });
    if (settings.voiceURI) {
      for (var i = 0; i < candidates.length; i++) {
        if (candidates[i].voiceURI === settings.voiceURI) return candidates[i];
      }
    }
    return candidates[0] || null;
  }

  function stopAudioElement() {
    if (currentAudio) {
      try {
        currentAudio.onended = null;
        currentAudio.onerror = null;
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch (e) {}
      currentAudio = null;
    }
    if (currentObjectUrl) {
      try { URL.revokeObjectURL(currentObjectUrl); } catch (e) {}
      currentObjectUrl = null;
    }
  }

  function stopSpeaking() {
    currentSpeakToken++;
    stopAudioElement();
    speaking = false;
    currentUtterance = null;
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    emitState('idle');
  }

  function playBlobOrUrl(url, rateMultiplier, token, opts) {
    return new Promise(function (resolve, reject) {
      if (token !== currentSpeakToken) { resolve(false); return; }
      stopAudioElement();
      var audio = new Audio(url);
      currentAudio = audio;
      audio.preload = 'auto';
      audio.volume = Math.max(0, Math.min(1, settings.volume));
      try { audio.playbackRate = rateMultiplier || 1; } catch (e) {}
      speaking = true;
      emitState('speaking');
      if (opts && opts.onStart) { try { opts.onStart(); } catch (e) {} }

      var settled = false;
      var finish = function (ok) {
        if (settled) return;
        settled = true;
        clearTimeout(safetyTimer);
        if (currentAudio === audio) currentAudio = null;
        if (token === currentSpeakToken && !(opts && opts.keepAlive)) {
          speaking = false;
          emitState('idle');
        }
        if (ok) resolve(true); else reject(new Error('audio playback failed'));
      };
      // 安全兜底定时器：极端情况下 onended 不触发时自动收尾
      var safetyTimer = setTimeout(function () { finish(true); }, 180000);
      audio.onended = function () { finish(true); };
      audio.onerror = function () { finish(false); };
      var p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) {
          if (token !== currentSpeakToken) { resolve(false); return; }
          finish(false);
        });
      }
    });
  }

  function speakPreRecorded(entry, opts, token) {
    var url = resolveAsset('./' + entry.file.replace(/^\.\//, ''));
    return playBlobOrUrl(url, 1, token, opts);
  }

  function canUseLiveTts() {
    return Boolean(settings.ttsBaseUrl && settings.ttsModel);
  }

  function speakLiveTts(text, mode, opts, token) {
    var cfg = getModeVoiceConfig(mode);
    var base = settings.ttsBaseUrl.replace(/\/+$/, '');
    var url = /\/audio\/speech$/i.test(base) ? base : (/\/v1$/i.test(base) ? base + '/audio/speech' : base + '/v1/audio/speech');
    var headers = { 'Content-Type': 'application/json' };
    if (settings.ttsApiKey) headers['Authorization'] = 'Bearer ' + settings.ttsApiKey;
    var body = {
      model: settings.ttsModel,
      voice: settings.ttsVoice || (settings.ttsModel.indexOf('minimax') !== -1 ? cfg.mp3Voice : 'alloy'),
      input: text.slice(0, 3800),
      speed: Math.max(0.5, Math.min(2, (opts && opts.rate) || settings.rate || 1))
    };
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 12000);
    return fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body), signal: controller.signal })
      .then(function (r) {
        clearTimeout(timer);
        if (!r.ok) throw new Error('tts http ' + r.status);
        return r.blob();
      })
      .then(function (blob) {
        if (token !== currentSpeakToken) return false;
        currentObjectUrl = URL.createObjectURL(blob);
        return playBlobOrUrl(currentObjectUrl, 1, token, opts);
      });
  }

  // 按中英文片段切分，英文片段自动用英语声线朗读
  function splitByLanguage(text) {
    var clean = normalizeText(text).replace(/[“”"]/g, '').replace(/\s*—\s*/g, '，');
    if (!clean) return [];
    var chunks = [];
    // 先按句号问号感叹号换行粗分句
    var sentences = clean.match(/[^。！？!?；;\n]+[。！？!?；;]?/g) || [clean];
    sentences.forEach(function (s) {
      s = s.trim();
      if (!s) return;
      var parts = s.match(/[A-Za-z0-9][A-Za-z0-9\s'’\-.,?!:;()\/]*[A-Za-z0-9?!.)]|[A-Za-z]|[\u4e00-\u9fa5][\u4e00-\u9fa5\s，、：；（）《》]+|[^A-Za-z\u4e00-\u9fa5]+/g);
      if (!parts) { chunks.push({ text: s, lang: 'zh-CN' }); return; }
      parts.forEach(function (p) {
        var t = p.trim();
        if (!t) return;
        var isEn = (t.match(/[A-Za-z]/g) || []).length >= Math.max(1, (t.match(/[\u4e00-\u9fa5]/g) || []).length);
        var lang = isEn ? 'en-US' : 'zh-CN';
        var prev = chunks[chunks.length - 1];
        if (prev && prev.lang === lang && prev.text.length + t.length < 160) {
          prev.text += ' ' + t;
        } else {
          chunks.push({ text: t, lang: lang });
        }
      });
    });
    return chunks;
  }

  function speakWithBrowser(text, mode, opts, token) {
    return new Promise(function (resolve) {
      if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
        resolve(false);
        return;
      }
      var cfg = getModeVoiceConfig(mode);
      var chunks = splitByLanguage(text);
      if (!chunks.length) { resolve(true); return; }
      try { window.speechSynthesis.cancel(); } catch (e) {}
      speaking = true;
      emitState('speaking');
      if (opts && opts.onStart) { try { opts.onStart(); } catch (e) {} }

      var idx = 0;
      var cancelled = false;
      var done = function (ok) {
        if (cancelled) return;
        cancelled = true;
        clearInterval(heartbeat);
        clearTimeout(watchdog);
        if (token === currentSpeakToken) {
          speaking = false;
          emitState('idle');
        }
        resolve(ok);
      };
      // Chrome 长文本偶发卡顿的唤醒机制
      var heartbeat = setInterval(function () {
        try {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          }
        } catch (e) {}
      }, 12000);
      var watchdog = setTimeout(function () { done(true); }, Math.max(30000, text.length * 600));

      function next() {
        if (token !== currentSpeakToken) { done(false); return; }
        if (idx >= chunks.length) { done(true); return; }
        var item = chunks[idx++];
        var u = new SpeechSynthesisUtterance(item.text);
        var useEn = item.lang === 'en-US';
        u.lang = useEn ? 'en-US' : cfg.lang || 'zh-CN';
        var v = pickBrowserVoice(u.lang, useEn ? 1.04 : cfg.pitch);
        if (v) u.voice = v;
        var userRate = (opts && opts.rate) ? opts.rate : settings.rate;
        var rateFactor = userRate || 1;
        u.rate = useEn
          ? Math.max(0.55, Math.min(1.5, (cfg.rate || 0.9) * (rateFactor / 0.96) * (mode === 'english' ? 0.95 : 1)))
          : Math.max(0.6, Math.min(1.5, rateFactor));
        u.pitch = useEn ? 1.05 : (cfg.pitch || 1);
        u.volume = Math.max(0, Math.min(1, settings.volume));
        currentUtterance = u;
        u.onend = function () { next(); };
        u.onerror = function (ev) {
          if (ev && (ev.error === 'canceled' || ev.error === 'interrupted')) { done(false); return; }
          next();
        };
        try { window.speechSynthesis.speak(u); } catch (e) { next(); }
      }
      next();
    });
  }

  function speak(text, opts) {
    opts = opts || {};
    stopSpeaking();
    // 聆听时朗读必须先停止识别，防止回声自激
    if (listening) stopListening();
    var clean = normalizeText(text);
    if (!clean) return Promise.resolve(false);
    var token = currentSpeakToken;
    var mode = opts.mode || 'explore';

    var sequence = loadManifest().then(function () {
      if (token !== currentSpeakToken) return true;
      var pre = opts.forceLive ? null : lookupPreRecorded(clean, mode);
      if (pre) {
        return speakPreRecorded(pre, opts, token).catch(function (err) {
          if (err && err.name === 'NotAllowedError') {
            return speakWithBrowser(clean, mode, opts, token);
          }
          return fallbackSpeak(clean, mode, opts, token);
        });
      }
      return speakHybrid(clean, mode, opts, token);
    });
    return sequence;
  }

  function speakOneSegmentBrowser(text, mode, opts, token) {
    return new Promise(function (resolve) {
      if (token !== currentSpeakToken) { resolve(false); return; }
      var chunks = splitByLanguage(text);
      var cfg = getModeVoiceConfig(mode);
      if (!chunks.length) { resolve(true); return; }
      var idx = 0;
      function nextChunk() {
        if (token !== currentSpeakToken || idx >= chunks.length) { resolve(token === currentSpeakToken); return; }
        if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') { resolve(true); return; }
        var item = chunks[idx++];
        var u = new SpeechSynthesisUtterance(item.text);
        var useEn = item.lang === 'en-US';
        u.lang = useEn ? 'en-US' : (cfg.lang || 'zh-CN');
        var v = pickBrowserVoice(u.lang, useEn ? 1.04 : cfg.pitch);
        if (v) u.voice = v;
        var rateFactor = (opts && opts.rate) ? opts.rate : settings.rate;
        u.rate = useEn ? Math.max(0.55, Math.min(1.5, (cfg.rate || 0.9) * (rateFactor || 1))) : Math.max(0.6, Math.min(1.5, rateFactor || 1));
        u.pitch = useEn ? 1.05 : (cfg.pitch || 1);
        u.volume = Math.max(0, Math.min(1, settings.volume));
        u.onend = function () { nextChunk(); };
        u.onerror = function () { nextChunk(); };
        currentUtterance = u;
        try { window.speechSynthesis.speak(u); } catch (e) { nextChunk(); }
      }
      nextChunk();
    });
  }

  function speakHybrid(text, mode, opts, token) {
    if (canUseLiveTts() && (opts && opts.preferLive !== false)) {
      return speakLiveTts(text, mode, opts, token).catch(function () {
        return speakWithBrowser(text, mode, opts, token);
      });
    }

    var plan = buildHybridPlan(text, mode);
    var mp3Count = 0;
    for (var k = 0; k < plan.length; k++) if (plan[k].type === 'mp3') mp3Count++;
    // 覆盖率 >= 38% 且有原声片段，采用混合级联播；否则整段用系统自然音更连贯
    if (!mp3Count || plan.ratio < 0.38) {
      return speakWithBrowser(text, mode, opts, token);
    }

    speaking = true;
    emitState('speaking');
    if (opts && opts.onStart) { try { opts.onStart(); } catch (e) {} }

    var chain = Promise.resolve(true);
    plan.forEach(function (step) {
      chain = chain.then(function (cont) {
        if (cont === false || token !== currentSpeakToken) return false;
        if (step.type === 'mp3') {
          return playBlobOrUrl(resolveAsset('./' + step.entry.file.replace(/^\.\//, '')), 1, token, Object.assign({}, opts, { keepAlive: true }))
            .catch(function () {
              return speakOneSegmentBrowser(step.text, mode, opts, token);
            });
        }
        return speakOneSegmentBrowser(step.text, mode, opts, token).then(function () { return token === currentSpeakToken; });
      });
    });
    return chain.then(function (ok) {
      if (token === currentSpeakToken) {
        speaking = false;
        emitState('idle');
      }
      return ok !== false;
    });
  }

  function fallbackSpeak(clean, mode, opts, token) {
    if (canUseLiveTts() && (opts && opts.preferLive !== false)) {
      return speakLiveTts(clean, mode, opts, token).catch(function () {
        return speakWithBrowser(clean, mode, opts, token);
      });
    }
    return speakWithBrowser(clean, mode, opts, token);
  }

  function getSpeechRecognitionClass() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function clearRecTimers() {
    if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
    if (maxListenTimer) { clearTimeout(maxListenTimer); maxListenTimer = null; }
  }

  function startListening(opts) {
    opts = opts || {};
    var SR = getSpeechRecognitionClass();
    if (!SR) {
      if (opts.onError) opts.onError('unsupported');
      return false;
    }
    stopSpeaking();
    if (recognition) {
      manualStopListening = true;
      try { recognition.abort(); } catch (e) {}
      recognition = null;
    }
    clearRecTimers();
    manualStopListening = false;
    recCallbacks = opts;
    recLang = opts.lang || 'zh-CN';
    recContinuous = opts.continuous !== false;
    listening = true;

    try {
      recognition = new SR();
      recognition.lang = recLang;
      recognition.interimResults = true;
      recognition.continuous = false; // 单轮说完自动收尾再交给上层决定连续对话，兼容性最好
      recognition.maxAlternatives = 1;

      var lastFinalText = '';
      var lastInterimText = '';
      recognition.onstart = function () {
        listening = true;
        emitState('listening');
        if (opts.onState) opts.onState('listening');
      };
      recognition.onspeechstart = function () { resetSilenceTimer(); };
      recognition.onaudiostart = function () { resetSilenceTimer(); };

      function resetSilenceTimer() {
        if (silenceTimer) clearTimeout(silenceTimer);
        silenceTimer = setTimeout(function () {
          if (listening && !manualStopListening) stopListening();
        }, opts.silenceMs || 6500);
      }

      recognition.onresult = function (event) {
        resetSilenceTimer();
        var interim = '';
        var finalText = '';
        for (var i = event.resultIndex || 0; i < event.results.length; i++) {
          var res = event.results[i];
          var transcript = res && res[0] ? res[0].transcript : '';
          if (res.isFinal) finalText += transcript;
          else interim += transcript;
        }
        if (finalText) lastFinalText += finalText;
        if (interim) lastInterimText = interim;
        var displayText = (lastFinalText + interim).trim();
        if (displayText && opts.onResult) {
          opts.onResult(displayText, Boolean(finalText));
        }
      };

      recognition.onerror = function (event) {
        clearRecTimers();
        var code = event && event.error ? event.error : 'unknown';
        listening = false;
        emitState('idle');
        if (code !== 'aborted' && code !== 'no-speech') {
          if (opts.onError) opts.onError(code);
        }
      };

      recognition.onend = function () {
        clearRecTimers();
        listening = false;
        recognition = null;
        emitState('idle');
        if (opts.onState) opts.onState('idle');
        if (opts.onEnd) {
          var final = (lastFinalText || lastInterimText).trim();
          opts.onEnd(final, manualStopListening);
        }
      };

      recognition.start();
      resetSilenceTimer();
      maxListenTimer = setTimeout(function () {
        if (listening) stopListening();
      }, opts.maxMs || 45000);
      return true;
    } catch (e) {
      listening = false;
      if (opts.onError) opts.onError('start-failed');
      return false;
    }
  }

  function stopListening() {
    manualStopListening = true;
    clearRecTimers();
    if (recognition) {
      try { recognition.stop(); } catch (e) {
        try { recognition.abort(); } catch (e2) {}
      }
    }
    listening = false;
    if (state === 'listening') emitState('idle');
  }

  function previewVoice(mode) {
    var samples = {
      explore: '嗨！我是星奇，你的探索队长！准备好一起去宇宙里探险了吗？',
      english: "Hi there! I'm Miss Star! Let's speak English together. You can do it!",
      tutor: '你好呀，我是知夏老师。别着急，我们一步一步把这道题弄明白！',
      buddy: '哈喽！我是小同桌星宝，你的好朋友！要不要听个超级好笑的冷笑话？'
    };
    return speak(samples[mode] || samples.explore, { mode: mode, forceLive: false });
  }

  window.XQ.Voice = {
    init: function (opts) {
      opts = opts || {};
      Object.assign(settings, opts);
      loadManifest();
    },
    configure: function (opts) { Object.assign(settings, opts || {}); },
    getSettings: function () { return Object.assign({}, settings); },
    getState: function () {
      return {
        state: state,
        listening: listening,
        speaking: speaking,
        recognitionSupported: Boolean(getSpeechRecognitionClass())
      };
    },
    audioKey: audioKey,
    normalizeText: normalizeText,
    getModeVoiceConfig: getModeVoiceConfig,
    lookupPreRecorded: lookupPreRecorded,
    loadManifest: loadManifest,
    speak: speak,
    previewVoice: previewVoice,
    stopSpeaking: stopSpeaking,
    startListening: startListening,
    stopListening: stopListening
  };
})();
