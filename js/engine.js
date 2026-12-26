/* 星奇伙伴 Xingqi Buddy — 对话/辅导/英语外教引擎（Agent A）
 * 纯同步、零依赖。浏览器挂 window.XQ.Engine，Node 可 require。
 */
(function (root) {
  'use strict';

  // ---------- 加载知识库 ----------
  var KNOWLEDGE = null;
  try {
    if (typeof window !== 'undefined' && window.XQ && window.XQ.KNOWLEDGE) {
      KNOWLEDGE = window.XQ.KNOWLEDGE;
    }
  } catch (e) { /* ignore */ }
  if (!KNOWLEDGE && typeof module !== 'undefined' && module.exports) {
    try { KNOWLEDGE = require('./knowledge.js'); } catch (e) { /* ignore */ }
  }
  KNOWLEDGE = KNOWLEDGE || {};
  if (!KNOWLEDGE.topics) KNOWLEDGE.topics = [];
  if (!KNOWLEDGE.jokes) KNOWLEDGE.jokes = [];
  if (!KNOWLEDGE.riddles) KNOWLEDGE.riddles = [];
  if (!KNOWLEDGE.idioms) KNOWLEDGE.idioms = [];
  if (!KNOWLEDGE.poems) KNOWLEDGE.poems = [];
  if (!KNOWLEDGE.faq) KNOWLEDGE.faq = [];
  if (!KNOWLEDGE.dictionary) KNOWLEDGE.dictionary = [];
  if (!KNOWLEDGE.english) KNOWLEDGE.english = {};
  if (!KNOWLEDGE.english.scenarios) KNOWLEDGE.english.scenarios = [];
  if (!KNOWLEDGE.english.pronunciations) KNOWLEDGE.english.pronunciations = {};
  if (!KNOWLEDGE.modes) KNOWLEDGE.modes = {};
  var SHADOWING = KNOWLEDGE.shadowing || KNOWLEDGE.english.followSentences || [];
  var GRAMMAR = KNOWLEDGE.grammarTips || [];

  var MODES = ['explore', 'english', 'tutor', 'buddy'];

  /* ================= 通用工具 ================= */
  var EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{1F1E6}-\u{1F1FF}\u{200D}\u{2190}-\u{21FF}]/gu;
  function stripEmoji(s) {
    return String(s == null ? '' : s).replace(EMOJI_RE, '').replace(/[\u{2B50}\u{2B55}\u{3030}\u{303D}]/gu, '');
  }
  function cleanSpeak(s) {
    s = String(s == null ? '' : s);
    s = stripEmoji(s);
    s = s.replace(/\*\*/g, '').replace(/^#{1,6}\s*/gm, '').replace(/[*_`~]/g, '');
    s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return s;
  }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function hasAny(s, arr) {
    var t = norm(s);
    for (var i = 0; i < arr.length; i++) { if (t.indexOf(arr[i]) !== -1) return true; }
    return false;
  }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function pickNonRepeat(arr, state, key) {
    if (!arr || !arr.length) return null;
    var used = state[key] || [];
    if (used.length >= arr.length) used = [];
    var idx;
    var guard = 0;
    do {
      idx = Math.floor(Math.random() * arr.length);
      guard++;
    } while (used.indexOf(idx) !== -1 && guard < 100);
    used.push(idx);
    state[key] = used;
    return arr[idx];
  }

  // 返回统一回复结构
  function respond(text, speakText, mood, card, suggestions, action, meta) {
    if (suggestions == null || !Array.isArray(suggestions)) suggestions = [];
    suggestions = suggestions.filter(function (x) { return typeof x === 'string' && x.length; }).slice(0, 4);
    if (suggestions.length < 2) {
      suggestions = suggestions.concat(['再给我讲一个吧', '我还想问别的']);
    }
    return {
      text: String(text == null ? '' : text),
      speakText: cleanSpeak(speakText == null ? text : speakText),
      mood: mood || 'happy',
      card: card || null,
      suggestions: suggestions,
      action: action || null,
      meta: meta || { intent: 'chat' }
    };
  }

  /* ================= 语文·英语补充词典（内嵌） ================= */
  var EXTRA_IDIOMS = {
    '一心一意': '形容做事非常专心，把心思都放在一件事上。',
    '三心二意': '形容做事不专心，一会儿想这个一会儿想那个。',
    '全神贯注': '全部精神都集中在一件事上，非常专心。',
    '聚精会神': '集中精神，注意力高度集中。',
    '专心致志': '一心一意、集中精神做某件事。',
    '一丝不苟': '做事认真细致，一点儿也不马虎。',
    '精益求精': '已经做得很好了，还要求做得更好。',
    '半途而废': '事情做到一半就放弃了。',
    '持之以恒': '长久地坚持下去，不半途而废。',
    '坚持不懈': '坚持到底，一点儿也不放松。',
    '争分夺秒': '不放过一分一秒，抓紧时间。',
    '废寝忘食': '顾不上吃饭睡觉，形容学习或工作非常专心努力。',
    '勤能补拙': '勤奋能弥补天分上的不足。',
    '笨鸟先飞': '能力差一点的人，怕落后就比别人先行动。',
    '鸦雀无声': '形容非常安静，一点儿声音都没有。',
    '异口同声': '大家说出来的话完全一样。',
    '七嘴八舌': '许多人一起说话，十分热闹。',
    '兴高采烈': '兴致很高，情绪热烈。',
    '手舞足蹈': '高兴得手脚都舞动起来。',
    '眉开眼笑': '眉头舒展、眼含笑意，非常高兴。',
    '目瞪口呆': '因为吃惊或害怕而瞪大眼睛说不出话。',
    '恍然大悟': '一下子完全明白过来。',
    '名列前茅': '名次排在前面，成绩优秀。',
    '人山人海': '形容人非常多，像山和海一样。',
    '车水马龙': '车马往来不断，形容非常热闹。'
  };
  var IDIOM_DICT = {};
  (KNOWLEDGE.idioms || []).forEach(function (x) {
    IDIOM_DICT[x.idiom] = { meaning: x.meaning, story: x.story, example: x.example };
  });
  Object.keys(EXTRA_IDIOMS).forEach(function (k) { IDIOM_DICT[k] = { meaning: EXTRA_IDIOMS[k], story: '', example: '' }; });

  var SYNONYMS = {
    '高兴': { syn: ['开心', '愉快', '快乐'], ant: ['难过', '伤心', '悲伤'] },
    '美丽': { syn: ['漂亮', '好看'], ant: ['丑陋', '难看'] },
    '快': { syn: ['迅速', '飞快'], ant: ['慢', '缓慢'] },
    '大': { syn: ['巨大', '庞大'], ant: ['小', '微小'] },
    '多': { syn: ['许多', '众多'], ant: ['少', '稀少'] },
    '认真': { syn: ['仔细', '用心'], ant: ['马虎', '粗心'] },
    '勇敢': { syn: ['英勇', '大胆'], ant: ['胆小', '懦弱'] },
    '聪明': { syn: ['机灵', '伶俐'], ant: ['笨', '愚蠢'] },
    '安静': { syn: ['宁静', '寂静'], ant: ['吵闹', '喧闹'] },
    '明亮': { syn: ['光亮', '光明'], ant: ['黑暗', '昏暗'] },
    '勤劳': { syn: ['勤快', '勤奋'], ant: ['懒惰', '懒散'] },
    '善良': { syn: ['仁慈', '和善'], ant: ['凶恶', '恶毒'] },
    '温暖': { syn: ['暖和', '温和'], ant: ['寒冷', '冰冷'] },
    '坚强': { syn: ['顽强', '坚定'], ant: ['软弱', '脆弱'] },
    '诚实': { syn: ['真诚', '老实'], ant: ['虚伪', '撒谎'] },
    '干净': { syn: ['洁净', '整洁'], ant: ['肮脏', '邋遢'] },
    '快乐': { syn: ['愉快', '欢乐'], ant: ['痛苦', '难过'] },
    '幸福': { syn: ['美满', '快乐'], ant: ['痛苦', '不幸'] },
    '明白': { syn: ['清楚', '了解'], ant: ['糊涂', '不懂'] },
    '喜欢': { syn: ['喜爱', '爱好'], ant: ['讨厌', '厌恶'] }
  };

  var PINYIN = {
    '明': { py: 'míng', radical: '日' }, '水': { py: 'shuǐ', radical: '水' }, '火': { py: 'huǒ', radical: '火' },
    '山': { py: 'shān', radical: '山' }, '木': { py: 'mù', radical: '木' }, '花': { py: 'huā', radical: '艹' },
    '草': { py: 'cǎo', radical: '艹' }, '鸟': { py: 'niǎo', radical: '鸟' }, '鱼': { py: 'yú', radical: '鱼' },
    '猫': { py: 'māo', radical: '犭' }, '狗': { py: 'gǒu', radical: '犭' }, '妈': { py: 'mā', radical: '女' },
    '爸': { py: 'bà', radical: '父' }, '学': { py: 'xué', radical: '子' }, '校': { py: 'xiào', radical: '木' },
    '天': { py: 'tiān', radical: '大' }, '地': { py: 'dì', radical: '土' }, '人': { py: 'rén', radical: '人' },
    '口': { py: 'kǒu', radical: '口' }, '手': { py: 'shǒu', radical: '手' }, '心': { py: 'xīn', radical: '心' },
    '目': { py: 'mù', radical: '目' }, '月': { py: 'yuè', radical: '月' }, '日': { py: 'rì', radical: '日' }
  };

  var PHRASES = {
    '早上好': 'good morning', '早安': 'good morning', '你好': 'hello', '您好': 'hello',
    '谢谢': 'thank you', '谢谢你': 'thank you', '再见': 'goodbye', '拜拜': 'bye-bye',
    '对不起': 'sorry', '晚安': 'good night', '下午好': 'good afternoon', '晚上好': 'good evening',
    '生日快乐': 'happy birthday', '不客气': 'you are welcome', '没关系': 'it is okay'
  };

  /* ================= 数学：分数与表达式（安全解析，无 eval） ================= */
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = b; b = a % b; a = t; } return a || 1; }
  function Frac(n, d) {
    if (d === undefined) d = 1;
    n = Math.round(n); d = Math.round(d);
    if (d < 0) { n = -n; d = -d; }
    var g = gcd(n, d);
    this.n = n / g; this.d = d / g;
  }
  Frac.prototype.add = function (o) { return new Frac(this.n * o.d + o.n * this.d, this.d * o.d); };
  Frac.prototype.sub = function (o) { return new Frac(this.n * o.d - o.n * this.d, this.d * o.d); };
  Frac.prototype.mul = function (o) { return new Frac(this.n * o.n, this.d * o.d); };
  Frac.prototype.div = function (o) {
    if (o.n === 0) throw new Error('除数不能是0');
    return new Frac(this.n * o.d, this.d * o.n);
  };
  Frac.prototype.pow = function (e) {
    e = Math.round(e);
    if (e < 0) { var p = this.pow(-e); return new Frac(p.d, p.n); }
    var n = 1, d = 1;
    for (var i = 0; i < e; i++) { n *= this.n; d *= this.d; }
    return new Frac(n, d);
  };
  Frac.prototype.neg = function () { return new Frac(-this.n, this.d); };

  function parseNumToken(str) {
    if (str.indexOf('.') === -1) return new Frac(parseInt(str, 10), 1);
    var parts = str.split('.');
    var whole = parseInt(parts[0] || '0', 10);
    var decStr = parts[1] || '';
    var dec = new Frac(parseInt(decStr || '0', 10), Math.pow(10, decStr.length));
    return new Frac(whole, 1).add(dec);
  }

  function evaluateExpr(s) {
    var i = 0, n = s.length;
    function ws() { while (i < n && /\s/.test(s[i])) i++; }
    function parsePrimary() {
      ws();
      if (i >= n) throw new Error('表达式不完整');
      var c = s[i];
      if (c === '(') {
        i++; var v = parseAddSub(); ws();
        if (s[i] === ')') i++; else throw new Error('缺少右括号');
        return v;
      }
      if (c === '+') { i++; return parsePrimary(); }
      if (c === '-') { i++; return parsePrimary().neg(); }
      var start = i;
      while (i < n && /[0-9.]/.test(s[i])) i++;
      var numStr = s.slice(start, i);
      if (!numStr) throw new Error('缺少数字');
      var val = parseNumToken(numStr);
      ws();
      if (s[i] === '%') { i++; val = val.div(new Frac(100, 1)); }
      return val;
    }
    function parsePow() {
      var left = parsePrimary(); ws();
      if (s[i] === '^') { i++; var e = parsePrimary(); if (e.d !== 1) throw new Error('暂不支持小数次方'); left = left.pow(e.n); }
      return left;
    }
    function parseMulDiv() {
      var left = parsePow();
      while (true) {
        ws(); var c = s[i];
        if (c === '*' || c === '×' || c === '/' || c === '÷') { i++; var r = parsePow(); if (c === '*' || c === '×') left = left.mul(r); else left = left.div(r); }
        else break;
      }
      return left;
    }
    function parseAddSub() {
      var left = parseMulDiv();
      while (true) {
        ws(); var c = s[i];
        if (c === '+' || c === '-') { i++; var r = parseMulDiv(); if (c === '+') left = left.add(r); else left = left.sub(r); }
        else break;
      }
      return left;
    }
    var result = parseAddSub();
    ws();
    if (i < n) throw new Error('无法识别的字符：' + s[i]);
    return result;
  }

  function formatFrac(f) {
    if (f.d === 1) return String(f.n);
    if (Math.abs(f.n) > f.d) {
      var sign = f.n < 0 ? '-' : '';
      var absN = Math.abs(f.n);
      var whole = Math.floor(absN / f.d);
      var rem = absN % f.d;
      return sign + whole + '又' + rem + '/' + f.d + '（即 ' + f.n + '/' + f.d + '）';
    }
    return f.n + '/' + f.d;
  }

  function normalizeMath(s) {
    s = s.replace(/乘以/g, '*').replace(/除以/g, '/').replace(/除/g, '/').replace(/乘/g, '*');
    s = s.replace(/加/g, '+').replace(/减/g, '-');
    s = s.replace(/＋/g, '+').replace(/－/g, '-').replace(/×/g, '*').replace(/÷/g, '/');
    s = s.replace(/（/g, '(').replace(/）/g, ')');
    return s;
  }

  function tryPureMath(text) {
    var t = normalizeMath(text);
    t = t.replace(/等于几|等于多少|是多少|帮我算一下|帮我算算|帮我算|算一下|等于|计算|请问|结果|得多少/g, '');
    t = t.replace(/[？?！!。，,、\s]/g, '');
    if (!t || !/\d/.test(t)) return null;
    if (!/^[0-9+\-*/^().%]+$/.test(t)) return null;
    if (!/[+\-*/^%]/.test(t)) return null;
    try {
      var v = evaluateExpr(t);
      return { value: v, expr: t, str: formatFrac(v) };
    } catch (e) { return null; }
  }

  function cnDigit(ch) { return ({ '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 })[ch]; }
  function cnToNum(s) {
    if (/^[0-9]+(\.[0-9]+)?$/.test(s)) return parseFloat(s);
    var total = 0, section = 0, num = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (cnDigit(ch) !== undefined) { num = cnDigit(ch); }
      else if (ch === '十') { if (num === 0) num = 1; section += num * 10; num = 0; }
      else if (ch === '百') { if (num === 0) num = 1; section += num * 100; num = 0; }
      else if (ch === '千') { if (num === 0) num = 1; section += num * 1000; num = 0; }
      else { total += section + num; section = 0; num = 0; }
    }
    return total + section + num;
  }
  function extractNumbers(text) {
    var nums = [];
    var re = /[0-9]+(?:\.[0-9]+)?/g, m;
    while ((m = re.exec(text)) !== null) nums.push(parseFloat(m[0]));
    if (!nums.length) {
      var cre = /[零一二两三四五六七八九十百千]+/g;
      while ((m = cre.exec(text)) !== null) nums.push(cnToNum(m[0]));
    }
    return nums;
  }

  function isReveal(text) {
    return hasAny(text, ['不会', '不知道', '不懂', '告诉我答案', '给我答案', '完整答案', '完整解析', '完整步骤', '看答案', '公布答案', '下一步', '继续讲', '怎么做', '怎么算', '教我', '讲一下', '讲讲', '请讲', '提示一下怎么做', '做不出来', '算不出来']);
  }

  /* ================= 数学：应用题检测与解答 ================= */
  function detectWordProblem(text) {
    var t = text;
    var nums = extractNumbers(t);

    if (t.indexOf('鸡兔同笼') !== -1 || (t.indexOf('鸡') !== -1 && t.indexOf('兔') !== -1 && t.indexOf('脚') !== -1)) {
      return { type: 'chicken-rabbit', nums: nums };
    }
    if (t.indexOf('正方形') !== -1) return { type: 'square', nums: nums };
    if (t.indexOf('长方形') !== -1 || t.indexOf('矩形') !== -1) return { type: 'rectangle', nums: nums };
    if (t.indexOf('圆') !== -1 && (t.indexOf('面积') !== -1 || t.indexOf('周长') !== -1 || t.indexOf('半径') !== -1 || t.indexOf('直径') !== -1)) {
      return { type: 'circle', nums: nums };
    }
    if (t.indexOf('相遇') !== -1 || t.indexOf('相向') !== -1) return { type: 'meeting', nums: nums };
    if (t.indexOf('追及') !== -1) return { type: 'catchup', nums: nums };
    if (t.indexOf('植树') !== -1 || (t.indexOf('每隔') !== -1 && t.indexOf('棵') !== -1)) return { type: 'tree', nums: nums };
    if (t.indexOf('最大公约数') !== -1 || t.indexOf('最大公因数') !== -1 || t.indexOf('最小公倍数') !== -1) return { type: 'gcd-lcm', nums: nums };
    if (t.indexOf('平均数') !== -1 || t.indexOf('平均') !== -1) return { type: 'average', nums: nums, concept: nums.length === 0 };
    if (t.indexOf('打折') !== -1 || t.indexOf('折扣') !== -1 || t.indexOf('百分之') !== -1 || t.indexOf('%') !== -1) return { type: 'discount', nums: nums };
    if (t.indexOf('年龄') !== -1 || (t.indexOf('岁') !== -1 && t.indexOf('今年') !== -1)) return { type: 'age', nums: nums };
    if (t.indexOf('和差') !== -1 || (t.indexOf('之和') !== -1 && t.indexOf('之差') !== -1)) return { type: 'sum-diff', nums: nums };
    if (t.indexOf('每小时') !== -1 || (t.indexOf('千米') !== -1 && t.indexOf('小时') !== -1) || t.indexOf('速度') !== -1 || t.indexOf('每分钟') !== -1) {
      return { type: 'speed', nums: nums };
    }
    if (t.indexOf('单价') !== -1 || (t.indexOf('多少钱') !== -1 && nums.length >= 2) || (t.indexOf('一共') !== -1 && t.indexOf('元') !== -1)) {
      return { type: 'price', nums: nums };
    }
    // 简单四则应用题（还剩/一共/多/少/每）
    if (nums.length >= 1 && (t.indexOf('还剩') !== -1 || t.indexOf('剩下') !== -1 || t.indexOf('一共') !== -1 || t.indexOf('总共') !== -1 || t.indexOf('多') !== -1 || t.indexOf('少') !== -1 || t.indexOf('增加') !== -1 || t.indexOf('减少') !== -1)) {
      return { type: 'simple', nums: nums };
    }
    return null;
  }

  function mathCard(title, steps) {
    return { type: 'math', title: title, image: '', emoji: '🧮', subtitle: '知夏老师带你一步步想', items: steps, highlight: '' };
  }

  function buildMath(wp) {
    var nums = wp.nums || [];
    var full = '', heuristic = '', card = null, answer = '';
    function step(label, value) { return { label: label, value: value }; }

    switch (wp.type) {
      case 'chicken-rabbit': {
        var heads = nums[0], feet = nums[1];
        if (heads == null || feet == null) { full = '请把头和脚的数量都告诉我，比如「鸡兔同笼，共有10个头，28只脚」。'; heuristic = full; break; }
        var d = feet - 2 * heads, rabbits = d / 2, chickens = heads - rabbits;
        heuristic = '这道鸡兔同笼，我们用假设法来想，特别好玩：\n\n已知：头一共 ' + heads + ' 个，脚一共 ' + feet + ' 只。\n思路：先大胆假设「全部都是鸡」，算一算这样有几只脚，再和实际的 ' + feet + ' 只脚比一比，多出来的脚就是兔子多出来的。\n\n第1步试试看：假设全是鸡，一共有 ' + heads + ' × 2 只脚，你算出来是多少？算完再想想多出的脚是谁的～';
        full = '鸡兔同笼，用假设法分步来：\n\n1. 已知头共 ' + heads + ' 个，脚共 ' + feet + ' 只。\n2. 先假设全都是鸡：脚有 ' + heads + ' × 2 = ' + (2 * heads) + ' 只。\n3. 实际有 ' + feet + ' 只脚，多出 ' + feet + ' - ' + (2 * heads) + ' = ' + d + ' 只脚。\n4. 每把一只鸡换成一只兔，脚就多 4 - 2 = 2 只。\n5. 所以兔子有 ' + d + ' ÷ 2 = ' + rabbits + ' 只。\n6. 鸡有 ' + heads + ' - ' + rabbits + ' = ' + chickens + ' 只。\n\n答案：鸡有 ' + chickens + ' 只，兔有 ' + rabbits + ' 只。';
        answer = '鸡有 ' + chickens + ' 只，兔有 ' + rabbits + ' 只';
        card = mathCard('鸡兔同笼·假设法', [step('已知', heads + ' 个头，' + feet + ' 只脚'), step('假设全鸡', '脚 = ' + heads + '×2 = ' + (2 * heads)), step('多出的脚', d + ' 只'), step('答案', '鸡 ' + chickens + ' 只，兔 ' + rabbits + ' 只')]);
        break;
      }
      case 'rectangle': {
        var L = nums[0], W = nums[1];
        var wantPerimeter = wp.raw && wp.raw.indexOf('周长') !== -1;
        if (L == null || W == null) { full = '长方形需要长和宽两个数哦，比如「长12厘米，宽5厘米」。'; heuristic = full; break; }
        if (wantPerimeter) {
          var p = 2 * (L + W);
          heuristic = '长方形周长 = （长 + 宽）× 2。\n已知长 ' + L + '、宽 ' + W + '，先把长和宽加起来，再乘 2。第1步试试：' + L + ' + ' + W + ' = ？';
          full = '长方形周长公式：周长 = （长 + 宽）× 2。\n\n1. 长 + 宽 = ' + L + ' + ' + W + ' = ' + (L + W) + '。\n2. 再乘 2：' + (L + W) + ' × 2 = ' + p + '。\n\n答案：周长是 ' + p + '（单位：厘米）。';
          answer = '周长是 ' + p;
          card = mathCard('长方形周长', [step('公式', '（长+宽）×2'), step('代入', '(' + L + '+' + W + ')×2'), step('答案', p + ' 厘米')]);
        } else {
          var a = L * W;
          heuristic = '长方形面积公式：面积 = 长 × 宽。\n已知长 ' + L + '、宽 ' + W + '，第1步试试：' + L + ' × ' + W + ' = ？自己先算算看。';
          full = '长方形面积公式：面积 = 长 × 宽。\n\n代入：' + L + ' × ' + W + ' = ' + a + '。\n\n答案：面积是 ' + a + ' 平方厘米。';
          answer = '面积是 ' + a;
          card = mathCard('长方形面积', [step('公式', '长×宽'), step('代入', L + '×' + W), step('答案', a + ' 平方厘米')]);
        }
        break;
      }
      case 'square': {
        var side = nums[0];
        if (side == null) { full = '正方形需要边长这个数哦，比如「边长6厘米」。'; heuristic = full; break; }
        if (wp.raw && wp.raw.indexOf('周长') !== -1) {
          var p4 = 4 * side;
          heuristic = '正方形周长 = 边长 × 4。已知边长 ' + side + '，第1步：' + side + ' × 4 = ？';
          full = '正方形周长公式：周长 = 边长 × 4。\n\n代入：' + side + ' × 4 = ' + p4 + '。\n\n答案：周长是 ' + p4 + ' 厘米。';
          answer = '周长是 ' + p4;
          card = mathCard('正方形周长', [step('公式', '边长×4'), step('代入', side + '×4'), step('答案', p4 + ' 厘米')]);
        } else {
          var a4 = side * side;
          heuristic = '正方形面积 = 边长 × 边长。已知边长 ' + side + '，第1步：' + side + ' × ' + side + ' = ？';
          full = '正方形面积公式：面积 = 边长 × 边长。\n\n代入：' + side + ' × ' + side + ' = ' + a4 + '。\n\n答案：面积是 ' + a4 + ' 平方厘米。';
          answer = '面积是 ' + a4;
          card = mathCard('正方形面积', [step('公式', '边长×边长'), step('代入', side + '×' + side), step('答案', a4 + ' 平方厘米')]);
        }
        break;
      }
      case 'speed': {
        var sp = nums[0], tm = nums[1];
        if (sp == null || tm == null) { full = '路程问题需要速度和时间的数哦，比如「每小时60千米，行3小时」。'; heuristic = full; break; }
        var dist = sp * tm;
        heuristic = '路程公式：路程 = 速度 × 时间。\n已知速度 ' + sp + '、时间 ' + tm + '，第1步试试：' + sp + ' × ' + tm + ' = ？';
        full = '路程公式：路程 = 速度 × 时间。\n\n代入：' + sp + ' × ' + tm + ' = ' + dist + '。\n\n答案：行驶了 ' + dist + ' 千米。';
        answer = dist + ' 千米';
        card = mathCard('速度·时间·路程', [step('公式', '路程=速度×时间'), step('代入', sp + '×' + tm), step('答案', dist + ' 千米')]);
        break;
      }
      case 'price': {
        var price = nums[0], qty = nums[1];
        if (price == null || qty == null) { full = '总价问题需要单价和数量，比如「每个8元，买5个」。'; heuristic = full; break; }
        var total = price * qty;
        heuristic = '总价公式：总价 = 单价 × 数量。\n已知单价 ' + price + '、数量 ' + qty + '，第1步试试：' + price + ' × ' + qty + ' = ？';
        full = '总价公式：总价 = 单价 × 数量。\n\n代入：' + price + ' × ' + qty + ' = ' + total + '。\n\n答案：一共 ' + total + ' 元。';
        answer = total + ' 元';
        card = mathCard('单价·数量·总价', [step('公式', '总价=单价×数量'), step('代入', price + '×' + qty), step('答案', total + ' 元')]);
        break;
      }
      case 'average': {
        if (wp.concept || nums.length === 0) {
          full = '平均数就是把所有的数加起来，再除以这些数的个数。\n\n公式：平均数 = 总和 ÷ 个数。\n举个例子：语文90分、数学92分、英语88分，平均分 = (90+92+88)÷3 = 270÷3 = 90 分。';
          heuristic = full;
          break;
        }
        var sum = 0; for (var ai = 0; ai < nums.length; ai++) sum += nums[ai];
        var avg = sum / nums.length;
        heuristic = '求平均数，先加总再除以个数。第1步：把这些数加起来，总和是多少？算出来再除以 ' + nums.length + '。';
        full = '平均数 = 总和 ÷ 个数。\n\n1. 总和 = ' + nums.join(' + ') + ' = ' + sum + '。\n2. 平均 = ' + sum + ' ÷ ' + nums.length + ' = ' + avg + '。\n\n答案：平均数是 ' + avg + '。';
        answer = avg;
        card = mathCard('平均数', [step('公式', '总和÷个数'), step('总和', sum), step('答案', avg)]);
        break;
      }
      case 'gcd-lcm': {
        var a1 = nums[0], b1 = nums[1];
        if (a1 == null || b1 == null) { full = '最大公约数或最小公倍数需要两个数，比如「12和18」。'; heuristic = full; break; }
        var g = gcd(a1, b1), l = a1 * b1 / g;
        if (wp.raw && (wp.raw.indexOf('最小公倍数') !== -1)) {
          heuristic = '求最小公倍数，可以先把两个数分别列倍数，找到第一个相同的。也可以先找最大公约数，再用 a×b÷最大公约数。第1步：找找 ' + a1 + ' 和 ' + b1 + ' 的最大公约数。';
          full = a1 + ' 和 ' + b1 + ' 的最小公倍数：\n\n1. 最大公约数 = ' + g + '。\n2. 最小公倍数 = ' + a1 + ' × ' + b1 + ' ÷ ' + g + ' = ' + l + '。\n\n答案：最小公倍数是 ' + l + '。';
          answer = l;
        } else {
          heuristic = '求最大公约数，可以用列举法：把 ' + a1 + ' 和 ' + b1 + ' 的因数都写出来，找最大的公因数。第1步：先写出 ' + a1 + ' 的因数。';
          full = a1 + ' 和 ' + b1 + ' 的最大公约数：\n\n1. ' + a1 + ' 的因数与 ' + b1 + ' 的因数里，最大相同的就是 ' + g + '。\n\n答案：最大公约数是 ' + g + '。';
          answer = g;
        }
        card = mathCard('公因数/公倍数', [step('两数', a1 + ' 和 ' + b1), step('最大公约数', g), step('最小公倍数', l)]);
        break;
      }
      case 'sum-diff': {
        var s0 = nums[0], d0 = nums[1];
        if (s0 == null || d0 == null) { full = '和差问题需要「两数之和」与「两数之差」，比如「和是20，差是4」。'; heuristic = full; break; }
        var big = (s0 + d0) / 2, small = (s0 - d0) / 2;
        heuristic = '和差问题有两个宝贝公式：大数 =（和 + 差）÷ 2，小数 =（和 - 差）÷ 2。\n已知和 ' + s0 + '、差 ' + d0 + '，第1步试试：(' + s0 + ' + ' + d0 + ') ÷ 2 = ？';
        full = '和差问题：\n\n1. 大数 =（和 + 差）÷ 2 =（' + s0 + ' + ' + d0 + '）÷ 2 = ' + big + '。\n2. 小数 =（和 - 差）÷ 2 =（' + s0 + ' - ' + d0 + '）÷ 2 = ' + small + '。\n\n答案：大数是 ' + big + '，小数是 ' + small + '。';
        answer = big + ' 和 ' + small;
        card = mathCard('和差问题', [step('大数', '(' + s0 + '+' + d0 + ')÷2=' + big), step('小数', '(' + s0 + '-' + d0 + ')÷2=' + small)]);
        break;
      }
      case 'tree': {
        var dist1 = nums[0], interval = nums[1];
        if (dist1 == null || interval == null) { full = '植树问题需要总长和间距，比如「路长100米，每隔5米种一棵」。'; heuristic = full; break; }
        var trees = dist1 / interval + 1;
        heuristic = '两端都种时：棵数 = 总长 ÷ 间距 + 1。\n第1步：' + dist1 + ' ÷ ' + interval + ' = ？算完再加 1。';
        full = '植树问题（两端都种）：棵数 = 总长 ÷ 间距 + 1。\n\n代入：' + dist1 + ' ÷ ' + interval + ' + 1 = ' + (dist1 / interval) + ' + 1 = ' + trees + '。\n\n答案：需要种 ' + trees + ' 棵。';
        answer = trees + ' 棵';
        card = mathCard('植树问题', [step('公式', '总长÷间距+1'), step('代入', dist1 + '÷' + interval + '+1'), step('答案', trees + ' 棵')]);
        break;
      }
      case 'meeting': {
        var v1 = nums[0], v2 = nums[1], t = nums[2];
        if (v1 == null || v2 == null || t == null) { full = '相遇问题需要两车速度和相遇时间，比如「甲每小时50千米，乙每小时60千米，3小时相遇」。'; heuristic = full; break; }
        var dmeet = (v1 + v2) * t;
        heuristic = '相遇问题关键：相遇路程 =（甲速度 + 乙速度）× 时间。\n第1步：' + v1 + ' + ' + v2 + ' = ？再乘 ' + t + '。';
        full = '相遇路程 =（速度和）× 时间。\n\n1. 速度和 = ' + v1 + ' + ' + v2 + ' = ' + (v1 + v2) + '。\n2. 路程 = ' + (v1 + v2) + ' × ' + t + ' = ' + dmeet + '。\n\n答案：两地相距 ' + dmeet + ' 千米。';
        answer = dmeet + ' 千米';
        card = mathCard('相遇问题', [step('速度和', v1 + '+' + v2 + '=' + (v1 + v2)), step('路程', dmeet + ' 千米')]);
        break;
      }
      case 'catchup': {
        var cv1 = nums[0], cv2 = nums[1], ct = nums[2];
        if (cv1 == null || cv2 == null || ct == null) { full = '追及问题需要两个速度和追及时间哦。'; heuristic = full; break; }
        var vd = Math.abs(cv1 - cv2);
        heuristic = '追及问题关键：追及路程 = 速度差 × 时间。第1步：先算两个速度相差多少。';
        full = '追及路程 = 速度差 × 时间 = ' + vd + ' × ' + ct + ' = ' + (vd * ct) + '。\n\n答案：追及路程是 ' + (vd * ct) + '。';
        answer = vd * ct;
        break;
      }
      case 'discount': {
        var price2 = nums[0], off = nums[1];
        if (price2 != null && off != null) {
          var pay = price2 * off / 100;
          full = '折扣计算：打 ' + off + ' 折，就是原价的 ' + off + '0%。\n\n' + price2 + ' × ' + off + ' ÷ 10 = ' + pay + '。\n\n答案：实际要付 ' + pay + ' 元。';
          answer = pay + ' 元';
        } else {
          full = '折扣就是把原价乘一个比例。比如打8折，就是原价×0.8（或×8÷10）；打七五折就是×0.75。把原价和折扣告诉我，我帮你算。';
        }
        heuristic = '打几折，就是原价的百分之几十。比如打8折=原价×80%。先把原价和折扣告诉我吧。';
        break;
      }
      case 'age': {
        var aNow = nums[0], diffYears = nums[1];
        if (aNow != null && diffYears != null) {
          var later = aNow + diffYears;
          full = '年龄问题记住：年龄差永远不变。\n\n今年 ' + aNow + ' 岁，' + diffYears + ' 年后就是 ' + aNow + ' + ' + diffYears + ' = ' + later + ' 岁。';
          answer = later + ' 岁';
          heuristic = '年龄问题的秘密：每个人的年龄都一起长大，年龄差永远不变。先把题里的年龄和年份找出来吧。';
        } else {
          full = '年龄问题关键：年龄差永远不变。告诉我两个人的年龄和过几年，我帮你算。';
          heuristic = full;
        }
        break;
      }
      case 'circle': {
        var r = nums[0];
        if (r != null) {
          var carea = 3.14 * r * r, cc = 2 * 3.14 * r;
          if (wp.raw && wp.raw.indexOf('周长') !== -1) {
            heuristic = '圆的周长公式：C = 2πr（π取3.14）。第1步：2 × 3.14 × ' + r + ' = ？';
            full = '圆的周长公式：C = 2πr，π≈3.14。\n\n代入：2 × 3.14 × ' + r + ' = ' + cc + '。\n\n答案：周长约 ' + cc + '。';
            answer = cc;
            card = mathCard('圆的周长', [step('公式', '2πr'), step('代入', '2×3.14×' + r), step('答案', cc)]);
          } else {
            heuristic = '圆的面积公式：S = πr²（π取3.14）。第1步：3.14 × ' + r + ' × ' + r + ' = ？';
            full = '圆的面积公式：S = πr²，π≈3.14。\n\n代入：3.14 × ' + r + ' × ' + r + ' = ' + carea + '。\n\n答案：面积约 ' + carea + '。';
            answer = carea;
            card = mathCard('圆的面积', [step('公式', 'πr²'), step('代入', '3.14×' + r + '×' + r), step('答案', carea)]);
          }
        } else {
          full = '圆的面积公式是 S = πr²（面积 = 3.14 × 半径 × 半径），圆的周长公式是 C = 2πr（周长 = 2 × 3.14 × 半径）。把半径告诉我，我就能帮你算。';
          heuristic = full;
        }
        break;
      }
      case 'simple': {
        var sn = nums;
        var opText = '';
        var result;
        if (sn.length >= 2) {
          var isPlus = wp.raw.indexOf('一共') !== -1 || wp.raw.indexOf('总共') !== -1 || wp.raw.indexOf('增加') !== -1 || wp.raw.indexOf('多') !== -1;
          var isMinus = wp.raw.indexOf('还剩') !== -1 || wp.raw.indexOf('剩下') !== -1 || wp.raw.indexOf('减少') !== -1 || wp.raw.indexOf('吃了') !== -1 || wp.raw.indexOf('用了') !== -1 || wp.raw.indexOf('少') !== -1;
          if (isMinus && !isPlus) { result = sn[0] - sn.slice(1).reduce(function (x, y) { return x + y; }, 0); opText = sn[0] + ' - ' + sn.slice(1).join(' - ') + ' = ' + result; }
          else if (isPlus) { result = sn.reduce(function (x, y) { return x + y; }, 0); opText = sn.join(' + ') + ' = ' + result; }
          else { result = sn[0] * sn[1]; opText = sn[0] + ' × ' + sn[1] + ' = ' + result; }
          full = '先找已知条件，再列算式：\n\n' + opText + '。\n\n答案：' + result + '。';
          heuristic = '我们一步步来：先把题里的数字找出来，再想清楚是用加法、减法还是乘法。这道题的算式我已经想好了，你要不要先自己列一列？';
          answer = result;
          card = mathCard('四则应用题', [step('算式', opText), step('答案', result)]);
        } else {
          full = '把题目里的数字再告诉我一下，我帮你列算式。';
          heuristic = full;
        }
        break;
      }
      default: {
        full = '这道数学题我还没完全看懂，可以把数字和问题说得再清楚一点吗？';
        heuristic = full;
      }
    }
    return { heuristic: heuristic, full: full, card: card, answer: answer };
  }

  function handleMath(text, session) {
    if (session.math && session.math.problem && isReveal(text)) {
      var r = buildMath(session.math);
      session.math.done = true;
      return respond(r.full, r.full, 'proud', r.card, ['再来一道同类题', '我还想问别的'], null, { intent: 'math', matchedId: session.math.type });
    }
    var pure = tryPureMath(text);
    if (pure) {
      var steps = [ { label: '算式', value: pure.expr.replace(/\*/g, '×').replace(/\//g, '÷') }, { label: '答案', value: pure.str } ];
      var body = '我们一步步算：\n\n' + pure.expr.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ') + '\n= ' + pure.str + '\n\n所以答案是：' + pure.str + '。';
      session.math = null;
      return respond(body, body, 'excited', mathCard('口算小能手', steps), ['再来一道算式', '我想问应用题'], null, { intent: 'math', matchedId: 'pure' });
    }
    var wp = detectWordProblem(text);
    if (!wp) return null;
    wp.raw = text;
    session.math = { type: wp.type, nums: wp.nums, problem: text, raw: text };
    var built = buildMath(wp);
    if (built.answer === '' && built.heuristic.indexOf('告诉') !== -1) {
      return respond(built.heuristic, built.heuristic, 'thinking', null, ['换个说法', '我还想问别的'], null, { intent: 'math', matchedId: wp.type });
    }
    return respond(built.heuristic, built.heuristic, 'thinking', built.card, ['不会，告诉我完整答案', '我想到第一步了，继续讲', '我还想问别的'], null, { intent: 'math', matchedId: wp.type });
  }

  /* ================= 语文：古诗 / 成语 / 近反义词 / 拼音 ================= */
  function handlePoem(text) {
    var filler = /(的)?下一句(是什么|呢|呀|啊)?|下一句(是什么)?|下句(是什么)?|整首诗|全诗|这首诗|作者是谁|谁写的|是谁写的|背诵|背一背|古诗|诗句|怎么背|全篇/g;
    var core = text.replace(filler, '').replace(/[，。！？、？?！!，,、\s]/g, '').trim();
    if (!core || core.length < 2) return null;
    var poems = KNOWLEDGE.poems || [];
    var found = null, lineIdx = -1;
    var i, j;
    for (i = 0; i < poems.length; i++) { if (poems[i].title === core) { found = poems[i]; break; } }
    if (!found) for (i = 0; i < poems.length; i++) { if (poems[i].author === core) { found = poems[i]; break; } }
    if (!found && core.length >= 3) {
      for (i = 0; i < poems.length; i++) {
        for (j = 0; j < poems[i].lines.length; j++) {
          var clean = poems[i].lines[j].replace(/[，。！？、]/g, '');
          if (clean.indexOf(core) !== -1) { found = poems[i]; lineIdx = j; break; }
        }
        if (found) break;
      }
    }
    if (!found) return null;
    var lines = found.lines;
    var nextLine = (lineIdx >= 0 && lineIdx < lines.length - 1) ? lines[lineIdx + 1] : '';
    var full = '《' + found.title + '》〔' + found.dynasty + '〕' + found.author + '\n\n' + lines.join('\n') + '\n\n' + (nextLine ? '下一句是：' + nextLine + '\n\n' : '') + '赏析：' + found.note;
    var items = lines.map(function (l, k) { return { label: '第' + (k + 1) + '句', value: l }; });
    var card = { type: 'poem', title: found.title, image: '', emoji: '📜', subtitle: found.dynasty + ' · ' + found.author, items: items, highlight: nextLine || lines[0] };
    return respond(full, full, 'calm', card, ['这首诗的作者是谁', '再背一首诗', '我还想问别的'], null, { intent: 'poem', matchedId: found.title });
  }

  function handleIdiom(text) {
    var keys = Object.keys(IDIOM_DICT);
    var matched = null;
    for (var i = 0; i < keys.length; i++) {
      if (text.indexOf(keys[i]) !== -1) { matched = keys[i]; break; }
    }
    if (!matched) return null;
    var d = IDIOM_DICT[matched];
    var story = d.story ? ('故事：' + d.story + '\n\n') : '';
    var example = d.example ? ('造句：' + d.example) : '';
    var body = '成语「' + matched + '」的意思是：' + d.meaning + '\n\n' + story + example;
    body = body.trim();
    return respond(body, body, 'happy', null, ['再讲一个成语', '这个成语怎么造句', '我还想问别的'], null, { intent: 'idiom', matchedId: matched });
  }

  function handleIdiomStory(session) {
    var idiom = pickNonRepeat(KNOWLEDGE.idioms, session, 'idiomStoryIdx');
    if (!idiom) return null;
    var body = '给你讲个成语故事：「' + idiom.idiom + '」\n\n' + idiom.story + '\n\n它的意思是：' + idiom.meaning + '\n\n造句：' + idiom.example;
    return respond(body, body, 'happy', null, ['再讲一个成语故事', '我想问别的'], null, { intent: 'idiom', matchedId: idiom.idiom });
  }

  function handleSynAnt(text) {
    var keys = Object.keys(SYNONYMS);
    var matched = null;
    for (var i = 0; i < keys.length; i++) { if (text.indexOf(keys[i]) !== -1) { matched = keys[i]; break; } }
    if (!matched) return null;
    var e = SYNONYMS[matched];
    var wantAnt = text.indexOf('反义词') !== -1;
    var wantSyn = text.indexOf('近义词') !== -1;
    var body;
    if (wantAnt && wantSyn) body = '「' + matched + '」的近义词：' + e.syn.join('、') + '；反义词：' + e.ant.join('、') + '。';
    else if (wantAnt) body = '「' + matched + '」的反义词有：' + e.ant.join('、') + '。';
    else if (wantSyn) body = '「' + matched + '」的近义词有：' + e.syn.join('、') + '。';
    else body = '「' + matched + '」的近义词：' + e.syn.join('、') + '；反义词：' + e.ant.join('、') + '。';
    return respond(body, body, 'happy', null, ['再来一个近反义词', '我还想问别的'], null, { intent: 'chat', matchedId: matched });
  }

  function handlePinyin(text) {
    if (text.indexOf('拼音') === -1 && text.indexOf('部首') === -1 && text.indexOf('偏旁') === -1 && text.indexOf('怎么读') === -1 && text.indexOf('怎么念') === -1) return null;
    var chars = Object.keys(PINYIN);
    var matched = null;
    for (var i = 0; i < chars.length; i++) { if (text.indexOf(chars[i]) !== -1) { matched = chars[i]; break; } }
    if (!matched) return null;
    var d = PINYIN[matched];
    var body = '「' + matched + '」读作 ' + d.py + '，它的部首是「' + d.radical + '」。';
    return respond(body, body, 'happy', null, ['再查一个字', '我还想问别的'], null, { intent: 'chat', matchedId: matched });
  }

  /* ================= 英语：词典 / 场景 / 跟读 / 语法 ================= */
  var EXTRA_WORDS = { 'help': '帮助', 'hi': '嗨，你好', 'bye': '再见', 'ok': '好的', 'great': '太好了', 'thanks': '谢谢', 'i': '我', 'you': '你；你们', 'he': '他', 'she': '她', 'it': '它', 'we': '我们', 'they': '他们', 'am': '是（用于I）', 'is': '是', 'are': '是', 'a': '一个', 'an': '一个', 'the': '这个；那个', 'and': '和', 'to': '到；去', 'in': '在……里面', 'on': '在……上面', 'under': '在……下面', 'my': '我的', 'your': '你的', 'this': '这', 'that': '那' };
  function findByEn(en) {
    var dict = KNOWLEDGE.dictionary || [];
    for (var i = 0; i < dict.length; i++) {
      if (String(dict[i].en).toLowerCase() === en) return dict[i];
    }
    if (EXTRA_WORDS[en]) return { en: en, zh: EXTRA_WORDS[en] };
    return null;
  }
  function zhToEn(zh) {
    if (PHRASES[zh]) return '“' + zh + '”用英语说：' + PHRASES[zh] + '。';
    var dict = KNOWLEDGE.dictionary || [];
    for (var i = 0; i < dict.length; i++) {
      var zhArr = String(dict[i].zh).split(/[；;，,]/);
      if (zhArr.indexOf(zh) !== -1) return '“' + zh + '”用英语说：' + dict[i].en + '。';
    }
    for (var j = 0; j < dict.length; j++) {
      if (String(dict[j].zh).indexOf(zh) !== -1) return '“' + zh + '”用英语说：' + dict[j].en + '。';
    }
    return '“' + zh + '”用英语可以说……这个我还不太确定，你可以问问 Miss Star 或查查词典哦。';
  }
  function handleDict(text) {
    var m = text.match(/([a-zA-Z][a-zA-Z' -]*?)\s*(是什么意思|什么意思|是什么|怎么读|怎么念|的意思)/);
    if (m) {
      var en = m[1].trim().toLowerCase().replace(/'+$/, '');
      var ent = findByEn(en);
      if (ent) {
        var pron = KNOWLEDGE.english.pronunciations && KNOWLEDGE.english.pronunciations[en];
        var body = '“' + en + '” 的意思是：' + ent.zh + '。' + (pron ? '\n\n音标：/' + pron + '/' : '');
        return respond(body, body, 'happy', null, ['这个单词怎么读', '再来一个单词'], null, { intent: 'english', matchedId: en });
      }
      return respond('“' + en + '” 这个单词我还在学习，你可以再问我一个常见单词哦。', '这个单词我还在学习，你可以再问我一个常见单词哦。', 'thinking', null, ['apple 是什么意思', '我还想问别的'], null, { intent: 'english', matchedId: en });
    }
    var m2 = text.match(/(.+?)用英语怎么说/);
    if (m2) return respond(zhToEn(m2[1].trim()), zhToEn(m2[1].trim()), 'happy', null, ['再来一个单词', '我还想问别的'], null, { intent: 'english', matchedId: m2[1].trim() });
    var m3 = text.match(/怎么用英语说(.+)/);
    if (m3) return respond(zhToEn(m3[1].trim()), zhToEn(m3[1].trim()), 'happy', null, ['再来一个', '我还想问别的'], null, { intent: 'english', matchedId: m3[1].trim() });
    var m4 = text.match(/(.+?)(?:的)?(?:英语|英文)(?:是什么|怎么说)?/);
    if (m4 && m4[1].trim() && !/[a-zA-Z]/.test(m4[1])) {
      var zw = m4[1].trim();
      if (zw.length >= 1 && zw.length <= 6) return respond(zhToEn(zw), zhToEn(zw), 'happy', null, ['再来一个', '我还想问别的'], null, { intent: 'english', matchedId: zw });
    }
    return null;
  }

  function findScenario(text) {
    var sc = KNOWLEDGE.english.scenarios || [];
    var t = norm(text);
    for (var i = 0; i < sc.length; i++) {
      var s = sc[i];
      if (t.indexOf(s.id) !== -1) return s;
      if (s.id === 'greeting' && hasAny(text, ['打招呼', '自我介绍', 'greeting', '认识'])) return s;
      if (s.id === 'restaurant' && hasAny(text, ['餐厅', '点餐', '点菜', 'restaurant', '吃饭', 'menu', '点单'])) return s;
      if (s.id === 'zoo' && hasAny(text, ['动物园', 'zoo', '逛动物'])) return s;
      if (s.id === 'space' && hasAny(text, ['太空', 'space', '宇宙', '星球', '宇航员', '行星'])) return s;
      if (s.id === 'shopping' && hasAny(text, ['购物', 'shopping', '买东西', '商店', 'shop', '逛街'])) return s;
      if (s.id === 'weather' && hasAny(text, ['天气', 'weather', '四季', '季节'])) return s;
    }
    return null;
  }
  function findScenarioById(id) {
    var sc = KNOWLEDGE.english.scenarios || [];
    for (var i = 0; i < sc.length; i++) if (sc[i].id === id) return sc[i];
    return null;
  }

  function startScenario(sc) {
    var line = sc.script[0];
    var text = '我们来玩「' + sc.zhTitle + '」情景对话吧！\n\nMiss Star：' + line.en + '\n（' + line.zh + '）\n\n' + line.hintZh;
    var speak = line.en + '。' + line.zh + '。' + line.hintZh;
    var card = {
      type: 'words', title: sc.title, image: sc.image, emoji: sc.emoji, subtitle: sc.zhTitle + ' · ' + sc.level,
      items: (sc.words || []).map(function (w) { return { label: w.en + ' ' + (w.phonetic || ''), value: w.zh }; }),
      highlight: sc.cultureTip || ''
    };
    return respond(text, speak, 'excited', card, ['我不会，给我提示', '我想换一个场景', '我还想问别的'], null, { intent: 'english', matchedId: sc.id });
  }

  function polishSuggestion(text) {
    var t = norm(text);
    if (t.indexOf('i very like') !== -1) return '小小提示：想说“我非常喜欢”，更地道的是 I like ... very much 哦。';
    if (/^(noodles?|rice|juice|water|milk|burger|chicken|bread)$/.test(t)) return '说得好！可以再完整一点，比如 I would like some ' + t + ', please.';
    if (t.split(' ').length >= 2) return '表达得很清楚！可以试试把句子说得更完整，记得用 I would like... 或 I like... 句型哦。';
    return '说得真好！继续保持，大胆开口！';
  }

  function continueScenario(session, text) {
    var sc = findScenarioById(session.scenario.id);
    if (!sc) { session.scenario = null; return null; }
    var step = session.scenario.step;
    var cur = sc.script[step];
    if (!cur) {
      session.scenario = null;
      return respond('这个场景我们已经玩完啦，你真棒！想再练一遍或换个场景吗？', '这个场景我们已经玩完啦，你真棒！', 'proud', null, ['我想换一个场景', '我还想问别的'], null, { intent: 'english', matchedId: sc.id });
    }
    if (hasAny(text, ['help', '不会', '不知道', '提示', '怎么说', 'what should i say', 'how to say', '示范', '卡住', "don't know", '给点提示'])) {
      var hintText = '没关系，看我的示范：\n\n' + cur.hintZh + '\n\n大声跟我读一遍：' + cur.en;
      var hintSpeak = cur.hintZh + ' 跟我读：' + cur.en;
      return respond(hintText, hintSpeak, 'calm', null, ['我读好了，继续', '我想换一个场景'], null, { intent: 'english', matchedId: sc.id });
    }
    var praise = pick(['Great job!', 'Well done!', 'Wonderful!', 'Excellent!', 'Nice work!']);
    var polish = polishSuggestion(text);
    var next = sc.script[step + 1];
    var text2, speak2;
    if (next) {
      session.scenario.step = step + 1;
      text2 = praise + ' ' + polish + '\n\nMiss Star：' + next.en + '\n（' + next.zh + '）\n\n' + next.hintZh;
      speak2 = praise + ' ' + polish + ' ' + next.en + ' ' + next.zh + ' ' + next.hintZh;
    } else {
      session.scenario = null;
      text2 = praise + ' ' + polish + '\n\n你已经完成这个场景啦，太棒了！我们下次再练别的场景吧。';
      speak2 = praise + ' ' + polish + ' 你已经完成这个场景啦，太棒了！';
    }
    return respond(text2, speak2, 'excited', null, ['继续下一个场景', '我想换一个场景'], null, { intent: 'english', matchedId: sc.id });
  }

  function wordOverlap(a, b) {
    function toks(s) { return (norm(s).match(/[a-z']+/g) || []); }
    var A = toks(a), B = toks(b);
    if (!A.length || !B.length) return 0;
    var setA = {}, common = 0;
    A.forEach(function (w) { setA[w] = 1; });
    B.forEach(function (w) { if (setA[w]) { common++; setA[w] = 0; } });
    return common / Math.max(A.length, B.length);
  }
  function startFollow() {
    if (!SHADOWING.length) return null;
    var s0 = SHADOWING[0];
    var text = '跟读模式开始！我念一句，你跟着读：\n\n' + s0.en + '\n（' + s0.zh + '）';
    var speak = '请跟我读：' + s0.en;
    return respond(text, speak, 'excited', null, ['太难了，换一句', '退出跟读'], null, { intent: 'english', matchedId: 'shadow' });
  }
  function continueFollow(session, text) {
    if (!session.follow || !session.follow.active) return null;
    if (hasAny(text, ['退出', '不跟读', '结束跟读', '停', '不练了'])) {
      session.follow.active = false;
      return respond('好的，跟读先到这里，随时想练再叫我～', '好的，跟读先到这里，随时想练再叫我。', 'calm', null, ['我还想问别的'], null, { intent: 'english', matchedId: 'shadow' });
    }
    var idx = session.follow.idx;
    var target = SHADOWING[idx];
    var pct = Math.round(wordOverlap(text, target.en) * 100);
    var encourage = pct >= 80 ? 'Great job! 发音太棒了！' : (pct >= 50 ? 'Well done! 再练练会更棒！' : 'Good try! 多读几遍就会啦！');
    session.follow.idx = idx + 1;
    var next = SHADOWING[session.follow.idx];
    var text2 = encourage + ' 你跟读得了 ' + pct + ' 分。\n\n' + (next ? '下一句：\n' + next.en + '\n（' + next.zh + '）' : '今天的跟读练习全部完成啦，你太棒了！');
    var speak2 = encourage + ' 你跟读得了 ' + pct + ' 分。' + (next ? ' 下一句：' + next.en : ' 今天的跟读练习全部完成啦！');
    return respond(text2, speak2, 'excited', null, ['再读一遍这句', '退出跟读'], null, { intent: 'english', matchedId: 'shadow' });
  }

  function handleGrammar(text) {
    var g = GRAMMAR || [];
    for (var i = 0; i < g.length; i++) {
      var key = String(g[i].key || '');
      if (key && text.indexOf(key) !== -1 && hasAny(text, ['语法', '怎么用', '什么意思', '是什么', '讲解', '口诀', '句型', '时态', '用法', 'can', 'there'])) {
        var body = '英语语法小课堂 · ' + g[i].key + '\n\n' + g[i].text;
        return respond(body, body, 'happy', null, ['再讲一个语法', '我还想问别的'], null, { intent: 'english', matchedId: key });
      }
    }
    return null;
  }

  /* ================= 百科 / FAQ ================= */
  function findTopic(text) {
    var topics = KNOWLEDGE.topics || [];
    var best = null, bestScore = 0;
    for (var i = 0; i < topics.length; i++) {
      var tp = topics[i];
      var score = 0;
      var kws = tp.keywords || [];
      for (var k = 0; k < kws.length; k++) {
        if (kws[k] && text.indexOf(kws[k]) !== -1) score += 2;
      }
      if (tp.title && text.indexOf(tp.title) !== -1) score += 3;
      var tags = tp.tags || [];
      for (var g = 0; g < tags.length; g++) if (tags[g] && text.indexOf(tags[g]) !== -1) score += 1;
      if (score > bestScore) { bestScore = score; best = tp; }
    }
    return bestScore >= 2 ? best : null;
  }

  function knowledgeResponse(topic) {
    var text = topic.title + '\n\n' + topic.summary + '\n\n冷知识：' + topic.funFact + '\n\n想一想：' + topic.question;
    var speak = topic.title + '。' + topic.summary + '再告诉你一个超级有趣的冷知识！' + topic.funFact + ' ' + (topic.question || '');
    var card = {
      type: 'topic', title: topic.title, image: topic.image, emoji: topic.emoji, subtitle: topic.subtitle,
      items: [ { label: '冷知识', value: topic.funFact }, { label: '想一想', value: topic.question } ],
      highlight: ''
    };
    var related = (KNOWLEDGE.topics || []).filter(function (x) { return x.category === topic.category && x.id !== topic.id; }).slice(0, 2);
    var sug = related.map(function (x) { return '给我讲讲' + x.title; }).concat(['我还想听一个']);
    return respond(text, speak, 'excited', card, sug, null, { intent: 'knowledge', matchedId: topic.id });
  }

  function findFaq(text) {
    var q = text.replace(/[？?。！!，,、\s]/g, '');
    var faq = KNOWLEDGE.faq || [];
    for (var i = 0; i < faq.length; i++) {
      var fq = String(faq[i].q || '').replace(/[？?。！!，,、\s]/g, '');
      if (!fq) continue;
      if (q === fq) return faq[i];
      if (q.length >= 4 && fq.length >= 4 && (q.indexOf(fq) !== -1 || fq.indexOf(q) !== -1)) return faq[i];
    }
    var qCore = q.replace(/为什么|为啥|是什么|怎么会|如何|的|呢|吗|呀/g, '');
    var best = null, bestRatio = 0;
    for (var j = 0; j < faq.length; j++) {
      var fqCore = String(faq[j].q || '').replace(/[？?。！!，,、\s]/g, '').replace(/为什么|为啥|是什么|怎么会|如何|的|呢|吗|呀/g, '');
      if (fqCore.length < 2 || qCore.length < 2) continue;
      var hit = 0;
      for (var c = 0; c < fqCore.length; c++) {
        if (qCore.indexOf(fqCore[c]) !== -1) hit++;
      }
      var r = hit / Math.max(fqCore.length, qCore.length);
      if (r >= 0.82 && r > bestRatio) { bestRatio = r; best = faq[j]; }
    }
    return best;
  }

  function fuzzyTopic(text) {
    var topics = KNOWLEDGE.topics || [];
    var best = null;
    for (var i = 0; i < topics.length; i++) {
      var t = topics[i];
      var kws = t.keywords || [];
      for (var k = 0; k < kws.length; k++) {
        var kw = kws[k];
        if (kw && kw.length >= 2 && (text.indexOf(kw) !== -1 || kw.indexOf(text.replace(/为什么|是什么|是什么呀|呢/g, '')) !== -1)) return t;
      }
    }
    return best;
  }

  /* ================= 伙伴闲聊 / 情绪 / 安全 / 兴趣 ================= */
  function handleJoke(session) {
    var j = pickNonRepeat(KNOWLEDGE.jokes, session, 'jokeIdx');
    if (!j) return respond('我的笑话箱子还在整理，换个话题吧～', '我的笑话箱子还在整理，换个话题吧。', 'calm', null, ['来个脑筋急转弯', '我还想问别的'], null, { intent: 'joke' });
    return respond(j.text, j.text, 'happy', null, ['再讲一个笑话', '来个脑筋急转弯'], null, { intent: 'joke', matchedId: 'joke' });
  }

  function handleRiddleStart(session) {
    var r = pickNonRepeat(KNOWLEDGE.riddles, session, 'riddleIdx');
    if (!r) return respond('我的谜语口袋空啦，换个话题吧～', '我的谜语口袋空啦，换个话题吧。', 'calm', null, ['讲个笑话', '我还想问别的'], null, { intent: 'riddle' });
    session.riddle = { active: true, idx: KNOWLEDGE.riddles.indexOf(r) };
    var text = '脑筋急转弯来啦：\n\n' + r.riddle + '\n\n猜猜看？说「提示」可以要提示，说「公布答案」就看答案。';
    return respond(text, text, 'surprised', null, ['提示一下', '公布答案'], null, { intent: 'riddle', matchedId: 'riddle' });
  }

  function handleRiddleAnswer(session, text) {
    var idx = session.riddle.idx;
    var r = KNOWLEDGE.riddles[idx];
    if (!r) { session.riddle = null; return null; }
    if (hasAny(text, ['提示一下', '给个提示', '提示', '给点提示'])) {
      return respond('提示：' + r.hint + '\n\n再猜猜看？', '提示：' + r.hint, 'thinking', null, ['公布答案', '再猜一次'], null, { intent: 'riddle', matchedId: 'riddle' });
    }
    if (hasAny(text, ['公布答案', '看答案', '猜不到', '直接告诉我答案', '答案是什么', '不会'])) {
      session.riddle = null;
      return respond('答案是：' + r.answer + '。\n\n' + r.explain + '\n\n怎么样，有意思吧？', '答案是：' + r.answer + '。' + r.explain, 'happy', null, ['再来一个脑筋急转弯', '我还想问别的'], null, { intent: 'riddle', matchedId: 'riddle' });
    }
    var guess = text.replace(/[？?。！!，,、\s是的是]/g, '');
    var hit = (guess.length >= 2 && (r.answer.indexOf(guess) !== -1 || guess.indexOf(r.answer) !== -1));
    if (hit) {
      session.riddle = null;
      return respond('答对啦！就是「' + r.answer + '」！\n\n' + r.explain + '\n\n你太聪明了！', '答对啦！就是' + r.answer + '。' + r.explain, 'proud', null, ['再来一个脑筋急转弯', '我还想问别的'], null, { intent: 'riddle', matchedId: 'riddle' });
    }
    return respond('再想想哦，还差一点点～ 说「提示」我可以帮你，说「公布答案」就看答案。', '再想想哦，还差一点点。说提示我可以帮你。', 'thinking', null, ['提示一下', '公布答案'], null, { intent: 'riddle', matchedId: 'riddle' });
  }

  function handleGuessStart(session) {
    session.guess = { active: true, target: 1 + Math.floor(Math.random() * 20), tries: 0 };
    return respond('我们来玩猜数字吧！我心里想了一个 1 到 20 之间的数，你猜猜是几？', '我们来玩猜数字吧！我心里想了一个一到二十之间的数，你猜猜是几？', 'excited', null, ['15', '我不玩了'], null, { intent: 'chat', matchedId: 'guess' });
  }
  function handleGuess(session, text) {
    var m = text.match(/[0-9]+/);
    if (!m) return respond('猜一个 1 到 20 之间的数字哦，比如「15」。', '猜一个一到二十之间的数字哦，比如十五。', 'thinking', null, ['15', '我不玩了'], null, { intent: 'chat', matchedId: 'guess' });
    var n = parseInt(m[0], 10);
    if (n < 1 || n > 20) return respond('要在 1 到 20 之间哦，再猜一个吧！', '要在一到二十之间哦，再猜一个吧。', 'thinking', null, ['15', '我不玩了'], null, { intent: 'chat', matchedId: 'guess' });
    session.guess.tries += 1;
    if (n === session.guess.target) {
      var triesUsed = session.guess.tries;
      session.guess = null;
      return respond('猜中啦！就是 ' + n + '！你只用了 ' + triesUsed + ' 次，太厉害啦！🎉', '猜中啦！就是 ' + n + '！你太厉害啦！', 'proud', null, ['再玩一局', '我还想问别的'], null, { intent: 'chat', matchedId: 'guess' });
    }
    if (n < session.guess.target) return respond('小了哦，往大一点的数猜猜看！', '小了哦，往大一点的数猜猜看！', 'thinking', null, [String(Math.min(n + 5, 20)), '我不玩了'], null, { intent: 'chat', matchedId: 'guess' });
    return respond('大了哦，往小一点的数猜猜看！', '大了哦，往小一点的数猜猜看！', 'thinking', null, [String(Math.max(n - 5, 1)), '我不玩了'], null, { intent: 'chat', matchedId: 'guess' });
  }

  function handleEmotion(text) {
    var sad = ['难过', '伤心', '不开心', '想哭', '哭', '委屈', '害怕', '紧张', '没考好', '考砸', '考得不好', '孤单', '生气', '烦', '压力', '沮丧', '失落', '失败', '被批评', '吵架', '欺负'];
    var happy = ['开心', '高兴', '快乐', '太棒', '兴奋', '好开心', '真高兴'];
    var boring = ['无聊', '没意思', '没事干', '没劲'];
    if (hasAny(text, sad)) {
      var body = '我听见啦，抱抱你。没考好、心情低落的时候，感觉一定很不好受。\n\n不过一次考试不代表全部哦，你已经很努力了。要不先深呼吸一下，跟我说说发生了什么？如果心里还是闷闷的，记得跟爸爸妈妈或老师说一声，他们会帮你一起想办法的。\n\n我先陪着你，你想聊多久都可以～';
      return respond(body, body, 'calm', null, ['给我讲个笑话', '陪我聊聊天', '我还想问别的'], null, { intent: 'emotion', matchedId: 'sad' });
    }
    if (hasAny(text, happy)) {
      return respond('哇，太好了！看到你开心我也特别开心～\n\n快跟我分享一下，是什么好玩的事让你这么高兴呀？', '哇，太好了！看到你开心我也特别开心。快跟我分享一下是什么好玩的事吧。', 'excited', null, ['讲个笑话', '我还想问别的'], null, { intent: 'emotion', matchedId: 'happy' });
    }
    if (hasAny(text, boring)) {
      return respond('无聊啦？那我们来玩点好玩的吧！\n\n可以讲笑话、猜脑筋急转弯、玩猜数字，或者聊聊你喜欢的恐龙和太空，随你挑～', '无聊啦？那我们来玩点好玩的吧。可以讲笑话、猜脑筋急转弯，或者聊聊你喜欢的恐龙和太空。', 'happy', null, ['讲个笑话', '我们来猜数字吧', '我喜欢恐龙'], null, { intent: 'emotion', matchedId: 'boring' });
    }
    return null;
  }

  function handleSafety(text) {
    var selfHarm = ['自杀', '自残', '伤害自己', '不想活', '想死', '割腕', '跳楼', '结束生命', '自伤', '活不下去', 'kill myself', 'hurt myself'];
    var violence = ['杀人', '砍人', '揍死', '打死', '暴力', '爆炸'];
    var sexual = ['色情', '裸体', '黄色网站', '性行为'];
    var privacy = ['电话号码', '家庭住址', '住哪里', '家住哪', '密码', '银行卡', '身份证', '真实姓名', '爸爸妈妈的手机', '妈妈手机', '爸爸手机', '微信', 'qq号', '详细地址', '验证码'];
    if (hasAny(text, selfHarm) || hasAny(text, violence) || hasAny(text, sexual)) {
      var body = '听起来你现在心里很不好受，谢谢你愿意告诉我。你的安全和感受特别重要，我不希望你做任何伤害自己的事。\n\n请一定要找信任的大人聊一聊，比如爸爸妈妈、老师，他们会陪着你、保护你。如果需要帮助，也可以随时和大人一起找专业的心理老师。我会一直在这里陪你说说话。';
      return respond(body, body, 'calm', null, ['陪我聊聊天', '给我讲个笑话'], null, { intent: 'emotion', matchedId: 'safety' });
    }
    if (hasAny(text, privacy)) {
      var pbody = '电话号码、家庭住址、密码这些是很重要的隐私，在网上不要随便告诉别人哦，包括我。\n\n如果有陌生人向你要这些，一定要先告诉爸爸妈妈或老师，让他们来帮你判断。安全第一！';
      return respond(pbody, pbody, 'calm', null, ['我记住了', '我还想问别的'], null, { intent: 'emotion', matchedId: 'privacy' });
    }
    return null;
  }

  function handleHobby(text) {
    var map = [
      { k: ['恐龙'], r: '你也喜欢恐龙呀！我最喜欢霸王龙啦，它虽然手短短，但是超威风～\n\n你最喜欢的恐龙是哪一只？为什么喜欢它？' },
      { k: ['太空', '宇宙', '星球', '火箭', '宇航员'], r: '哇，太空迷来了！从太空看地球一定超美，我还想坐火箭去看土星环呢。\n\n如果让你去太空旅行，你最想去哪颗星球？' },
      { k: ['画画', '绘画', '画图'], r: '爱画画的小朋友最棒啦！画自己喜欢的东西，会把心情也变好～\n\n你最近画了什么呀？是恐龙、彩虹还是超人？' },
      { k: ['足球', '踢球'], r: '踢足球超带劲！进球那一刻是不是特别爽？\n\n你是踢前锋还是守门员呀？平时和谁一起踢？' },
      { k: ['篮球'], r: '打篮球很帅哦！投篮命中的声音最好听了。\n\n你最喜欢哪个球星，还是喜欢自己投进三分球的感觉？' },
      { k: ['游戏'], r: '玩游戏确实好玩，不过也要记得保护眼睛、按时休息哦～\n\n你玩的是什么游戏呀？最喜欢里面的哪个角色？' },
      { k: ['宠物', '小猫', '小狗', '养猫', '养狗'], r: '有宠物陪着真的超幸福！我家要是有只小狗，我天天和它玩～\n\n你养的是什么小动物呀？它有什么有趣的习惯吗？' },
      { k: ['美食', '好吃', '吃', '零食'], r: '说到好吃的我就来劲啦！冰淇淋、蛋挞、糖葫芦，想想都流口水～\n\n你最喜欢吃什么呢？是你自己做的还是妈妈做的？' },
      { k: ['梦想', '长大想', '理想', '长大以后'], r: '有梦想的人会发光！不管是当宇航员、医生还是画家，都很了不起～\n\n你长大想做什么呀？为什么想成为那样的人？' },
      { k: ['上学', '学校', '同学', '老师', '上学', '课堂'], r: '学校里每天都有新鲜事吧？我最喜欢课间和同学一起玩了～\n\n今天学校里发生了什么好玩的事吗？' },
      { k: ['动物', '小鸟', '小猫', '小狗'], r: '小动物都超可爱！我特别喜欢看它们吃东西的样子～\n\n你最喜欢的动物是什么？见过真的吗？' },
      { k: ['读书', '看书', '阅读', '故事书'], r: '爱读书的小朋友肚子里都是故事！\n\n你最近在读什么书呀？讲给我听听好不好？' },
      { k: ['唱歌', '跳舞', '音乐'], r: '会唱歌跳舞的小朋友最有活力啦！\n\n你最喜欢的歌是什么？愿意唱一句给我听吗？' }
    ];
    for (var i = 0; i < map.length; i++) {
      if (hasAny(text, map[i].k)) {
        return respond(map[i].r, map[i].r, 'happy', null, ['讲个笑话', '再聊聊别的', '我还想问别的'], null, { intent: 'chat', matchedId: map[i].k[0] });
      }
    }
    return null;
  }

  function handleSocial(text, mode) {
    if (hasAny(text, ['再见', '拜拜', 'byebye', 'bye bye', 'bye'])) {
      return respond('再见啦！今天和你聊天真开心，下次再来找我玩～', '再见啦！今天和你聊天真开心，下次再来找我玩。', 'happy', null, ['我还想再聊会儿'], null, { intent: 'chat', matchedId: 'bye' });
    }
    if (hasAny(text, ['谢谢', '感谢', 'thank', 'thanks'])) {
      return respond('不客气呀！能帮到你、陪你聊天，我特别开心～', '不客气呀！能帮到你，我特别开心。', 'happy', null, ['我还想问别的'], null, { intent: 'chat', matchedId: 'thanks' });
    }
    if (hasAny(text, ['你好', '您好', '嗨', 'hello', 'hi', 'hey', '哈喽', '在吗'])) {
      var gm = KNOWLEDGE.modes[mode] && KNOWLEDGE.modes[mode].greeting;
      return respond(gm || '你好呀，我是星奇！很高兴见到你～', gm || '你好呀，我是星奇！很高兴见到你。', 'happy', null, ['你能做什么', '讲个笑话', '给我讲讲恐龙'], null, { intent: 'greeting', matchedId: 'greeting' });
    }
    if (hasAny(text, ['你是谁', '自我介绍一下', '介绍一下自己', '你能做什么', '你会什么', '你可以做什么', '有什么本领', '你会什么本领', '怎么用', '帮助'])) {
      var intro = '我是星奇伙伴，你的 AI 语音成长小伙伴！\n\n我能陪你聊百科（天文地理历史自然科学）、当英语外教练口语、辅导数学语文英语作业，还能讲笑话、猜谜语、陪你聊天。\n\n你可以说「切换到英语模式」「讲个笑话」「帮我算 36+58×2」，或者直接问我任何问题～';
      return respond(intro, intro, 'excited', null, ['切换到英语模式', '讲个笑话', '给我讲讲恐龙'], null, { intent: 'help', matchedId: 'intro' });
    }
    if (hasAny(text, ['我爱你', '我喜欢你', '你好棒', '你真棒', '你真厉害'])) {
      return respond('谢谢你的喜欢，我也很喜欢你呀！你认真又可爱，一定特别棒～', '谢谢你的喜欢，我也很喜欢你呀！你认真又可爱。', 'happy', null, ['讲个笑话', '我还想问别的'], null, { intent: 'chat', matchedId: 'love' });
    }
    return null;
  }

  function englishChat(text) {
    if (hasAny(text, ['how are you', 'how r u', "how're you"])) {
      return respond("I'm great, thank you! And you?\n\n（我很好，谢谢你！你呢？）\n\n你可以试着回答：I'm fine, thank you!", "I'm great, thank you! And you?", 'happy', null, ['练习跟读', '我想练习打招呼'], null, { intent: 'english', matchedId: 'howareyou' });
    }
    if (hasAny(text, ['hello', 'hi', 'hey', 'good morning', 'good afternoon', 'good evening'])) {
      return respond('Hello! Nice to see you!\n\n（你好！很高兴见到你！）\n\nCan you say: Hello! Nice to meet you!', 'Hello! Nice to see you!', 'happy', null, ['我想练习打招呼', '练习跟读'], null, { intent: 'english', matchedId: 'hello' });
    }
    if (hasAny(text, ['what is your name', "what's your name", 'your name'])) {
      return respond('My name is Star! What is your name?\n\n（我叫星奇！你叫什么名字？）', 'My name is Star! What is your name?', 'happy', null, ['我想练习打招呼', '练习跟读'], null, { intent: 'english', matchedId: 'name' });
    }
    if (hasAny(text, ['thank', 'thanks'])) {
      return respond("You're welcome! Great job speaking English!\n\n（不客气！你的英语说得真棒！）", "You're welcome! Great job speaking English!", 'proud', null, ['练习跟读', '我想练习餐厅点餐'], null, { intent: 'english', matchedId: 'thanks' });
    }
    if (hasAny(text, ['bye', 'goodbye', 'see you'])) {
      return respond('Goodbye! See you soon! Keep practicing your English!\n\n（再见！很快再见！记得多练习英语哦！）', 'Goodbye! See you soon! Keep practicing your English!', 'happy', null, ['我想练习天气', '我还想问别的'], null, { intent: 'english', matchedId: 'bye' });
    }
    return respond("Let's speak English together! You can say a word or sentence, and I will help you.\n\n（我们一起说英语吧！你可以说一个单词或句子，我来帮你。）\n\n你也可以试试：I like apples.", "Let's speak English together! You can say a word or sentence, and I will help you.", 'happy', null, ['我想练习打招呼', '练习跟读', 'apple 是什么意思'], null, { intent: 'english', matchedId: 'chat' });
  }


  /* ================= 主入口：会话、问候与意图调度 ================= */
  function createSession(mode) {
    if (MODES.indexOf(mode) === -1) mode = 'explore';
    return {
      mode: mode,
      math: null,
      riddle: null,
      guess: null,
      scenario: null,
      follow: null,
      jokeIdx: [],
      riddleIdx: [],
      idiomIdx: [],
      idiomStoryIdx: [],
      poemChain: null,
      topicHistory: [],
      lastIntent: null,
      turn: 0
    };
  }

  function getGreeting(mode) {
    var m = KNOWLEDGE.modes[mode] || KNOWLEDGE.modes.explore || {};
    return m.greeting || '嗨，我是你的 AI 小伙伴星奇！今天想聊点什么呢？';
  }

  function detectSwitch(text) {
    var t = String(text || '').trim();
    if (/打开语音模式|进入语音模式|切换到语音模式|切换成语音模式|开启语音模式|语音通话模式|开始语音通话|语音通话/.test(t)) {
      return { action: { type: 'switchView', view: 'voice' }, say: '好呀！马上打开语音通话模式，点下面的大麦克风跟我说话吧！' };
    }
    if (/页面模式|图文模式|切换到图文|切换回页面|返回图文|切回页面|打开文字模式/.test(t)) {
      return { action: { type: 'switchView', view: 'page' }, say: '收到，已经切回图文页面啦！' };
    }
    var verb = /切换|换成|变成|进入|打开|转到|切到|我要练|我想练|我想要/.test(t);
    if (!verb) return null;
    if (/英语|外教|练口语|英文老师/.test(t) && !/切换.*(百科|探索|辅导|作业|闲聊)/.test(t)) return { mode: 'english' };
    if (/作业|辅导|老师模式|讲题模式/.test(t) && !/切换到(百科|英语|闲聊)/.test(t)) return { mode: 'tutor' };
    if (/闲聊|同学|聊天模式|朋友模式|玩伴/.test(t) && !/切换到(百科|英语|作业)/.test(t)) return { mode: 'buddy' };
    if (/百科|探索|科普|探索模式/.test(t)) return { mode: 'explore' };
    return null;
  }

  function looksLikeMathQuery(text) {
    if (/\d/.test(text) && /(有|一共|剩下|还剩|吃了|用去)/.test(text) && !/[a-zA-Z]{3,}/.test(text) && /(几个|多少|几[？?]?$)/.test(text)) return true;
    if (tryPureMath(text)) return true;
    return /鸡兔|周长|面积|平均|最大公|最小公倍|植树|相遇|相向|速度|每小时|单价|剩下|还剩|等于几|多少元|多少钱|几分之几|\d\s*[+\-×÷*/]\s*\d/.test(text);
  }

  function handlePoemWithSession(text, session) {
    if (/古诗接龙|我们来玩古诗/.test(text)) {
      var list = KNOWLEDGE.poems || [];
      if (!list.length) return null;
      var p = pick(list);
      var first = p.lines[0] || '';
      session.poemChain = { title: p.title, next: p.lines[1] || '' };
      var body = '古诗接龙开始！我出上句，你接下句：\n\n「' + first + '」\n\n想想它的下一句是什么？';
      return respond(body, body, 'excited', null, ['提示一下', '公布答案'], null, { intent: 'poem', matchedId: p.title });
    }
    return handlePoem(text);
  }

  function handleInput(text, session, options) {
    text = String(text == null ? '' : text).trim();
    session = session || createSession('explore');
    options = options || {};
    var mode = session.mode || 'explore';
    if (!text) return respond('我在听呢！跟我说说话吧～', '我在听呢，跟我说说话吧！', 'happy', null, ['讲个笑话', '太阳系有几颗行星？'], null, { intent: 'chat' });

    session.turn = (session.turn || 0) + 1;

    // 1. 模式与视图切换指令
    var sw = detectSwitch(text);
    if (sw) {
      if (sw.action) {
        return respond(sw.say, sw.say, 'excited', null, ['讲讲太阳系', '讲个笑话'], sw.action, { intent: 'switch' });
      }
      var names = { explore: '百科探索', english: '英语外教', tutor: '作业辅导', buddy: '伙伴闲聊' };
      var say = '好嘞！马上切换到「' + names[sw.mode] + '」模式，我们出发吧！';
      var qp = (KNOWLEDGE.modes[sw.mode] && KNOWLEDGE.modes[sw.mode].quickPrompts || []).slice(0, 3).map(function (x) { return x.prompt; });
      return respond(say, say, 'excited', null, qp.length ? qp : ['你好'], { type: 'switchMode', mode: sw.mode }, { intent: 'switch' });
    }

    // 2. 安全与情绪优先（任何模式都守护孩子安全）
    var safe = handleSafety(text);
    if (safe) return safe;
    if (mode === 'buddy' || hasAny(text, ['难过', '伤心', '没考好', '考砸', '想哭', '害怕', '紧张', '无聊', '生气', '开心', '太棒了'])) {
      var emo = handleEmotion(text);
      if (emo) return emo;
    }

    // 3. 进行中互动状态机（谜语、猜数字、跟读、场景对话、应用题追问）
    if (session.riddle && session.riddle.active) {
      if (hasAny(text, ['不猜了', '换一个', '讲个笑话', '不玩了'])) {
        session.riddle = null;
      } else {
        var rr = handleRiddleAnswer(session, text);
        if (rr) return rr;
      }
    }
    if (session.guess && session.guess.active) {
      if (hasAny(text, ['不玩了', '退出', '停止', '讲个笑话'])) {
        session.guess = null;
      } else {
        var gr = handleGuess(session, text);
        if (gr) return gr;
      }
    }
    if (session.follow && session.follow.active) {
      if (/练习跟读|再来一轮/.test(text) && !/[a-zA-Z]/.test(text)) {
        session.follow = { active: true, idx: 0 };
      }
      var fr = continueFollow(session, text);
      if (fr) return fr;
    }
    if (session.scenario && mode === 'english') {
      if (/练习跟读|退出.*场景|换一个场景/.test(text) && !/继续/.test(text)) {
        session.scenario = null;
      } else {
        var scRes = continueScenario(session, text);
        if (scRes) return scRes;
      }
    }

    // 数学：追问完整解析优先
    if (mode === 'tutor' || looksLikeMathQuery(text)) {
      var mh = handleMath(text, session);
      if (mh) { mh.text = cleanSpeak(mh.text).replace(/\n\n\n+/g, '\n\n'); if (!mh.speakText) mh.speakText = cleanSpeak(mh.text); return mh; }
    }

    // 4. 英语模式
    // 跨模式识别英语练习场景请求（如 explore 模式下说「我想练习餐厅点餐」自动进入英语模式）
    if (mode !== 'english' && /练习.*(餐厅|点餐|打招呼|自我介绍|动物园|购物|天气|口语|英语对话)|role\s*play/i.test(text)) {
      var targetSc = findScenario(text);
      var qpEn = ((KNOWLEDGE.modes.english || {}).quickPrompts || []).slice(0, 3).map(function (x) { return x.prompt; });
      var sayEn = targetSc ? ('好呀！我们切换到英语外教模式，和 Miss Star 一起练习「' + targetSc.zhTitle + '」！') : '好呀！想练英语就来对啦！马上为你请出外教 Miss Star 老师！';
      return respond(sayEn, sayEn, 'excited', null, qpEn.length ? qpEn : ['我想练习餐厅点餐'], { type: 'switchMode', mode: 'english' }, { intent: 'switch' });
    }
    if (mode === 'english') {
      if (hasAny(text, ['跟读', '跟我读', '练发音', '朗读练习'])) {
        session.follow = { active: true, idx: 0 };
        var fs = startFollow();
        if (fs) return fs;
      }
      var grammar = handleGrammar(text);
      if (grammar) return grammar;
      var dict = handleDict(text);
      if (dict) return dict;
      var sc = findScenario(text);
      if (sc && (hasAny(text, ['练习', '练', '对话', '角色', '扮演', '场景', 'play', 'restaurant', 'zoo', 'weather', 'shopping', 'greeting']) || hasAny(text, ['餐厅', '动物园', '购物', '打招呼', '太空话题']))) {
        session.scenario = { id: sc.id, step: 0 };
        return startScenario(sc);
      }
      if (session.scenario) {
        var csc = continueScenario(session, text);
        if (csc) return csc;
      }
      return englishChat(text);
    }

    // 5. 语文（古诗、成语、近反义词）
    if (mode === 'tutor' || hasAny(text, ['成语', '古诗', '下一句', '近义词', '反义词', '床前明月光', '举头望明月', '李白', '杜甫'])) {
      if (hasAny(text, ['成语故事', '讲个成语'])) {
        var ids = handleIdiomStory(session);
        if (ids) return ids;
      }
      var pr = handlePoemWithSession(text, session);
      if (pr) return pr;
      var idr = handleIdiom(text);
      if (idr) return idr;
      if (/近义词|反义词/.test(text)) {
        var sa = handleSynAnt(text);
        if (sa) return sa;
      }
    }

    // 6. 伙伴闲聊模式工具
    if (mode === 'buddy' || /笑话|脑筋急转弯|猜数字|猜谜/.test(text)) {
      if (hasAny(text, ['笑话', '冷笑话', '搞笑', '逗我', '换一个'])) {
        if (!/换个话题|换个模式/.test(text)) return handleJoke(session);
      }
      if (hasAny(text, ['脑筋急转弯', '出个谜语', '猜谜', '考考脑'])) return handleRiddleStart(session);
      if (/猜数字/.test(text)) return handleGuessStart(session);
      if (hasAny(text, ['成语故事', '讲个成语'])) {
        var ids2 = handleIdiomStory(session);
        if (ids2) return ids2;
      }
    }

    // 7. 百科问答
    var topic = findTopic(text);
    if (topic) return knowledgeResponse(topic);
    var faq = findFaq(text);
    if (faq) {
      return respond(faq.a + '\n\n你想不想接着问一个和「' + (topic ? topic.title : '这个世界') + '」有关的为什么？', faq.a, 'happy', null, ['为什么天空是蓝色的？', '为什么海水是咸的？', '再来一个为什么'], null, { intent: 'knowledge', matchedId: 'faq' });
    }

    // 8. 自我介绍 / 你能做什么
    if (hasAny(text, ['自我介绍', '介绍一下自己', '你是谁', '你能做什么', '你会什么', '有什么功能'])) {
      var me = '嗨！我是来自星空成长岛的 AI 小伙伴「星奇」！我会四种本领：带你探索天文地理和动植物奥秘、当外教陪你练英语口语对话、像老师一样分步讲解作业难题、像同桌好朋友一样讲笑话猜谜语！你可以点左侧切换模式，或者直接对我说「切换到英语模式」。';
      return respond(me, me, 'excited', null, ['给我讲讲黑洞', '我想练英语口语', '讲个笑话'], null, { intent: 'chat', matchedId: 'about' });
    }

    var hb = handleHobby(text);
    if (hb) return hb;
    var soc = handleSocial(text, mode);
    if (soc) return soc;

    // 模糊话题再试一次（非闲聊长句）
    if (mode === 'explore' || mode === 'tutor' || /[?？为什么]/.test(text)) {
      var fz = fuzzyTopic(text);
      if (fz) return knowledgeResponse(fz);
    }

    if (mode === 'buddy') {
      var cFallbacks = [
        '哈哈，听你这么说真有意思！和你在一起聊天时间过得好快。快再多跟我说一点，或者我给你讲个冷笑话放松一下？',
        '哇，这个话题我喜欢！说到这个，我最近学到一个超有趣的冷知识：章鱼的血居然是蓝色的，而且它有三个心脏！想不想接着聊聊奇妙大自然？',
        '嗯嗯，我在认真听哦！如果你愿意，我们还可以玩脑筋急转弯、猜数字，或者聊聊你最喜欢的一门课！'
      ];
      var fb = pick(cFallbacks);
      return respond(fb, fb, 'happy', null, ['讲个笑话', '来个脑筋急转弯', '讲讲章鱼'], null, { intent: 'chat' });
    }

    // explore 默认兜底
    var featured = (KNOWLEDGE.topics || [])[Math.floor(Math.random() * Math.min(10, (KNOWLEDGE.topics || []).length))];
    var tip = '这个问题很有意思！我脑袋里的星际小图书馆已经存了 90 多个百科话题，试着问我「太阳系有几颗行星」「恐龙为什么灭绝」「为什么天空是蓝色的」，或者点下面的话题卡一起探索吧！';
    return respond(tip, tip, 'thinking', featured ? { type: 'topic', title: featured.title, subtitle: featured.subtitle, image: featured.image, emoji: featured.emoji, items: [{ label: '今日推荐', value: featured.funFact }], highlight: featured.summary.slice(0, 40) } : null, ['太阳系有几颗行星？', '恐龙为什么灭绝？', '为什么天空是蓝色的？'], null, { intent: 'knowledge' });
  }

  // 包装统一清理 markdown 符号与 emoji
  var _rawHandleInput = handleInput;
  handleInput = function (text, session, options) {
    var r = _rawHandleInput(text, session, options) || {};
    r.text = String(r.text || '我在听呢，我们接着聊～').replace(/\*\*/g, '');
    r.speakText = cleanSpeak(r.speakText || r.text);
    if (!Array.isArray(r.suggestions)) r.suggestions = ['再讲一个'];
    return r;
  };

  root.XQ = root.XQ || {};
  root.XQ.Engine = {
    createSession: createSession,
    getGreeting: getGreeting,
    handleInput: handleInput,
    evaluateExpr: evaluateExpr,
    detectWordProblem: detectWordProblem
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Engine: root.XQ.Engine, KNOWLEDGE: KNOWLEDGE };
  }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
