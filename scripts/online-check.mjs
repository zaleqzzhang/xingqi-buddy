#!/usr/bin/env node
/* 线上 GitHub Pages 巡检与截图：在 GitHub Actions Ubuntu Runner 运行，或在本地 npx playwright 环境运行 */
import fs from 'node:fs';

const BASE = process.env.ONLINE_URL || 'https://zaleqzzhang.github.io/xingqi-buddy/';
const OUT_DIR = process.env.SHOT_DIR || 'screenshots';

async function loadPlaywright() {
  try { return (await import('playwright')).chromium; } catch {}
  try { return (await import('playwright-core')).chromium; } catch {}
  throw new Error('未找到 playwright 模块，请 npm i -D playwright');
}

const chromium = await loadPlaywright();
fs.mkdirSync(OUT_DIR, { recursive: true });

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROME_PATH || undefined;
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required']
});

const results = [];
let failures = 0;
function check(cond, label) {
  results.push(`${cond ? '✅' : '❌'} ${label}`);
  console.log(cond ? 'PASS' : 'FAIL', label);
  if (!cond) failures++;
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() {
        setTimeout(() => this.onresult && this.onresult({ results: [{ 0: { transcript: '讲个笑话' }, length: 1, isFinal: true }], resultIndex: 0 }), 200);
        setTimeout(() => this.onend && this.onend(), 350);
      }
      stop() { this.onend && this.onend(); }
      abort() { this.onend && this.onend(); }
    };
    HTMLMediaElement.prototype.play = function () {
      setTimeout(() => this.onended && this.onended(), 300);
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {};
    if (window.speechSynthesis) {
      window.speechSynthesis.speak = u => setTimeout(() => u && u.onend && u.onend(), 120);
      window.speechSynthesis.cancel = () => {};
    }
  });

  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(String(err)));

  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('.message-row', { timeout: 20000 });
  await page.waitForTimeout(2000);

  check((await page.locator('[data-mode-target]').count()) >= 4, '四个模式按钮存在');
  const heroOk = await page.evaluate(() => {
    const img = document.querySelector('#mode-hero-img');
    return img && img.complete && img.naturalWidth > 0;
  });
  check(heroOk, '首页模式大图加载成功（无 404）');

  await page.locator('.message-row.ai .bubble').first().evaluate(el => {
    const grid = el.querySelector('.starter-spark');
    if (grid) grid.scrollIntoView({ block: 'nearest' });
  });
  await page.locator('#chat-input').fill('太阳系有几颗行星？');
  await page.locator('#chat-form').evaluate(f => f.requestSubmit());
  await page.waitForFunction(() => document.querySelector('#chat-messages').innerText.includes('太阳系大家庭'), { timeout: 15000 });
  check(true, '百科问答「太阳系有几颗行星？」回复正确卡片');
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.XQ && XQ.Voice.stopSpeaking(); document.querySelectorAll('.toast-item').forEach(e => e.remove()); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT_DIR}/home-desktop.png` });
  console.log('saved home-desktop.png');

  for (const m of ['english', 'tutor', 'buddy', 'explore']) {
    await page.locator(`.sidebar [data-mode-target="${m}"]`).first().click();
    await page.waitForFunction(mode => document.body.dataset.mode === mode, m, { timeout: 5000 });
  }
  check(true, '侧边栏四模式按钮切换正常');

  await page.locator('#view-voice-btn').click();
  await page.waitForFunction(() => document.body.dataset.view === 'voice' && !document.querySelector('#voice-view').hidden, { timeout: 5000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.XQ && XQ.Voice.stopSpeaking(); document.querySelectorAll('.toast-item').forEach(e => e.remove()); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT_DIR}/voice-mode.png` });
  console.log('saved voice-mode.png');

  await page.locator('#voice-exit-btn').click();
  await page.waitForFunction(() => document.body.dataset.view === 'page');

  // Test audio manifest and pre-recorded lookup hit on live site!
  const audioCheck = await page.evaluate(async () => {
    await XQ.Voice.loadManifest();
    const manifest = await (await fetch('./assets/audio/manifest.json')).json();
    const entries = Object.values(manifest.entries || {});
    const enEntries = entries.filter(e => e && e.voice === 'English_Graceful_Lady' && e.text);
    if (!enEntries.length) return { hit: false, reason: 'no English HD audio' };
    // 找到 pre-recorded 中的一条，精确朗读其原始文本，验证 100% 命中大模型 MP3
    const sample = enEntries[0];
    const rPre = XQ.Voice.lookupPreRecorded(sample.text, 'english');
    const resp = rPre ? await fetch('./' + rPre.file, { method: 'GET' }) : { status: 0 };
    return { hit: !!rPre, status: resp.status, sampleText: sample.text.slice(0, 30), file: rPre && rPre.file };
  });
  check(audioCheck.hit && audioCheck.status === 200, `线上大模型 HD 预录配音命中且 MP3 可播放 (${JSON.stringify(audioCheck)})`);

  await page.locator('#widget-open-btn').click();
  await page.waitForFunction(() => !document.querySelector('#widget-modal').hidden);
  await page.evaluate(() => document.querySelectorAll('.toast-item').forEach(e => e.remove()));
  await page.screenshot({ path: `${OUT_DIR}/widget-modal.png` });
  await page.locator('#widget-modal [data-close-modal]').first().click();

  const mContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mPage = await mContext.newPage();
  await mPage.goto(BASE + '?mode=english', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await mPage.waitForSelector('.message-row', { timeout: 20000 });
  await mPage.waitForTimeout(1500);
  const noOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check(noOverflow, '移动端 390px 视口无横向溢出');
  await mPage.evaluate(() => document.querySelectorAll('.toast-item').forEach(e => e.remove()));
  await mPage.screenshot({ path: `${OUT_DIR}/mobile-view.png` });
  console.log('saved mobile-view.png');

  const fatal = pageErrors.filter(e => /ReferenceError|TypeError|SyntaxError/.test(e));
  check(fatal.length === 0, `页面运行无 JS 异常（${fatal.length} 个）`);
} finally {
  await browser.close();
}

fs.writeFileSync(`${OUT_DIR}/online-check-report.txt`, results.join('\n') + '\n');
if (failures > 0) process.exit(1);
console.log('ALL ONLINE CHECKS PASSED');
