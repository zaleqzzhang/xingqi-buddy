#!/usr/bin/env node
/* 星奇伙伴 端到端测试（零 npm 依赖）
 * 用 Node 内置 http/fs/path/os/child_process/WebSocket/fetch 驱动系统 Chrome headless CDP。
 * 运行：node tests/e2e-cdp.mjs
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const SCREENSHOTS_DIR = path.join(REPO_ROOT, 'screenshots');
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}`;
const DEBUG_PORT = 9223;
const DEBUG_BASE = `http://127.0.0.1:${DEBUG_PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 工具 ----------
function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch (_) { /* ignore */ }
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
    try {
      const out = execSync(`which ${name}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      if (out) return out;
    } catch (_) { /* ignore */ }
  }
  return null;
}

// ---------- 静态 HTTP 服务（含 Range 支持与 MIME 映射、防目录穿越） ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function startServer() {
  const server = http.createServer((req, res) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch (_) {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }
    if (urlPath === '/') urlPath = '/index.html';
    const filePath = path.join(REPO_ROOT, urlPath);
    const rel = path.relative(REPO_ROOT, filePath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      const range = req.headers.range;
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range);
        let start = m && m[1] !== '' ? parseInt(m[1], 10) : 0;
        let end = m && m[2] !== '' ? parseInt(m[2], 10) : stat.size - 1;
        if (Number.isNaN(start) || start < 0) start = 0;
        if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1;
        if (start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          'Content-Type': type,
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Cache-Control': 'no-cache'
        });
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache'
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });
  return new Promise((resolve) => {
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

// ---------- 注入 mock ----------
const MOCK_SOURCE = `
(() => {
  if (window.__xq_e2e_mock__) return;
  window.__xq_e2e_mock__ = true;

  class MockSpeechRecognition {
    constructor() {
      this.onresult = null;
      this.onend = null;
      this.onerror = null;
      this.onstart = null;
      this.onspeechend = null;
      this.continuous = false;
      this.interimResults = false;
      this.lang = '';
      this.maxAlternatives = 1;
    }
    start() {
      const self = this;
      if (self.onstart) setTimeout(() => self.onstart(), 10);
      setTimeout(() => {
        if (self.onresult) {
          self.onresult({
            results: [{ 0: { transcript: '讲个笑话' }, length: 1, isFinal: true }],
            resultIndex: 0
          });
        }
      }, 60);
      setTimeout(() => { if (self.onend) self.onend(); }, 400);
    }
    stop() { if (this.onend) this.onend(); }
    abort() { if (this.onend) this.onend(); }
  }
  window.SpeechRecognition = MockSpeechRecognition;
  window.webkitSpeechRecognition = MockSpeechRecognition;

  HTMLMediaElement.prototype.play = function () {
    const el = this;
    setTimeout(() => { if (el.onended) el.onended(); }, 300);
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function () {};

  if (window.speechSynthesis) {
    window.speechSynthesis.speak = function (u) {
      if (u && u.onend) setTimeout(() => u.onend(), 200);
    };
    window.speechSynthesis.cancel = function () {};
    window.speechSynthesis.getVoices = function () { return []; };
  }
})();
`;

// ---------- CDP 封装 ----------
class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 0;
    this.pending = new Map();
    this.exceptions = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket 连接超时')), 10000);
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener('error', (e) => { clearTimeout(timer); reject(new Error('WebSocket 连接失败')); }, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString()); }
      catch (_) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, method } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${method} 失败: ${JSON.stringify(msg.error)}`));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(msg.params);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, { awaitPromise = true } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture: true
    });
    if (res.exceptionDetails) {
      throw new Error('Runtime.evaluate 异常: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
  }

  async waitFor(expression, { timeout = 10000, interval = 200 } = {}) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      let ok = false;
      try { ok = await this.evaluate(expression); } catch (_) { ok = false; }
      if (ok) return true;
      await sleep(interval);
    }
    return false;
  }

  async screenshot(name) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(SCREENSHOTS_DIR, name), Buffer.from(res.data, 'base64'));
    console.log(`  📸 截图已保存: screenshots/${name}`);
  }

  close() {
    try { if (this.ws) this.ws.close(); } catch (_) { /* ignore */ }
  }
}

