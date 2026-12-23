// 第 38 版：朗讀的讀音修正與語音選擇（speech.js）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = f => fs.readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(read('zhuyin.js'), ctx);
vm.runInContext(read('speech.js'), ctx);
const { fix, score } = ctx.window.speech;

test('破音字朗讀前換成同音字，畫面字數不變', () => {
  const cases = {
    '數一數有幾格': '暑一暑有幾格', '量一量教室的長': '良一良教室的長', '從 0 往上數': '從 0 往上暑',
    '一個一個數出來': '一個一個暑出來', '多了要還給店員': '多了要環給店員', '去銀行存錢': '去銀航存錢',
    '我長高了嗎': '我掌高了嗎', '種得下嗎': '眾得下嗎', '空一格': '控一格', '每天睡覺的時數': '每天睡叫的時數',
    '樂高': '勒高', '得到幾張': '德到幾張', '就種不下。': '就眾不下。'
  };
  for (const [a, b] of Object.entries(cases)) { assert.equal(fix(a), b, a); assert.equal(fix(a).length, a.length); }
});

test('預設讀音或名詞的「數、量、長」不亂換', () => {
  for (const s of ['數字', '數學', '糖的數量', '長方形', '排成長方形', '倍數', '重量', '很重', '因數有幾個', '我卡住了', 'Hello 123', '',
    // 第 38 版第 2 輪（Codex 複測）：能力補語「看得到」的得讀輕聲；名詞「3 種不一樣」的種
    '縱軸要畫得到最大的數。', '6 個面都看得到。', '走得到，可是還沒辦完', '又辦得到？', '就找得到公倍數', '一定碰得到', '排出 3 種不一樣的長方形。'])
    assert.equal(fix(s), s, s);
});

test('語音優先台灣國語的自然語音', () => {
  const v = (name, lang) => ({ name, lang });
  const list = [v('Google 普通话（中国大陆）', 'zh-CN'), v('Microsoft Hanhan', 'zh-TW'), v('Microsoft HsiaoChen Online (Natural)', 'zh-TW'), v('Samantha', 'en-US')];
  const best = list.slice().sort((a, b) => score(b) - score(a))[0];
  assert.equal(best.name, 'Microsoft HsiaoChen Online (Natural)');
  assert.ok(score(v('Mei-Jia', 'zh-TW')) > score(v('Google 普通话（中国大陆）', 'zh-CN')));
  assert.equal(score(v('Samantha', 'en-US')), -1);
});

test('所有朗讀都經過共用的讀音修正', () => {
  for (const f of ['seven.js', 'research.js', 'probe.js', 'buddy.js', 'tutor.js', 'tutor-lines.js', 'tutor-hints.js', 'step-demo.js'])
    for (const line of read(f).split('\n').filter(l => l.includes('new SpeechSynthesisUtterance(')))
      assert.match(line, /speech|sayFix/, f + ' 有朗讀沒有經過讀音修正');
  for (const p of ['seven.html', 'probe.html']) assert.match(read(p), /zhuyin\.js[^>]*><\/script><script src="speech\.js/, p + ' 要載入 speech.js');
});

// 第 39 版：判斷這台裝置的朗讀聲音好不好，聲音不好時給老師改善建議
test('朗讀聲音品質：自然語音不提醒；只有系統語音或沒有中文語音時，依裝置給建議', () => {
  const run = (voices, ua, touch = 0) => {
    const c = { window: {}, navigator: { userAgent: ua, maxTouchPoints: touch }, speechSynthesis: { getVoices: () => voices, addEventListener() {} }, SpeechSynthesisUtterance: function () {} };
    c.window.speechSynthesis = c.speechSynthesis; c.window.navigator = c.navigator; c.window.SpeechSynthesisUtterance = c.SpeechSynthesisUtterance;
    vm.createContext(c); vm.runInContext(read('zhuyin.js'), c); vm.runInContext(read('speech.js'), c); return c.window.speech;
  };
  const win = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari/605';
  let s = run([{ name: 'Microsoft HsiaoChen Online (Natural) - Chinese (Taiwan)', lang: 'zh-TW' }], win);
  assert.equal(s.quality(), 'natural'); assert.equal(s.advice(), '');
  s = run([{ name: 'Microsoft Hanhan - Chinese (Traditional, Taiwan)', lang: 'zh-TW' }, { name: 'English', lang: 'en-US' }], win);
  assert.equal(s.quality(), 'basic'); assert.match(s.advice(), /Hanhan/); assert.match(s.advice(), /Edge/);
  s = run([{ name: 'Mei-Jia', lang: 'zh-TW' }], ipad, 5);
  assert.equal(s.quality(), 'basic'); assert.match(s.advice(), /美佳（加強版）/);
  s = run([{ name: 'Mei-Jia (Enhanced)', lang: 'zh-TW' }], ipad, 5);
  assert.equal(s.quality(), 'natural');
  s = run([{ name: 'Samantha', lang: 'en-US' }], win);
  assert.equal(s.quality(), 'none'); assert.match(s.advice(), /找不到中文朗讀語音/);
  // 建議文字開了注音也要每個字都有讀音
  const have = new Set(read('zhuyin.js').match(/const CHARS = '([^']*)'/)[1].split(' ').filter(Boolean).map(e => e[0]));
  const texts = [run([{ name: 'X', lang: 'zh-TW' }], win).advice(), run([{ name: 'X', lang: 'zh-TW' }], ipad, 5).advice(), run([{ name: 'X', lang: 'zh-TW' }], 'Android').advice(), run([], win).advice()].join('');
  assert.deepEqual([...new Set((texts.match(/[一-鿿]/g) || []).filter(c => !have.has(c)))], []);
});
