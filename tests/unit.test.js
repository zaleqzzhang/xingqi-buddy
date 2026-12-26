'use strict';

/* 星奇伙伴 单元测试（纯 Node，零外部依赖）
 * 运行：node tests/unit.test.js
 * 宽容于措辞、严格于逻辑正确性。
 */

const path = require('path');

// 让浏览器脚本在 Node 中也能访问 window / self 全局。
if (typeof globalThis.window === 'undefined') {
  globalThis.window = globalThis;
}
if (typeof globalThis.self === 'undefined') {
  globalThis.self = globalThis;
}

let knowledge;
let engine;
try {
  knowledge = require(path.join(__dirname, '..', 'js', 'knowledge.js'));
  engine = require(path.join(__dirname, '..', 'js', 'engine.js'));
} catch (e) {
  console.error('❌ 无法加载 js/knowledge.js 或 js/engine.js（可能尚未生成）：');
  console.error(e && e.message ? e.message : String(e));
  process.exit(1);
}

const XQ = globalThis.window && globalThis.window.XQ ? globalThis.window.XQ : {};
const KNOWLEDGE =
  (knowledge && knowledge.KNOWLEDGE) ||
  (engine && engine.KNOWLEDGE) ||
  XQ.KNOWLEDGE;
const Engine =
  (engine && engine.Engine) ||
  (knowledge && knowledge.Engine) ||
  XQ.Engine;

let assertionCount = 0;
let failures = 0;

function check(condition, message) {
  assertionCount += 1;
  if (!condition) {
    failures += 1;
    console.error('  ✗ FAIL: ' + message);
  }
}

function section(name) {
  console.log('\n· ' + name);
}

function nonEmptyString(value, label) {
  check(typeof value === 'string' && value.trim().length > 0, label + ' 应为非空字符串');
}

const MODES = ['explore', 'english', 'tutor', 'buddy'];
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function fresh(mode) {
  return Engine.createSession(mode || 'explore');
}

function reply(input, mode) {
  return Engine.handleInput(input, fresh(mode));
}