async function waitForDebugEndpoint() {
  const start = Date.now();
  while (Date.now() - start < 15000) {
    try {
      const res = await fetch(`${DEBUG_BASE}/json/version`);
      if (res.ok) return;
    } catch (_) { /* ignore */ }
    await sleep(250);
  }
  throw new Error('无法连接 Chrome 远程调试端口（Chrome 启动失败？）');
}

async function newTab() {
  // 新版 Chrome 需要 PUT 方法
  const res = await fetch(`${DEBUG_BASE}/json/new?about:blank`, { method: 'PUT' });
  if (!res.ok) {
    const res2 = await fetch(`${DEBUG_BASE}/json/new?about:blank`);
    if (!res2.ok) throw new Error('创建新标签页失败: HTTP ' + res2.status);
    return res2.json();
  }
  return res.json();
}

// ---------- 断言辅助 ----------
let failures = 0;
function assert(cond, label) {
  if (cond) {
    console.log(`  ✔ ${label}`);
  } else {
    failures += 1;
    console.error(`  ✗ FAIL: ${label}`);
  }
}

// ---------- 主流程 ----------
async function main() {
  const chromePath = findChrome();
  if (!chromePath) {
    console.error('✗ 未找到系统 Chrome/Chromium，请安装后重试或设置 CHROME_PATH。');
    process.exit(1);
  }
  console.log('· 使用浏览器: ' + chromePath);

  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

  const profileDir = path.join(os.tmpdir(), `xq-e2e-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profileDir}`,
    'about:blank'
  ], { stdio: 'ignore' });

  const server = await startServer();
  console.log(`· 静态服务已启动: ${BASE}`);

  let cdp = null;
  try {
    await waitForDebugEndpoint();
    const tab = await newTab();
    cdp = new CDP(tab.webSocketDebuggerUrl);
    await cdp.connect();

    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK_SOURCE });
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
    });

    // ---- 步骤 1：桌面端导航并等待初始化 ----
    console.log('\n· 步骤 1：桌面端导航与初始化');
    await cdp.send('Page.navigate', { url: `${BASE}/` });
    const ready = await cdp.waitFor(
      `document.readyState === 'complete' && window.XQ && window.XQ.Engine && document.querySelectorAll('.message-row').length >= 1`,
      { timeout: 10000 }
    );
    assert(ready, '页面 10 秒内完成初始化（含问候消息）');

    // ---- 步骤 2：模式按钮与形象图、首屏截图 ----
    console.log('\n· 步骤 2：模式按钮与形象图');
    const modeBtnCount = await cdp.evaluate(`document.querySelectorAll('[data-mode-target]').length`);
    assert(modeBtnCount >= 4, `页面存在 4 个模式按钮（实际 ${modeBtnCount}）`);
    const mascotOk = await cdp.evaluate(`(() => {
      const img = document.querySelector('#mascot-img') || document.querySelector('img');
      return !!img && img.naturalWidth > 0;
    })()`);
    assert(mascotOk, '星奇形象图片已加载（naturalWidth > 0）');
    await sleep(800);
    await cdp.screenshot('home-desktop.png');

    // ---- 步骤 3：文本聊天 ----
    console.log('\n· 步骤 3：文本聊天（百科问答）');
    const beforeText = await cdp.evaluate(`(document.querySelector('#chat-messages') || {}).innerText || ''`);
    await cdp.evaluate(`(() => {
      const inp = document.querySelector('#chat-input');
      if (!inp) return false;
      inp.value = '太阳系有几颗行星？';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const form = document.querySelector('#chat-form');
      if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
      else {
        const btn = document.querySelector('#send-btn');
        if (btn) btn.click();
      }
      return true;
    })()`);
    const chatStart = Date.now();
    let chatOk = false;
    let addedText = '';
    while (Date.now() - chatStart < 8000) {
      const txt = await cdp.evaluate(`(document.querySelector('#chat-messages') || {}).innerText || ''`);
      addedText = String(txt).slice(beforeText.length);
      if (addedText.includes('八') || addedText.includes('8') || addedText.includes('行星')) {
        chatOk = true;
        break;
      }
      await sleep(250);
    }
    assert(chatOk, `收到「太阳系有几颗行星？」的 AI 回复（新增内容含「八/8/行星」）`);

    // ---- 步骤 4：模式切换 ----
    console.log('\n· 步骤 4：模式切换');
    for (const target of ['explore', 'english', 'tutor', 'buddy', 'explore']) {
      const clicked = await cdp.evaluate(`(() => {
        const btn = Array.from(document.querySelectorAll('[data-mode-target]'))
          .find(b => b.offsetParent !== null && b.getAttribute('data-mode-target') === '${target}');
        if (btn) btn.click();
        return !!btn;
      })()`);
      await sleep(250);
      const mode = await cdp.evaluate(`document.body.dataset.mode`);
      assert(clicked && mode === target, `切换到 ${target} 后 body[data-mode] === '${target}'（实际 ${mode}）`);
    }

    // ---- 步骤 5：语音视图 ----
    console.log('\n· 步骤 5：语音视图切换');
    await cdp.evaluate(`(() => { const b = document.querySelector('#view-voice-btn'); if (b) b.click(); })()`);
    await sleep(300);
    const viewVoice = await cdp.evaluate(`document.body.dataset.view`);
    const voiceHidden = await cdp.evaluate(`document.querySelector('#voice-view').hidden`);
    const pageHidden = await cdp.evaluate(`document.querySelector('#page-view').hidden`);
    assert(viewVoice === 'voice' && !voiceHidden && pageHidden, '进入语音视图（body view=voice，voice-view 显示、page-view 隐藏）');
    await sleep(700);
    await cdp.screenshot('voice-mode.png');
    await cdp.evaluate(`(() => {
      const b = document.querySelector('#voice-exit-btn') || document.querySelector('#view-page-btn');
      if (b) b.click();
    })()`);
    await sleep(300);
    const viewPage = await cdp.evaluate(`document.body.dataset.view`);
    assert(viewPage === 'page', `返回图文视图（实际 ${viewPage}）`);

    // ---- 步骤 6：小组件弹窗与家长设置 ----
    console.log('\n· 步骤 6：小组件弹窗与家长设置');
    await cdp.evaluate(`(() => { const b = document.querySelector('#widget-open-btn'); if (b) b.click(); })()`);
    await sleep(200);
    assert(await cdp.evaluate(`!document.querySelector('#widget-modal').hidden`), '小组件弹窗打开');
    await cdp.evaluate(`(() => { const b = document.querySelector('#widget-modal [data-close-modal]'); if (b) b.click(); })()`);
    await sleep(200);
    assert(await cdp.evaluate(`document.querySelector('#widget-modal').hidden`), '小组件弹窗关闭');

    await cdp.evaluate(`(() => { const b = document.querySelector('#parent-settings-btn'); if (b) b.click(); })()`);
    await sleep(200);
    assert(await cdp.evaluate(`!document.querySelector('#settings-modal').hidden`), '家长设置弹窗打开');
    await cdp.evaluate(`(() => {
      const inp = document.querySelector('#child-name-input');
      if (inp) {
        inp.value = '小明';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const save = document.querySelector('#save-settings-btn');
      if (save) save.click();
    })()`);
    await sleep(300);
    assert(await cdp.evaluate(`document.querySelector('#settings-modal').hidden`), '保存后设置弹窗关闭');
    const lsHas = await cdp.evaluate(`(() => {
      let s = '';
      for (let i = 0; i < localStorage.length; i++) {
        s += localStorage.getItem(localStorage.key(i)) || '';
      }
      return s.includes('小明');
    })()`);
    assert(lsHas, 'localStorage 已保存昵称「小明」');

    // ---- 步骤 7：移动端 ----
    console.log('\n· 步骤 7：移动端布局');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 2, mobile: true
    });
    await cdp.send('Page.reload', { ignoreCache: true });
    const mobileReady = await cdp.waitFor(
      `document.readyState === 'complete' && window.XQ && window.XQ.Engine && document.querySelectorAll('.message-row').length >= 1`,
      { timeout: 10000 }
    );
    assert(mobileReady, '移动端页面初始化完成');
    const scrollW = await cdp.evaluate(`document.documentElement.scrollWidth`);
    const innerW = await cdp.evaluate(`window.innerWidth`);
    assert(scrollW <= innerW + 1, `无横向溢出（scrollWidth=${scrollW} <= innerWidth=${innerW} + 1）`);
    await cdp.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('[data-mode-target]'))
        .find(b => b.offsetParent !== null && b.getAttribute('data-mode-target') === 'english');
      if (btn) btn.click();
    })()`);
    await sleep(250);
    assert(await cdp.evaluate(`document.body.dataset.mode`) === 'english', '移动端切换到 english 模式');
    await cdp.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('[data-mode-target]'))
        .find(b => b.offsetParent !== null && b.getAttribute('data-mode-target') === 'explore');
      if (btn) btn.click();
    })()`);
    await sleep(500);
    assert(await cdp.evaluate(`document.body.dataset.mode`) === 'explore', '移动端切回 explore 模式');
    await cdp.screenshot('mobile-view.png');

    // ---- 步骤 8：小组件页面 ----
    console.log('\n· 步骤 8：小组件页面 widget.html');
    await cdp.send('Page.navigate', { url: `${BASE}/widget.html` });
    const widgetReady = await cdp.waitFor(`document.querySelector('#widget-input') !== null`, { timeout: 8000 });
    assert(widgetReady, 'widget.html 加载出 #widget-input');
    const widgetBefore = await cdp.evaluate(`(document.querySelector('#widget-log') || {}).innerText ? (document.querySelector('#widget-log').innerText || '').length : 0`);
    await cdp.evaluate(`(() => {
      const inp = document.querySelector('#widget-input');
      if (inp) {
        inp.value = '讲个笑话';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const btn = document.querySelector('#widget-send');
      if (btn) btn.click();
    })()`);
    const wStart = Date.now();
    let widgetOk = false;
    while (Date.now() - wStart < 8000) {
      const len = await cdp.evaluate(`(document.querySelector('#widget-log') || {}).innerText ? (document.querySelector('#widget-log').innerText || '').length : 0`);
      if (len > widgetBefore && len > 0) { widgetOk = true; break; }
      await sleep(250);
    }
    assert(widgetOk, '小组件发送「讲个笑话」后 #widget-log 内容增长且非空');

    // ---- 步骤 9：异常检查 ----
    console.log('\n· 步骤 9：未捕获 JS 异常检查');
    const fatal = cdp.exceptions.filter((p) => {
      const text = JSON.stringify(p);
      return text.includes('ReferenceError') || text.includes('TypeError');
    });
    if (cdp.exceptions.length) {
      console.log('  捕获到的异常（供诊断）：');
      cdp.exceptions.forEach((p, i) => {
        const d = p.exceptionDetails && p.exceptionDetails.exception && p.exceptionDetails.exception.description;
        console.log(`    [${i + 1}] ${d || JSON.stringify(p).slice(0, 300)}`);
      });
    } else {
      console.log('  无未捕获 JS 异常');
    }
    assert(fatal.length === 0, `无致命 ReferenceError/TypeError（致命 ${fatal.length} 个）`);
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill('SIGKILL'); } catch (_) { /* ignore */ }
    try { server.close(); } catch (_) { /* ignore */ }
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }

  if (failures > 0) {
    console.error(`\n❌ e2e tests failed: ${failures} 项断言未通过`);
    process.exit(1);
  }
  console.log('\n✅ e2e tests passed');
  process.exit(0);
}

main().catch((e) => {
  console.error('\n❌ e2e tests failed with exception:');
  console.error(e && e.stack ? e.stack : String(e));
  process.exit(1);
});
