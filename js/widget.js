/* 星奇小组件 — 独立小窗 / Document PiP 置顶悬浮窗共用逻辑 */
(function () {
  'use strict';
  window.XQ = window.XQ || {};

  function createWidgetController(rootDoc, rootWin) {
    rootDoc = rootDoc || document;
    rootWin = rootWin || window;
    var currentMode = 'explore';
    var session = null;
    var busy = false;
    var listening = false;
    var interimText = '';

    function $(sel) { return rootDoc.querySelector(sel); }
    function $all(sel) { return Array.prototype.slice.call(rootDoc.querySelectorAll(sel)); }

    function getModeCfg() {
      var modes = (rootWin.XQ.KNOWLEDGE && rootWin.XQ.KNOWLEDGE.modes) || {};
      return modes[currentMode] || { name: '百科探索', quickPrompts: [] };
    }

    function updateClock() {
      var el = $('#widget-clock');
      if (!el) return;
      var d = new Date();
      var hh = String(d.getHours()).padStart(2, '0');
      var mm = String(d.getMinutes()).padStart(2, '0');
      el.textContent = hh + ':' + mm;
    }

    function addBubble(role, text) {
      var log = $('#widget-log');
      if (!log) return;
      var row = rootDoc.createElement('div');
      row.className = 'message-row ' + (role === 'user' ? 'user' : 'ai');
      var bubble = rootDoc.createElement('div');
      bubble.className = 'bubble ' + (role === 'user' ? 'user' : 'ai');
      bubble.style.whiteSpace = 'pre-line';
      bubble.textContent = text;
      row.appendChild(bubble);
      log.appendChild(row);
      while (log.children.length > 14) log.removeChild(log.firstChild);
      log.scrollTop = log.scrollHeight;
    }

    function renderChips() {
      var box = $('#widget-chips');
      if (!box) return;
      box.innerHTML = '';
      var prompts = (getModeCfg().quickPrompts || []).slice(0, 3);
      prompts.forEach(function (p) {
        var b = rootDoc.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.textContent = (p.icon || '') + ' ' + p.label;
        b.addEventListener('click', function () { send(p.prompt); });
        box.appendChild(b);
      });
    }

    function setSpeakingUI(on) {
      var m = $('#widget-mascot');
      if (m) m.classList.toggle('speaking', on);
      rootDoc.body.classList.toggle('voice-speaking', on);
    }

    function speakAndMaybeListen(text) {
      setSpeakingUI(true);
      rootWin.XQ.Voice.speak(text, {
        mode: currentMode,
        onEnd: function () { setSpeakingUI(false); }
      }).then(function () { setSpeakingUI(false); }, function () { setSpeakingUI(false); });
    }

    function send(text) {
      text = String(text || '').trim();
      if (!text || busy) return;
      var input = $('#widget-input');
      if (input) input.value = '';
      addBubble('user', text);
      busy = true;
      var modeBefore = currentMode;
      var res;
      try {
        res = rootWin.XQ.Engine.handleInput(text, session, {});
      } catch (e) {
        res = { text: '哎呀，我刚才走神了一下，你再说一遍好不好？', speakText: '哎呀，我刚才走神了一下，你再说一遍好不好？', suggestions: [] };
      }
      if (res && res.action && res.action.type === 'switchMode' && res.action.mode) {
        switchMode(res.action.mode, true);
        busy = false;
        return;
      }
      setTimeout(function () {
        busy = false;
        if (currentMode !== modeBefore) return;
        var out = (res && res.text) || '我在听呢，我们接着聊～';
        var spk = (res && res.speakText) || out;
        addBubble('ai', out);
        if ($('#widget-auto-speak') ? $('#widget-auto-speak').checked : true) {
          speakAndMaybeListen(spk);
        }
      }, 260);
    }

    function switchMode(mode, greet) {
      if (!rootWin.XQ.KNOWLEDGE.modes[mode]) return;
      rootWin.XQ.Voice.stopSpeaking();
      setSpeakingUI(false);
      currentMode = mode;
      rootDoc.body.dataset.mode = mode;
      session = rootWin.XQ.Engine.createSession(mode);
      $all('[data-widget-mode]').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-widget-mode') === mode);
      });
      renderChips();
      if (greet) {
        var g = rootWin.XQ.Engine.getGreeting(mode);
        addBubble('ai', g);
        speakAndMaybeListen(g);
      }
    }

    function toggleMic() {
      var micBtn = $('#widget-mic-btn');
      if (listening) {
        rootWin.XQ.Voice.stopListening();
        listening = false;
        if (micBtn) micBtn.classList.remove('recording');
        return;
      }
      rootWin.XQ.Voice.stopSpeaking();
      var recLang = currentMode === 'english' ? 'en-US' : 'zh-CN';
      var started = rootWin.XQ.Voice.startListening({
        lang: recLang,
        continuous: false,
        onResult: function (text, isFinal) {
          interimText = text;
          var input = $('#widget-input');
          if (input) input.value = text;
          if (isFinal) interimText = '';
        },
        onEnd: function (finalText) {
          listening = false;
          if (micBtn) micBtn.classList.remove('recording');
          var toSend = (finalText || interimText || '').trim();
          interimText = '';
          if (toSend) send(toSend);
        },
        onError: function (code) {
          listening = false;
          if (micBtn) micBtn.classList.remove('recording');
          if (code === 'unsupported') {
            addBubble('ai', '这个浏览器不支持语音输入哦，可以直接在下面打字和我聊！');
          } else if (code === 'not-allowed' || code === 'service-not-allowed') {
            addBubble('ai', '麦克风权限被挡住了，点一下地址栏的小锁图标允许麦克风，就能语音聊天啦！');
          }
        }
      });
      if (started) {
        listening = true;
        interimText = '';
        if (micBtn) micBtn.classList.add('recording');
      }
    }

    function init() {
      session = rootWin.XQ.Engine.createSession(currentMode);
      updateClock();
      setInterval(updateClock, 10000);
      $all('[data-widget-mode]').forEach(function (b) {
        b.addEventListener('click', function () { switchMode(b.getAttribute('data-widget-mode'), true); });
      });
      var sendBtn = $('#widget-send');
      if (sendBtn) sendBtn.addEventListener('click', function () { send($('#widget-input') ? $('#widget-input').value : ''); });
      var input = $('#widget-input');
      if (input) input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); send(input.value); }
      });
      var micBtn = $('#widget-mic-btn');
      if (micBtn) micBtn.addEventListener('click', toggleMic);
      renderChips();
      var log = $('#widget-log');
      if (log && log.children.length === 0) {
        addBubble('ai', rootWin.XQ.Engine.getGreeting(currentMode));
      }
    }

    return { init: init, switchMode: switchMode, send: send };
  }

  window.XQ.WidgetApp = { create: createWidgetController };
  if (document.getElementById('widget-input')) {
    var start = function () {
      var inst = createWidgetController(document, window);
      inst.init();
      window.__xingqiWidget = inst;
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }
})();