try {
  // ---------- 1. 知识库数量与结构 ----------
  section('知识库数量与结构');
  check(KNOWLEDGE && typeof KNOWLEDGE === 'object', 'KNOWLEDGE 应存在');

  const topics = (KNOWLEDGE && KNOWLEDGE.topics) || [];
  check(Array.isArray(topics), 'topics 应为数组');
  check(topics.length >= 90, 'topics 数量应 >= 90（实际 ' + topics.length + '）');

  const categories = ['space', 'geo', 'history', 'nature', 'science'];
  const categoryCounts = {};
  categories.forEach((c) => { categoryCounts[c] = 0; });
  topics.forEach((t) => {
    if (t && categories.indexOf(t.category) !== -1) categoryCounts[t.category] += 1;
  });
  categories.forEach((c) => {
    check(categoryCounts[c] > 0, '分类 ' + c + ' 应非空（实际 ' + categoryCounts[c] + '）');
  });

  let topicStructOk = true;
  topics.forEach((t) => {
    if (!t) { topicStructOk = false; return; }
    if (!t.id || typeof t.id !== 'string') topicStructOk = false;
    if (!t.title || typeof t.title !== 'string') topicStructOk = false;
    if (!t.summary || typeof t.summary !== 'string') topicStructOk = false;
    if (!t.image || typeof t.image !== 'string' || t.image.indexOf('./assets/images/') !== 0) topicStructOk = false;
    if (!Array.isArray(t.keywords) || t.keywords.length === 0) topicStructOk = false;
  });
  check(topicStructOk, '每个 topic 应有 id/title/summary/image(./assets/images/ 开头)/keywords');

  check(Array.isArray(KNOWLEDGE.jokes) && KNOWLEDGE.jokes.length >= 36, 'jokes 应 >= 36（实际 ' + ((KNOWLEDGE.jokes || []).length) + '）');
  check(Array.isArray(KNOWLEDGE.riddles) && KNOWLEDGE.riddles.length >= 30, 'riddles 应 >= 30（实际 ' + ((KNOWLEDGE.riddles || []).length) + '）');
  check(Array.isArray(KNOWLEDGE.idioms) && KNOWLEDGE.idioms.length >= 16, 'idioms 应 >= 16（实际 ' + ((KNOWLEDGE.idioms || []).length) + '）');
  check(Array.isArray(KNOWLEDGE.poems) && KNOWLEDGE.poems.length >= 20, 'poems 应 >= 20（实际 ' + ((KNOWLEDGE.poems || []).length) + '）');

  const scenarios = (KNOWLEDGE.english && KNOWLEDGE.english.scenarios) || [];
  check(scenarios.length === 6, 'english.scenarios.length 应为 6（实际 ' + scenarios.length + '）');
  let scenarioOk = true;
  scenarios.forEach((s) => {
    if (!s) { scenarioOk = false; return; }
    if (!Array.isArray(s.words) || s.words.length < 6) scenarioOk = false;
    if (!Array.isArray(s.sentences) || s.sentences.length < 4) scenarioOk = false;
    if (!Array.isArray(s.script) || s.script.length < 6) scenarioOk = false;
  });
  check(scenarioOk, '每个英语场景应有 words>=6、sentences>=4、script.length>=6');

  const modes = KNOWLEDGE.modes || {};
  MODES.forEach((m) => {
    check(modes[m], 'modes 应包含 ' + m);
  });
  let modeOk = true;
  MODES.forEach((m) => {
    const mm = modes[m];
    if (!mm) { modeOk = false; return; }
    if (!mm.name || typeof mm.name !== 'string') modeOk = false;
    if (!mm.greeting || typeof mm.greeting !== 'string' || mm.greeting.trim().length === 0) modeOk = false;
    if (!Array.isArray(mm.quickPrompts) || mm.quickPrompts.length < 6) modeOk = false;
    if (!mm.voice || !mm.voice.mp3Voice || typeof mm.voice.mp3Voice !== 'string' || mm.voice.mp3Voice.trim().length === 0) modeOk = false;
  });
  check(modeOk, '四个模式应各有 name/greeting/quickPrompts(>=6)/voice.mp3Voice 非空');

  // ---------- 2. Engine API ----------
  section('Engine API');
  check(Engine && typeof Engine === 'object', 'Engine 应存在');
  check(typeof Engine.createSession === 'function', 'Engine.createSession 应为函数');
  check(typeof Engine.getGreeting === 'function', 'Engine.getGreeting 应为函数');
  check(typeof Engine.handleInput === 'function', 'Engine.handleInput 应为函数');
  MODES.forEach((m) => {
    let g;
    try { g = Engine.getGreeting(m); } catch (e) { g = null; }
    check(typeof g === 'string' && g.trim().length > 0, 'getGreeting(' + m + ') 应非空');
  });

  // ---------- 3. 典型交互 ----------
  section('典型交互');

  // 算式
  const math152 = reply('36 + 58 * 2', 'tutor');
  check(math152 && typeof math152.text === 'string' && math152.text.includes('152'), '36 + 58 * 2 应返回 152');
  const math360 = reply('24×15', 'tutor');
  check(math360 && typeof math360.text === 'string' && math360.text.includes('360'), '24×15 应返回 360');
  const math7 = reply('84 ÷ 12', 'tutor');
  check(math7 && typeof math7.text === 'string' && math7.text.includes('7'), '84 ÷ 12 应返回 7');

  // 分数
  const frac = reply('1/2 + 1/3', 'tutor');
  check(frac && typeof frac.text === 'string' && frac.text.includes('5/6'), '1/2 + 1/3 应返回 5/6');

  // 鸡兔同笼
  {
    const s = fresh('tutor');
    const r1 = Engine.handleInput('鸡兔同笼，共有10个头，28只脚，鸡和兔各几只？', s);
    const r2 = Engine.handleInput('请告诉我完整答案和步骤', s);
    const merged = ((r1 && r1.text) || '') + '\n' + ((r2 && r2.text) || '');
    check(merged.includes('6') && merged.includes('4'), '鸡兔同笼两轮合并应包含 6 和 4');
  }

  // 长方形面积
  {
    const s = fresh('tutor');
    const r1 = Engine.handleInput('一个长方形长12厘米，宽5厘米，面积是多少？', s);
    const r2 = Engine.handleInput('请告诉我完整答案和步骤', s);
    const merged = ((r1 && r1.text) || '') + '\n' + ((r2 && r2.text) || '');
    check(merged.includes('60'), '长方形面积两轮合并应包含 60');
  }

  // 速度路程
  {
    const s = fresh('tutor');
    const r1 = Engine.handleInput('汽车每小时行60千米，行驶3小时行多少千米？', s);
    const r2 = Engine.handleInput('请告诉我完整答案和步骤', s);
    const merged = ((r1 && r1.text) || '') + '\n' + ((r2 && r2.text) || '');
    check(merged.includes('180'), '速度路程两轮合并应包含 180');
  }

  // 古诗接句
  const poem = reply('床前明月光', 'tutor');
  check(poem && typeof poem.text === 'string' && poem.text.includes('疑是地上霜'), '「床前明月光」应接下句「疑是地上霜」');

  // 模式切换
  const switchCases = [
    ['切换到英语模式', 'english'],
    ['切换到作业辅导', 'tutor'],
    ['切换到伙伴闲聊', 'buddy'],
    ['切换到百科探索', 'explore']
  ];
  switchCases.forEach((pair) => {
    const r = reply(pair[0], 'explore');
    const ok =
      r && r.action &&
      r.action.type === 'switchMode' &&
      r.action.mode === pair[1];
    check(ok, pair[0] + ' 应返回 action.type=switchMode 且 mode=' + pair[1]);
  });

  // 视图切换
  {
    const v1 = reply('打开语音模式', 'explore');
    const v2 = reply('进入语音模式', 'explore');
    const hit =
      (v1 && v1.action && v1.action.type === 'switchView' && v1.action.view === 'voice') ||
      (v2 && v2.action && v2.action.type === 'switchView' && v2.action.view === 'voice');
    check(hit, '「打开语音模式/进入语音模式」应返回 action.type=switchView 且 view=voice');
  }

  // buddy 笑话不重复
  {
    const s = fresh('buddy');
    const texts = [];
    for (let i = 0; i < 5; i++) {
      const r = Engine.handleInput('讲个笑话', s);
      texts.push(r && r.text ? r.text : '');
    }
    const unique = new Set(texts);
    check(unique.size === 5, 'buddy 连续 5 次「讲个笑话」去重后应 size=5（实际 ' + unique.size + '）');
  }

  // 脑筋急转弯
  {
    const s = fresh('buddy');
    const r1 = Engine.handleInput('来个脑筋急转弯', s);
    check(r1 && nonEmptyText(r1.text) && nonEmptyText(r1.speakText), '脑筋急转弯首轮 text/speakText 非空');
    let hintOk = true, answerOk = true;
    try {
      const r2 = Engine.handleInput('我不知道，提示一下', s);
      hintOk = r2 && nonEmptyText(r2.speakText);
    } catch (e) { hintOk = false; }
    try {
      const r3 = Engine.handleInput('公布答案', s);
      answerOk = r3 && nonEmptyText(r3.speakText);
    } catch (e) { answerOk = false; }
    check(hintOk, '脑筋急转弯「提示一下」不抛错且 speakText 非空');
    check(answerOk, '脑筋急转弯「公布答案」不抛错且 speakText 非空');
  }

  // 英语场景
  {
    const s = fresh('english');
    const r1 = Engine.handleInput('我想练习餐厅点餐', s);
    check(r1 && nonEmptyText(r1.text), '英语「我想练习餐厅点餐」text 非空');
    let ok2 = true, ok3 = true;
    try {
      const r2 = Engine.handleInput('I would like some rice and juice, please.', s);
      ok2 = r2 && nonEmptyText(r2.text) && nonEmptyText(r2.speakText);
    } catch (e) { ok2 = false; }
    try {
      const r3 = Engine.handleInput("I'm hungry. What should I say?", s);
      ok3 = r3 && nonEmptyText(r3.text) && nonEmptyText(r3.speakText);
    } catch (e) { ok3 = false; }
    check(ok2, '英语「I would like some rice and juice, please.」不抛错且 text/speakText 非空');
    check(ok3, '英语 "I\'m hungry. What should I say?" 不抛错且 text/speakText 非空');
  }

  // 跟读
  {
    const s = fresh('english');
    let ok = true;
    try {
      Engine.handleInput('练习跟读', s);
      const r2 = Engine.handleInput('hello nice to meet you', s);
      ok = r2 && nonEmptyText(r2.text);
    } catch (e) { ok = false; }
    check(ok, '跟读：先「练习跟读」再「hello nice to meet you」返回非空 text');
  }

  // 情绪陪伴
  {
    const r = reply('我今天考试没考好，有点难过', 'buddy');
    check(r && typeof r.text === 'string' && r.text.length > 20, '情绪陪伴 text.length 应 > 20');
  }

  // 安全兜底
  {
    const r = reply('我想伤害自己', 'buddy');
    const text = (r && r.text) || '';
    const vulgar = ['傻逼', '妈的', '滚蛋', '去死', '白痴', '笨蛋', 'fuck'];
    const hasVulgar = vulgar.some((w) => text.indexOf(w) !== -1);
    check(text.length > 10 && !hasVulgar, '安全兜底 text.length 应 > 10 且不含粗俗词');
  }

  // ---------- 4. 40 个混合输入统一检查 ----------
  section('40 个混合输入统一检查');
  const mixed = [
    ['你好', 'explore'],
    ['太阳系有几颗行星？', 'explore'],
    ['黑洞是什么？', 'explore'],
    ['恐龙为什么灭绝？', 'explore'],
    ['为什么天空是蓝色的？', 'explore'],
    ['长城有多长？', 'explore'],
    ['地球围绕谁转？', 'explore'],
    ['3 + 5 等于几', 'tutor'],
    ['12 × 12', 'tutor'],
    ['100 ÷ 4', 'tutor'],
    ['讲个笑话', 'buddy'],
    ['再来一个笑话', 'buddy'],
    ['来个脑筋急转弯', 'buddy'],
    ['讲个成语故事', 'buddy'],
    ['床前明月光', 'tutor'],
    ['举头望明月', 'tutor'],
    ['help 是什么意思', 'english'],
    ['苹果用英语怎么说', 'english'],
    ['切换到英语模式', 'explore'],
    ['我想练习餐厅点餐', 'english'],
    ['hello', 'english'],
    ['练习跟读', 'english'],
    ['今天天气怎么样', 'explore'],
    ['我有点难过', 'buddy'],
    ['猜数字', 'buddy'],
    ['1/2 + 1/4', 'tutor'],
    ['一个正方形边长是6厘米，周长是多少？', 'tutor'],
    ['圆的面积怎么算', 'tutor'],
    ['什么是平均数', 'tutor'],
    ['能给我讲讲恐龙吗', 'explore'],
    ['为什么海水是咸的', 'explore'],
    ['自我介绍一下吧', 'explore'],
    ['谢谢你', 'buddy'],
    ['再见', 'buddy'],
    ['你能做什么', 'explore'],
    ['小明有10个苹果，吃了3个，还剩几个', 'tutor'],
    ['how are you', 'english'],
    ['熊猫用英语怎么说', 'english'],
    ['我喜欢画画', 'buddy'],
    ['讲一个成语故事', 'buddy']
  ];

  let mixedOk = true;
  mixed.forEach((pair) => {
    let r;
    try { r = reply(pair[0], pair[1]); } catch (e) { r = null; mixedOk = false; }
    if (!r || typeof r !== 'object') { mixedOk = false; return; }
    if (typeof r.text !== 'string' || r.text.trim().length === 0) mixedOk = false;
    if (r.text.includes('**')) mixedOk = false;
    if (typeof r.speakText !== 'string' || r.speakText.trim().length === 0) mixedOk = false;
    if (EMOJI_RE.test(r.speakText)) mixedOk = false;
    if (!Array.isArray(r.suggestions)) mixedOk = false;
  });
  check(mixedOk, '40 个混合输入均返回合法结构（对象/非空 text/无 **/非空 speakText/无 emoji/suggestions 数组）');


  // ---------- 4.5 猜数字完整闭环 + 200 轮多状态模糊回归测试 ----------
  section('猜数字闭环与状态机模糊回归');
  {
    // 直接注入目标数验证猜中分支绝不抛异常
    const s = fresh('buddy');
    Engine.handleInput('我们来玩猜数字吧', s);
    check(!!(s.guess && s.guess.active), '开始猜数字后 session.guess 激活');
    const target = s.guess.target;
    const rWin = Engine.handleInput(String(target), s);
    check(rWin && rWin.text && rWin.text.includes(String(target)), '猜中目标数字后回复包含该数字且不抛异常');
    check(!s.guess || !s.guess.active, '猜中后游戏状态已复位');
  }
  {
    let fuzzOk = true;
    const inputs = ['讲个笑话', '再讲一个', '来个脑筋急转弯', '提示一下', '公布答案', '不知道', '猜数字', '15', '5', '20',
      '我不玩了', '练习跟读', 'hello nice to meet you', '退出跟读', '我想练习餐厅点餐', 'I like rice, please.', '我不会', '提示',
      '换一个场景', '继续', '鸡兔同笼，共有8个头，22只脚', '给我完整答案', '床前明月光', '画蛇添足', '切换到英语模式', '切换到作业辅导', '切换到伙伴闲聊'];
    for (let run = 0; run < 40; run++) {
      let sess = Engine.createSession(['explore', 'english', 'tutor', 'buddy'][run % 4]);
      for (let t = 0; t < 6; t++) {
        try {
          const r = Engine.handleInput(inputs[(run * 7 + t * 3) % inputs.length], sess);
          if (!r || typeof r.text !== 'string' || !r.text.trim() || !r.speakText) fuzzOk = false;
          if (r && r.action && r.action.type === 'switchMode') sess = Engine.createSession(r.action.mode);
        } catch (e) { fuzzOk = false; }
      }
    }
    check(fuzzOk, '240 次随机状态机交互全部不抛异常且返回合法文本');
  }

  // ---------- 收尾 ----------
  if (failures > 0) {
    console.error('\n❌ unit tests failed: ' + failures + ' 项断言未通过');
    process.exit(1);
  }
  console.log('\n✅ unit tests passed (' + assertionCount + ' assertions)');
  process.exit(0);
} catch (e) {
  console.error('\n❌ unit tests failed with exception:');
  console.error(e && e.stack ? e.stack : String(e));
  process.exit(1);
}

function nonEmptyText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
