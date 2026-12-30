// 端對端測試：用真的瀏覽器操作學生頁與教師頁（第 16 版）。
// 需要 Playwright；沒有安裝時自動略過。可用 PLAYWRIGHT_MODULE 指定 playwright 的 index.mjs 路徑。
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

let chromium = null;
try { ({ chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')); } catch { /* 略過 */ }
const skip = chromium ? false : '沒有安裝 Playwright，略過瀏覽器測試';
const distReady = fs.existsSync(new URL('../dist/server/index.js', import.meta.url));

let server, base, browser;
const rows = new Map();
async function setup() {
  if (server) return;
  const worker = (await import('../dist/server/index.js')).default;
  const { makeD1 } = await import('../scripts/d1-sqlite.mjs');
  const env = { TEACHER_EMAIL: 'preview@example.test', DB: makeD1(), TEST_SESSION_SECRET: 'e2e-session-secret-for-class-codes', TEST_PASSWORD: 'e2e-pass' };
  tutorEnv = env; server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const headers = new Headers(req.headers); headers.set('oai-authenticated-user-id', 'local'); headers.set('oai-authenticated-user-email', 'preview@example.test');
    const request = new Request(base + req.url, { method: req.method, headers, ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: Buffer.concat(chunks) }) });
    const r = await worker.fetch(request, env);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ args: ['--mute-audio'] });   // 測試不出聲（只靜音這個瀏覽器，不動電腦音量）
  // 第 29 版：小方的第一次導覽在其他測試裡先當作看過（只有導覽的測試傳 tour: true）
  const newContext = browser.newContext.bind(browser);
  // 第 30 版：教師備課頁的「進階設定」在測試裡先打開、第一次使用說明當作看過
  const teacherInit = () => { try { localStorage.setItem('udl-teacher-advanced-v30', '1'); localStorage.setItem('udl-teacher-wizard-v30', '1'); sessionStorage.setItem('research-more-v30', '1'); } catch { /* 略過 */ } };
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (o = {}) => { const pg = await newPage(o); await pg.context().addInitScript(teacherInit); return pg; };
  browser.newContext = async (o = {}) => { const { tour, ...rest } = o; const c = await newContext(rest); await c.addInitScript(teacherInit); if (!tour) await c.addInitScript(() => { try { for (const k of ['udl-tour-v29', 'udl-practice-v30']) if (!localStorage.getItem(k)) localStorage.setItem(k, '["device"]'); } catch { /* 略過 */ } }); return c; };
}
test.after(async () => { await browser?.close(); server?.close(); });

async function publish(settings) {
  const page = await browser.newPage(); await page.goto(base + '/teacher.html');
  const status = await page.evaluate(async s => {
    const r = await (await fetch('/api/teacher/lessons')).json(); const c = r.draft || r.published;
    const map = s.__map || {}; delete s.__map;
    if (s.__research) c.research = s.__research; else delete c.research; delete s.__research;   // 第 22 版：現場試用紀錄只在指定的測試開啟
    for (const k of ['rectangle', 'square', 'triangle', 'parallelogram']) c[k].settings = { ...c[k].settings, ...s };
    for (const k of Object.keys(c.activities || {})) c.activities[k].settings = { ...c.activities[k].settings, ...s };
    c.map = { assigned: window.areaActs.packages[map.pkg || 'area'].activities.map(a => a.id), sequential: false, path: 'all', ...map };
    await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'draft', config: c }) });   // 第 31 版：發布也會更新草稿（和教師頁一樣）
    return (await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'published', config: c }) })).status;
  }, { flow: 'seven', keep: [0, 1, 2, 3], support: 'full', labels: 'reveal', ai: true, reward: false, sound: false, hintGate: false, mode: 'self', goalKind: 'hints', confidence: true, selfAsk: true, badges: true, voice: false, rest: 0, handsOn: false, methods: ['mark', 'row', 'self'], zhuyin: false, textSize: 'normal', contrast: false, video: 'hint', difficulty: 'standard', convert: false, srlAsk: 'first', lessonGoal: 0, stepNames: {}, attention: false, simple: false, tour: false, practice: false, judgeFirst: false, autoRead: false, leastPrompt: false, calcAid: 'off', demoFirst: false, modeLadder: false, mixReview: 0, paperLast: 0, ...settings });
  await page.close(); assert.equal(status, 200);
}
let tutorEnv;   // 測試直接設定小老師小方的階段用
async function student(shape, settings = {}, viewport = { width: 820, height: 1180 }, opts = {}) {
  await setup(); await publish(settings);
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, tour: opts.tour });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  if (opts.clock) await page.clock.install();   // 第 22 版：小幫手要等幾十秒，用假時鐘快轉
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(`${base}/seven.html?shape=${shape}`); await page.waitForSelector('#start, [data-practice]');
  const p = {
    page, errors,
    choose: (k, v) => page.click(`[data-choice="${k}"][data-value="${v}"]`),
    check: async () => { await page.click('#check'); await page.waitForTimeout(80); },
    next: async () => { await page.click('#next'); await page.waitForTimeout(80); },
    text: sel => page.evaluate(s => document.querySelector(s)?.innerText ?? '', sel),
    start: async (method = 'mark', goal = 'any') => { if (await page.$('[data-choice="target"]')) await p.choose('target', 'inside'); if (await page.$('[data-choice="goal"]')) await p.choose('goal', goal); if (await page.$('[data-choice="confidence"]')) await p.choose('confidence', 'mid'); await p.choose('method', method); await page.click('#start'); await page.waitForTimeout(80); }
  };
  return p;
}

test('提示一層一層增加：錯誤回饋具體、第 2 層閃爍並出現問 AI、最多 3 層', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle'); await p.start();
  await p.choose('target', 'border'); await p.check();
  assert.match(await p.text('#feedback0'), /量邊有多長/);
  assert.match(await p.text('#hintText0'), /提示 1／3/);
  assert.equal(await p.page.$('#aiHint0'), null);
  await p.choose('target', 'corner'); await p.check();
  assert.match(await p.text('#feedback0'), /數角/);
  assert.match(await p.text('#hintText0'), /提示 2／3/);
  assert.ok(await p.page.$('.pulse-fill')); assert.ok(await p.page.$('#aiHint0'));
  await p.check(); await p.check();
  assert.match(await p.text('#hintText0'), /提示 3／3/);
  assert.ok(await p.page.$eval('#hint0', b => b.disabled));
  assert.ok(await p.page.$eval('#next', b => b.classList.contains('locked')));
  await p.choose('target', 'inside'); await p.check();
  assert.match(await p.text('#feedback0'), /答對了/);
  assert.equal(await p.page.$('.pulse-fill'), null, '答對後停止閃爍');
  assert.deepEqual(p.errors, []);
});

test('選項有 3 個、每次隨機、同一題重畫時位置不變', { skip: skip || !distReady }, async () => {
  const orders = new Set();
  for (let i = 0; i < 8; i++) {
    const p = await student('triangle'); await p.start();
    const order = () => p.page.$$eval('[data-choice="target"]', bs => bs.map(b => b.dataset.value).join());
    const first = await order(); assert.equal(first.split(',').length, 3); orders.add(first);
    await p.choose('target', 'border'); await p.check();
    assert.equal(await order(), first);
    await p.page.context().close();
  }
  assert.ok(orders.size > 1);
});

test('數格子：格子內出現點的順序，不顯示即時總數；答錯時指出沒點到', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle'); await p.start();
  await p.choose('target', 'inside'); await p.check(); await p.next();
  assert.ok(await p.page.$('.tap-here'));
  for (const i of [0, 1, 2]) await p.page.click(`[data-tile="${i}"]`);
  assert.equal(await p.page.$eval('[data-tile="2"]', b => b.textContent), '3');
  assert.doesNotMatch(await p.text('.activity'), /已標記/);
  await p.page.fill('#count', '3'); await p.check();
  assert.match(await p.text('#feedback1'), /還有格子沒點到/);
});

test('三角形：第二片先出現在旁邊；比較題在操作後才出現；說明在答對後才出現；重看動畫不會取消通過', { skip: skip || !distReady }, async () => {
  const p = await student('triangle'); await p.start();
  await p.choose('target', 'inside'); await p.check(); await p.next();
  assert.equal(await p.page.$('[data-choice="relation"]'), null);
  await p.page.click('#transform');
  assert.match(await p.page.$eval('.drag-piece', g => g.getAttribute('transform')), /translate\(\d/);
  await p.page.click('#transform');
  assert.doesNotMatch(await p.text('.activity'), /一片是一半/);
  assert.equal(await p.page.$('[data-choice="relation"]'), null);   // 第 23 版：先數拼好的是幾片
  await p.choose('pieces', '1'); await p.check(); assert.match(await p.text('#feedback1'), /再數一次/);
  await p.choose('pieces', '2');
  await p.choose('relation', 'same'); await p.check();
  assert.match(await p.text('#feedback1'), /一片比較小/);
  await p.choose('relation', 'half'); await p.check();
  assert.match(await p.text('.activity'), /一片是一半/);
  await p.page.click('#replay');
  assert.ok(!(await p.page.$eval('#next', b => b.classList.contains('locked'))));
  await p.next(); assert.match(await p.text('h1'), /找底/);
});

test('長度要找到才顯示：點底才出現底的長度；選對高的線才出現高的長度，候選線不標長度', { skip: skip || !distReady }, async () => {
  const p = await student('parallelogram'); await p.start();
  await p.choose('target', 'inside'); await p.check(); await p.next();
  await p.page.click('#transform'); await p.page.click('#transform'); await p.choose('relation', 'same'); await p.check(); await p.next();
  assert.doesNotMatch(await p.text('#figure2'), /公分/);
  await p.page.fill('#first', '6'); await p.check();
  assert.match(await p.text('#feedback2'), /先點一下/);
  await p.page.click('#revealBase');
  assert.match(await p.page.$eval('#figure2 svg', s => s.textContent), /底 6 公分/);
  await p.check(); await p.next();
  const svgText = await p.page.$eval('#figure3 svg', s => s.textContent);
  assert.doesNotMatch(svgText, /高 \d/);
  const lines = await p.page.$$eval('#figure3 [data-line]', ls => ls.map(l => [l.dataset.line, l.getAttribute('stroke')]));
  assert.equal(lines.length, 3);
  const right = lines.find(l => l[1] === '#c2410c')[0], wrong = lines.find(l => l[1] === '#2157da')[0];
  await p.choose('height', wrong); await p.check();
  assert.match(await p.text('#feedback3'), /斜的邊/);
  await p.page.click(`#figure3 g.line-tag[data-line-hit="${right}"]`); await p.check();
  assert.match(await p.page.$eval('#figure3 svg', s => s.textContent), /高 4 公分/);
  await p.page.fill('#second', '4'); await p.check();
  assert.match(await p.text('#feedback3'), /答對了/);
});

test('列算式與計算：依選錯的算式給不同回饋；三角形忘了除以 2 會提醒；最後一步只選單位', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ flow: 'custom', keep: [] });
  const p = await student('triangle', { flow: 'custom', keep: [] }); await p.start();
  assert.equal(await p.page.$$eval('.step-meter .dot', d => d.length), 3);
  assert.match(await p.text('.progress'), /學習階段/);
  await p.choose('formula', 'product'); await p.page.fill('#a', '6'); await p.page.fill('#b', '4'); await p.check();
  assert.match(await p.text('#feedback4'), /兩片的面積/);
  await p.choose('formula', 'sum'); await p.check();
  assert.match(await p.text('#feedback4'), /用乘的/);
  await p.choose('formula', 'half'); await p.check(); await p.next();
  await p.page.fill('#total', '24'); await p.check();
  assert.match(await p.text('#feedback5'), /÷ 2/);
  await p.page.fill('#total', '12'); await p.check(); await p.next();
  assert.match(await p.text('.activity'), /你的答案：12/);
  assert.equal(await p.page.$('#final'), null);
  await p.choose('unit', 'cm'); await p.check();
  assert.match(await p.text('#feedback6'), /量長度/);
});

test('3 步精簡：規劃頁選要找什麼；第 2 頁是列式與計算、只有一張圖並直接顯示長度；回顧頁寫單位', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { flow: 'three' });
  await p.choose('target', 'border'); await p.choose('goal', 'any'); await p.choose('confidence', 'mid'); await p.choose('method', 'mark'); await p.page.click('#start');
  assert.match(await p.text('#planFeedback'), /量邊有多長/);
  await p.choose('target', 'inside'); await p.page.click('#start');
  assert.equal(await p.text('h1'), '算一算');
  assert.equal(await p.page.$$eval('.figure', f => f.length), 1);
  assert.equal(await p.page.$('[data-tile]'), null);
  assert.match(await p.page.$eval('.figure', f => f.textContent), /4 公分/);
  await p.choose('formula', 'product'); await p.page.fill('#a', '4'); await p.page.fill('#b', '2'); await p.page.fill('#total', '8'); await p.check(); await p.next();
  assert.match(await p.text('h1'), /寫單位/);
  await p.choose('unit', 'cm2'); await p.check();
  assert.match(await p.text('h1'), /完成了/);
});

test('看提示後要按「我看完了」才能作答；減少提示時可用乘法代替點格子', { skip: skip || !distReady }, async () => {
  const p = await student('square', { hintGate: true, support: 'faded' }); await p.start();
  assert.equal(await p.page.$('.cue'), null);
  await p.page.click('#hint0');
  assert.ok(await p.page.$eval('#check', b => b.disabled));
  assert.ok(await p.page.$eval('[data-choice="target"]', b => b.disabled));
  await p.page.click('#ackHint');
  assert.ok(!(await p.page.$eval('#check', b => b.disabled)));
  await p.choose('target', 'inside'); await p.check(); await p.next();
  await p.page.click('#useProduct'); await p.check();
  assert.match(await p.text('#feedback1'), /答對了/);
});

test('朗讀：全部朗讀包含選項；小喇叭只唸那一句並標色', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } }); const page = await ctx.newPage();
  await page.addInitScript(() => { window.__u = []; Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, speak(u) { window.__u.push(u); setTimeout(() => u.onstart && u.onstart(), 5); }, cancel() {} } }); });
  await page.goto(`${base}/seven.html?shape=rectangle`); await page.waitForSelector('#start');
  await page.click('[data-choice="goal"][data-value="any"]'); await page.click('[data-choice="confidence"][data-value="mid"]'); await page.click('[data-choice="method"][data-value="mark"]'); await page.click('#start');
  await page.click('#read');
  for (let i = 0; i < 20; i++) { await page.evaluate(() => { const u = __u.at(-1); if (u && !u.done) { u.done = true; u.onend && u.onend(); } }); await page.waitForTimeout(15); }
  const all = await page.evaluate(() => __u.map(u => u.text));
  assert.ok(all.includes('圖形裡面的大小'), '選項要被唸出來');
  await page.evaluate(() => { __u.length = 0; });
  await page.click('.activity .lesson-prompt .say'); await page.waitForTimeout(30);
  assert.deepEqual(await page.evaluate(() => __u.map(u => u.text)), ['請算出這個長方形的面積是多少平方公分。']);
  assert.equal(await page.$$eval('.reading', e => e.length), 1);
});

test('教師觀察：摘要表與 CSV（中文欄位、英數檔名、學生選擇轉成文字）', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle'); await p.start();
  await p.choose('target', 'border'); await p.check();
  await p.page.click('#teacher');
  assert.match(await p.text('.stats'), /看題目\s+1\s+第 1 層/);
  const [d] = await Promise.all([p.page.waitForEvent('download'), p.page.click('#export')]);
  assert.match(d.suggestedFilename(), /^area-record_\d{4}-\d{2}-\d{2}_\d+\.csv$/);
  const csv = fs.readFileSync(await d.path(), 'utf8');
  assert.match(csv, /"時間","圖形","第幾題","步驟","事件","是否答對","錯在哪裡","提示層級","學生的選擇或內容"/);
  assert.match(csv, /"看題目","步驟檢核","否","要找什麼","0","沿著邊走一圈的長度"/);
  // 第 40 版：原先 28 欄逐欄固定，新欄位只能追加在最後。
  const head = csv.replace(/^\uFEFF/, '').split('\r\n')[0].slice(1, -1).split('","');
  assert.deepEqual(head, ['時間', '圖形', '第幾題', '步驟', '事件', '是否答對', '錯在哪裡', '提示層級', '學生的選擇或內容', '支持程度', '回應方式', '解題流程', '難度', '教學階段', '研究階段', '目標', '把握', '是否達標', '自己判斷', '本題提示數', '一次答對步數', '作答秒數', '得到的章', '單元', '活動編號', '課綱代碼', '第一次動作秒數', '無效點擊次數',
    '活動代碼', '題目', '作答數字', '作答單位', '數字答對', '單位答對', '複習題', '自動播放', '協助層級', '計算輔助', '使用計算輔助', '請老師次數', '重做同一題', '只看示範或例題']);
  const cells = csv.split('\r\n').find(line => line.includes('"步驟檢核"')).slice(1, -1).split('","');
  assert.equal(cells.length, head.length);
  assert.deepEqual(cells.slice(24,29), ['3-1','S-4-3、R-4-3','','','rectangle']);
  assert.match(await p.text('#exportResult'), /已經下載 CSV 檔/);
});

test('教師備課：選難度立即換題、可套用到四種圖形、平行四邊形位移 0 不能儲存', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('#difficulty');
  await page.selectOption('#difficulty', 'easy');
  assert.deepEqual(await page.$$eval('[data-problem][data-key="a"]', i => i.map(x => x.value)), ['3', '4', '4']);
  await page.selectOption('#flow', 'three'); await page.uncheck('#ai'); await page.click('#applyAll');
  await page.selectOption('#shape', 'triangle');
  assert.equal(await page.inputValue('#flow'), 'three'); assert.equal(await page.isChecked('#ai'), false);
  await page.selectOption('#shape', 'parallelogram'); await page.fill('[data-problem="0"][data-key="offset"]', '0');
  await page.click('#saveDraft'); assert.match(await page.textContent('#status'), /位移/);
  await page.close();
});

test('第 31 版：朗讀鍵、精簡畫面、閱讀輔助在一個活動設定，就套用到全部教材包的全部活動；切換教材包不會蓋掉別包；建議設定也套用到每一包', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ simple: true, simpleShow: [], zhuyin: false });
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('[data-simple-show="say"]');
  const before = await page.evaluate(async () => (await (await fetch('/api/teacher/lessons')).json()).published);   // 測完還原，不影響後面的測試
  const read = () => page.evaluate(async () => { const c = (await (await fetch('/api/teacher/lessons')).json()).published, A = window.areaActs, out = {};
    for (const k of ['rectangle', 'square', 'triangle', 'parallelogram']) out[k] = c[k].settings;
    for (const p of Object.values(A.packages)) for (const a of p.activities) if (A.get(a.id)) out[a.id] = (c.activities[a.id] || {}).settings || {};
    return Object.fromEntries(Object.entries(out).map(([k, x]) => [k, `${(x.simpleShow || []).join('+')}|${!!x.zhuyin}|${x.profile || ''}`])); });
  const pub = async () => { await page.evaluate(() => { document.querySelector('#status').textContent = ''; document.querySelector('#publish').click(); }); await page.waitForFunction(() => /已發布/.test(document.querySelector('#status').textContent)); };
  await page.check('[data-simple-show="say"]'); await page.check('[data-simple-show="aids"]'); await page.check('#zhuyin'); await pub();
  assert.deepEqual(await page.evaluate(async () => { const r = await (await fetch('/api/teacher/lessons')).json(); return [r.draft.rectangle.settings.simpleShow, r.draft.activities.fmGcd.settings.simpleShow]; }), [['aids', 'say'], ['aids', 'say']], '發布時草稿也一起更新');
  let all = await read(); assert.ok(Object.keys(all).length >= 70, '四個教材包都有'); assert.deepEqual([...new Set(Object.values(all))], ['aids+say|true|']);
  // 切到別的教材包、什麼都不改就發布：不會把面積的設定蓋掉
  await page.evaluate(async () => { const r = await (await fetch('/api/teacher/lessons')).json(), c = r.published;
    for (const id of window.areaActs.packages.line.activities.map(a => a.id)) if (c.activities[id]) c.activities[id].settings = { ...c.activities[id].settings, simpleShow: [], zhuyin: false };
    for (const kind of ['draft', 'published']) await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, config: c }) }); });
  await page.reload(); await page.waitForSelector('[data-pkg="line"]');
  await page.evaluate(() => document.querySelector('[data-pkg="line"]').click()); await page.waitForTimeout(100); await pub();
  all = await read(); assert.equal(all.rectangle, 'aids+say|true|'); assert.equal(all.fmFactors, 'aids+say|true|');
  // 建議設定：每一包都套用
  await page.evaluate(() => document.querySelector('[data-profile="mid"]').click()); await pub();
  all = await read(); assert.deepEqual([...new Set(Object.values(all))], ['say|true|mid']);
  await page.close();
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } }); const sp = await ctx.newPage();
  await sp.goto(`${base}/seven.html?a=fmGcd`); await sp.waitForTimeout(800);
  assert.ok(await sp.evaluate(() => document.documentElement.classList.contains('show-say') && [...document.querySelectorAll('.say')].some(e => e.getClientRects().length)), '別的教材包的活動也有朗讀鍵');
  await ctx.close();
  const rp = await browser.newPage(); await rp.goto(base + '/teacher.html');
  assert.deepEqual(await rp.evaluate(async c => { const out = []; for (const kind of ['draft', 'published']) out.push((await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, config: c }) })).status); return out; }, before), [200, 200]);
  await rp.close();
});

test('教師可修改第 2、3 層提示，學生看到修改後的文字；列算式答對後出現口訣', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('[data-hint2="0"]');
  await page.fill('[data-hint2="0"]', '看藍色塗滿的地方。'); await page.selectOption('#rate', 'slow');
  await page.click('#publish'); await page.waitForTimeout(150); await page.close();
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } }); const s = await ctx.newPage();
  await s.goto(`${base}/seven.html?shape=rectangle`); await s.waitForSelector('#start');
  await s.click('[data-choice="goal"][data-value="any"]'); await s.click('[data-choice="confidence"][data-value="mid"]'); await s.click('[data-choice="method"][data-value="mark"]');
  assert.match(await s.textContent('#app'), /沒有對錯/);
  await s.click('#start');
  await s.click('[data-choice="target"][data-value="border"]'); await s.click('#check'); await s.click('#check');
  assert.match(await s.textContent('#hintText0'), /看藍色塗滿的地方/);
  await s.click('[data-choice="target"][data-value="inside"]'); await s.click('#check'); await s.click('#next');
  for (let i = 0; i < 8; i++) await s.click(`[data-tile="${i}"]`);
  await s.fill('#count', '8'); await s.click('#check'); await s.click('#next');
  await s.fill('#first', '4'); await s.click('#check'); await s.click('#next');
  await s.fill('#second', '2'); await s.click('#check'); await s.click('#next');
  await s.click('[data-choice="formula"][data-value="product"]'); await s.fill('#a', '4'); await s.fill('#b', '2'); await s.click('#check');
  assert.match(await s.textContent('.activity'), /口訣：長方形：長乘寬/);
  await ctx.close();
});

test('教師觀察列出本次所有完成的題目', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ flow: 'custom', keep: [] });
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } }); const s = await ctx.newPage();
  await s.goto(`${base}/seven.html?shape=square`); await s.waitForSelector('#start');
  await s.click('[data-choice="goal"][data-value="g1"]'); await s.click('[data-choice="confidence"][data-value="high"]'); await s.click('[data-choice="method"][data-value="self"]'); await s.click('#start');
  await s.click('[data-choice="formula"][data-value="sum"]'); await s.click('#check');
  await s.click('[data-choice="formula"][data-value="product"]'); await s.fill('#a', '3'); await s.fill('#b', '3'); await s.click('#check'); await s.click('#next');
  await s.fill('#total', '9'); await s.click('#check'); await s.click('#next');
  await s.click('[data-choice="unit"][data-value="cm2"]'); await s.click('#check'); await s.click('#next');
  await s.click('[data-choice="selfMet"][data-value="yes"]'); assert.match(await s.textContent('.goal-vs'), /用了 1 個提示.*達到目標/); await s.click('[data-choice="reason"][data-value="formula"]'); await s.click('[data-choice="nextMethod"][data-value="self"]'); await s.click('#new');
  await s.click('#teacher');
  const t = await s.textContent('#toolBody');
  assert.match(t, /本次所有題目/); assert.match(t, /正方形\s*1\s*自己做\s*1\s*列算式/); assert.match(t, /選對算式/);
  await ctx.close();
});

test('第 17 版修正：答對後提示收起、點完格子提示改變、先自己算可用乘法、比一比不算答錯、AI 回覆保留、換圖形保留紀錄', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle'); await p.start('self');
  await p.choose('target', 'border'); await p.check();
  assert.ok(await p.page.$('#hintText0:not([hidden])'));
  await p.choose('target', 'inside'); await p.check();
  assert.equal(await p.page.$('#hintText0:not([hidden])'), null, '答對後提示框收起');
  assert.equal(await p.page.$('#hint0'), null);
  await p.next();
  assert.ok(await p.page.$('#useProduct'), '選先自己算時可以用乘法');
  for (let i = 0; i < 7; i++) await p.page.click(`[data-tile="${i}"]`);
  await p.check();
  assert.match(await p.text('#hintText1'), /不要漏掉/);
  await p.page.click('[data-tile="7"]'); await p.page.waitForTimeout(80);
  assert.match(await p.text('#hintText1'), /格子都點完了/);
  await p.page.fill('#count', '8'); await p.check(); await p.next();
  await p.page.fill('#first', '4'); await p.check(); await p.next();
  await p.page.fill('#second', '2'); await p.check(); await p.next();
  await p.choose('formula', 'product'); await p.page.fill('#a', '4'); await p.page.fill('#b', '2'); await p.check(); await p.next();
  await p.page.fill('#total', '9'); await p.check(); await p.check();   // 第 23 版：算錯時才看提示
  await p.page.fill('#total', '8'); await p.check();
  assert.match(await p.text('#feedback5'), /答對了/, '第 23 版：算對就自動比對，不用再按比一比');
  assert.equal(await p.page.$('[data-choice="verify"]'), null);
  await p.page.click('#teacher');
  assert.match(await p.text('.stats'), /算一算、比一比\s+2/);
  await p.page.click('#closeTools');
  // AI 回覆在下一個動作後仍在
  await p.page.fill('#total', '9'); await p.check(); await p.check();
  await p.page.click('#aiHint5'); await p.page.waitForTimeout(150);
  assert.match(await p.text('#hintText5'), /AI 現在不能用/);
  await p.page.fill('#total', '8'); await p.page.waitForTimeout(50);
  assert.match(await p.text('#hintText5'), /AI 現在不能用/);
  // 換圖形後紀錄仍在
  const before = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).length);
  await p.page.goto(`${base}/seven.html?shape=square`); await p.page.waitForSelector('#start');
  await p.page.click('#teacher');
  // 第 26 版：還沒做完就換頁，會多記一筆「中途離開」
  assert.match(await p.text('#toolBody'), new RegExp(`目前 ${before + 1} 筆紀錄`));
  assert.equal(await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).at(-1).event), '中途離開');
});

test('入門題組：長方形不出現正方形、正方形三題不重複', { skip: skip || !distReady }, async () => {
  await setup();
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('#difficulty');
  await page.selectOption('#difficulty', 'easy');
  assert.deepEqual(await page.$$eval('[data-problem][data-key="a"]', i => i.map(x => x.value)), ['3', '4', '4']);
  assert.deepEqual(await page.$$eval('[data-problem][data-key="b"]', i => i.map(x => x.value)), ['2', '2', '3']);
  await page.selectOption('#shape', 'square'); await page.selectOption('#difficulty', 'easy');
  assert.deepEqual(await page.$$eval('[data-problem][data-key="a"]', i => i.map(x => x.value)), ['2', '3', '4']);
  await page.close();
});

// ---------- 第 18 版 ----------
async function threeStep(p, side, { wrongFirst = false } = {}) {
  const page = p.page;
  if (wrongFirst) { await p.choose('formula', 'sum'); await p.check(); }
  await p.choose('formula', 'product'); await page.fill('#a', String(side)); await page.fill('#b', String(side));
  await page.fill('#total', String(side * side)); await p.check(); await p.next();
  await p.choose('unit', 'cm2'); await page.click('#check'); await page.waitForTimeout(80);
}

test('自我調整循環：數字目標與把握 → 目標和結果對照 → 自己判斷 → 找原因與建議 → 下一題帶著建議與章、看得到進步', { skip: skip || !distReady }, async () => {
  const p = await student('square', { flow: 'three', srlAsk: 'always' }), page = p.page;
  assert.match(await p.text('.srl-card'), /最多看幾個提示/);
  assert.deepEqual(await page.$$eval('[data-choice="confidence"]', b => b.map(x => x.dataset.value)), ['low', 'mid', 'high'], '把握的表情照順序');
  await p.choose('target', 'inside'); await page.click('#start');
  assert.match(await p.text('#planFeedback'), /目標.*有多少把握.*先怎麼做/);
  await p.start('self', 'g0');
  await threeStep(p, 3, { wrongFirst: true });
  assert.match(await p.text('.goal-vs'), /我的目標：0 個：我自己做；開始時：🙂 有一點把握/);
  await page.click('#new'); await page.waitForTimeout(60);
  assert.match(await p.text('#reflectFeedback'), /有沒有達到目標/);
  await p.choose('selfMet', 'yes'); await page.waitForTimeout(60);
  assert.match(await p.text('.goal-vs'), /用了 1 個提示.*還沒達到.*一起看一下/);   // 第 25 版：同頁空白的那一步不算錯，不自動給提示
  assert.ok(await page.$('[data-choice="cause"]'), '沒達到才問原因');
  await p.choose('cause', 'tooHigh'); await page.waitForTimeout(60);
  assert.match(await p.text('.goal-vs'), /目標定得剛剛好/);
  await p.choose('reason', 'formula'); await p.choose('nextMethod', 'self'); await page.click('#new'); await page.waitForTimeout(80);
  assert.match(await p.text('.carry'), /上一題得到：💡 會用提示、🗣️ 說出想法、⭐ 完成一題/);
  assert.match(await p.text('.carry'), /目標定得剛剛好/);
  assert.ok(await page.$('.progress-panel .bar'), '規劃頁看得到我的進步');
  // 第二題：目標不限 → 不問有沒有達到
  await p.start('self', 'any'); await threeStep(p, 4);
  assert.equal(await page.$('[data-choice="selfMet"]'), null);
  assert.equal(await page.$$eval('.progress-panel .bars li', l => l.length), 1);
  await p.choose('reason', 'alone'); await p.choose('nextMethod', 'self'); await page.click('#new'); await page.waitForTimeout(80);
  assert.equal(await page.$$eval('.progress-panel .bars li', l => l.length), 2);
  await page.click('#teacher');
  const t = await p.text('#toolBody');
  assert.match(t, /進步曲線/); assert.match(t, /達標/); assert.ok(await page.$('#toolBody svg polyline'));
  assert.deepEqual(p.errors, []);
});

test('一排一排加：點一格就加上一整排，排尾顯示累加的數字；可由教師關掉這個方法', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle'), page = p.page;
  assert.ok(await page.$('[data-choice="method"][data-value="row"]'));
  await p.start('row'); await p.choose('target', 'inside'); await p.check(); await p.next();
  await page.click('[data-tile="0"]'); await page.waitForTimeout(40);
  const a = await page.$$eval('.count-grid button.marked', b => b.length);
  assert.equal(a, 4, '一排 4 格都標記');
  assert.equal(await page.$eval('[data-tile="3"]', b => b.textContent.trim()), '4');
  await page.click('[data-tile="5"]'); await page.waitForTimeout(40);
  assert.equal(await page.$eval('[data-tile="7"]', b => b.textContent.trim()), '8', '第 2 排排尾是 4 + 4');
  await page.click('[data-tile="6"]'); await page.waitForTimeout(40);
  assert.equal(await page.$$eval('.count-grid button.marked', b => b.length), 4, '再點一次就拿掉那一排');
  await page.click('[data-tile="6"]'); await page.fill('#count', '8'); await p.check();
  assert.match(await p.text('#feedback1'), /答對了/);
  const q = await student('rectangle', { methods: ['mark', 'self'] });
  assert.equal(await q.page.$('[data-choice="method"][data-value="row"]'), null);
  assert.deepEqual([...p.errors, ...q.errors], []);
});

test('教學階段：老師示範有放聲思考並可代做一步；一起做出現一起想的問題；小測驗沒有提示', { skip: skip || !distReady }, async () => {
  const d = await student('triangle', { mode: 'demo' });
  assert.match(await d.text('.mode-banner'), /老師示範/);
  await d.start(); assert.match(await d.text('.think-aloud'), /老師想/);
  await d.page.click('[data-demo="0"]'); await d.page.waitForTimeout(60);
  assert.match(await d.text('#feedback0'), /老師做好了/);
  assert.ok(!(await d.page.$eval('#next', b => b.classList.contains('locked'))));
  await d.next(); await d.page.click('[data-demo="1"]'); await d.page.waitForTimeout(60); await d.next();
  await d.page.click('[data-demo="2"]'); await d.page.waitForTimeout(60); await d.next();
  await d.page.click('[data-demo="3"]'); await d.page.waitForTimeout(60);
  assert.ok(await d.page.$('.geometry-svg'), '示範找高後圖還在');
  const t = await student('rectangle', { mode: 'together', support: 'faded' });
  await t.start('self'); assert.match(await t.text('.think-aloud'), /一起想/); assert.ok(await t.page.$('.cue'), '一起做也顯示第 1 層提示');
  const q = await student('parallelogram', { mode: 'probe' });
  assert.match(await q.text('.mode-banner'), /小測驗/);
  assert.equal(await q.page.$('[data-choice="goal"]'), null);
  await q.start(); assert.equal(await q.page.$('#hint0'), null);
  await q.choose('target', 'border'); await q.check();
  assert.equal(await q.page.$('#hintText0:not([hidden])'), null, '小測驗答錯也不出現提示');
  assert.deepEqual([...d.errors, ...t.errors, ...q.errors], []);
});

test('閱讀輔助：注音可開關且不影響朗讀與紀錄；字級與高對比；休息一下；自問卡；生活情境', { skip: skip || !distReady }, async () => {
  await setup();
  const page0 = await browser.newPage(); await page0.goto(base + '/teacher.html');
  await page0.evaluate(async () => { const r = await (await fetch('/api/teacher/lessons')).json(); const c = r.draft || r.published; c.rectangle.problems.forEach(p => { p.context = 'desk'; }); for (const kind of ['draft', 'published']) await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, config: c }) }); });
  await page0.close();
  const p = await student('rectangle', { zhuyin: true }), page = p.page;
  assert.match(await page.$eval('.context-card', e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(x => x.remove()); return c.textContent; }), /書桌的桌面/);
  assert.ok(await page.$('#app ruby rt'), '老師預設開注音');
  assert.equal(await page.$eval('#app ruby', r => r.querySelector('rt').textContent.length > 0), true);
  await page.click('#aidZhuyin'); assert.equal(await page.$('#app ruby'), null, '學生可以關掉');
  await page.click('#aidZhuyin'); assert.ok(await page.$('#app ruby'));
  await p.start(); assert.ok(await page.$('.activity ruby'), '換頁後新的文字也有注音');
  await p.choose('target', 'border'); await p.check();
  const rec = await page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).filter(r => r.event === '步驟檢核').at(-1).choice);
  assert.equal(rec, '沿著邊走一圈的長度', '紀錄裡沒有注音符號');
  await page.click('#aidSize'); assert.equal(await page.evaluate(() => document.documentElement.dataset.size), 'large');
  await page.click('#aidContrast'); assert.ok(await page.evaluate(() => document.documentElement.classList.contains('contrast')));
  assert.ok(await page.$('.self-ask'));
  await page.click('#restBtn'); assert.ok(await page.$eval('#restDialog', d => d.open)); await page.click('#restDone'); assert.ok(!(await page.$eval('#restDialog', d => d.open)));
  assert.deepEqual(p.errors, []);
});

test('教師備課：教學階段、目標、方法、閱讀輔助與情境可以儲存；實物操作卡可以開', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('#mode');
  await page.selectOption('#mode', 'together'); await page.selectOption('#goalKind', 'firstTry'); await page.uncheck('[data-method="row"]');
  await page.check('#zhuyin'); await page.selectOption('#rest', '2'); await page.selectOption('[data-problem="0"][data-key="context"]', 'tile');
  await page.click('#publish'); await page.waitForFunction(() => /已發布/.test(document.querySelector('#status').textContent));
  const saved = await page.evaluate(async () => (await (await fetch('/api/lessons')).json()).config.rectangle);
  assert.equal(saved.settings.mode, 'together'); assert.equal(saved.settings.goalKind, 'firstTry'); assert.deepEqual(saved.settings.methods, ['mark', 'self']);
  assert.equal(saved.settings.zhuyin, true); assert.equal(saved.settings.rest, 2); assert.equal(saved.problems[0].context, 'tile');
  const res = await page.goto(base + '/hands-on.html'); assert.equal(res.status(), 200); assert.match(await page.textContent('h1'), /實物操作卡/);
  await page.close();
});

test('動畫示範：第 3 層提示出現「看示範影片」，播放分步示範（不同數字）並在最後提醒「換你做做看」；也可以每一步都開放', { skip: skip || !distReady }, async () => {
  const p = await student('triangle'), page = p.page;
  await p.start(); await p.choose('target', 'inside'); await p.check(); await p.next();   // 進入「拿一片來拼」
  assert.equal(await page.$('[data-video="1"]'), null, '一開始沒有影片按鈕');
  await p.check(); await p.check(); await p.check();
  assert.match(await p.text('#hintText1'), /提示 3／3/);
  await page.click('[data-video="1"]');
  await page.waitForSelector('#videoSlot1 .sd-stage');
  await page.waitForFunction(() => /拿一片一樣大的三角形/.test(document.querySelector('#videoSlot1 .sd-caption').textContent), null, { timeout: 8000 });
  await page.waitForSelector('#videoSlot1 .sd-end:not([hidden])', { timeout: 60000 });
  assert.ok(await page.$('#videoSlot1 .sd-chip.on'), '示範最後選了答案');
  const rec = await page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).filter(r => /示範影片/.test(r.event)).map(r => r.event + '/' + r.source));
  assert.deepEqual(rec, ['看示範影片/動畫示範', '看完示範影片/動畫示範']);
  await page.click('[data-close-video="1"]'); assert.equal(await page.$('#videoSlot1'), null);
  // 長方形示範的數字和學生這一題不同
  const q = await student('rectangle', { video: 'always' });
  await q.start(); await q.choose('target', 'inside'); await q.check(); await q.next();
  assert.ok(await q.page.$('[data-video="1"]'), '設定「每一步」時一開始就有按鈕');
  const ex = await q.page.evaluate(() => window.stepDemo.example('rectangle', [4, 2, 0]));
  assert.notDeepEqual(ex.slice(0, 2), [4, 2]);
  const off = await student('rectangle', { video: 'off', mode: 'demo' }); await off.start();
  assert.equal(await off.page.$('[data-video]'), null, '關閉時不出現');
  assert.deepEqual([...p.errors, ...q.errors, ...off.errors], []);
});

test('老師上傳影片取代動畫：學生看到老師的影片；刪除後改回動畫', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ video: 'always' });
  const t = await browser.newPage(); await t.goto(base + '/teacher.html'); await t.waitForSelector('[data-vupload="1"]');
  assert.match(await t.textContent('#vstatus1'), /動畫示範/);
  await t.setInputFiles('[data-vupload="1"]', fileURLToPath(new URL('./fixtures/sample.webm', import.meta.url)));
  await t.waitForFunction(() => /已上傳/.test(document.querySelector('#vstatus1').textContent));
  await t.click('#publish'); await t.waitForFunction(() => /已發布/.test(document.querySelector('#status').textContent));
  const vid = await t.evaluate(async () => (await (await fetch('/api/lessons')).json()).config.rectangle.videos[1]);
  assert.match(vid, /^v_/);
  const p = await student('rectangle', { video: 'always' }), page = p.page;
  await p.start(); await p.choose('target', 'inside'); await p.check(); await p.next();
  await page.click('[data-video="1"]');
  await page.waitForSelector('#videoSlot1 video');
  await page.waitForFunction(() => { const v = document.querySelector('#videoSlot1 video'); return v && v.readyState >= 1; }, null, { timeout: 10000 });
  assert.equal(await page.$('#videoSlot1 .sd-stage'), null, '有老師的影片就不播動畫');
  assert.ok((await page.$eval('#videoSlot1 video', v => v.duration)) > 1);
  // 老師刪除影片 → 改回動畫
  await t.click('[data-vremove="1"]'); await t.click('#publish'); await t.waitForFunction(() => /已發布/.test(document.querySelector('#status').textContent));
  const q = await student('rectangle', { video: 'always' });
  await q.start(); await q.choose('target', 'inside'); await q.check(); await q.next();
  await q.page.click('[data-video="1"]'); await q.page.waitForSelector('#videoSlot1 .sd-stage');
  assert.equal((await t.evaluate(async id => (await fetch('/api/videos/' + id)).status, vid)), 404, '沒有教材在用的影片會從伺服器刪除');
  await t.close();
  assert.deepEqual([...p.errors, ...q.errors], []);
});

test('教師使用手冊：第 19 版內容，備課頁與教師觀察都有連結', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('#mode');
  assert.ok(await page.$('header a[href="seven-guide.html"]'));
  await page.goto(base + '/seven-guide.html');
  const text = await page.textContent('main');
  for (const k of ['第 19 版', '學習地圖', '依序解鎖', 'N-4-11', '梯形', '教學階段', '示範影片', '注音', '進步曲線', '數字目標', '關掉分頁才會清除']) assert.ok(text.includes(k), k);
  const ids = await page.$$eval('.toc a', a => a.map(x => x.getAttribute('href').slice(1)));
  for (const id of ids) assert.ok(await page.$('#' + id), '目錄連結 ' + id);
  await page.close();
  const p = await student('rectangle'); await p.page.click('#teacher');
  assert.ok(await p.page.$('#toolBody a[href="seven-guide.html"]'));
});

// ---------- 第 19 版：學習地圖與新活動 ----------
async function begin(p) { await p.choose('goal', 'any'); await p.choose('confidence', 'mid'); await p.page.click('[data-choice="method"]'); await p.page.click('#start'); await p.page.waitForTimeout(60); }
async function act(id, settings = {}) {
  await setup(); await publish(settings);
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}/seven.html?a=${id}`); await page.waitForSelector('#start');
  const p = { page, errors, choose: (k, v) => page.click(`[data-choice="${k}"][data-value="${v}"]`), check: async () => { await page.click('#check'); await page.waitForTimeout(60); }, next: async () => { await page.click('#next'); await page.waitForTimeout(60); }, text: sel => page.evaluate(s => document.querySelector(s)?.innerText ?? '', sel) };
  await begin(p); return p;
}
const svgCells = (p, sel) => p.page.$$eval(sel, l => l.map(e => e.getAttribute('data-cell') || e.getAttribute('data-tile-at') || e.getAttribute('data-est') || e.getAttribute('data-side')));

test('學習地圖：依單元列出活動；老師指派的才給學生；依序解鎖；完成後得到星星', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { assigned: ['compare', 'tile', 'rectangle'], sequential: true } });
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/seven.html'); await page.waitForSelector('.map-card');
  const units = await page.$$eval('.map-unit h2', h => h.map(x => x.innerText.trim()));
  assert.ok(units.some(u => /面積是什麼/.test(u)) && units.some(u => /周長和面積/.test(u)), '老師看得到所有單元');
  assert.ok(await page.$('.map-card.off[data-map="perimeter"]'), '沒指派的對老師顯示為灰色');
  assert.ok(await page.$('.map-card.locked[data-map="tile"]'), '依序解鎖：第二個先鎖住');
  // 完成 1-1 一題 → 第二個解鎖
  await page.click('[data-map="compare"]'); await page.waitForSelector('#start');
  const p = { page, choose: (k, v) => page.click(`[data-choice="${k}"][data-value="${v}"]`) };
  await begin(p);
  await p.choose('guess', 'A'); await page.click('#check'); await page.click('#next');
  const nCells = await page.locator('#figure1 [data-cell]').count(); for (let i = 0; i < nCells; i++) await page.locator('#figure1 [data-cell]').nth(i).dispatchEvent('click');
  const counts = await page.evaluate(() => { const l = [...document.querySelectorAll('#figure1 [data-cell]')].map(e => e.getAttribute('data-cell')[0]); return [l.filter(x => x === 'A').length, l.filter(x => x === 'B').length]; });
  await page.fill('#countA', String(counts[0])); await page.fill('#countB', String(counts[1])); await page.click('#check'); await page.click('#next');
  await page.click(`[data-choice="cmp"][data-value="${counts[0] > counts[1] ? 'A' : counts[0] < counts[1] ? 'B' : 'same'}"]`); await page.click('#check'); await page.click('#next');
  assert.match(await page.textContent('h1'), /完成了/);
  await page.click('[data-choice="reason"]'); await page.click('[data-choice="nextMethod"]'); await page.click('#new'); await page.waitForTimeout(80);
  await page.click('.map-link'); await page.waitForSelector('.map-card');
  assert.match(await page.textContent('[data-map="compare"] .map-stars'), /⭐/);
  assert.equal(await page.$('.map-card.locked[data-map="tile"]'), null, '完成後解鎖下一個');
  assert.ok(await page.$('.map-card.locked[data-map="rectangle"]'));
  assert.deepEqual(errs, []);
});

test('1-2 鋪方格：規則、要鋪滿才能過、塊數與面積單位', { skip: skip || !distReady }, async () => {
  const p = await act('tile');
  await p.choose('rule', 'any'); await p.check(); assert.match(await p.text('#feedback0'), /空隙/);
  await p.choose('rule', 'ok'); await p.check(); await p.next();
  const n = await p.page.locator('#figure1 [data-tile-at]').count();
  await p.page.locator('#figure1 [data-tile-at]').nth(0).dispatchEvent('click'); await p.check(); assert.match(await p.text('#feedback1'), /還有 \d+ 個空隙/);
  for (let i = 1; i < n; i++) await p.page.locator('#figure1 [data-tile-at]').nth(i).dispatchEvent('click');
  await p.check(); assert.match(await p.text('#feedback1'), /答對了/); await p.next();
  await p.page.fill('#count', String(n)); await p.check(); await p.next();
  await p.page.fill('#area', String(n)); await p.choose('unit', 'cm'); await p.check(); assert.match(await p.text('#feedback3'), /長度/);
  await p.choose('unit', 'cm2'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`面積是 ${n} 平方公分`));
  assert.deepEqual(p.errors, []);
});

test('1-3 剪開再拼與 1-4 估一估：操作、數格、半格合起來、估測差距回饋', { skip: skip || !distReady }, async () => {
  const p = await act('conserve');
  await p.choose('guess', 'big'); await p.check(); await p.next();
  await p.check(); assert.match(await p.text('#feedback1'), /剪開/);
  await p.page.click('#cutBtn'); await p.page.click('#moveBtn'); await p.check(); await p.next();
  const n = await p.page.$$eval('.ac-pair .ac-fig:first-child rect.ac-piece0, .ac-pair .ac-fig:first-child rect.ac-piece1', l => l.length);
  await p.page.fill('#before', String(n)); await p.page.fill('#after', String(n)); await p.check(); await p.next();
  await p.choose('concl', 'big'); await p.check(); await p.choose('concl', 'same'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), /面積一樣大/);
  const q = await act('estimate');
  await q.page.fill('#guess', '20'); await q.check(); await q.next();
  const full = (await svgCells(q, '#figure1 [data-est]')).length; await q.page.fill('#full', String(full)); await q.check(); await q.next();
  const half = (await svgCells(q, '#figure2 [data-est]')).length; await q.page.fill('#half', String(half)); await q.check(); await q.next();
  await q.page.fill('#total', String(full + half)); await q.check(); if (half) assert.match(await q.text('#feedback3'), /兩個湊成一格/);
  await q.page.fill('#total', String(full + half / 2)); await q.check(); await q.next();
  assert.match(await q.text('.done-banner'), /你估 20/);
  assert.deepEqual([...p.errors, ...q.errors], []);
});

test('2-1 周長、2-2 面積還是周長、2-3 周長一樣面積一樣嗎', { skip: skip || !distReady }, async () => {
  const p = await act('perimeter');
  await p.choose('what', 'inside'); await p.check(); assert.match(await p.text('#feedback0'), /面積/);
  await p.choose('what', 'edge'); await p.check(); await p.next();
  for (let i = 0; i < 4; i++) await p.page.locator('#figure1 [data-side]').nth(i).dispatchEvent('click');
  await p.check(); assert.match(await p.text('#feedback1'), /答對了/); await p.next();
  const lens = await p.page.$$eval('#figure2 .ac-len', l => l.map(e => parseInt(e.textContent)));
  await p.choose('formula', 'area'); await p.check(); assert.match(await p.text('#feedback2'), /面積/);
  await p.choose('formula', 'sum'); await p.page.fill('#per', String(lens.reduce((x, y) => x + y, 0))); await p.check(); await p.next();
  await p.choose('unit', 'cm2'); await p.check(); assert.match(await p.text('#feedback3'), /面積的單位/);
  await p.choose('unit', 'cm'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), /周長是 \d+ 公分/);
  const w = await act('which');
  for (let i = 0; i < 3; i++) {
    const q = await w.text(`#feedback${i}`);
    await w.choose('sit' + i, 'area'); await w.check();
    if (/周長/.test(await w.text('#feedback' + i))) { await w.choose('sit' + i, 'per'); await w.check(); }
    assert.match(await w.text('#feedback' + i), /答對了/); await w.next();
  }
  assert.match(await w.text('h1'), /完成了/);
  const s = await act('samePerimeter', { difficulty: 'easy' });
  await s.choose('guess', 'same'); await s.check(); await s.next();
  const r = await s.page.$eval('#figure1 svg', e => e.getAttribute('aria-label').match(/\d+/g).map(Number));
  await s.page.fill('#pA', String(2 * (r[0] + r[1]))); await s.page.fill('#pB', String(2 * (r[2] + r[3]))); await s.check(); await s.next();
  await s.page.fill('#aA', String(r[0] * r[1])); await s.page.fill('#aB', String(r[2] * r[3])); await s.check(); await s.next();
  await s.choose('concl', 'notsure'); await s.check(); await s.next();
  assert.match(await s.text('.done-banner'), /周長一樣，面積不一定一樣/);
  assert.deepEqual([...p.errors, ...w.errors, ...s.errors], []);
});

test('新活動也有提示、動畫示範、紀錄與 CSV 的單元欄位', { skip: skip || !distReady }, async () => {
  const p = await act('tile', { video: 'always' });
  await p.choose('rule', 'any'); await p.check(); await p.check(); await p.check();   // 第 25 版：空白按檢查不給提示，要選了才算
  assert.match(await p.text('#hintText0'), /提示 3／3/);
  await p.page.click('[data-video="0"]'); await p.page.waitForSelector('#videoSlot0 .sd-plugin', { timeout: 8000 });
  assert.equal(await p.page.$('#videoSlot0 [data-choice]'), null, '示範畫面不會出現可作答的按鈕');
  await p.page.click('#teacher');
  const csv = await p.page.evaluate(() => { const r = JSON.parse(sessionStorage.getItem('area-records-v16')); return r.filter(x => x.actId === 'tile').length; });
  assert.ok(csv > 3);
  assert.match(await p.text('#toolBody'), /鋪方格的規則/);
  assert.deepEqual(p.errors, []);
});

test('教師備課：課綱路徑、指派、依序解鎖可以儲存；新活動可以個別設定難度與提示', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('[data-path="g3"]');
  await page.click('[data-path="g3"]'); await page.check('#sequential');
  await page.selectOption('#shape', 'tile'); await page.selectOption('#difficulty', 'challenge');
  await page.fill('[data-hint="1"]', '一塊一塊放，不要留空隙。');
  await page.click('#publish'); await page.waitForFunction(() => /已發布/.test(document.querySelector('#status').textContent));
  const c = await page.evaluate(async () => (await (await fetch('/api/lessons')).json()).config);
  assert.deepEqual(c.map.assigned, ['compare', 'tile', 'conserve', 'estimate', 'rectangle', 'square']);
  assert.equal(c.map.sequential, true); assert.equal(c.activities.tile.settings.difficulty, 'challenge');
  assert.equal(c.activities.tile.hints[1], '一塊一塊放，不要留空隙。');
  await page.close();
});

test('3-2 知道面積找邊長、3-3 排長方形', { skip: skip || !distReady }, async () => {
  const p = await act('inverse', { difficulty: 'easy' });
  await p.choose('known', 'two'); await p.check(); assert.match(await p.text('#feedback0'), /面積已經知道/);
  await p.choose('known', 'area'); await p.check(); await p.next();
  const [area, a] = (await p.text('.ac-big')).match(/\d+/g).map(Number).reverse();   // 「現在一共 a 格，要剛好 area 格」
  await p.check(); assert.match(await p.text('#feedback1'), /還差/);
  for (let i = 1; i < area / a; i++) await p.page.click('#moreRow');
  await p.check(); assert.match(await p.text('#feedback1'), /答對了/); await p.next();
  await p.page.fill('#side', String(area)); await p.check(); assert.match(await p.text('#feedback2'), /這是面積/);
  await p.page.fill('#side', String(area / a)); await p.check(); await p.next();
  await p.page.fill('#product', String(area)); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`寬是 ${area / a} 公分`));
  const q = await act('arrange');   // 一般：12 格
  for (let i = 0; i < 3; i++) await q.page.click('#wm0'); for (let i = 0; i < 2; i++) await q.page.click('#hm0');   // 4×3
  await q.check(); assert.match(await q.text('#feedback0'), /答對了/); await q.next();
  await q.check(); assert.match(await q.text('#feedback1'), /一樣/);
  for (let i = 0; i < 2; i++) await q.page.click('#wm1');   // 6×3 = 18
  await q.check(); assert.match(await q.text('#feedback1'), /多了 6 格/);
  await q.page.click('#hl1'); await q.check(); assert.match(await q.text('#feedback1'), /答對了/); await q.next();   // 6×2
  assert.match(await q.text('.activity'), /已經排出 2 種/);   // 小圖列出已排的
  for (let i = 0; i < 4; i++) await q.page.click('#wl2'); for (let i = 0; i < 4; i++) await q.page.click('#hm2');
  assert.ok(await q.page.$('.ac-dup'), '轉過來的會疊在一起給學生看');
  await q.check(); assert.match(await q.text('#feedback2'), /排過了/);
  await q.page.click('#wl2'); for (let i = 0; i < 6; i++) await q.page.click('#hm2');   // 1×12
  await q.check(); assert.match(await q.text('#feedback2'), /答對了/);
  assert.equal(await q.page.$$eval('.ac-found', e => e.length), 3);
  await q.next();
  await q.choose('concl', 'same'); await q.check(); await q.next();
  assert.match(await q.text('.done-banner'), /1×12、2×6、3×4/);
  assert.deepEqual([...p.errors, ...q.errors], []);
});

test('3-4 複合圖形與 3-5 平方公尺（換算預設關閉，老師可開啟）', { skip: skip || !distReady }, async () => {
  const p = await act('composite', { difficulty: 'easy' });   // 5×4 缺 2×2
  await p.choose('cut', 'd'); await p.check(); assert.match(await p.text('#feedback0'), /三角形/);
  await p.page.locator('#figure0 [data-cut="h"]').dispatchEvent('click'); await p.check(); assert.match(await p.text('#feedback0'), /答對了/); await p.next();
  await p.page.fill('#l0', '3'); await p.page.fill('#w0', '2'); await p.page.fill('#a0', '6'); await p.check(); await p.next();   // 上面 3×2
  await p.page.fill('#l1', '5'); await p.page.fill('#w1', '3'); await p.page.fill('#a1', '15'); await p.check(); assert.match(await p.text('#feedback2'), /邊/);   // 下面是 5×2
  await p.page.fill('#w1', '2'); await p.page.fill('#a1', '14'); await p.check(); assert.match(await p.text('#feedback2'), /再算一次/);
  await p.page.fill('#a1', '10'); await p.check(); await p.next();
  await p.page.fill('#total', '16'); await p.check(); await p.next();
  await p.choose('unit', 'cm2'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), /面積是 16 平方公分/);
  const q = await act('squareMeter', { difficulty: 'easy' });
  assert.equal(await q.page.$$eval('.step-meter .dot', d => d.length), 4, '預設沒有換算步驟');
  await q.choose('what', 'cm'); await q.check(); await q.choose('what', 'm'); await q.check(); await q.next();
  for (let i = 0; i < 3; i++) { const label = await q.page.$eval(`[data-choice-group="u${i}"] legend`, e => e.textContent); await q.choose('u' + i, /教室|籃球|黑板|房間/.test(label) ? 'm2' : 'cm2'); }
  await q.check(); assert.match(await q.text('#feedback1'), /答對了/); await q.next();
  const correct = await q.page.$$eval('[data-choice="est"]', b => b.map(x => x.dataset.value));
  for (const v of correct) { await q.choose('est', v); await q.check(); if (/答對了/.test(await q.text('#feedback2'))) break; }
  await q.next();
  const [a, b] = (await q.text('.ac-big')).match(/\d+/g).map(Number);
  await q.page.fill('#area', String(2 * (a + b))); await q.choose('unit', 'm2'); await q.check(); assert.match(await q.text('#feedback3'), /周長/);
  await q.page.fill('#area', String(a * b)); await q.check(); await q.next();
  assert.match(await q.text('.done-banner'), new RegExp(`${a * b} 平方公尺`));
  const r = await act('squareMeter', { convert: true });
  assert.equal(await r.page.$$eval('.step-meter .dot', d => d.length), 5, '老師開啟後有換算步驟');
  assert.deepEqual([...p.errors, ...q.errors, ...r.errors], []);
});

test('4-3 梯形：兩片拼成平行四邊形、找上底下底與高、要除以 2', { skip: skip || !distReady }, async () => {
  const p = await act('trapezoid', { difficulty: 'easy' });
  await p.choose('target', 'inside'); await p.check(); await p.next();
  await p.check(); assert.match(await p.text('#feedback1'), /先按上面的按鈕/);
  await p.page.click('#trTake'); await p.page.click('#trJoin');
  assert.equal(await p.page.$('[data-choice="relation"]'), null);   // 第 25 版：先數用了幾片
  await p.choose('pieces', '1'); await p.check(); assert.match(await p.text('#feedback1'), /再數一次/);
  await p.choose('pieces', '2');
  await p.choose('relation', 'same'); await p.check(); assert.match(await p.text('#feedback1'), /兩片/);
  await p.choose('relation', 'half'); await p.check(); await p.next();
  await p.check(); assert.match(await p.text('#feedback2'), /先點上面和下面的邊/);
  await p.page.locator('#figure2 [data-edge="top"]').dispatchEvent('click'); await p.page.locator('#figure2 [data-edge="bottom"]').dispatchEvent('click');
  const [t, b] = (await p.text('#figure2')).match(/\d+/g).map(Number);
  await p.page.fill('#top', String(b)); await p.page.fill('#bottom', String(t)); await p.check(); assert.match(await p.text('#feedback2'), /相反/);
  await p.page.fill('#top', String(t)); await p.page.fill('#bottom', String(b)); await p.check(); await p.next();
  await p.choose('line', 'A'); await p.check(); assert.match(await p.text('#feedback3'), /斜的邊/);
  await p.page.locator('#figure3 [data-line="B"]').dispatchEvent('click'); await p.check(); assert.match(await p.text('#feedback3'), /找到高了/);
  const h = Number((await p.text('#figure3')).match(/高 (\d+)/)[1]);
  await p.page.fill('#height', String(h)); await p.check(); await p.next();
  await p.choose('formula', 'full'); await p.check(); assert.match(await p.text('#feedback4'), /兩片/);
  await p.choose('formula', 'half'); await p.page.fill('#ft', String(t)); await p.page.fill('#fb', String(b)); await p.page.fill('#fh', String(h)); await p.check(); await p.next();
  await p.page.fill('#total', String((t + b) * h)); await p.check(); assert.match(await p.text('#feedback5'), /÷ 2/);
  await p.page.fill('#total', String((t + b) * h / 2)); await p.check(); await p.next();
  await p.choose('unit', 'cm'); await p.check(); await p.choose('unit', 'cm2'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`面積是 ${(t + b) * h / 2} 平方公分`));
  assert.deepEqual(p.errors, []);
});

test('5-1 生活應用題：判斷面積或周長、選算式、計算、單位', { skip: skip || !distReady }, async () => {
  for (const level of ['easy', 'challenge']) {
    const p = await act('word', { difficulty: level });
    const text = await p.text('.lesson-prompt'); const per = /一圈|籬笆|花邊/.test(text);
    await p.choose('kind', per ? 'area' : 'per'); await p.check(); assert.match(await p.text('#feedback0'), per ? /周長/ : /面積/);
    await p.choose('kind', per ? 'per' : 'area'); await p.check(); await p.next();
    for (const v of ['d1', 'ok']) { await p.choose('formula', v); await p.check(); }
    assert.match(await p.text('#feedback1'), /答對了/); await p.next();
    const expr = (await p.text('.ac-big')).replace(/\s*=.*$/, '').replace(/×/g, '*').replace(/÷/g, '/');
    const ans = Function(`return ${expr}`)();
    await p.page.fill('#answer', String(ans + 1)); await p.check(); assert.match(await p.text('#feedback2'), /再算一次/);
    await p.page.fill('#answer', String(ans)); await p.check(); await p.next();
    const m = /公尺/.test(text) ? 'm' : 'cm', right = per ? m : m + '2', wrong = per ? m + '2' : m;
    await p.choose('unit', wrong); await p.check(); assert.match(await p.text('#feedback3'), per ? /不用「平方」/ : /要有「平方」/);
    await p.choose('unit', right); await p.check(); await p.next();
    assert.match(await p.text('.done-banner'), new RegExp(`答案是 ${ans} `));
    assert.deepEqual(p.errors, []);
  }
});

test('新活動也可以問 AI：送出活動與步驟名稱，不送題目數字；AI 不能用時改顯示固定提示', { skip: skip || !distReady }, async () => {
  const p = await act('trapezoid');
  let sent = null;
  await p.page.route('**/api/ai-support', async route => { sent = JSON.parse(route.request().postData()); await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: '先找有直角記號的那一條線。' }) }); });
  for (let i = 0; i < 2; i++) { await p.choose('target', 'border'); await p.check(); if (await p.page.$('#ackHint')) await p.page.click('#ackHint'); }
  await p.page.click('#aiHint0'); await p.page.waitForTimeout(150);
  assert.equal(sent.shape, 'trapezoid'); assert.equal(sent.stepTitle, '看題目'); assert.equal(sent.issue, 'target'); assert.ok(!('problem' in sent));
  assert.match(await p.text('#aiMsg0'), /直角記號/);
  await p.page.unroute('**/api/ai-support');
  await p.page.route('**/api/ai-support', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"ai_unavailable"}' }));
  await p.page.click('#aiHint0'); await p.page.waitForTimeout(150);
  assert.match(await p.text('#aiMsg0'), /AI 現在不能用/);
  assert.deepEqual(p.errors, []);
});

// ---------- 第 22 版：學習小幫手 ----------
const buddySays = page => page.evaluate(() => document.querySelector('#buddyBubble:not([hidden])')?.innerText ?? '');
const buddyLog = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16') || '[]').filter(r => r.event === '小幫手').map(r => r.action));

test('小幫手：很久沒動先問要不要幫忙，按「好」打開提示；再等一樣久幫忙打開「我卡住了」；有動作就重新計時', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { buddyWait: 30, buddyVoice: false, support: 'faded' }, undefined, { clock: true });
  await p.start();
  assert.ok(await p.page.$('#buddy'), '解題頁有小幫手');
  await p.page.clock.runFor(20000); assert.equal(await buddySays(p.page), '', '還沒到時間');
  await p.page.click('h1'); await p.page.clock.runFor(20000);
  assert.equal(await buddySays(p.page), '', '學生有動作就重新計時');
  await p.page.clock.runFor(11000);
  assert.match(await buddySays(p.page), /要不要我幫你/);
  await p.page.click('#buddyBubble [data-buddy="0"]');
  assert.match(await p.text('#hintText0'), /提示 1／3/, '按「好」打開第 1 層提示');
  await p.page.clock.runFor(31000); assert.match(await buddySays(p.page), /要不要我幫你/);
  await p.page.clock.runFor(30000);
  assert.ok(await p.page.$('#stuckPanel0'), '再等一樣久就打開「我卡住了」');
  assert.match(await buddySays(p.page), /我卡住了/);
  const log = await buddyLog(p.page);
  for (const a of ['主動問要不要幫忙', '接受提示', '主動打開我卡住了']) assert.ok(log.includes(a), a);
  assert.deepEqual(p.errors, []);
});

test('小幫手：同一步答錯 2 次鼓勵、3 次打開「我卡住了」；答對會稱讚；小測驗只鼓勵不給提示；老師可以關掉', { skip: skip || !distReady }, async () => {
  let p = await student('rectangle', { buddyVoice: false });
  await p.start();
  await p.choose('target', 'border'); await p.check(); assert.equal(await buddySays(p.page), '');
  await p.choose('target', 'corner'); await p.check(); assert.match(await buddySays(p.page), /慢慢來/, '很快又答錯：先看提示');
  await p.check(); assert.ok(await p.page.$('#stuckPanel0'), '答錯 3 次打開我卡住了');
  await p.choose('target', 'inside'); await p.check(); assert.match(await buddySays(p.page), /答對了|做得好|做到了/);
  assert.deepEqual(p.errors, []);

  p = await student('rectangle', { buddyWait: 30, buddyVoice: false, mode: 'probe' }, undefined, { clock: true });
  await p.start(); await p.page.clock.runFor(31000);
  assert.match(await buddySays(p.page), /慢慢想/);
  assert.equal(await p.page.$('#hintText0:not([hidden])'), null, '小測驗不給提示');

  p = await student('rectangle', { buddy: false });
  await p.start(); assert.equal(await p.page.$('#buddy'), null, '老師關掉就沒有小幫手');
  assert.deepEqual(p.errors, []);
});

test('專心提醒：先問學生可不可以用鏡頭；轉頭或看不到臉幾秒後提醒、回來說歡迎；可以關掉鏡頭', { skip: skip || !distReady }, async () => {
  const init = () => { window.__g = { face: true, turn: 0 }; window.areaBuddyTestDetector = { detect: () => window.__g }; };
  const p = await student('rectangle', { attention: true, attentionSec: 3, buddyVoice: false }, undefined, { clock: true, init });
  await p.start();
  assert.match(await buddySays(p.page), /不會存起來/, '先說明並問學生');
  assert.ok(!(await p.page.isVisible('#buddyCam')), '還沒同意，鏡頭不開');
  await p.page.click('#buddyBubble [data-buddy="0"]'); await p.page.clock.runFor(500);
  assert.ok(await p.page.isVisible('#buddyCam'), '同意後顯示「鏡頭開著」');
  await p.page.evaluate(() => { window.__g = { face: true, turn: 0.8 }; });
  await p.page.clock.runFor(2000); assert.doesNotMatch(await buddySays(p.page), /眼睛看這裡/, '轉頭不到 3 秒不提醒');
  await p.page.clock.runFor(1500); assert.match(await buddySays(p.page), /眼睛看這裡/);
  await p.page.evaluate(() => { window.__g = { face: true, turn: 0.1 }; });
  await p.page.clock.runFor(500); assert.match(await buddySays(p.page), /歡迎回來/);
  await p.page.evaluate(() => { window.__g = { face: false, turn: 0 }; });
  await p.page.clock.runFor(5000); assert.doesNotMatch(await buddySays(p.page), /眼睛看這裡/, '兩次提醒至少隔 20 秒');
  await p.page.clock.runFor(20000); assert.match(await buddySays(p.page), /眼睛看這裡/, '看不到臉也提醒');
  // 臉的方向：鼻尖在兩眼中間是正面，偏到一邊是轉頭
  const turn = await p.page.evaluate(() => { const pts = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 })); pts[33] = { x: 0.4 }; pts[263] = { x: 0.6 }; pts[1] = { x: 0.5 }; const a = areaBuddy.gaze(pts); pts[1] = { x: 0.59 }; const b = areaBuddy.gaze(pts); return [areaBuddy.looking(a), areaBuddy.looking(b), areaBuddy.looking(areaBuddy.gaze(undefined))]; });
  assert.deepEqual(turn, [true, false, false]);
  await p.page.click('#buddyCamOff'); assert.ok(!(await p.page.isVisible('#buddyCam')));
  const log = await buddyLog(p.page);
  for (const a of ['同意用鏡頭', '鏡頭開始', '專心提醒', '回來看螢幕', '學生關掉鏡頭']) assert.ok(log.includes(a), a);
  assert.deepEqual(p.errors, []);
});

test('教師備課：學習小幫手與專心提醒的設定可以儲存', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ buddy: true, buddyWait: 60, buddyVoice: true, attention: false, attentionSec: 5 });
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('#buddy');
  assert.ok(await page.$eval('#buddy', e => e.checked), '預設開啟小幫手');
  assert.ok(!(await page.$eval('#attention', e => e.checked)), '鏡頭預設關閉');
  await page.selectOption('#buddyWait', '90'); await page.check('#attention'); await page.selectOption('#attentionSec', '8'); await page.uncheck('#buddyVoice');
  await page.click('#saveDraft'); await page.waitForFunction(() => /儲存|草稿/.test(document.getElementById('status').textContent));
  const s = await page.evaluate(async () => { const r = await (await fetch('/api/teacher/lessons')).json(); return r.draft.rectangle.settings; });
  assert.deepEqual([s.buddy, s.buddyWait, s.buddyVoice, s.attention, s.attentionSec], [true, 90, false, true, 8]);
  await page.close();
});

test('小幫手：學生一直在動但一直答錯——同一個錯答案提醒換想法；在同一步待太久，就算一直在動也問要不要幫忙', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { buddyWait: 30, buddyVoice: false }, undefined, { clock: true });
  await p.start();
  await p.choose('target', 'border'); await p.check(); await p.page.clock.runFor(12000);
  await p.choose('target', 'corner'); await p.check(); assert.match(await buddySays(p.page), /再試一次/, '隔一陣子答錯第 2 次：鼓勵');
  await p.page.clock.runFor(12000); await p.check();
  assert.ok(await p.page.$('#stuckPanel0'), '第 3 次打開我卡住了');
  await p.page.click('[data-stuck-pick="hint"]').catch(() => {});
  await p.page.clock.runFor(12000); await p.check();
  assert.match(await buddySays(p.page), /剛剛試過了/, '同一個錯答案又試一次');
  // 一直點選項（每 10 秒動一次），空閒計時一直歸零，但同一步待了 90 秒就問
  for (let i = 0; i < 6; i++) { await p.choose('target', i % 2 ? 'border' : 'corner'); await p.page.clock.runFor(10000); }
  assert.match(await buddySays(p.page), /做了很久/);
  await p.choose('target', 'border'); assert.match(await buddySays(p.page), /做了很久/, '學生繼續動，問題不會收起');
  await p.page.click('#buddyBubble [data-buddy="0"]');
  assert.ok(await p.page.$('#stuckPanel0'), '按「好，幫我」打開我卡住了');
  const log = await buddyLog(p.page);
  for (const a of ['同一個錯答案', '同一步做很久']) assert.ok(log.includes(a), a);
  assert.deepEqual(p.errors, []);
});

// ---------- 第 22 版：現場試用紀錄（Google 試算表） ----------
const SHEET_URL = 'https://script.google.com/macros/s/TESTdeployment1234/exec';
async function fieldStudent(settings = {}, opts = {}) {
  const posts = [], state = { fail: false };
  const p = await student('rectangle', { buddyVoice: false, __research: { url: SHEET_URL, key: 'field-2026', teachers: 4, students: 6 }, ...settings }, undefined, {
    ...opts,
    init: opts.init
  });
  await p.page.context().route(SHEET_URL, async route => {
    if (state.fail) return route.abort();
    const body = JSON.parse(route.request().postData()); posts.push(body);
    route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body.key === 'field-2026' ? { ok: true, saved: (body.rows || []).map(r => r.rid) } : { ok: false, error: 'bad_key' }) });
  });
  const rows = sheet => posts.flatMap(b => b.rows || []).filter(r => !sheet || r.sheet === sheet);
  return { ...p, posts, rows, state };
}
async function pickWho(page, { teacher = 'T01', num = '03', device = '電腦', camera = 'no', names = '' } = {}) {
  await page.waitForSelector('#researchWho[open]');
  if (names) { assert.equal(await page.$eval('#researchWho .names', d => d.open), true, '還沒填姓名清單時預設展開'); await page.fill('#researchNames', names); }
  for (const [g, v] of [['teacher', teacher], ['num', num], ['device', device], ['camera', camera]]) await page.click(`#researchWho [data-pick="${g}"] [data-v="${v}"]`);
  await page.click('#researchStart');
}

test('現場試用：開始前老師點選代號（不用打字）；沒選齊不能開始；也可以選老師自己試用不記錄', { skip: skip || !distReady }, async () => {
  const p = await fieldStudent();
  await p.page.waitForSelector('#researchWho[open]');
  await p.page.click('#researchStart');
  assert.match(await p.text('#researchWhyNot'), /教師代號.*學生號碼.*鏡頭同意/);
  await p.page.click('#researchWho [data-pick="teacher"] [data-v="T02"]'); await p.page.click('#researchWho [data-pick="num"] [data-v="05"]'); await p.page.click('#researchWho [data-pick="camera"] [data-v="yes"]');
  await p.page.click('#researchStart');
  assert.match(await p.text('#researchBar .who'), /T02-S05/);
  await p.page.click('#researchFlush'); await p.page.waitForTimeout(300);
  const start = p.rows('場次')[0];
  assert.equal(start.teacher, 'T02'); assert.equal(start.student, 'T02-S05'); assert.equal(start.cameraConsent, '是'); assert.equal(start.version, 'v40'); assert.equal(start.sessionNo, 1, '開始本節：第 1 節');
  assert.ok(p.rows('教師設定').some(r => r.actId === 'rectangle' && r.buddy === '開'), '記下老師這次的設定');
  assert.ok(!JSON.stringify(p.posts).match(/姓名/), '不傳姓名欄位');

  const q = await fieldStudent();
  await q.page.waitForSelector('#researchWho[open]'); await q.page.click('#researchSkip');
  assert.equal(await q.page.$('#researchBar'), null, '老師自己試用：沒有試用工具列');
  await q.start(); await q.choose('target', 'border'); await q.check(); await q.page.waitForTimeout(300);
  assert.equal(q.posts.length, 0, '不記錄就不上傳');
  assert.deepEqual([...p.errors, ...q.errors], []);
});

test('現場試用：每筆紀錄帶代號上傳；老師即時按鈕、教師觀察勾選；姓名會被擋下；斷線先存著再補傳', { skip: skip || !distReady }, async () => {
  const p = await fieldStudent();
  await pickWho(p.page, { names: '王小明\n阿華' });
  await p.start(); await p.choose('target', 'border'); await p.check();
  await p.page.click('[data-quick="help"]'); await p.page.click('[data-quick="wrongBuddy"]');
  await p.page.click('#teacher'); await p.page.selectOption('#buddyReact', '覺得煩'); await p.page.fill('#evidence', '王小明一直看窗外'); await p.page.click('#saveObservation');
  assert.match(await p.text('#observed'), /自動上傳/); await p.page.click('#closeTools');
  await p.page.click('#researchFlush'); await p.page.waitForTimeout(300);
  const ops = p.rows('操作紀錄');
  assert.ok(ops.some(r => r.event === '步驟檢核' && r.correct === '否' && r.student === 'T01-S03'));
  const obs = p.rows('教師觀察');
  assert.deepEqual(obs.filter(r => r.kind === '教師即時紀錄').map(r => r.tag), ['老師幫忙了', '小方這次不準']);
  const o = obs.find(r => r.kind === '教師觀察');
  assert.equal(o.buddyReact, '覺得煩'); assert.equal(o.note, '○○一直看窗外', '姓名改成○○');
  assert.ok(!JSON.stringify(p.posts).includes('王小明'), '姓名完全沒有上傳');
  assert.match(await p.text('#researchCount'), /都上傳了/);

  p.state.fail = true;
  await p.page.click('[data-quick="engaged"]'); await p.page.click('#researchFlush'); await p.page.waitForTimeout(300);
  assert.match(await p.text('#researchCount'), /上傳失敗/);
  assert.ok(await p.page.evaluate(() => areaResearch.pending()) > 0, '失敗的留在佇列');
  p.state.fail = false;
  await p.page.click('#researchFlush'); await p.page.waitForTimeout(300);
  assert.equal(await p.page.evaluate(() => areaResearch.pending()), 0);
  assert.ok(p.rows('教師觀察').some(r => r.tag === '很投入'), '補傳成功');

  // 一批不超過 30 KB（離頁時 keepalive 上限 64 KB），中文很多時自動分成好幾批
  const before = p.posts.length;
  await p.page.evaluate(() => { for (let i = 0; i < 60; i++) areaResearch.record({ event: '測試', shape: '長方形', cycle: 1, note: '中文說明'.repeat(300) }); });
  await p.page.click('#researchFlush'); await p.page.waitForTimeout(600);
  const sizes = p.posts.slice(before).map(b => Buffer.byteLength(JSON.stringify(b)));
  assert.ok(sizes.length >= 3 && sizes.every(n => n <= 30000), '每批大小：' + sizes.join(','));
  assert.equal(await p.page.evaluate(() => areaResearch.pending()), 0);
  assert.deepEqual(p.errors, []);
});

test('現場試用：做完一題學生選心情（記在完成的那一題）、每題摘要；換學生先回答問題、關鏡頭、清掉上一位的進度、記住教師代號；這節課結束先收最後一位再填教師短表；沒有家長同意就不開鏡頭', { skip: skip || !distReady }, async () => {
  const init = () => { window.areaBuddyTestDetector = { detect: () => ({ face: true, turn: 0 }) }; };
  const p = await fieldStudent({ attention: true }, { init });
  await pickWho(p.page, { camera: 'no' });
  await p.start();
  assert.doesNotMatch(await buddySays(p.page), /鏡頭/, '沒有家長同意，小方不問鏡頭');
  await p.choose('target', 'border'); await p.check();   // 上一位學生答錯一次
  await p.page.evaluate(() => areaResearch.record({ event: '整題完成', shape: '長方形', shapeKey: 'rectangle', actId: 'rectangle', cycle: 3, activity: 7, secs: 95, errors: 2, hints: 1, firstTry: 5, goalMet: true, badges: ['done'] }));
  await p.page.waitForSelector('#researchMood[open]');
  await p.page.click('[data-mood="great"]');
  await p.page.click('#researchNext');
  await p.page.click('#researchEnd [data-pick="fun"] [data-v="yes"]'); await p.page.click('#researchEnd [data-pick="buddyHelp"] [data-v="soso"]');
  assert.equal(await p.page.$('#researchEnd [data-pick="camFeel"]'), null, '沒用鏡頭就不問鏡頭');
  await p.page.click('#researchEndSave');
  await p.page.waitForSelector('#researchWho[open]');
  assert.equal(await p.page.getAttribute('#researchWho [data-pick="teacher"] [data-v="T01"]', 'aria-checked'), 'true', '記住上一位的教師代號');
  assert.equal(await p.page.getAttribute('#researchWho [data-pick="camera"] [data-v="yes"]', 'aria-checked'), 'false', '鏡頭同意每位學生重選');
  await p.page.click('#researchWho [data-pick="num"] [data-v="04"]'); await p.page.click('#researchWho [data-pick="camera"] [data-v="yes"]'); await p.page.click('#researchStart');
  const kept = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16') || '[]').map(r => r.studentId || ''));
  assert.ok(kept.every(x => x === 'T01-S04'), '上一位學生的紀錄已清掉：' + kept.join(','));
  assert.match(await p.text('.eyebrow'), /第 1 題/, '從第 1 題開始');
  assert.match(await buddySays(p.page), /鏡頭/, '下一位學生家長同意，小方才問鏡頭');
  await p.page.click('#buddyBubble [data-buddy="0"]'); await p.page.waitForTimeout(500);
  assert.ok(await p.page.isVisible('#buddyCam'), '鏡頭開著');
  await p.page.click('#researchNext'); await p.page.waitForSelector('#researchEnd[open]');
  assert.ok(!(await p.page.isVisible('#buddyCam')), '換學生的視窗一打開就先關鏡頭');
  await p.page.keyboard.press('Escape');
  assert.ok(await p.page.$('#researchEnd[open]'), 'Esc 不會關掉換學生的視窗');
  await p.page.click('#researchEndBack'); await p.page.waitForTimeout(500);
  assert.ok(await p.page.isVisible('#buddyCam'), '按錯了回去：同一位學生不用重新同意，鏡頭自動再開');
  await p.page.click('#researchClass');
  await p.page.waitForSelector('#researchEnd[open]');
  assert.ok(!(await p.page.isVisible('#buddyCam')), '一開始收尾就先關鏡頭');
  assert.ok(await p.page.$('#researchEnd [data-pick="camFeel"]'), '用過鏡頭才問鏡頭感受');
  assert.equal(await p.text('#researchEndSkip'), '跳過問題', '下課時最後一位學生不寫「換下一位」');
  await p.page.click('#researchEndSkip');
  await p.page.waitForSelector('#researchTeacher[open]');
  for (const [g, v] of [['engage', '4'], ['timing', 'late'], ['buddyUseful', '5'], ['camAccurate', 'some'], ['assists', '1-2']]) await p.page.click(`#researchTeacher [data-pick="${g}"] [data-v="${v}"]`);
  await p.page.fill('#researchFix', '小方等太久才出現'); await p.page.click('#researchTeacherSave');
  await p.page.waitForSelector('#researchDone[open]');
  await p.page.click('#researchDoneUpload'); await p.page.waitForTimeout(400);
  assert.match(await p.text('#researchDoneCount'), /都上傳了/);
  const sum = p.rows('每題摘要')[0];
  assert.equal(sum.secs, 95); assert.equal(sum.errors, 2); assert.equal(sum.student, 'T01-S03');
  const fb = p.rows('學生回饋');
  const mood = fb.find(r => r.kind === '學生心情');
  assert.equal(mood.mood, '😀 很好'); assert.equal(mood.cycle, 3, '心情記在完成的那一題');
  assert.ok(fb.some(r => r.kind === '學生回饋' && r.fun === '😀 好玩' && r.buddyHelp === '😐 一點點'));
  assert.ok(p.rows('場次').some(r => r.kind === '結束' && r.student === 'T01-S03'));
  assert.ok(p.rows('場次').some(r => r.kind === '開始' && r.student === 'T01-S04'));
  assert.ok(p.rows('場次').some(r => r.kind === '結束' && r.student === 'T01-S04'), '下課時最後一位學生的場次也結束');
  const t = p.rows('教師回饋')[0];
  assert.deepEqual([t.teacher, t.student, t.engage, t.timing, t.fix], ['T01', '', '4', '太晚', '小方等太久才出現']);
  await p.page.click('#researchDoneNext');
  await p.page.waitForSelector('#researchWho[open]');
  assert.deepEqual(p.errors, []);
});

test('第 38 版：朗讀共用讀音修正與語音選擇（學生頁、學生問卷）', { skip: skip || !distReady }, async () => {
  const p = await fieldStudent();
  await pickWho(p.page);
  const r = await p.page.evaluate(() => {
    window.__said = []; window.__voice = [];
    speechSynthesis.speak = u => { window.__said.push(u.text); window.__voice.push(u.voice && u.voice.name); };
    const real = speechSynthesis.getVoices;   // 假的語音物件不能指定給 u.voice，只拿來測選擇順序
    speechSynthesis.getVoices = () => [{ name: 'Google 普通话（中国大陆）', lang: 'zh-CN' }, { name: 'Microsoft HsiaoChen Online (Natural)', lang: 'zh-TW' }];
    const voice = window.speech.voice().name; speechSynthesis.getVoices = real;
    return { fix: window.speech.fix('數一數，去銀行，多了要還給店員'), voice };
  });
  assert.equal(r.fix, '暑一暑，去銀航，多了要環給店員');
  assert.equal(r.voice, 'Microsoft HsiaoChen Online (Natural)');
  await p.page.click('#researchSurveyOpen'); await p.page.waitForSelector('#researchSurvey[open]');
  await p.page.waitForFunction(() => window.__said.length > 0);
  assert.match(await p.page.evaluate(() => window.__said[0]), /看得清楚嗎/, '學生問卷經過共用朗讀');
  assert.deepEqual(p.errors, []);
});

test('現場試用（第 37 版）：學生問卷一題一頁、可朗讀、點了自動下一題；第 15 題列出做過的活動；老師填協助方式後上傳到學生回饋', { skip: skip || !distReady }, async () => {
  const p = await fieldStudent();
  await pickWho(p.page);
  await p.page.evaluate(() => { window.__said = []; speechSynthesis.speak = u => window.__said.push(u.text); });
  await p.page.evaluate(() => { areaResearch.record({ event: '整題完成', shape: '1-2 鋪方格', shapeKey: 'tile', actId: 'tile', cycle: 1, activity: 7 }); });
  await p.page.waitForSelector('#researchMood[open]'); await p.page.click('#researchMoodSkip');
  await p.page.click('#researchSurveyOpen');
  await p.page.waitForSelector('#researchSurvey[open]');
  assert.match(await p.text('#researchSurvey .survey-progress'), /第 1／17 題/, '14 題＋最喜歡＋最難＋還想用');
  assert.match(await p.page.evaluate(() => window.__said.join('|')), /看得清楚嗎.*是、有一點、不是、沒用過/, '一打開就唸題目和選項');
  await p.page.click('#researchSurvey [data-ans="yes"]'); await p.page.waitForTimeout(500);
  assert.match(await p.text('#researchSurvey .survey-progress'), /第 2／17 題/, '點了自動到下一題');
  await p.page.click('#researchSurvey [data-ans="bit"]'); await p.page.waitForTimeout(500);
  await p.page.click('#researchSurveyPrev');
  assert.equal(await p.page.getAttribute('#researchSurvey [data-ans="bit"]', 'aria-pressed'), 'true', '回上一題看得到剛才選的');
  await p.page.click('#researchSurveySkip');
  for (let i = 3; i <= 14; i++) { await p.page.click('#researchSurvey [data-ans="yes"]'); await p.page.waitForTimeout(450); }
  assert.match(await p.text('#researchSurvey .survey-q'), /最喜歡/);
  assert.ok(await p.page.$('#researchSurvey [data-ans="tile"]'), '列出做過的活動');
  await p.page.click('#researchSurvey [data-ans="tile"]'); await p.page.waitForTimeout(450);
  await p.page.click('#researchSurveySkip');
  await p.page.click('#researchSurvey [data-ans="yes"]'); await p.page.waitForTimeout(450);
  await p.page.click('#researchSurvey [data-pick="assist"] [data-v="read"]');
  await p.page.fill('#researchSurveyNote', '喜歡鋪方格');
  await p.page.click('#researchSurveySave'); await p.page.waitForTimeout(600);
  await p.page.click('#researchFlush'); await p.page.waitForTimeout(400);
  const r = p.rows('學生回饋').find(x => x.kind === '試用後問卷');
  assert.ok(r, '問卷上傳到學生回饋');
  assert.match(r.answers, /^1=是;2=略;3=是/, '跳過的題目記「略」'); assert.equal(r.favorite, '1-2 鋪方格'); assert.equal(r.hardest, ''); assert.equal(r.again, '想');
  assert.equal(r.assist, '老師唸題'); assert.equal(r.note, '喜歡鋪方格'); assert.equal(r.student, 'T01-S03');
  assert.deepEqual(p.errors, []);
});

test('教師備課：現場試用紀錄的網址、通行碼可以儲存；網址不對不能儲存', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('#researchUrl');
  await page.fill('#researchUrl', 'https://example.com/hook'); await page.fill('#researchKey', 'field-2026'); await page.click('#saveDraft');
  await page.waitForFunction(() => /Apps Script/.test(document.getElementById('status').textContent));
  await page.fill('#researchUrl', SHEET_URL); await page.fill('#researchTeachers', '4'); await page.click('#saveDraft');
  await page.waitForFunction(() => /草稿已儲存/.test(document.getElementById('status').textContent));
  const r = await page.evaluate(async () => (await (await fetch('/api/teacher/lessons')).json()).draft.research);
  assert.deepEqual(r, { url: SHEET_URL, key: 'field-2026', teachers: 4, students: 6 });
  await page.close();
});

test('第 23 版：目標只在第一題問、這次做幾題、改步驟名稱、反思可複選', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { flow: 'three', lessonGoal: 3, stepNames: { 6: '寫出單位' } });
  assert.match(await p.text('.eyebrow'), /這次：第 1／3 題/);
  await p.choose('target', 'inside'); await p.choose('goal', 'g3'); await p.choose('confidence', 'mid'); await p.choose('method', 'mark'); await p.page.click('#start');
  await p.choose('formula', 'product'); await p.page.fill('#a', '4'); await p.page.fill('#b', '2'); await p.page.fill('#total', '8'); await p.check(); await p.next();
  assert.match(await p.text('.activity h2'), /寫出單位/, '老師改的步驟名稱');
  await p.choose('unit', 'cm2'); await p.check();
  await p.choose('selfMet', 'yes');
  await p.page.click('[data-choice="reason"][data-value="formula"]'); await p.page.click('[data-choice="reason"][data-value="alone"]');
  assert.equal(await p.page.$$eval('[data-choice="reason"][aria-pressed="true"]', e => e.length), 2, '可以複選');
  await p.choose('nextMethod', 'mark'); await p.page.click('#new'); await p.page.waitForTimeout(80);
  assert.equal(await p.page.$('[data-choice="goal"]'), null, '第二題不再問目標');
  assert.equal(await p.page.$('[data-choice="confidence"]'), null);
  assert.match(await p.text('.keep-goal'), /和上一題一樣/);
  assert.match(await p.text('.eyebrow'), /第 2／3 題/);
  assert.match(await p.text('.carry'), /選對算式、我自己想|我自己想、選對算式/);
  await p.choose('target', 'inside'); await p.choose('method', 'mark'); await p.page.click('#start'); await p.page.waitForTimeout(80);
  const goals = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).filter(r => r.event === '整題定標').map(r => r.goal));
  assert.deepEqual(goals, ['g3', 'g3'], '沿用的目標要真的存下來，不是變成不限');
  await p.page.reload(); await p.page.waitForSelector('#start');
  assert.match(await p.text('.eyebrow'), /這次：第 1／3 題/, '重新進入活動時重新計數');
  const recs = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')));
  assert.match(recs.find(r => r.event === '反思與下一輪調整').choice, /幫助我的：.+、/);
  assert.deepEqual(p.errors, []);
});

test('第 23 版：回去看之後可以「回到剛才那一步」；列算式點方格時圖上亮出那條邊', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle'); await p.start('self');
  await p.choose('target', 'inside'); await p.check(); await p.next();
  await p.page.click('#useProduct'); await p.check(); await p.next();
  await p.page.fill('#first', '4'); await p.check(); await p.next();
  await p.page.fill('#second', '2'); await p.check(); await p.next();
  await p.page.focus('#a'); assert.ok(await p.page.$('#figure4 .pulse-line'), '點底的方格，圖上那條邊會亮');
  await p.choose('formula', 'product'); await p.page.fill('#a', '4'); await p.page.fill('#b', '2'); await p.check(); await p.next();
  await p.page.click('#compare summary'); await p.page.click('[data-return="4"]');
  assert.ok(await p.page.$('#resume'));
  await p.page.click('#resume'); await p.page.waitForTimeout(80);
  assert.ok(await p.page.$('#total'), '回到算一算那一頁');
  assert.equal(await p.page.$('#resume'), null);
  assert.deepEqual(p.errors, []);
});

test('第 23 版：示範題就算亂數一直抽到學生的題目，也會換一題答案不同的', { skip: skip || !distReady }, async () => {
  const p = await act('arrange');   // 一般難度每題都是 12 格
  const r = await p.page.evaluate(() => {
    const pl = window.areaActs.get('arrange'), cur = pl.makeProblem('standard', 0, Math.random);
    Math.random = () => 0;   // 固定亂數
    const scenes = window.areaActs.demoScenes(pl, 0, 'standard', {}, cur);
    const host = document.createElement('div'); host.innerHTML = scenes[0].html(); return { cur: cur.n, html: host.textContent };
  });
  assert.equal(r.cur, 12);
  assert.doesNotMatch(r.html, /剛好 12 格/, '示範題不是 12 格');
  assert.deepEqual(p.errors, []);
});

test('第 24 版：老師建立班級代碼，學生掃 QR code 的連結就進入學生頁，不能進教師備課', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const t = await browser.newPage(); const errors = []; t.on('pageerror', e => errors.push(e.message));
  await t.goto(base + '/teacher.html'); await t.waitForSelector('#classCreate');
  await t.fill('#classLabel', '<b>'); await t.click('#classCreate'); assert.match(await t.textContent('#classMsg'), /班級名稱/);
  await t.fill('#classLabel', '三年甲班'); await t.click('#classCreate'); await t.waitForSelector('.class-card');
  const code = (await t.textContent('.class-card .class-code')).trim();
  assert.match(code, /^[2-9A-HJKMNP-Z]{6}$/); assert.ok(await t.$('.class-card .class-qr svg'), '有 QR code');
  await t.click('[data-class-show]'); assert.ok(await t.$('dialog.class-big[open] svg')); await t.click('dialog.class-big button');
  const ctx = await browser.newContext(); const s = await ctx.newPage(); s.on('pageerror', e => errors.push(e.message));
  await s.goto(`${base}/?class=${code.toLowerCase()}`); await s.waitForURL(/seven\.html/); await s.waitForSelector('.map, #start, .map-unit, main');
  const session = await s.evaluate(async () => (await fetch('/api/session')).json());
  assert.equal(session.student, true); assert.equal(session.className, '三年甲班');
  await s.goto(base + '/teacher.html'); assert.match(s.url(), /seven\.html$/, '學生進不了教師備課');
  // 打錯代碼會提示
  const ctx2 = await browser.newContext(); const w = await ctx2.newPage(); await w.goto(base + '/?class=ZZZZZZ'); await w.waitForFunction(() => /找不到這個代碼/.test(document.getElementById('status').textContent));
  // 第 46 版：「換一個班級」會清掉研究工具列選的學生（重新登入後要重選、重新開始本節）
  await s.goto(base + '/'); await s.evaluate(() => sessionStorage.setItem('area-research-who-v22', '{"student":"T01-S03"}'));
  await s.waitForSelector('#logout:not([hidden])'); await s.click('#logout'); await s.waitForFunction(() => document.getElementById('logout').hidden);
  assert.equal(await s.evaluate(() => sessionStorage.getItem('area-research-who-v22')), null);
  await s.goto(`${base}/?class=${code}`); await s.waitForURL(/seven\.html/);
  // 不登出、直接再掃一次同一班的 QR code：也要清掉
  await s.evaluate(() => sessionStorage.setItem('area-research-who-v22', '{"student":"T01-S03"}'));
  await s.goto(`${base}/?class=${code}`); await s.waitForURL(/seven\.html/);
  assert.equal(await s.evaluate(() => sessionStorage.getItem('area-research-who-v22')), null, '重新掃 QR code 也重選學生');
  // 停用後學生就進不去
  t.once('dialog', d => d.accept()); await t.click('[data-class-off]'); await t.waitForTimeout(150);
  assert.equal((await s.evaluate(async () => (await fetch('/api/session')).json())).student, false);
  assert.deepEqual(errors, []);
  await ctx.close(); await ctx2.close(); await t.close();
});

test('第 25 版：高對比主按鈕看得到字；選錯指出看哪裡（不鎖）；1-2 鋪滿才數數字；第 3 個提示先提醒一次；3-4 長寬寫反會提醒；4-3 拼合動畫與數字；示範數到最後', { skip: skip || !distReady }, async () => {
  const c = await student('rectangle', { contrast: true });
  const col = await c.page.$eval('#start', e => { const s = getComputedStyle(e); return [s.color, s.backgroundColor]; });
  assert.notEqual(col[0], col[1], '主按鈕字和底色不同'); assert.equal(col[0], 'rgb(255, 255, 255)');
  const p = await act('tile');
  // 空白按檢查：不算錯
  await p.check(); assert.equal(await p.page.$('.look-note'), null);
  await p.choose('rule', 'any'); await p.check();
  assert.match(await p.text('#feedback0'), /先看圖再選/);
  assert.ok(await p.page.$('.look-here'), '圖被標出來');
  assert.equal(await p.page.$eval('[data-choice="rule"][data-value="ok"]', b => b.disabled), false, '選項不鎖');
  await p.choose('rule', 'ok'); await p.check(); await p.next();
  // 鋪的時候不出現數字
  await p.page.locator('#figure1 [data-tile-at]').nth(1).dispatchEvent('click'); await p.page.locator('#figure1 [data-tile-at]').nth(0).dispatchEvent('click');
  assert.equal(await p.page.$$eval('#figure1 .ac-num', l => l.length), 0);
  assert.match(await p.text('.ac-tally'), /已經鋪了 2 塊/);
  // 第 3 個提示：先提醒一次，再按就給
  await p.page.click('#hint1'); await p.page.click('#hint1'); await p.page.click('#hint1');
  assert.match(await p.text('#feedback1'), /先照著提示試一次/);
  assert.equal(await p.page.$eval('#hint1', b => b.disabled), false);
  await p.page.click('#hint1');
  await p.page.waitForFunction(() => /提示 3／3/.test(document.getElementById('hintText1')?.textContent || ''), null, { timeout: 5000 });
  await p.page.click('#tileRow'); assert.match(await p.text('.ac-tally'), /還有/);
  while (await p.page.$('#tileRow')) await p.page.click('#tileRow');
  assert.match(await p.text('.ac-tally'), /鋪滿了/);
  const n = await p.page.locator('#figure1 [data-tile-at]').count();
  const nums = await p.page.$$eval('#figure1 .ac-num', l => l.map(x => x.textContent));
  assert.equal(nums.length, n, '鋪滿後每格都有數字'); assert.equal(nums.at(-1), String(n), '右下角是總數');
  // 示範：從 1 數到最後
  const demo = await p.page.evaluate(async () => {
    const host = document.createElement('div'); document.body.prepend(host);
    const A = window.areaActs, pl = A.get('tile'), d = window.stepDemo.mount(host, { scenes: A.demoScenes(pl, 2, 'standard', {}, null), recap: '右下角最後一格的數字，就是一共用了幾塊。' });
    await d.play(); return { nums: host.querySelectorAll('.sd-num').length, tiles: host.querySelectorAll('.ac-tile').length, counting: host.querySelectorAll('.sd-counting').length, cap: host.querySelector('.sd-caption').textContent };
  });
  assert.equal(demo.nums, demo.tiles); assert.ok(demo.nums >= 9, '數到最後一塊'); assert.match(demo.cap, /^記住：/);
  // 示範按停止：數字不再跑
  const stopped = await p.page.evaluate(async () => {
    const host = document.createElement('div'); document.body.prepend(host);
    const A = window.areaActs, pl = A.get('tile'), d = window.stepDemo.mount(host, { scenes: A.demoScenes(pl, 2, 'standard', {}, null) });
    d.play(); await new Promise(r => setTimeout(r, 1500)); d.stop(); const a = host.querySelectorAll('.sd-num').length;
    await new Promise(r => setTimeout(r, 1500)); return [a, host.querySelectorAll('.sd-num').length, host.querySelectorAll('.sd-counting').length];
  });
  assert.equal(stopped[0], stopped[1], '停止後不再數'); assert.equal(stopped[2], 0);
  // 老師可以關掉「先試一次」
  const q = await act('tile', { tryFirst: false });
  await q.choose('rule', 'ok'); await q.check(); await q.next(); await q.page.click('#hint1'); await q.page.click('#hint1'); await q.page.click('#hint1');
  await q.page.waitForFunction(() => /提示 3／3/.test(document.getElementById('hintText1')?.textContent || ''), null, { timeout: 5000 });
  // 3-4：長和寬寫反也對，但會提醒
  const r = await act('composite', { difficulty: 'easy' });
  await r.page.locator('#figure0 [data-cut="h"]').dispatchEvent('click'); await r.check(); await r.next();
  await r.page.fill('#l0', '2'); await r.page.fill('#w0', '3'); await r.page.fill('#a0', '6'); await r.check();
  await r.page.waitForFunction(() => /答對了！小提醒：比較長的邊叫「長」/.test(document.getElementById('feedback1')?.textContent || ''), null, { timeout: 5000 });
  // 4-3：拼合時第二片有動畫；列算式和算一算的圖一直有上底、下底、高
  const t = await act('trapezoid');
  await t.choose('target', 'inside'); await t.check(); await t.next();
  await t.page.click('#trTake'); await t.page.click('#trJoin');
  assert.ok(await t.page.$('#figure1 .ac-join'), '轉過來拼的動畫');
  const fig = await t.page.evaluate(() => window.areaActs.get('trapezoid').steps[5].figure({ problem: { t: 3, b: 7, h: 4, off: 2 }, answers: {}, state: {}, checked: () => false, hint: () => 0 }));
  assert.match(fig, /上底 3/); assert.match(fig, /下底 7/); assert.match(fig, /高 4/);
  // 2-2：兩張小圖一開始就在；看過第 2 個提示後標出關鍵字
  const w = await act('which');
  assert.equal(await w.page.$$eval('#figure0 .ac-sitcard', l => l.length), 2);
  await w.page.click('#hint0'); await w.page.click('#hint0');
  const prompt = await w.page.$eval('.lesson-prompt', e => e.innerHTML); if (/圍一圈|繞著|沿著|一圈|鋪滿|貼滿|刷滿|種滿|蓋滿/.test(prompt)) assert.match(prompt, /<mark>/);
  for (const x of [c, p, q, r, t, w]) assert.deepEqual(x.errors, []);
});

test('第 25 版：學生改網址也跳不過鎖住的活動；反思頁按上面的地圖連結也記成完成', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { assigned: ['compare', 'tile', 'rectangle'], sequential: true } });
  const t = await browser.newPage(); await t.goto(base + '/teacher.html'); await t.waitForSelector('#classCreate');
  await t.fill('#classLabel', '五年乙班'); await t.click('#classCreate'); await t.waitForSelector('.class-card');
  const code = (await t.textContent('.class-card .class-code')).trim(); await t.close();
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(`${base}/?class=${code}`); await page.waitForURL(/seven\.html/);
  await page.goto(base + '/seven.html?a=tile'); await page.waitForSelector('.map-card');
  assert.doesNotMatch(page.url(), /a=tile/, '鎖住的活動回到地圖');
  await page.goto(base + '/seven.html?a=perimeter'); await page.waitForSelector('.map-card');
  assert.doesNotMatch(page.url(), /a=perimeter/, '沒指派的活動回到地圖');
  // 做完 1-1，在反思頁按上面的「學習地圖」
  await page.click('[data-map="compare"]'); await page.waitForSelector('#start');
  const p = { page, choose: (k, v) => page.click(`[data-choice="${k}"][data-value="${v}"]`) };
  await begin(p);
  await p.choose('guess', 'A'); await page.click('#check'); await page.click('#next');
  const nCells = await page.locator('#figure1 [data-cell]').count(); for (let i = 0; i < nCells; i++) await page.locator('#figure1 [data-cell]').nth(i).dispatchEvent('click');
  const counts = await page.evaluate(() => { const l = [...document.querySelectorAll('#figure1 [data-cell]')].map(e => e.getAttribute('data-cell')[0]); return [l.filter(x => x === 'A').length, l.filter(x => x === 'B').length]; });
  await page.fill('#countA', String(counts[0])); await page.fill('#countB', String(counts[1])); await page.click('#check'); await page.click('#next');
  await page.click(`[data-choice="cmp"][data-value="${counts[0] > counts[1] ? 'A' : counts[0] < counts[1] ? 'B' : 'same'}"]`); await page.click('#check'); await page.click('#next');
  await page.click('[data-choice="reason"]'); await page.click('[data-choice="nextMethod"]');
  await page.click('.map-link'); await page.waitForSelector('.map-card');
  assert.match(await page.textContent('[data-map="compare"] .map-stars'), /⭐/);
  assert.equal(await page.$('.map-card.locked[data-map="tile"]'), null, '完成後解鎖下一個');
  await page.goto(base + '/seven.html?a=tile'); await page.waitForSelector('#start');
  assert.deepEqual(errs, []);
  await ctx.close();
});

test('第 26 版：研究紀錄存網站資料庫：開始本節編節次、錯誤記觀察代碼、老師調整支持要選理由並存成這位學生的設定', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { buddyVoice: false, __research: { url: '', key: '', teachers: 4, students: 6, server: true } });
  await pickWho(p.page, { teacher: 'T03', num: '02' });
  await p.page.waitForFunction(() => /第 1 節/.test(document.querySelector('#researchBar .who')?.innerText || ''));
  assert.match(await p.text('#researchBar .who'), /T03-S02/);
  await p.start(); await p.choose('target', 'border'); await p.check();
  await p.page.click('[data-quick="undetermined"]');
  await p.page.click('#researchFlush'); await p.page.waitForTimeout(400);
  const events = async () => (await p.page.evaluate(async () => (await (await fetch('/api/teacher/research?student=T03-S02')).json()).events));
  const ev = await events();
  const wrong = ev.find(r => r.event === '步驟檢核' && r.correct === '否');
  assert.ok(wrong, '錯誤存進網站資料庫');
  assert.equal(wrong.sessionNo, 1); assert.equal(wrong.version, 'v40');
  const d = JSON.parse(wrong.detail); assert.equal(d.obs, 'chosePerimeter'); assert.equal(d.outcome, 'wrong'); assert.equal(d.firstTry, true);
  assert.ok(ev.some(r => r.event === '無法判定'), '老師按「這題無法判定」');
  // 老師調整支持：沒選理由不能存；減少支持存成這位學生的設定，記下方向
  await p.page.click('#teacher');
  await p.page.selectOption('#support', 'faded'); await p.page.click('#apply');
  assert.match(await p.text('#applyMsg'), /主要理由/);
  await p.page.selectOption('#reason', 'independent'); await p.page.fill('#reasonNote', '連續兩題自己完成'); await p.page.click('#apply');
  await p.page.waitForFunction(() => !document.querySelector('#tools').open);
  const ch = await p.page.evaluate(async () => (await (await fetch('/api/teacher/research')).json()).changes);
  assert.deepEqual(ch.map(c => [c.student, c.field, c.direction, c.reason, c.sessionNo]), [['T03-S02', 'support', 'decrease', 'independent', 1]]);
  // 重新整理：這位學生的設定還在
  await p.page.reload(); await p.page.waitForSelector('#start');
  await p.page.waitForFunction(() => window.areaResearch.overrides('rectangle')?.support === 'faded');
  await p.page.click('#teacher'); assert.equal(await p.page.$eval('#support', s => s.value), 'faded');
  // 維持原設定也要記下
  await p.page.selectOption('#reason', 'lowAccuracy'); await p.page.click('#decKeep');
  await p.page.waitForFunction(() => /維持/.test(document.querySelector('#decisionMsg')?.innerText || ''));
  assert.deepEqual(p.errors, []);
});

test('第 26 版第二階段：研究管理匯入情境並指派；教師逐節看紀錄、存決策；AI 不能用時改用固定格式摘要', { skip: skip || !distReady }, async () => {
  await setup();
  // 研究人員（主持人帳號）
  const ctx = await browser.newContext({ acceptDownloads: true }), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/study.html'); await page.waitForSelector('#setFile');
  await page.setInputFiles('#setFile', fileURLToPath(new URL('../scenarios/demo-set.json', import.meta.url)));
  await page.click('#setForce'); // 第 41 版：不符合正式條件的情境組要再按一次才匯入
  await page.waitForFunction(() => document.querySelector('#asgSet option'));
  await page.selectOption('#asgTeacher', 'T03'); await page.fill('#asgProbe', 'P1'); await page.click('#asgSave');
  await page.waitForFunction(() => /已指派/.test(document.querySelector('#asgMsg')?.textContent || ''));
  await page.selectOption('[data-phase-teacher="T03"]', 'intervention');
  await page.waitForFunction(() => /T03 切換到 介入期/.test(document.querySelector('#phaseMsg')?.textContent || ''));
  // 參與教師 T03
  const tctx = await browser.newContext(), tp = await tctx.newPage(); tp.on('pageerror', e => errors.push(e.message));
  await tp.goto(base + '/portal.html');
  assert.equal(await tp.evaluate(async () => (await fetch('/api/test-login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'test', password: 'e2e-pass', teacher: 'T03' }) })).status), 200);
  await tp.goto(base + '/scenario.html'); await tp.waitForSelector('[data-scn]');
  assert.equal(await tp.locator('[data-scn]').count(), 5);
  assert.match(await tp.innerText('.scn-panel h2'), /情境 1・3-1 長方形的面積・第 1 節（共 7 節）/);
  assert.equal(await tp.locator('.scn-session .mark').count() > 0, true);
  assert.doesNotMatch(await tp.content(), /應有方向|insufficient/);
  await tp.click('#raw'); await tp.waitForSelector('#rawBox table');
  await tp.click('#aiSummary'); await tp.waitForFunction(() => /第1節：完成 6 題/.test(document.querySelector('#aiText')?.textContent || ''));
  await tp.check('[name=decision][value=keep]'); await tp.click('#save');
  assert.match(await tp.innerText('#msg'), /主要理由/);
  await tp.selectOption('#reason', 'lowAccuracy'); await tp.click('#save');
  await tp.waitForFunction(() => /第 2 節（共 7 節）/.test(document.querySelector('.scn-panel h2')?.textContent || ''));
  await tp.check('[name=decision][value=change]'); await tp.selectOption('[data-set=mode]', 'demo'); await tp.selectOption('#reason', 'lowAccuracy'); await tp.click('#save');
  await tp.waitForFunction(() => /第 3 節/.test(document.querySelector('.scn-panel h2')?.textContent || ''));
  assert.match(await tp.innerText('.scn-settings'), /您目前的設定：教學階段：老師示範/);
  // 研究人員匯出：方向、應有方向、AI 與回查原始紀錄
  const rows = await page.evaluate(async () => (await (await fetch('/api/study/export?type=decisions')).json()).rows);
  assert.deepEqual(rows.map(r => [r.sessionNo, r.direction, r.expected, r.aiOn, r.aiUsed, r.rawViewed]), [[1, 'maintain', 'insufficient', 1, 1, 1], [2, 'increase', 'insufficient', 1, 0, 0]]);
  assert.ok(rows[0].totalMs >= rows[0].activeMs);
  const dl = page.waitForEvent('download'); await page.click('#expScenario'); assert.match((await dl).suggestedFilename(), /^scenario_summary_/);
  assert.deepEqual(errors, []);
  await ctx.close(); await tctx.close();
});

test('第 26 版第三階段：探試模式沒有提示與對錯回饋；按確定才算作答；每題 90 秒到了自動送出；老師可以結束', { skip: skip || !distReady }, async () => {
  await setup();
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/study.html'); await page.waitForSelector('#probeFile');
  await page.setInputFiles('#probeFile', fileURLToPath(new URL('../scenarios/demo-probe.json', import.meta.url)));
  await page.waitForFunction(() => /已匯入 demoProbe@1/.test(document.querySelector('#probeMsg')?.textContent || ''));
  const sp = await ctx.newPage(); sp.on('pageerror', e => errors.push(e.message)); sp.on('dialog', d => d.accept());
  await sp.clock.install();
  await sp.addInitScript(() => sessionStorage.setItem('area-research-who-v22', JSON.stringify({ teacher: 'T01', student: 'T01-S02', sessionNo: 4, sessionId: 'x' })));
  await sp.goto(base + '/probe.html'); await sp.waitForSelector('#probeStart'); await sp.click('#probeStart');
  await sp.waitForSelector('[data-step]');
  assert.match(await sp.innerText('.probe'), /第 1 題，共 10 題/);
  assert.equal(await sp.locator('text=提示').count(), 0, '沒有提示');
  // 第 1 題（數格子）：填了沒按確定不算；按確定只顯示「已確定」
  await sp.fill('#in_area', '99'); await sp.fill('#in_area', '12'); await sp.click('[data-ok="area"]');
  assert.equal(await sp.innerText('#done_area'), '已確定');
  await sp.click('[data-step="unit"] [data-opt="平方公分"]'); await sp.click('[data-ok="unit"]');
  // 斷線：送不出去就留在這一題，答案還在，按「再送一次」才送
  const down = r => r.abort(); await sp.route('**/api/probe/*/item', down);
  await sp.click('#submit'); await sp.clock.fastForward(1100); await sp.clock.fastForward(2100); await sp.waitForSelector('#probeRetry');
  assert.match(await sp.innerText('.probe'), /第 1 題/); assert.equal(await sp.inputValue('#in_area'), '12');
  assert.match(await sp.evaluate(() => sessionStorage.getItem('area-probe-run-v26:item')), /"v":12/);
  await sp.unroute('**/api/probe/*/item', down);
  await sp.click('#probeRetry button'); await sp.waitForSelector('.cheer');
  assert.doesNotMatch(await sp.innerText('.cheer'), /對|錯/);
  await sp.clock.fastForward(1500); await sp.waitForFunction(() => /第 2 題/.test(document.querySelector('.probe')?.innerText || ''));
  // 第 2 題：只填不確定，90 秒到了自動送出
  await sp.fill('#in_area', '20');
  await sp.clock.fastForward(91000); await sp.waitForSelector('.cheer'); await sp.clock.fastForward(1500);
  await sp.waitForFunction(() => /第 3 題/.test(document.querySelector('.probe')?.innerText || ''));
  await sp.click('#stopBtn'); await sp.waitForFunction(() => /小測驗做完了/.test(document.querySelector('.probe')?.innerText || ''));
  const runs = await page.evaluate(async () => (await (await fetch('/api/study/export?type=probes')).json()).rows);
  const r = runs.find(x => x.student === 'T01-S02');
  assert.equal(r.status, 'stopped'); assert.equal(r.sessionNo, 4); assert.equal(r.summary.items, 10); assert.equal(r.summary.correct, 1); assert.equal(r.summary.timedOut, 8, '第 2 題逾時加上沒做到的 7 題'); assert.equal(r.summary.unanswered, 9);
  const items = await page.evaluate(async () => (await (await fetch('/api/study/export?type=probeItems')).json()).rows.filter(x => x.student === 'T01-S02'));
  assert.equal(items.length, 3); assert.equal(items[1].result.answered, false, '沒按確定就不算作答'); assert.equal(items[1].result.timedOut, true);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('第 26 版第四階段：BC 階段有小老師小方（示範階段先點選小方下一步）、關閉問 AI 與小幫手、教師提示按鈕；A 階段只做小測驗', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { buddyVoice: false, ai: true, buddy: true, __research: { url: '', key: '', teachers: 4, students: 6, server: true } });
  await p.page.evaluate(async () => {
    for (const [participant, phase] of [['T04-S01', 'BC'], ['T04-S02', 'A']]) await fetch('/api/study/phases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'student', participant, phase }) });
  });
  await pickWho(p.page, { teacher: 'T04', num: '01' });
  await p.page.waitForFunction(() => /小老師小方・示範/.test(document.querySelector('#tutor')?.innerText || ''));
  assert.equal(await p.page.evaluate(() => window.areaResearch.phasePatch('rectangle').mode), 'demo');
  await p.start();
  // 示範階段：「看老師做」先鎖住，學生點選小方下一步要做什麼
  await p.page.waitForSelector('#tutorBubble [data-tutor]');
  assert.equal(await p.page.$eval('[data-demo]', b => b.disabled), true);
  const title = await p.page.evaluate(() => { const b = document.querySelector('[data-demo]'); return document.querySelector(`.activity[data-stage="${b.dataset.demo}"] h2, .activity[data-stage="${b.dataset.demo}"] h3`)?.innerText || ''; });
  const options = await p.page.$$eval('#tutorBubble [data-tutor]', bs => bs.map(b => b.innerText));
  assert.ok(options.length >= 2);
  const right = options.find(o => title.includes(o)) || options[0];
  await p.page.click(`#tutorBubble [data-tutor]:text-is("${right}")`);
  assert.equal(await p.page.$eval('[data-demo]', b => b.disabled), false);
  // 示範階段的題末對照：學生猜的下一步和小方做的並列
  await p.page.evaluate(() => { window.__after = 0; window.areaTutor.done([], () => { window.__after++; }); });
  await p.page.waitForSelector('#tutorCompare[open]');
  assert.equal(await p.page.evaluate(() => window.__after), 0, '對照做完以前不離開（例如回學習地圖）');
  assert.match(await p.text('#tutorCompare'), /小方做的[\s\S]*你猜的/);
  assert.match(await p.text('#tutorCompare'), new RegExp(right));
  await p.page.click('#tutorCompareDone');
  assert.equal(await p.page.evaluate(() => window.__after), 1);
  assert.equal(await p.page.$('#buddy'), null, 'BC 階段小方（小幫手）由小老師小方取代');
  assert.equal(await p.page.$('[id^="aiHint"]'), null, '關閉問 AI');
  await p.page.click('[data-tp="gesture"]');
  await p.page.click('#researchFlush'); await p.page.waitForTimeout(500);
  const ev = await p.page.evaluate(async () => (await (await fetch('/api/teacher/research?student=T04-S01')).json()).events);
  const pick = ev.find(r => r.event === '小方示範選擇');
  assert.ok(pick, '記下學生點選小方下一步'); assert.equal(pick.phase, 'BC'); assert.equal(JSON.parse(pick.detail).tutorStage, 'demo');
  assert.ok(ev.some(r => r.event === '教師提示' && JSON.parse(r.detail).level === 'gesture'));
  // 換到 A 階段的學生：只做小測驗
  await p.page.click('#researchNext'); await p.page.click('#researchEndSkip');
  await pickWho(p.page, { teacher: 'T04', num: '02' });
  await p.page.waitForSelector('#researchPhaseOnly[open]');
  assert.match(await p.text('#researchPhaseOnly'), /只做小測驗/);
  assert.deepEqual(p.errors, []);
});

test('第 26 版：平板與手機寬度下，小老師小方不擋按鈕、按鈕夠大、沒有橫向捲動', { skip: skip || !distReady }, async () => {
  const shots = process.env.LAYOUT_SHOTS || '';
  const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const [name, viewport, num] of [['tablet', { width: 820, height: 1180 }, '07'], ['phone', { width: 390, height: 844 }, '08']]) {
    const p = await student('rectangle', { buddyVoice: false, ai: true, buddy: true, __research: { url: '', key: '', teachers: 4, students: 10, server: true } }, viewport);
    await p.page.evaluate(async n => { await fetch('/api/study/phases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'student', participant: 'T04-S' + n, phase: 'BC' }) }); }, num);
    await pickWho(p.page, { teacher: 'T04', num });
    await p.page.waitForFunction(() => /小老師小方/.test(document.querySelector('#tutor')?.innerText || ''));
    await p.start(); await p.page.waitForSelector('#tutorBubble [data-tutor]');
    const m = await p.page.evaluate(() => {
      const box = el => { if (!el || !el.offsetParent) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      const tutor = box(document.querySelector('#tutor .tutor-face')), bubble = box(document.querySelector('#tutorBubble'));
      const targets = [...document.querySelectorAll('#check, #next, [data-demo], .teacher-prompts button, #researchBar button')].filter(b => b.offsetParent).map(b => ({ id: b.id || b.dataset.demo || b.dataset.tp || b.innerText.slice(0, 8), ...box(b) }));
      const small = [...document.querySelectorAll('#tutorBubble button, .teacher-prompts button, [data-demo], #check')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 40).map(b => b.innerText.slice(0, 10));
      return { tutor, bubble, targets, small, scroll: document.documentElement.scrollWidth - innerWidth };
    });
    if (shots) await p.page.screenshot({ path: `${shots}/v26-${name}-bc.png`, fullPage: false });
    assert.ok(m.scroll <= 1, `${name}：沒有橫向捲動（多了 ${m.scroll}px）`);
    assert.deepEqual(m.small, [], `${name}：按鈕高度至少 40px`);
    for (const t of m.targets) { assert.ok(!overlap(m.tutor, t), `${name}：小方的頭像擋到 ${t.id}`); }
    // 捲到「看老師做」按鈕時，小方的對話框不能蓋住它
    await p.page.$eval('[data-demo]', b => b.scrollIntoView({ block: 'center' }));
    const demo = await p.page.$eval('[data-demo]', b => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    const bub = await p.page.$eval('#tutorBubble', b => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    assert.ok(!overlap(bub, demo), `${name}：小方的對話框蓋住「看老師做」`);
    // 點小方的頭像可以收起對話框，再點一次打開
    await p.page.click('#tutorFace'); assert.equal(await p.page.$eval('#tutorBubble', b => b.hidden), true);
    await p.page.click('#tutorFace'); assert.equal(await p.page.$eval('#tutorBubble', b => b.hidden), false);
    assert.deepEqual(p.errors, []);
    // 小測驗
    const sp = await p.page.context().newPage();
    await sp.goto(base + '/study.html'); await sp.waitForSelector('#probeFile');
    await sp.setInputFiles('#probeFile', fileURLToPath(new URL('../scenarios/demo-probe.json', import.meta.url)));
    await sp.waitForFunction(() => /已匯入 demoProbe@1|匯入過/.test(document.querySelector('#probeMsg')?.textContent || ''));
    await sp.addInitScript(n => sessionStorage.setItem('area-research-who-v22', JSON.stringify({ teacher: 'T04', student: 'T04-S' + n, sessionNo: 1, sessionId: 'x' })), num);
    await sp.goto(base + '/probe.html'); await sp.waitForSelector('#probeStart'); await sp.click('#probeStart'); await sp.waitForSelector('[data-step]');
    const pm = await sp.evaluate(() => ({ scroll: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.probe button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 40).map(b => b.innerText.slice(0, 10)) }));
    if (shots) await sp.screenshot({ path: `${shots}/v26-${name}-probe.png`, fullPage: true });
    assert.ok(pm.scroll <= 1, `${name}：小測驗沒有橫向捲動（多了 ${pm.scroll}px）`);
    assert.deepEqual(pm.small, [], `${name}：小測驗按鈕高度至少 40px`);
    await sp.click('#stopBtn').catch(() => {});
    await p.page.context().close();
  }
});

test('第 26 版：小測驗斷線後重新整理，技術缺測與老師結束都會接著送出', { skip: skip || !distReady }, async () => {
  await setup();
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  await page.goto(base + '/study.html'); await page.waitForSelector('#probeFile');
  await page.setInputFiles('#probeFile', fileURLToPath(new URL('../scenarios/demo-probe.json', import.meta.url)));
  await page.waitForFunction(() => /已匯入 demoProbe@1|匯入過/.test(document.querySelector('#probeMsg')?.textContent || ''));
  await page.addInitScript(() => { if (!sessionStorage.getItem('area-research-who-v22')) sessionStorage.setItem('area-research-who-v22', JSON.stringify({ teacher: 'T01', student: 'T01-S09', sessionNo: 2, sessionId: 'y' })); });
  await page.goto(base + '/probe.html'); await page.waitForSelector('#probeStart'); await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  const down = r => r.abort();
  // 技術問題：送不出去 → 重新整理 → 自動補送，仍然記成技術缺測
  await page.route('**/api/probe/*/item', down);
  await page.click('#techBtn'); await page.waitForSelector('#probeRetry', { timeout: 10000 });
  assert.equal(await page.$eval('#submit', b => b.disabled), true, '交出去之後答案鎖住');
  await page.unroute('**/api/probe/*/item', down);
  await page.reload(); await page.waitForFunction(() => /第 2 題/.test(document.querySelector('.probe')?.innerText || ''), null, { timeout: 10000 });
  // 老師結束：送不出去 → 重新整理 → 接著送出結束
  await page.route('**/api/probe/*/finish', down);
  await page.click('#stopBtn'); await page.waitForSelector('#probeRetry', { timeout: 10000 });
  await page.unroute('**/api/probe/*/finish', down);
  await page.reload(); await page.waitForFunction(() => /小測驗做完了/.test(document.querySelector('.probe')?.innerText || ''), null, { timeout: 10000 });
  const run = (await page.evaluate(async () => (await (await fetch('/api/study/export?type=probes')).json()).rows)).find(x => x.student === 'T01-S09');
  assert.equal(run.status, 'stopped');
  const items = await page.evaluate(async () => (await (await fetch('/api/study/export?type=probeItems')).json()).rows.filter(x => x.student === 'T01-S09'));
  assert.equal(items[0].result.tech, true, '重新整理後仍是技術缺測');
  assert.equal(items.length, 2);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('第 26 版：用教師代號或他的班級代碼登入時，只能選這位老師；伺服器拒絕時不開始', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { buddyVoice: false, __research: { url: '', key: '', teachers: 4, students: 6, server: true } });
  await p.page.route('**/api/session', async r => { const res = await r.fetch(); r.fulfill({ response: res, json: { ...(await res.json()), workspace: 'T03' } }); });
  await p.page.route('**/api/sessions/start', r => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'not_your_student' }) }));
  await p.page.reload(); await p.page.waitForSelector('#researchWho[open]');
  assert.deepEqual(await p.page.$$eval('#researchWho [data-pick="teacher"] [data-v]', bs => bs.map(b => b.dataset.v)), ['T03']);
  for (const [g, v] of [['num', '01'], ['camera', 'no']]) await p.page.click(`#researchWho [data-pick="${g}"] [data-v="${v}"]`);
  await p.page.click('#researchStart');
  await p.page.waitForFunction(() => /不是這個班級的學生/.test(document.querySelector('#researchWhyNot')?.textContent || ''));
  assert.equal(await p.page.$eval('#researchWho', d => d.open), true, '沒有開始');
  assert.deepEqual(p.errors, []);
  await p.page.context().close();
});

test('第 26 版：上一位學生沒送出去的答案不影響下一位；這台電腦存不了暫存資料時也送得出去', { skip: skip || !distReady }, async () => {
  await setup();
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  await page.goto(base + '/study.html'); await page.waitForSelector('#probeFile');
  await page.setInputFiles('#probeFile', fileURLToPath(new URL('../scenarios/demo-probe.json', import.meta.url)));
  await page.waitForFunction(() => /已匯入 demoProbe@1|匯入過/.test(document.querySelector('#probeMsg')?.textContent || ''));
  const as = async student => { await page.evaluate(s => sessionStorage.setItem('area-research-who-v22', JSON.stringify({ teacher: 'T01', student: s, sessionNo: 1, sessionId: 'z' + s })), student); await page.goto(base + '/probe.html'); };
  await as('T01-S11'); await page.waitForSelector('#probeStart'); await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  const down = r => r.abort(); await page.route('**/api/probe/*/item', down);
  await page.click('#submit'); await page.waitForSelector('#probeRetry', { timeout: 10000 });
  await page.unroute('**/api/probe/*/item', down);
  // 換下一位：先補送上一位的，再開始這一位的第 1 題
  await as('T01-S12'); await page.waitForSelector('#probeStart'); await page.waitForTimeout(500); await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  await page.reload(); await page.waitForSelector('[data-step]');
  assert.match(await page.innerText('.probe'), /第 1 題/, '下一位從第 1 題開始');
  const rows = async s => page.evaluate(async st => (await (await fetch('/api/study/export?type=probeItems')).json()).rows.filter(x => x.student === st), s);
  assert.equal((await rows('T01-S11')).length, 1, '上一位的答案補送了');
  assert.equal((await rows('T01-S12')).length, 0);
  // 存不了暫存資料：記在記憶體裡照樣送出，技術缺測不會不見
  await page.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).includes(':pending')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
  await page.reload(); await page.waitForSelector('[data-step]');
  await page.click('#techBtn'); await page.waitForFunction(() => /第 2 題/.test(document.querySelector('.probe')?.innerText || ''), null, { timeout: 10000 });
  assert.equal((await rows('T01-S12'))[0].result.tech, true);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('第 26 版：上一位學生的補送回應很慢，也不會讓下一位跳題', { skip: skip || !distReady }, async () => {
  await setup();
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/study.html'); await page.waitForSelector('#probeFile');
  await page.setInputFiles('#probeFile', fileURLToPath(new URL('../scenarios/demo-probe.json', import.meta.url)));
  await page.waitForFunction(() => /已匯入 demoProbe@1|匯入過/.test(document.querySelector('#probeMsg')?.textContent || ''));
  const as = async student => { await page.evaluate(s => sessionStorage.setItem('area-research-who-v22', JSON.stringify({ teacher: 'T01', student: s, sessionNo: 1, sessionId: 'w' + s })), student); await page.goto(base + '/probe.html'); };
  await as('T01-S21'); await page.waitForSelector('#probeStart'); await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  const old = await page.evaluate(() => JSON.parse(sessionStorage.getItem('area-probe-run-v26')).run);
  const down = r => r.abort(); await page.route('**/api/probe/*/item', down);
  await page.click('#submit'); await page.waitForSelector('#probeRetry', { timeout: 10000 });
  await page.unroute('**/api/probe/*/item', down);
  // 上一位的補送故意慢 3 秒才回來
  await page.route(`**/api/probe/${old}/item`, async r => { await new Promise(x => setTimeout(x, 3000)); await r.continue(); });
  await as('T01-S22'); await page.waitForSelector('#probeStart'); await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  await page.waitForTimeout(4000);
  assert.match(await page.innerText('.probe'), /第 1 題/, '舊的回應回來後，下一位還在第 1 題');
  await page.click('#submit'); await page.waitForFunction(() => /第 2 題/.test(document.querySelector('.probe')?.innerText || ''), null, { timeout: 10000 });
  const rows = async s => page.evaluate(async st => (await (await fetch('/api/study/export?type=probeItems')).json()).rows.filter(x => x.student === st), s);
  assert.equal((await rows('T01-S21')).length, 1); assert.equal((await rows('T01-S22')).length, 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('第 26 版：換好學生、還沒按開始時，上一位的補送回來也不會接回上一位的施測', { skip: skip || !distReady }, async () => {
  await setup();
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/study.html'); await page.waitForSelector('#probeFile');
  await page.setInputFiles('#probeFile', fileURLToPath(new URL('../scenarios/demo-probe.json', import.meta.url)));
  await page.waitForFunction(() => /已匯入 demoProbe@1|匯入過/.test(document.querySelector('#probeMsg')?.textContent || ''));
  const as = async student => { await page.evaluate(s => sessionStorage.setItem('area-research-who-v22', JSON.stringify({ teacher: 'T01', student: s, sessionNo: 1, sessionId: 'w' + s })), student); await page.goto(base + '/probe.html'); };
  await as('T01-S31'); await page.waitForSelector('#probeStart'); await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  const old = await page.evaluate(() => JSON.parse(sessionStorage.getItem('area-probe-run-v26')).run);
  const down = r => r.abort(); await page.route('**/api/probe/*/item', down);
  await page.click('#submit'); await page.waitForSelector('#probeRetry', { timeout: 10000 });
  await page.unroute('**/api/probe/*/item', down);
  await page.route(`**/api/probe/${old}/item`, async r => { await new Promise(x => setTimeout(x, 1500)); await r.continue(); });
  await as('T01-S32'); await page.waitForSelector('#probeStart');
  await page.waitForTimeout(3000);
  assert.ok(await page.$('#probeStart'), '還停在選題組畫面');
  assert.doesNotMatch(await page.innerText('.probe'), /第 \d 題/);
  await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  await page.click('#submit'); await page.waitForFunction(() => /第 2 題/.test(document.querySelector('.probe')?.innerText || ''), null, { timeout: 10000 });
  const rows = async s => page.evaluate(async st => (await (await fetch('/api/study/export?type=probeItems')).json()).rows.filter(x => x.student === st), s);
  assert.equal((await rows('T01-S31')).length, 1); assert.equal((await rows('T01-S32')).length, 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('第 26 版：一題確定滿 300 次就鎖住；重新整理後仍鎖住；每一步都確定過就照常交卷', { skip: skip || !distReady }, async () => {
  await setup();
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/study.html'); await page.waitForSelector('#probeFile');
  await page.setInputFiles('#probeFile', fileURLToPath(new URL('../scenarios/demo-probe.json', import.meta.url)));
  await page.waitForFunction(() => /已匯入 demoProbe@1|匯入過/.test(document.querySelector('#probeMsg')?.textContent || ''));
  await page.evaluate(() => sessionStorage.setItem('area-research-who-v22', JSON.stringify({ teacher: 'T01', student: 'T01-S41', sessionNo: 1, sessionId: 'wS41' })));
  await page.goto(base + '/probe.html'); await page.waitForSelector('#probeStart'); await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  // 第 1 題：第一步已確定 299 次，其他步驟沒確定；再按一次確定（第 300 次）就鎖住
  const seed = async plan => page.evaluate(plan => {
    const st = JSON.parse(sessionStorage.getItem('area-probe-run-v26')), it = st.items[st.index], saved = JSON.parse(sessionStorage.getItem('area-probe-run-v26:item'));
    const answers = {}; let n = 0;
    it.steps.forEach((s, i) => { const k = plan[i] || 0; if (k) answers[s.key] = { confirms: Array.from({ length: k }, () => ({ v: s.input === 'number' ? 12 : s.options[0], t: 1, n: ++n })) }; });
    sessionStorage.setItem('area-probe-run-v26:item', JSON.stringify({ ...saved, answers }));
    return it.steps.length;
  }, plan);
  await seed([299]); await page.reload(); await page.waitForSelector('[data-step]');
  assert.equal(await page.$('#probeMax'), null, '299 次還沒鎖');
  await page.click('[data-ok]');
  await page.waitForSelector('#probeMax button');
  assert.ok(await page.$eval('#submit', b => b.disabled), '還有步驟沒確定：不能直接交卷');
  await page.reload(); await page.waitForSelector('#probeMax button');
  assert.ok(await page.$eval('[data-ok]', b => b.disabled), '重新整理後仍鎖住');
  await page.click('#probeMax button'); await page.waitForFunction(() => /第 2 題/.test(document.querySelector('.probe')?.innerText || ''), null, { timeout: 10000 });
  // 第 2 題：每一步都確定過、合計 300 次：鎖住輸入，但可以照常交卷
  const k = await page.evaluate(() => { const st = JSON.parse(sessionStorage.getItem('area-probe-run-v26')); return st.items[st.index].steps.length; });
  await seed([300 - (k - 1), ...Array(k - 1).fill(1)]); await page.reload(); await page.waitForSelector('#probeMax');
  assert.match(await page.innerText('#probeMax'), /記滿/);
  assert.equal(await page.$eval('#submit', b => b.disabled), false);
  await page.click('#submit'); await page.waitForFunction(() => /第 3 題/.test(document.querySelector('.probe')?.innerText || ''), null, { timeout: 10000 });
  const rows = await page.evaluate(async () => (await (await fetch('/api/study/export?type=probeItems')).json()).rows.filter(x => x.student === 'T01-S41'));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.sort((a, b) => a.idx - b.idx).map(r => !!r.result.tech), [true, false], '第 1 題記技術問題，第 2 題照常計分');
  assert.deepEqual(errors, []);
  await ctx.close();
});

// ---------- 第 27 版：表面積教材包 ----------
const SURFACE_MAP = { __map: { pkg: 'surface', assigned: ['sFaces', 'sOpposite', 'sWrap', 'sNet', 'sCubeNet', 'sNetPairs', 'cuboid', 'cube', 'sInverse', 'sWhich', 'sOpenBox', 'sWord', 'sPrismFaces', 'prism', 'cylinder'], path: 'all' } };
test('第 27 版：3-1 長方體的表面積七步驟：打開盒子、配對對面、量三個邊、列式、算一算再比一比、單位', { skip: skip || !distReady }, async () => {
  const p = await act('cuboid', { difficulty: 'standard', ...SURFACE_MAP });
  await p.choose('target', 'inside'); await p.check(); assert.match(await p.text('#feedback0'), /體積/);
  await p.choose('target', 'outside'); await p.check(); await p.next();
  await p.check(); assert.match(await p.text('#feedback1'), /把盒子打開/);
  await p.page.click('#sfOpen'); await p.choose('count', '3'); await p.check(); assert.match(await p.text('#feedback1'), /只看得到 3 個面/);
  await p.choose('count', '6'); await p.check(); await p.next();
  const face = f => p.page.locator(`#figure2 [data-face="${f}"]`).dispatchEvent('click');
  await face('top'); await face('front'); await p.check(); assert.match(await p.text('#feedback2'), /還有 3 組/);
  for (const [a, b] of [['top', 'bottom'], ['front', 'back'], ['left', 'right']]) { await face(a); await face(b); }
  await p.check(); await p.next();
  await p.check(); assert.match(await p.text('#feedback3'), /先點長、寬、高/);
  for (const e of ['l', 'w', 'h']) await p.page.locator(`#figure3 [data-edge="${e}"]`).dispatchEvent('click');
  const fig = await p.text('#figure3');
  const [l, w, h] = ['長', '寬', '高'].map(k => Number(fig.match(new RegExp(k + ' (\\d+)'))[1]));
  await p.page.fill('#len', String(w)); await p.page.fill('#wid', String(l)); await p.page.fill('#hei', String(h)); await p.check(); assert.match(await p.text('#feedback3'), /哪一個是長/);
  await p.page.fill('#len', String(l)); await p.page.fill('#wid', String(w)); await p.check(); await p.next();
  await p.choose('formula', 'three'); await p.check(); assert.match(await p.text('#feedback4'), /只算了 3 個面/);
  // 第一題是「六個面一個一個加」的階段，算式選六個面相加
  assert.doesNotMatch(await p.text('[data-stage="4"] .choice'), /× 2/);
  await p.choose('formula', 'add');
  await p.page.fill('#fa', String(l * w)); await p.page.fill('#fb', String(l * h)); await p.page.fill('#fc', String(w * h + 1)); await p.check(); assert.match(await p.text('#feedback4'), /右面再算一次/);
  await p.page.fill('#fc', String(w * h)); await p.check(); await p.next();
  const half = l * w + l * h + w * h;
  await p.page.fill('#total', String(half)); await p.check(); assert.match(await p.text('#feedback5'), /六個面都要加/);
  await p.page.fill('#total', String(2 * half)); await p.choose('compare', '1'); await p.check(); assert.match(await p.text('#feedback5'), /同一個顏色/);
  await p.choose('compare', '2'); await p.check(); await p.next();
  await p.choose('unit', 'cm3'); await p.check(); assert.match(await p.text('#feedback6'), /體積的單位/);
  await p.choose('unit', 'cm2'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`表面積是 ${2 * half} 平方公分`));
  // 錯誤的觀察代碼有記下來
  const obs = await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || '');
  assert.match(obs, /choseVolume|eqHalf|unitVolume/);
  assert.deepEqual(p.errors, []);
});

test('第 27 版：3-2 正方體與教師頁換成表面積教材', { skip: skip || !distReady }, async () => {
  const p = await act('cube', { difficulty: 'easy', ...SURFACE_MAP });
  await p.choose('target', 'outside'); await p.check(); await p.next();
  await p.page.click('#sfOpen'); await p.choose('count', '6'); await p.check(); await p.next();
  await p.choose('same', 'pairs'); await p.check(); assert.match(await p.text('#feedback2'), /一樣大/);
  await p.choose('same', 'all'); await p.check(); await p.next();
  await p.page.locator('#figure3 [data-edge="l"]').dispatchEvent('click');
  const s = Number((await p.text('#figure3')).match(/邊長 (\d+)/)[1]);
  await p.page.fill('#side', String(s)); await p.check(); await p.next();
  await p.choose('formula', 'vol'); await p.check(); assert.match(await p.text('#feedback4'), /體積/);
  await p.choose('formula', 'add'); await p.page.fill('#fa', String(s * s)); await p.check(); await p.next();
  await p.page.fill('#total', String(6 * s * s)); await p.choose('compare', '6'); await p.check(); await p.next();
  await p.choose('unit', 'cm2'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`表面積是 ${6 * s * s} 平方公分`));
  assert.deepEqual(p.errors, []);
  // 學習地圖只出現表面積的單元（第 33 版：反思沒選完，第一次按地圖連結先留在這頁提醒，再按一次才離開）
  await p.page.click('.map-link'); await p.page.waitForTimeout(80);
  assert.equal(await p.page.$('.map-card'), null, '第一次按先留在這頁'); assert.match(await p.text('#reflectFeedback'), /再按一次/);
  await p.page.click('.map-link'); await p.page.waitForSelector('.map-card');
  const units = await p.page.$$eval('.map-unit h2', h => h.map(x => x.innerText.trim()).join('|'));
  assert.match(units, /長方體和正方體的表面積/); assert.doesNotMatch(units, /周長和面積/);
  // 教師頁：可以換回面積教材
  const page = await browser.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/teacher.html'); await page.waitForSelector('[data-pkg="area"]');
  await page.click('[data-pkg="surface"]'); await page.waitForSelector('[data-assign="cuboid"]');
  assert.equal(await page.getAttribute('[data-pkg="surface"]', 'aria-pressed'), 'true');
  assert.match(await page.inputValue('#shape'), /^s|cuboid|cube/);
  await page.click('[data-pkg="area"]'); await page.waitForSelector('[data-assign="rectangle"]');
  assert.equal(await page.$('[data-assign="cuboid"]'), null);
  await page.click('[data-pkg="surface"]'); await page.waitForSelector('[data-assign="cuboid"]');
  assert.deepEqual(errs, []);
  await page.close();
  await publish({});   // 換回面積，免得影響後面的測試
});

test('第 27 版：表面積 19 個活動（第 34 版加 4 個生活應用）都能出題、畫圖，照示範做完每一步都對；錯的答案會被擋下', { skip: skip || !distReady }, async () => {
  const p = await act('sOpenBox', { difficulty: 'standard', ...SURFACE_MAP });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, bad = [];
    const ids = A.packages.surface.activities.map(a => a.id);
    for (const id of ids) {
      const pl = A.get(id); if (!pl) { bad.push(id + ' 沒有註冊'); continue; }
      for (const opt of [{}, { done: 0 }]) for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 6; i++) {
        const problem = pl.makeProblem(level, i, Math.random, opt), answers = {}, state = {};
        const ctx = { answers, state, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => 2, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {},
          choice: (k, t, items) => items.map(x => x[1]).join('|') };
        try { pl.planFigure && pl.planFigure(ctx); } catch (e) { bad.push(`${id} planFigure ${e.message}`); }
        pl.steps.forEach((st, s) => {
          try { st.figure && st.figure(ctx); st.answer(ctx); } catch (e) { bad.push(`${id} 第${s + 1}步畫面 ${e.message}`); }
          try { st.solve(ctx); const r = st.check(ctx); if (r) bad.push(`${id} ${level} ${i} 第${s + 1}步照示範做卻沒過：${r.msg}`); } catch (e) { bad.push(`${id} 第${s + 1}步 ${e.message}`); }
          try { st.say && (typeof st.say === 'function' ? st.say({ problem }) : 0); } catch (e) { bad.push(`${id} say ${e.message}`); }
        });
        try { pl.done(ctx); } catch (e) { bad.push(`${id} done ${e.message}`); }
      }
    }
    return { bad, n: ids.length };
  });
  assert.equal(out.n, 19); assert.deepEqual(out.bad, []);
  // 4-1 沒有蓋子：實際操作，算成有蓋子的會被擋下
  const q = await p.page.evaluate(() => document.querySelector('.lesson-prompt')?.innerText || '');
  const [l, w, h] = q.match(/\d+/g).map(Number);
  await p.choose('count', '6'); await p.check(); assert.match(await p.text('#feedback0'), /蓋子/);
  await p.choose('count', '5'); await p.check(); await p.next();
  await p.page.fill('#fa', String(l * w)); await p.page.fill('#fb', String(l * h)); await p.page.fill('#fc', String(w * h)); await p.check(); await p.next();
  await p.page.fill('#total', String(2 * (l * w + l * h + w * h))); await p.check(); assert.match(await p.text('#feedback2'), /少算上面/);
  await p.page.fill('#total', String(l * w + 2 * l * h + 2 * w * h)); await p.check(); await p.next();
  await p.choose('unit', 'cm2'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`${l * w + 2 * l * h + 2 * w * h} 平方公分`));
  assert.deepEqual(p.errors, []);
  // 2-2 正方體展開圖：5 個正方形的會被擋下
  const c = await act('sCubeNet', SURFACE_MAP);
  await c.choose('six', '6'); await c.check(); await c.next();
  const opts = await c.page.evaluate(() => [...document.querySelectorAll('.sf-nets figure')].map(f => [f.querySelector('figcaption').innerText, f.querySelectorAll('rect').length]));
  assert.equal(opts.length, 3);
  const five = opts.find(o => o[1] === 5);
  if (five) { await c.choose('net', five[0]); await c.check(); assert.match(await c.text('#feedback1'), /不是 6 個/); }
  assert.deepEqual(c.errors, []);
});

test('第 27 版第 1 輪修正：換教材再換回保留指派；2-1 依實際大小判斷幾種；4-1 展開圖只有 5 個面；紀錄有版本與尺寸', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { assigned: ['compare', 'tile', 'rectangle'], path: 'custom' } });
  const page = await browser.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/teacher.html');   // 草稿也換成同一份（教師頁先讀草稿）
  await page.evaluate(async () => { const r = await (await fetch('/api/teacher/lessons')).json(); await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'draft', config: r.published }) }); });
  await page.reload(); await page.waitForSelector('[data-pkg="surface"]');
  await page.click('[data-pkg="surface"]'); await page.waitForSelector('[data-assign="cuboid"]');
  await page.uncheck('[data-assign="sWord"]');
  await page.click('[data-pkg="area"]'); await page.waitForSelector('[data-assign="rectangle"]');
  const on = () => page.$$eval('[data-assign]:checked', l => l.map(x => x.dataset.assign));
  assert.deepEqual(await on(), ['compare', 'tile', 'rectangle'], '切回面積：原本的指派還在');
  await page.click('[data-pkg="surface"]'); await page.waitForSelector('[data-assign="cuboid"]');
  assert.ok(!(await on()).includes('sWord'), '切回表面積：剛剛的勾選也還在');
  await page.click('#saveDraft'); await page.waitForFunction(() => /草稿/.test(document.querySelector('#status')?.textContent || ''));
  assert.deepEqual(errs, []); await page.close();
  // 2-1、4-1 的圖與判斷
  const p = await act('sNet', { difficulty: 'easy', ...SURFACE_MAP });
  const r = await p.page.evaluate(() => { const pl = window.areaActs.get('sNet'), ob = window.areaActs.get('sOpenBox');
    const k = pr => { const c = { answers: {}, state: {}, problem: pr }; pl.steps[2].solve(c); return c.answers.kinds; };
    const net = ob.steps[1].figure({ problem: { l: 4, w: 3, h: 2 }, answers: {}, state: {} });
    const label = pl.steps[1].figure({ problem: { l: 4, w: 3, h: 2, find: 'top' }, answers: {}, state: {}, checked: () => false, hint: () => 0 });
    return { k322: k({ l: 3, w: 2, h: 2 }), k432: k({ l: 4, w: 3, h: 2 }), k222: k({ l: 2, w: 2, h: 2 }), faces: (net.match(/class="sf-net/g) || []).length, none: /沒有上面/.test(net), front: />前面</.test(label) && !/>上面</.test(label) }; });
  assert.deepEqual(r, { k322: '2', k432: '3', k222: '1', faces: 5, none: true, front: true });
  const rec = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16') || '[]').find(x => x.event === '整題定標'));
  assert.equal(rec.siteVersion, 'v40'); assert.ok(rec.dimensions.every(n => n > 0), '表面積的題目尺寸有記下來');
  assert.match(await p.page.title(), /表面積/); assert.match(await p.text('header .brand'), /表面積/);
  assert.deepEqual(p.errors, []);
  await publish({});
});

test('第 27 版（柱體）：5-2 三角柱打開數面、底面忘了除以 2 會被擋、側面積連帶判定；長方體第 3 題起改用 × 2', { skip: skip || !distReady }, async () => {
  const p = await act('prism', { difficulty: 'easy', ...SURFACE_MAP });
  const [a, b, c, h] = (await p.text('.lesson-prompt')).match(/\d+/g).map(Number);
  await p.choose('target', 'outside'); await p.check(); await p.next();
  await p.page.click('#sfOpen'); await p.choose('count', '3'); await p.check(); assert.match(await p.text('#feedback1'), /底面/);
  await p.choose('count', '5'); await p.check(); await p.next();
  await p.page.fill('#base', String(a * b)); await p.check(); assert.match(await p.text('#feedback2'), /除以 2/);
  await p.page.fill('#base', String(a * b / 2)); await p.check(); await p.next();
  await p.page.fill('#perim', String(a + b)); await p.check(); assert.match(await p.text('#feedback3'), /斜邊/);
  await p.page.fill('#perim', String(a + b + c)); await p.page.fill('#side', String((a + b + c) * h)); await p.check(); await p.next();
  const tb = a * b / 2, side = (a + b + c) * h;
  await p.choose('formula', 'one'); await p.check(); assert.match(await p.text('#feedback4'), /2 個/);
  await p.choose('formula', 'two'); await p.page.fill('#total', String(tb + side)); await p.check(); assert.match(await p.text('#feedback4'), /只加了 1 個底面/);
  await p.page.fill('#total', String(2 * tb + side)); await p.check(); await p.next();
  await p.choose('unit', 'cm2'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`表面積是 ${2 * tb + side} 平方公分`));
  assert.match(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || ''), /eqDouble|oneBase/);
  assert.deepEqual(p.errors, []);
  // 第 3 輪：5-1 底面形狀的選項不重複；兩個底面都漏記 missBases、漏一個記 oneBase
  const r3 = await p.page.evaluate(() => { const pl = window.areaActs.get('sPrismFaces'), st = pl.steps;
    const dup = [3, 4, 5, 6].map(n => { const ctx = { problem: { n }, answers: {}, hint: () => 0, choice: (k, t, items) => '#' + items.map(x => x[0]).join('|') + '#' }; const o = st[1].answer(ctx).split('#')[1].split('|'); return o.length - new Set(o).size; });
    const obs = v => st[3].check({ problem: { n: 3 }, answers: { sides: '3', count: String(v) } })?.obs;
    return { dup, a: obs(3), b: obs(4), c: obs(5) }; });
  assert.deepEqual(r3, { dup: [0, 0, 0, 0], a: 'missBases', b: 'oneBase', c: undefined });
  // 5-1、5-3 的畫面可以打開，不會出錯
  for (const id of ['sPrismFaces', 'cylinder']) { const q = await act(id, SURFACE_MAP); assert.ok(await q.page.$('#figure0 svg')); assert.deepEqual(q.errors, []); }
  // 長方體：已經做完 2 題，下一題的算式改成 × 2
  const r0 = await act('cuboid', SURFACE_MAP);
  const stage = await r0.page.evaluate(() => [0, 1, 2, 3].map(done => window.areaActs.get('cuboid').makeProblem('standard', 0, Math.random, { done }).add));
  assert.deepEqual(stage, [true, true, false, false]);
  // 學生頁真的把做完的題數傳給出題：記 2 題完成後重新進來，第 1 步看不出來，但示範例題要用同一個階段
  const pg = await r0.page.context().newPage(), errs2 = []; pg.on('pageerror', e => errs2.push(e.message));
  await pg.addInitScript(() => { if (!sessionStorage.getItem('area-records-v16')) sessionStorage.setItem('area-records-v16', JSON.stringify([1, 2].map(i => ({ event: '整題完成', actId: 'cuboid', cycle: i, t: Date.now() })))); });
  await pg.goto(`${base}/seven.html?a=cuboid`); await pg.waitForSelector('#start');
  const r = { page: pg, errors: errs2, choose: (k, v) => pg.click(`[data-choice="${k}"][data-value="${v}"]`), check: async () => { await pg.click('#check'); await pg.waitForTimeout(60); }, next: async () => { await pg.click('#next'); await pg.waitForTimeout(60); }, text: sel => pg.evaluate(x => document.querySelector(x)?.innerText ?? '', sel) };
  await begin(r);
  await r.choose('target', 'outside'); await r.check(); await r.next(); await r.page.click('#sfOpen'); await r.choose('count', '6'); await r.check(); await r.next();
  for (const [x, y] of [['top', 'bottom'], ['front', 'back'], ['left', 'right']]) { await r.page.locator(`#figure2 [data-face="${x}"]`).dispatchEvent('click'); await r.page.locator(`#figure2 [data-face="${y}"]`).dispatchEvent('click'); }
  await r.check(); await r.next();
  for (const e of ['l', 'w', 'h']) await r.page.locator(`#figure3 [data-edge="${e}"]`).dispatchEvent('click');
  const f3 = await r.text('#figure3'), [L3, W3, H3] = ['長', '寬', '高'].map(k => Number(f3.match(new RegExp(k + ' (\\d+)'))[1]));
  await r.page.fill('#len', String(L3)); await r.page.fill('#wid', String(W3)); await r.page.fill('#hei', String(H3)); await r.check(); await r.next();
  assert.match(await r.text('[data-stage="4"] .choice'), /× 2/, '第 3 題起算式有 × 2');
  assert.deepEqual(r.errors, []);
});

// ---------- 第 28 版：折線圖教材包 ----------
const LINE_IDS = ['lnTable', 'lnScale', 'lnParts', 'lnMatch', 'lnRead', 'lnFind', 'lnBetween', 'lnTrend', 'lnMost', 'lnTwo', 'lnChoose', 'lnThree', 'lnDraw', 'lnSetScale', 'lnBreak', 'lnDrawTwo', 'lnRecord', 'lnTell'];
const LINE_MAP = { __map: { pkg: 'line', assigned: LINE_IDS, path: 'all' } };
test('第 28 版：折線圖 22 個活動（第 34 版加 4 個生活應用）都能出題、畫圖，照示範做完每一步都對；空白的不會過', { skip: skip || !distReady }, async () => {
  const p = await act('lnRead', { difficulty: 'standard', ...LINE_MAP });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, bad = [];
    const ids = A.packages.line.activities.map(a => a.id);
    for (const id of ids) {
      const pl = A.get(id); if (!pl) { bad.push(id + ' 沒有註冊'); continue; }
      for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 6; i++) {
        const problem = pl.makeProblem(level, i, Math.random), answers = {}, state = {};
        const ctx = { answers, state, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => 2, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => items.map(x => x[1]).join('|') };
        try { pl.planFigure && pl.planFigure(ctx); } catch (e) { bad.push(`${id} planFigure ${e.message}`); }
        pl.steps.forEach((st, s) => {
          try { const html = (st.figure ? st.figure(ctx) : '') + st.answer(ctx); if (/undefined|NaN/.test(html)) bad.push(`${id} 第${s + 1}步畫面有 undefined/NaN`); } catch (e) { bad.push(`${id} 第${s + 1}步畫面 ${e.message}`); }
          try { if (!st.check(ctx)) bad.push(`${id} 第${s + 1}步沒作答也過`); st.solve(ctx); const r = st.check(ctx); if (r) bad.push(`${id} ${level} ${i} 第${s + 1}步照示範做卻沒過：${r.msg}`); } catch (e) { bad.push(`${id} 第${s + 1}步 ${e.message}`); }
        });
        try { pl.done(ctx); } catch (e) { bad.push(`${id} done ${e.message}`); }
      }
    }
    return { bad, n: ids.length, paths: Object.keys(A.packages.line.paths) };
  });
  assert.equal(out.n, 22); assert.deepEqual(out.bad, []); assert.deepEqual(out.paths, ['grade4', 'grade5', 'life', 'all']);
  assert.deepEqual(p.errors, []);
});

test('第 28 版：2-1 讀圖七步：找零件、一格是多少、點橫軸、讀數值（一格當 1 會記 scaleAsOne）、比較、說根據', { skip: skip || !distReady }, async () => {
  const p = await act('lnRead', { difficulty: 'standard', ...LINE_MAP });
  await p.choose('ask', 'max'); await p.check(); assert.match(await p.text('#feedback0'), /再讀一次題目/);
  await p.choose('ask', 'value'); await p.check(); await p.next();
  await p.choose('xax', 'y'); await p.choose('yax', 'x'); await p.check(); assert.match(await p.text('#feedback1'), /對調/);
  await p.choose('xax', 'x'); await p.choose('yax', 'y'); await p.check(); await p.next();
  // 縱軸每 2 格才寫一個數：讀出一格
  const ticks = await p.page.$$eval('#figure2 .ln-ytick', l => l.map(e => Number(e.textContent)));
  const step = (ticks[1] - ticks[0]) / 2, unit = (await p.page.$$eval('#figure2 .ln-name', l => l.map(e => e.textContent).join(' '))).match(/（(.+?)）/)[1];
  await p.page.fill('#scale', '1'); await p.check(); assert.match(await p.text('#feedback2'), /一格不是 1/);
  await p.page.fill('#scale', String(step)); await p.check(); await p.next();
  const day = (await p.text('[data-stage="3"] .answer')).match(/問的是(.+?)。/)[1];
  const xs = await p.page.$$eval('#figure3 [data-x]', l => l.map(e => e.getAttribute('aria-label')));
  const ti = xs.indexOf(day); assert.ok(ti > 0);
  await p.page.locator(`#figure3 [data-x="${ti - 1}"]`).dispatchEvent('click'); await p.check(); assert.match(await p.text('#feedback3'), /題目問的是/);
  await p.page.locator(`#figure3 [data-x="${ti}"]`).dispatchEvent('click'); await p.check(); await p.next();
  const label = await p.page.$eval('#figure4 svg', s => s.getAttribute('aria-label'));
  const v = Number(label.match(new RegExp('[：、]' + day + ' (\\d+)'))[1]);
  await p.page.fill('#val', String(v / step)); await p.check();
  if (step !== 1) assert.match(await p.text('#feedback4'), /一格不是 1|再看一次|隔壁/);
  await p.page.fill('#val', String(v)); await p.check(); await p.next();
  const prev = Number(label.match(new RegExp('[：、]' + xs[ti - 1] + ' (\\d+)'))[1]);
  await p.choose('cmp', v > prev ? 'more' : v < prev ? 'less' : 'same'); await p.check(); await p.next();
  await p.choose('why', 'guess'); await p.page.click('[data-choice="unit"]'); await p.check(); assert.match(await p.text('#feedback6'), /單位|根據/);
  await p.choose('unit', unit); await p.choose('why', 'see'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`${v} ${unit}`));
  assert.match(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || ''), /scaleAsOne|swapped/);
  assert.deepEqual(p.errors, []);
});

test('第 28 版：5-1 畫圖七步：排橫軸、描點（漏描、位置不對會擋）、照順序連線、寫標示', { skip: skip || !distReady }, async () => {
  const p = await act('lnDraw', { difficulty: 'easy', ...LINE_MAP });
  await p.choose('title', 'a'); await p.check(); assert.match(await p.text('#feedback0'), /標題/);
  await p.choose('title', 'ok'); await p.check(); await p.next();
  const n = await p.page.$$eval('[data-chip]', l => l.length);
  await p.page.click('[data-chip="1"]'); for (let i = 0; i < n; i++) if (i !== 1) await p.page.click(`[data-chip="${i}"]`);
  await p.check(); assert.match(await p.text('#feedback1'), /順序不對/);
  await p.page.click('#lnUnorder'); for (let i = 0; i < n; i++) await p.page.click(`[data-chip="${i}"]`);
  await p.check(); await p.next();
  const t2 = await p.page.$$eval('#figure2 .ln-ytick', l => l.map(e => Number(e.textContent))), step = t2[1] - t2[0];
  await p.choose('scale', String(step === 1 ? 2 : 1)); await p.check(); assert.match(await p.text('#feedback2'), new RegExp(`差 ${step}`));
  await p.choose('scale', String(step)); await p.check(); await p.next();
  const vals = await p.page.$$eval('#figure3 .ln-table tbody td', l => l.map(e => Number(e.textContent)));
  await p.page.locator(`#figure3 [data-cell="0:${vals[0]}"]`).dispatchEvent('click');
  assert.match(await p.text('#app'), /描了 1 個點/, '第 29 版：點了以後計數馬上更新');
  await p.check(); assert.match(await p.text('#feedback3'), /還有|0 的也要描/);
  const off = vals[1] === Math.max(...vals) ? vals[1] - step : vals[1] + step;
  await p.page.locator(`#figure3 [data-cell="1:${off}"]`).dispatchEvent('click');
  for (let i = 2; i < n; i++) await p.page.locator(`#figure3 [data-cell="${i}:${vals[i]}"]`).dispatchEvent('click');
  await p.check(); assert.match(await p.text('#feedback3'), /位置不對/);
  await p.page.locator(`#figure3 [data-cell="1:${off}"]`).dispatchEvent('click');
  await p.page.locator(`#figure3 [data-cell="1:${vals[1]}"]`).dispatchEvent('click');
  await p.check(); await p.next();
  await p.page.locator('#figure4 [data-link="0"]').dispatchEvent('click'); await p.page.locator('#figure4 [data-link="2"]').dispatchEvent('click');
  await p.check(); assert.match(await p.text('#feedback4'), /順序/);
  await p.page.click('#lnUnlink');
  for (let i = 0; i < n; i++) await p.page.locator(`#figure4 [data-link="${i}"]`).dispatchEvent('click');
  assert.equal(await p.page.$$eval('#figure4 path.ln-line', l => l.length), n - 1, '連了 n-1 段');
  await p.check(); await p.next();
  const unit = (await p.text('#figure5')).match(/（(.+?)）/)[1];
  await p.choose('yname', 'y'); await p.choose('unit', unit); await p.check(); await p.next();
  const mx = vals.indexOf(Math.max(...vals));
  await p.choose('same', 'yes'); await p.choose('max', String(mx)); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), /折線圖畫好了/);
  assert.match(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || ''), /orderJump/);
  assert.deepEqual(p.errors, []);
});

test('第 28 版：學習地圖換成折線圖；單元 0 是先測，照順序時全對才打開後面', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { pkg: 'line', assigned: ['lnTable', 'lnScale', 'lnParts'], sequential: true } });
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  // 0-1 做過一題但有答錯：還沒通過，0-2 打開（0-1 已完成一題）但 1-1 要等 0-1、0-2 都全對
  await page.addInitScript(() => { if (!sessionStorage.getItem('area-records-v16')) sessionStorage.setItem('area-records-v16', JSON.stringify([{ event: '整題完成', actId: 'lnTable', cycle: 1, errors: 2, hints: 1, t: Date.now() }])); });
  await page.goto(base + '/seven.html'); await page.waitForSelector('.map-card');
  const units = await page.$$eval('.map-unit h2', h => h.map(x => x.innerText.trim()).join('|'));
  assert.match(units, /準備好了嗎/); assert.doesNotMatch(units, /周長和面積/);
  assert.match(await page.innerText('[data-map="lnTable"]'), /再練到全對/);
  assert.ok(await page.$('.map-card.locked[data-map="lnScale"]'), '0-1 還沒全對，0-2 鎖住');
  await page.evaluate(() => { const r = JSON.parse(sessionStorage.getItem('area-records-v16')); r.push({ event: '整題完成', actId: 'lnTable', cycle: 2, errors: 0, hints: 0, t: Date.now() }); sessionStorage.setItem('area-records-v16', JSON.stringify(r)); });
  await page.reload(); await page.waitForSelector('.map-card');
  assert.match(await page.innerText('[data-map="lnTable"]'), /先測全對/);
  assert.equal(await page.$('.map-card.locked[data-map="lnScale"]'), null, '0-1 全對，0-2 打開');
  assert.deepEqual(errs, []); await ctx.close();
  await publish({});
});

test('第 28 版第 1 輪複測：6-1 奇數點得上去；答對後改錯要重新檢查；重新整理接著做；6-2 用自己的圖；折線圖有自己的自問句', { skip: skip || !distReady }, async () => {
  const p = await act('lnRecord', { difficulty: 'standard', selfAsk: true, ...LINE_MAP });
  await p.choose('item', 'water'); await p.check(); await p.next();
  const v = [11, 12, 13, 15, 14]; for (let j = 0; j < 5; j++) await p.page.fill('#d' + j, String(v[j]));
  await p.check(); await p.next();
  assert.deepEqual(JSON.parse(await p.page.evaluate(() => sessionStorage.getItem('act-draft-v28'))).problem.dims, [5, 1, 15], '紀錄尺寸用自己的資料');
  for (let j = 0; j < 5; j++) assert.ok(await p.page.$(`#figure2 [data-cell="${j}:${v[j]}"]`), `${v[j]} 點得上去`);
  for (let j = 0; j < 5; j++) await p.page.locator(`#figure2 [data-cell="${j}:${v[j]}"]`).dispatchEvent('click');
  // 重新整理：題目、填的數、描的點都還在，接著在第 3 步
  await p.page.reload(); await p.page.waitForSelector('#figure2 [data-cell]');
  assert.match(await p.text('.ln-table'), /11/, '填的數還在');
  await p.check(); assert.ok(await p.page.$('#next:not(.locked)'), '答對可以往下');
  await p.page.locator('#figure2 [data-cell="0:11"]').dispatchEvent('click'); await p.page.locator('#figure2 [data-cell="0:10"]').dispatchEvent('click');
  assert.ok(await p.page.$('#next.locked'), '改錯後要重新檢查');
  await p.page.locator('#figure2 [data-cell="0:10"]').dispatchEvent('click'); await p.page.locator('#figure2 [data-cell="0:11"]').dispatchEvent('click');
  await p.check(); await p.next();
  assert.match(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || ''), /重新整理後接著做/);
  await p.page.goto(`${base}/seven.html?a=lnTell`); await p.page.waitForSelector('#start');
  await begin(p);
  assert.match(await p.text('#app'), /記錄一週/); assert.match(await p.text('#app'), /我每天喝水的杯數/);
  await p.page.goto(`${base}/seven.html?a=lnRead`); await p.page.waitForSelector('#start'); await begin(p);
  const ask = await p.text('.step-ask'); assert.match(ask, /哪個時間/); assert.doesNotMatch(ask, /圖形裡面/);
  assert.deepEqual(p.errors, []);
});

test('第 28 版第 2 輪複測：重新整理後還是同一題（題號、答錯次數接著算）；波浪線題的提示不說半格', { skip: skip || !distReady }, async () => {
  const p = await act('lnChoose', { difficulty: 'standard', ...LINE_MAP });
  const no = async () => (await p.text('.eyebrow')).match(/第 (\d+) 題/)[1];
  const before = await no();
  await p.choose('c0', 'line'); await p.check(); assert.match(await p.text('#feedback0'), /沒有時間的順序/);
  await p.page.reload(); await p.page.waitForSelector('#check');
  assert.equal(await no(), before, '重新整理後題號不變');
  await p.choose('c0', 'bar'); await p.check(); await p.next();
  await p.choose('c1', 'line'); await p.check(); await p.next();
  await p.choose('meaning', 'none'); await p.check(); await p.next();
  const recs = JSON.parse(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16')));
  const wrong = recs.filter(r => r.event === '步驟檢核' && r.actId === 'lnChoose' && !r.correct);
  assert.equal(wrong.length, 1); assert.equal(String(wrong[0].cycle), before, '答錯記在同一題');
  assert.doesNotMatch(await p.text('#app'), /每一步都一次就答對/);
  const h = await p.page.evaluate(() => { const pl = window.areaActs.get('lnBetween'), s = x => pl.forProblem(x).steps.find(t => t.title === '讀數值'); return [s({ brk: true }).hints.join(), s({ brk: false }).hints.join(), pl.forProblem({ brk: true }).chant]; });
  assert.doesNotMatch(h[0] + h[2], /半格/); assert.match(h[1], /半格/);
  assert.deepEqual(p.errors, []);
});

test('第 28 版第 4 輪複測：手機 375px 時 5-3 的表格改直式、描點圖不超出畫面；注音「數都很大」讀ㄕㄨˋ', { skip: skip || !distReady }, async () => {
  const p = await act('lnBreak', { difficulty: 'standard', ...LINE_MAP });
  await p.page.setViewportSize({ width: 375, height: 800 });
  const over = () => p.page.evaluate(() => [...document.querySelectorAll('#app *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1; }).length);
  await p.choose('way', 'brk'); await p.check(); await p.next();
  assert.equal(await over(), 0, '從幾開始：沒有東西超出畫面');
  assert.ok(await p.page.isVisible('.ln-vtable') && !(await p.page.isVisible('.ln-table')), '手機上用直式表格');
  for (const v of await p.page.$$eval('[data-choice="start"]', l => l.map(e => e.dataset.value))) { await p.choose('start', v); await p.check(); if (await p.page.$('#next:not(.locked)')) break; }
  await p.next();
  assert.equal(await over(), 0, '描點：圖和表格都在畫面裡');
  const z = await p.page.evaluate(() => window.zhuyin.readings('數都很大，讀的時候不從 0 數').filter(x => x[0] === '數').map(x => x[1]));
  assert.deepEqual(z, ['ㄕㄨˋ', 'ㄕㄨˇ']);
  assert.deepEqual(p.errors, []);
});

test('第 28 版第 5 輪複測：換學生後還沒開始就重新整理，還是第 1 題；寬螢幕作答區放不下橫式表格就改直式；注音「體重」', { skip: skip || !distReady }, async () => {
  const p = await act('lnRecord', { difficulty: 'standard', ...LINE_MAP });
  await p.choose('item', 'water'); await p.check(); await p.next();
  await p.page.click('#teacher'); await p.page.click('#clearRecords'); await p.page.click('#clearRecords'); await p.page.click('#closeTools');
  await p.page.waitForSelector('#start');
  assert.match(await p.text('.eyebrow'), /第 1 題/);
  await p.page.reload(); await p.page.waitForSelector('#start');
  assert.match(await p.text('.eyebrow'), /第 1 題/, '重新整理後還是第 1 題');
  const recs = JSON.parse(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || '[]'));
  assert.equal(recs.filter(r => r.event === '中途離開').length, 0);
  // 768px：5-3 描點頁的表格不用左右捲
  const q = await act('lnBreak', { difficulty: 'standard', ...LINE_MAP });
  await q.page.setViewportSize({ width: 768, height: 1000 });
  await q.choose('way', 'brk'); await q.check(); await q.next();
  for (const v of await q.page.$$eval('[data-choice="start"]', l => l.map(e => e.dataset.value))) { await q.choose('start', v); await q.check(); if (await q.page.$('#next:not(.locked)')) break; }
  await q.next(); await q.page.waitForTimeout(100);
  const fit = await q.page.evaluate(() => [...document.querySelectorAll('.ln-tw')].map(w => { const t = [...w.querySelectorAll('table')].find(x => x.offsetWidth > 0); return t && t.scrollWidth <= w.clientWidth + 1; }));
  assert.ok(fit.length && fit.every(Boolean), '看得到的表格都放得下：' + JSON.stringify(fit));
  const z = await q.page.evaluate(() => window.zhuyin.readings('小狗每個月的體重').filter(x => x[0] === '重').map(x => x[1]));
  assert.deepEqual(z, ['ㄓㄨㄥˋ']);
  assert.deepEqual(p.errors, []); assert.deepEqual(q.errors, []);
});

test('第 28 版第 6 輪複測：5-3 波浪線描點、表面積長方體有自己的「問問自己」', { skip: skip || !distReady }, async () => {
  const p = await act('cuboid', { difficulty: 'standard', selfAsk: true });
  const ask = await p.text('.step-ask'); assert.match(ask, /盒子外面/); assert.doesNotMatch(ask, /圖形裡面/);
  const a = await p.page.evaluate(() => [window.areaActs.get('lnBreak').steps.find(s => s.title === '描點').ask, window.areaActs.get('prism').steps[0].ask]);
  assert.doesNotMatch(a[0], /0 也/); assert.match(a[1], /柱體/);
  const unitAsk = await p.page.evaluate(() => window.lessonPackages.surface.activities.flatMap(x => (window.areaActs.get(x.id)?.steps || []).filter(s => s.title === '選單位').map(s => s.ask)));
  assert.ok(unitAsk.length && unitAsk.every(t => /平方還是立方/.test(t)));
  assert.deepEqual(p.errors, []);
});

test('第 29 版：精簡畫面只留題目、作答、檢查、我卡住了；老師可以一項一項打開', { skip: skip || !distReady }, async () => {
  const shown = (p, sel) => p.page.$$eval(sel, l => l.some(e => e.offsetParent !== null));
  const p = await student('rectangle', { simple: true }); await p.start();
  for (const sel of ['nav.aids', '#read', '#apiSettings', '.progress', '.step-meter', '.step-ask', '#hint0', '.say']) assert.equal(await shown(p, sel), false, sel + ' 應該藏起來');
  for (const sel of ['#check', '#stuck0', '[data-choice="target"]']) assert.equal(await shown(p, sel), true, sel + ' 要看得到');
  // 提示還是拿得到：在「我卡住了」裡
  await p.page.click('#stuck0'); await p.page.click('[data-stuck-pick="hint"]');
  assert.match(await p.text('#hintText0'), /提示 1／3/);
  await p.page.context().close();
  const q = await student('rectangle', { simple: true, simpleShow: ['hint', 'progress'] }); await q.start();
  assert.equal(await shown(q, '#hint0'), true); assert.equal(await shown(q, '.progress'), true); assert.equal(await shown(q, 'nav.aids'), false);
  await q.page.context().close();
  const r = await student('rectangle', { simple: false }); await r.start();
  assert.equal(await shown(r, 'nav.aids'), true); assert.equal(await shown(r, '#hint0'), true);
  assert.deepEqual([...p.errors, ...q.errors, ...r.errors], []);
});

test('第 29 版：第一次使用小方帶著看四個地方，看過就不再自動出現，可以從我卡住了再看', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { simple: true, tour: true }, undefined, { tour: true }); await p.start();
  await p.page.waitForSelector('.tour-box');
  assert.match(await p.text('.tour-box'), /1／4/);
  await p.page.click('#tourNext'); await p.page.click('#tourNext');
  assert.match(await p.text('#tourText'), /檢查/);
  await p.page.click('#tourNext'); assert.match(await p.text('#tourText'), /我卡住了/);
  await p.page.click('#tourNext'); assert.equal(await p.page.$('.tour-box'), null);
  await p.page.reload(); await p.page.waitForSelector('#start'); await p.start(); await p.page.waitForTimeout(150);
  assert.equal(await p.page.$('.tour-box'), null, '看過就不再自動出現');
  await p.page.click('#stuck0'); await p.page.click('[data-stuck-pick="tour"]');
  await p.page.waitForSelector('.tour-box'); await p.page.keyboard.press('Escape'); assert.equal(await p.page.$('.tour-box'), null);
  const recs = JSON.parse(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || '[]'));
  assert.ok(recs.some(r => r.event === '首次導覽'), '導覽有記錄');
  await p.page.context().close();
  const q = await student('rectangle', { tour: false }, undefined, { tour: true }); await q.start(); await q.page.waitForTimeout(150);
  assert.equal(await q.page.$('.tour-box'), null, '老師關掉就不出現'); await q.page.click('#stuck0');
  assert.equal(await q.page.$('[data-stuck-pick="tour"]'), null);
  assert.deepEqual([...p.errors, ...q.errors], []);
});

test('第 30 版：現在該按的地方發光（作答區 → 檢查 → 下一步）；記下第一次操作前幾秒、按到沒作用的地方幾次', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { guide: true }); await p.start();
  const glow = () => p.page.$$eval('.glow-next', l => l.map(e => e.id || e.className));
  assert.equal((await glow()).length, 1); assert.match((await glow())[0], /options/);
  await p.page.click('h1'); await p.page.click('h1');   // 按到沒作用的地方
  await p.choose('target', 'inside'); await p.page.waitForTimeout(50);
  assert.deepEqual(await glow(), ['check']);
  await p.check(); assert.deepEqual(await glow(), ['next']);
  const q = await student('rectangle', { guide: false }); await q.start();
  assert.deepEqual(await q.page.$$eval('.glow-next', l => l.length), 0, '老師關掉就不亮');
  assert.deepEqual([...p.errors, ...q.errors], []);
});

test('第 30 版：第一次先做操作練習（點星星、檢查、我卡住了、下一步），做完或跳過就不再出現', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { practice: true, tour: false }, undefined, { tour: true });
  await p.page.waitForSelector('[data-practice]');
  assert.match(await p.text('h1'), /先練習/);
  await p.page.click('[data-practice="car"]'); await p.page.click('#pCheck');
  assert.match(await p.text('.practice'), /不是星星/);
  await p.page.click('[data-practice="star"]'); await p.page.click('#pCheck');
  assert.ok(await p.page.$eval('#pStuck', b => b.classList.contains('glow-next')));
  await p.page.click('#pStuck'); await p.page.click('#pNext');
  await p.page.waitForSelector('#start'); assert.equal(await p.page.$('[data-practice]'), null);
  const recs = JSON.parse(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || '[]'));
  assert.ok(recs.some(r => r.event === '操作練習' && /完成/.test(r.choice || '')));
  await p.page.reload(); await p.page.waitForSelector('#start'); assert.equal(await p.page.$('[data-practice]'), null, '做過就不再出現');
  assert.deepEqual(p.errors, []);
});

test('第 30 版：備課頁快速上課：建議設定一鍵套用到全部活動、標出改過幾項、可以回到建議設定', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const page = await browser.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/teacher.html'); await page.waitForSelector('[data-profile="mid"]');
  await page.click('[data-profile="mid"]');
  assert.match(await page.textContent('#quickSection'), /目前：輕度智能障礙建議（沒有改過）/);
  assert.equal(await page.$eval('#difficulty', e => e.value), 'easy'); assert.equal(await page.$eval('#zhuyin', e => e.checked), true);
  await page.uncheck('#zhuyin');
  assert.match(await page.textContent('#quickSection'), /改過 1 項/, '改了就馬上顯示，不必切換活動');
  await page.selectOption('#shape', await page.$eval('#shape option:nth-child(2)', o => o.value));
  assert.match(await page.textContent('#quickSection'), /改過 1 項/);
  await page.click('#profileReset'); assert.match(await page.textContent('#quickSection'), /沒有改過/);
  await page.click('#quickPublish'); await page.waitForFunction(() => /已發布/.test(document.querySelector('#quickSection').textContent));
  const pub = await page.evaluate(async () => (await (await fetch('/api/teacher/lessons')).json()).published);
  assert.equal(pub.rectangle.settings.profile, 'mid'); assert.equal(pub.rectangle.settings.lessonGoal, 5);
  assert.ok(await page.$('#advanced')); assert.ok(await page.$('#sec-aids .help'), '設定旁有「？」連到手冊');
  assert.deepEqual(errors, []); await page.close();
});

test('第 30 版：表面積展開圖可以慢慢摺成盒子，也可以拉回打開', { skip: skip || !distReady }, async () => {
  const p = await act('sNet', { difficulty: 'easy', ...SURFACE_MAP });
  await p.page.click('#sfOpen'); await p.page.click('.fold-wrap summary');
  await p.page.fill('[data-fold-range]', '100'); await p.page.dispatchEvent('[data-fold-range]', 'input');
  assert.equal(await p.page.$eval('.fold', e => e.dataset.fold), '1');
  assert.match(await p.page.$eval('.ff-right', e => e.style.transform), /rotateY\(90deg\)/);
  await p.page.emulateMedia({ reducedMotion: 'reduce' }); await p.page.click('[data-fold-go="0"]');
  assert.equal(await p.page.$eval('.fold', e => e.dataset.fold), '0');
  assert.deepEqual(p.errors, []);
});

// ---------- 第 31 版：因數與倍數教材包 ----------
const FACTOR_IDS = ['fmTimes', 'fmShare', 'fmArray', 'fmIsFactor', 'fmFactors', 'fmSkip', 'fmIsMult', 'fmPair', 'fmShareTwo', 'fmGcd', 'fmMeet', 'fmLcm', 'fmWhich', 'fmMixed', 'fmPrime', 'fmTest235', 'fmPrimeDiv', 'fmShortDiv', 'fmCoprime', 'fmSimplify'];
const FACTOR_MAP = { __map: { pkg: 'factor', assigned: FACTOR_IDS, path: 'all' } };
const records = p => p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || '');

test('第 31 版：因數與倍數 25 個活動（第 34 版加 5 個生活應用）都能出題、畫圖，照示範做完每一步都對；空白的不會過；題目、答案、數線、選項都在等級上限內（24／50／100）', { skip: skip || !distReady }, async () => {
  const p = await act('fmFactors', { difficulty: 'standard', ...FACTOR_MAP });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, bad = [];
    const ids = A.packages.factor.activities.map(a => a.id);
    for (const id of ids) {
      const pl = A.get(id); if (!pl) { bad.push(id + ' 沒有註冊'); continue; }
      for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 8; i++) {
        const problem = pl.makeProblem(level, i, Math.random), answers = {}, state = {};
        if ((problem.dims || []).some(n => n > 100)) bad.push(`${id} 數字超過 100：${problem.dims}`);
        const cap = { easy: 24, standard: 50, challenge: 100 }[level], nums = [], walk = v => { if (typeof v === 'number') nums.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
        walk(problem); if (nums.some(n => n > cap)) bad.push(`${id} ${level} 題目、答案或數線超過 ${cap}：${Math.max(...nums)}`);
        const ctx = { answers, state, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => 3, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => { const txt = items.map(x => x[1]).join('|'), big = (txt.match(/\d+/g) || []).map(Number).filter(n => n > cap); if (big.length) bad.push(`${id} ${level} 選項超過 ${cap}：${big[0]}`); return txt; } };
        try { pl.planFigure && pl.planFigure(ctx); } catch (e) { bad.push(`${id} planFigure ${e.message}`); }
        pl.steps.forEach((st, s) => {
          try { const html = (st.figure ? st.figure(ctx) : '') + st.answer(ctx); if (/undefined|NaN/.test(html)) bad.push(`${id} 第${s + 1}步畫面有 undefined/NaN`); } catch (e) { bad.push(`${id} 第${s + 1}步畫面 ${e.message}`); }
          try { if (!st.check(ctx)) bad.push(`${id} 第${s + 1}步沒作答也過`); st.solve(ctx); const r = st.check(ctx); if (r) bad.push(`${id} ${level} ${i} 第${s + 1}步照示範做卻沒過：${r.msg}`); } catch (e) { bad.push(`${id} 第${s + 1}步 ${e.message}`); }
        });
        try { pl.done(ctx); } catch (e) { bad.push(`${id} done ${e.message}`); }
      }
    }
    return { bad, n: ids.length, paths: Object.keys(A.packages.factor.paths), core: A.packages.factor.activities.filter(a => a.core).map(a => a.id) };
  });
  assert.equal(out.n, 25); assert.deepEqual(out.bad, []); assert.deepEqual(out.paths, ['grade5', 'grade6', 'life', 'all']); assert.deepEqual(out.core, ['fmFactors', 'fmGcd', 'fmPack']);
  assert.deepEqual(p.errors, []);
});

test('第 31 版：1-3 找因數七步：講反記 swapFM、有剩記 remainderOK、漏 1 記 miss1Self；數字表點選；九九乘法表打開會記錄', { skip: skip || !distReady }, async () => {
  const p = await act('fmFactors', { difficulty: 'easy', ...FACTOR_MAP });
  const n = Number((await p.text('.lesson-prompt')).match(/找出 (\d+) 的/)[1]);
  await p.choose('ask', 'mult'); await p.check(); assert.match(await p.text('#feedback0'), /不是倍數/);
  await p.choose('ask', 'all'); await p.check(); await p.next();
  await p.choose('think', 'share'); await p.check(); await p.next();
  await p.page.click('.fm-times summary'); await p.page.waitForTimeout(60);
  await p.page.fill('#one', String(n)); await p.check(); await p.next();
  await p.choose('ra', 'zero'); await p.choose('rb', 'zero'); await p.check(); assert.match(await p.text('#feedback3'), /有剩/);
  await p.choose('rb', 'left'); await p.check(); await p.next();
  const a = Number((await p.text('[data-stage="4"] .answer')).match(/(\d+) × □ ＝/)[1]);
  await p.page.fill('#pair', String(n / a)); await p.check(); await p.next();
  await p.choose('stop', 'go'); await p.check(); assert.match(await p.text('#feedback5'), /同一對/);
  await p.choose('stop', 'stop'); await p.check(); await p.next();
  const fs = []; for (let d = 1; d <= n; d++) if (n % d === 0) fs.push(d);
  for (const d of fs.slice(1)) await p.page.click(`[data-pick="all"] [data-num="${d}"]`);
  assert.match(await p.text('#app'), new RegExp(`選了 ${fs.length - 1} 個數`), '點了以後計數馬上更新');
  await p.check(); assert.match(await p.text('#feedback6'), /1 和/);
  await p.page.click('[data-pick="all"] [data-num="1"]'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`${n} 的因數有 ${fs.join('、')}`));
  const rec = await records(p);
  for (const code of ['swapFM', 'remainderOK', 'noStop', 'miss1Self', '開九九乘法表']) assert.match(rec, new RegExp(code));
  assert.deepEqual(p.errors, []);
});

test('第 31 版：4-2 最小公倍數七步：看情境選錯記 gcdLcmSwap、倍數選成因數記 swapFM、兩數相乘記 lcmProduct', { skip: skip || !distReady }, async () => {
  const p = await act('fmLcm', { difficulty: 'standard', ...FACTOR_MAP });
  const prompt = await p.text('.lesson-prompt');
  await p.choose('kind', 'gcd'); await p.check(); assert.match(await p.text('#feedback0'), /再碰在一起/);
  await p.choose('kind', 'lcm'); await p.check(); await p.next();
  await p.choose('tool', 'm'); await p.check(); await p.next();
  const pickAll = async (key, stage) => { const [, v, top] = (await p.text(`[data-stage="${stage}"] .answer`)).match(/點出 (\d+) 的倍數（到 (\d+) 為止）/).map(Number); const list = []; for (let x = v; x <= top; x += v) list.push(x); return { v, top, list }; };
  const A1 = await pickAll('listA', 2);
  await p.page.click(`[data-pick="listA"] [data-num="1"]`); await p.check(); assert.match(await p.text('#feedback2'), /倍數不會比/);
  await p.page.click(`[data-pick="listA"] [data-num="1"]`);
  for (const x of A1.list) await p.page.click(`[data-pick="listA"] [data-num="${x}"]`);
  await p.check(); await p.next();
  const B1 = await pickAll('listB', 3);
  for (const x of B1.list) await p.page.click(`[data-pick="listB"] [data-num="${x}"]`);
  await p.check(); await p.next();
  const both = A1.list.filter(x => B1.list.includes(x)), L = both[0];
  for (const x of both) await p.page.click(`[data-pick="both"] [data-num="${x}"]`);
  await p.check(); await p.next();
  if (A1.v * B1.v !== L) { await p.page.fill('#best', String(A1.v * B1.v)); await p.check(); assert.match(await p.text('#feedback5'), /不一定最小/); }
  await p.page.fill('#best', String(L)); await p.check(); await p.next();
  const unit = /分鐘/.test(prompt) ? '分鐘' : /秒/.test(prompt) ? '秒' : '公分';
  await p.page.fill('#each', String(L / A1.v)); await p.choose('unit', unit); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`最少 ${L} `));
  const rec = await records(p);
  assert.match(rec, /gcdLcmSwap/); assert.match(rec, /swapFM/);
  if (A1.v * B1.v !== L) assert.match(rec, /lcmProduct/);
  assert.deepEqual(p.errors, []);
});

test('第 31 版：6-3 短除分解：除數不是質數、除不盡會擋；學習地圖換成因數與倍數、單元 0 是先測；教師頁可以換教材', { skip: skip || !distReady }, async () => {
  const p = await act('fmPrimeDiv', { difficulty: 'easy', ...FACTOR_MAP });
  const n = Number((await p.text('.lesson-prompt')).match(/把 (\d+) 分解/)[1]);
  const pf = []; for (let m = n, d = 2; m > 1; d++) while (m % d === 0) { pf.push(d); m /= d; }
  await p.choose('first', String(pf[0])); await p.check(); await p.next();
  await p.page.fill('#d0', '4'); await p.page.fill('#q0_0', String(n / 4)); await p.check(); assert.match(await p.text('#feedback1'), /不是質數/);
  let cur = n; for (let k = 0; k < pf.length - 1; k++) { await p.page.fill('#d' + k, String(pf[k])); cur /= pf[k]; await p.page.fill(`#q0_${k}`, String(cur)); }
  await p.check(); await p.next();
  await p.choose('prod', 'ok'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`${n} ＝ ${pf.join(' × ')}`));
  assert.deepEqual(p.errors, []);

  await publish({ __map: { pkg: 'factor', assigned: ['fmTimes', 'fmShare', 'fmArray'], sequential: true } });
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/seven.html'); await page.waitForSelector('.map-card');
  const units = await page.$$eval('.map-unit h2', h => h.map(x => x.innerText.trim()).join('|'));
  assert.match(units, /準備好了嗎/); assert.match(units, /因數/); assert.doesNotMatch(units, /折線圖/);
  assert.match(await page.innerText('[data-map="fmTimes"]'), /先測/);
  assert.ok(await page.$('.map-card.locked[data-map="fmShare"]'), '0-1 還沒全對，0-2 鎖住');
  const tp = await browser.newPage(); await tp.goto(base + '/teacher.html'); await tp.waitForSelector('[data-pkg="factor"]');
  assert.match(await tp.innerText('[data-pkg="factor"]'), /因數與倍數/);
  assert.deepEqual(errs, []); await ctx.close(); await tp.close();
  await publish({});
});

// ---------- 第 32 版：時間概念教材包 ----------
const TIME_MAP = ids => ({ __map: { pkg: 'time', assigned: ids, path: 'all' } });
// 從畫面上的時鐘讀回題目的時和分（分針、時針的角度）
const readClock = p => p.page.evaluate(() => {
  const ang = sel => { const d = document.querySelector(sel).getAttribute('d').match(/L(-?[\d.]+) (-?[\d.]+)/); let a = Math.atan2(Number(d[1]), -Number(d[2])) * 180 / Math.PI; return a < 0 ? a + 360 : a; };
  const m = Math.round(ang('.tm-clock .tm-mh') / 6) % 60, h = Math.floor((ang('.tm-clock .tm-hh') - m / 2 + 1) / 30) || 12;
  return { h, m };
});

test('第 32 版：時間概念 30 個活動都能出題、畫圖，照示範做完每一步都對；空白的不會過；畫面沒有 undefined', { skip: skip || !distReady }, async () => {
  const p = await act('tmRead1', { difficulty: 'standard', ...TIME_MAP(['tmRead1']) });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, bad = [];
    const ids = A.packages.time.activities.map(a => a.id);
    for (const id of ids) {
      const pl = A.get(id); if (!pl) { bad.push(id + ' 沒有註冊'); continue; }
      for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 8; i++) {
        const problem = pl.makeProblem(level, i, Math.random), answers = {}, state = {};
        const ctx = { answers, state, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => 3, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => items.map(x => x[1]).join('|') };
        if (/undefined|NaN/.test(problem.prompt || '')) bad.push(`${id} 題目有 undefined/NaN`);
        try { pl.planFigure && pl.planFigure(ctx); } catch (e) { bad.push(`${id} planFigure ${e.message}`); }
        pl.steps.forEach((st, s) => {
          try { const html = (st.figure ? st.figure(ctx) : '') + st.answer(ctx); if (/undefined|NaN/.test(html)) bad.push(`${id} 第${s + 1}步畫面有 undefined/NaN`); } catch (e) { bad.push(`${id} 第${s + 1}步畫面 ${e.message}`); }
          try { if (!st.check(ctx)) bad.push(`${id} 第${s + 1}步沒作答也過`); st.solve(ctx); const r = st.check(ctx); if (r) bad.push(`${id} ${level} ${i} 第${s + 1}步照示範做卻沒過：${r.msg}`); } catch (e) { bad.push(`${id} 第${s + 1}步 ${e.message}`); }
        });
        try { pl.done(ctx); } catch (e) { bad.push(`${id} done ${e.message}`); }
      }
    }
    return { bad, n: ids.length, paths: Object.keys(A.packages.time.paths), core: A.packages.time.activities.filter(a => a.core).map(a => a.id), pre: A.packages.time.activities.filter(a => a.pretest).map(a => a.id) };
  });
  assert.equal(out.n, 30); assert.deepEqual(out.bad, []); assert.deepEqual(out.paths, ['clock', 'elapsed', 'life', 'all']);
  assert.deepEqual(out.core, ['tmRead1', 'tmCross', 'tmInTime']); assert.deepEqual(out.pre, ['tmCount5', 'tmTo60']);
  assert.deepEqual(p.errors, []);
});

test('第 32 版：3-2 看鐘六步：長針當時針記 handSwap、數字當分記 minuteAsNumber；做完寫出電子鐘', { skip: skip || !distReady }, async () => {
  const p = await act('tmRead1', { difficulty: 'standard', ...TIME_MAP(['tmRead1']) });
  await p.page.waitForSelector('.tm-clock .tm-mh');
  const { h, m } = await readClock(p), no = Math.floor(m / 5);
  await p.choose('hand', 'long'); await p.check(); assert.match(await p.text('#feedback0'), /分針/);
  await p.choose('hand', 'short'); await p.check(); await p.next();
  await p.page.fill('#hh', String(h)); await p.check(); await p.next();
  await p.page.fill('#mn', String(no)); await p.check(); await p.next();
  await p.page.fill('#five', String(no)); await p.check(); assert.match(await p.text('#feedback3'), /五個一數/);
  await p.page.fill('#five', String(no * 5)); await p.check(); await p.next();
  await p.page.fill('#rdH', String(h)); await p.page.fill('#rdM', String(m)); await p.check(); await p.next();
  await p.choose('digi', 'ok'); await p.check(); await p.next();
  const dg = `${h}:${String(m).padStart(2, '0')}`;
  assert.match(await p.text('.done-banner'), new RegExp(dg));
  const rec = await records(p);
  for (const code of ['handSwap', 'minuteAsNumber']) assert.match(rec, new RegExp(code));
  assert.deepEqual(p.errors, []);
});

test('第 32 版：學習地圖換成時間概念、單元 0 是先測、有時間小管家；教師頁可以換成時間教材', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { pkg: 'time', assigned: ['tmCount5', 'tmTo60', 'tmBus'], sequential: true } });
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/seven.html'); await page.waitForSelector('.map-card');
  const units = await page.$$eval('.map-unit h2', h => h.map(x => x.innerText.trim()).join('|'));
  assert.match(units, /準備好了嗎/); assert.match(units, /時間小管家/); assert.doesNotMatch(units, /因數/);
  assert.match(await page.innerText('[data-map="tmCount5"]'), /先測/);
  assert.ok(await page.$('.map-card.locked[data-map="tmTo60"]'), '0-1 還沒全對，0-2 鎖住');
  const tp = await browser.newPage(); await tp.goto(base + '/teacher.html'); await tp.waitForSelector('[data-pkg="time"]');
  assert.match(await tp.innerText('[data-pkg="time"]'), /時間/);
  assert.deepEqual(errs, []); await ctx.close(); await tp.close();
  await publish({});
});

test('第 32 版第 2 輪：7-2 錯誤選項是合理的 12 時制；時間線這一步的答案先標「？」；公車第三層提示框到站欄、不框答案', { skip: skip || !distReady }, async () => {
  const p = await act('tmRead1', { difficulty: 'standard', ...TIME_MAP(['tmRead1']) });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, bad = [], mk = (id, level, hint, checked) => { const pl = A.get(id), problem = pl.makeProblem(level, 0, Math.random); return { pl, ctx: { answers: {}, state: {}, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => hint, checked: () => checked, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => items.map(x => x[1]).join('|') } }; };
    for (let h2 = 13; h2 <= 23; h2++) { const { pl, ctx } = mk('tm24', 'standard', 0, false); ctx.problem.h2 = h2; ctx.problem.m2 = 25;
      for (const o of pl.steps[1].answer(ctx).split('|')) { const m = o.match(/^(上午|下午|晚上) (\d+) 時/); if (!m) { bad.push('7-2 選項格式 ' + o); continue; } const h = Number(m[2]); if (h < 1 || h > 12 || (m[1] === '下午' && h > 6) || (m[1] === '晚上' && h < 6)) bad.push('7-2 選項不合理 ' + o); } }
    for (let i = 0; i < 20; i++) { const { pl, ctx } = mk('tmMidnight', 'standard', 3, false), html = pl.steps[0].figure(ctx); if (!/？/.test(html)) bad.push('8-3 第三層提示沒有標？');
      const p2 = mk('tmMidnight', 'standard', 3, true); if (/？/.test(p2.pl.steps[0].figure(p2.ctx))) bad.push('8-3 答對後還是？'); }
    for (const [id, st, re] of [['tmFind', 1, null], ['tmLeave', 1, null], ['tmLeave', 2, null]]) for (let i = 0; i < 10; i++) { const { pl, ctx } = mk(id, 'standard', 3, false), html = pl.steps[st].figure(ctx), ans = pl.steps[st].ids.map(k => (pl.steps[st].solve(ctx), ctx.answers[k])); const [h, m] = ans.map(Number);
      if (new RegExp(`\\b${h} 時${m ? ` ${m} 分` : ''}(?! ?\\d)`).test(html.replace(/<[^>]+>/g, ' '))) bad.push(`${id} 第${st + 1}步提示圖露出答案 ${h} 時 ${m} 分`); }
    { const { pl, ctx } = mk('tmBus', 'standard', 3, false), html = pl.steps[1].figure(ctx); if (/<tr class="hint"/.test(html)) bad.push('9-4 第三層提示框了答案那一列'); if (!/<td class="hint"/.test(html)) bad.push('9-4 第三層提示沒有框到站欄'); }
    return bad;
  });
  assert.deepEqual(out, []); assert.deepEqual(p.errors, []);
});

test('第 32 版第 2 輪：手機 390px 開注音，月曆七欄都在卡片裡；小測驗頁沿用注音，也可以自己關掉', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ ...TIME_MAP(['tmCal']) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  await page.addInitScript(() => { if (!sessionStorage.getItem('area-reading-v18')) sessionStorage.setItem('area-reading-v18', JSON.stringify({ zhuyin: true })); });
  await page.goto(`${base}/seven.html?a=tmCal`); await page.waitForSelector('#start');
  await begin({ page, choose: (k, v) => page.click(`[data-choice="${k}"][data-value="${v}"]`) }); await page.waitForSelector('.tm-cal');
  await page.waitForSelector('.tm-cal ruby'); assert.ok(await page.$('#app ruby'), '注音打開');
  const fit = await page.$eval('.tm-cal', t => { const r = t.getBoundingClientRect(), box = t.closest('.figure, .ac-fig, section, .stage') || t.parentElement, b = box.getBoundingClientRect(); return { right: r.right, boxRight: b.right, w: r.width, vw: innerWidth }; });
  assert.ok(fit.right <= Math.min(fit.boxRight, fit.vw) + 1, `月曆超出：${JSON.stringify(fit)}`);
  // 小測驗頁：匯入時間題組，學生頁開著注音 → 小測驗頁也有注音
  await page.goto(base + '/study.html'); await page.waitForSelector('#probeFile');
  await page.setInputFiles('#probeFile', fileURLToPath(new URL('../scenarios/time-clock-probe.json', import.meta.url)));
  await page.waitForFunction(() => /timeClockProbe@1|匯入過/.test(document.querySelector('#probeMsg')?.textContent || ''));
  await page.evaluate(() => sessionStorage.setItem('area-research-who-v22', JSON.stringify({ teacher: 'T01', student: 'T01-S08', sessionNo: 1, sessionId: 'zy' })));
  await page.goto(base + '/probe.html'); await page.waitForSelector('#probeStart');
  await page.selectOption('#probeSet', 'timeClockProbe@1'); await page.click('#probeStart'); await page.waitForSelector('[data-step]');
  assert.ok(await page.$('.probe .prompt ruby'), '題目有注音'); assert.ok(await page.$('.probe .label ruby'), '欄位有注音');
  assert.ok(await page.$('.probe svg.probe-clock, .probe svg'), '有時鐘圖');
  await page.click('#aidZhuyin'); assert.equal(await page.$('.probe ruby'), null, '可以關掉');
  assert.deepEqual(errors, []); await ctx.close();
});

// ---------- 第 33 版：分數教材包 ----------
const FRAC_MAP = ids => ({ __map: { pkg: 'frac', assigned: ids, path: 'all' } });

test('第 33 版：分數 40 個活動都能出題、畫圖，照示範做完每一步都對；空白的不會過；畫面沒有 undefined', { skip: skip || !distReady }, async () => {
  const p = await act('frRead', { difficulty: 'standard', ...FRAC_MAP(['frRead']) });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, bad = [];
    const ids = A.packages.frac.activities.map(a => a.id);
    for (const id of ids) {
      const pl = A.get(id); if (!pl) { bad.push(id + ' 沒有註冊'); continue; }
      for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 8; i++) {
        const problem = pl.makeProblem(level, i, Math.random), answers = {}, state = {};
        const ctx = { answers, state, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => 3, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => items.map(x => x[1]).join('|') };
        if (/undefined|NaN/.test(problem.prompt || '')) bad.push(`${id} 題目有 undefined/NaN`);
        try { pl.planFigure && pl.planFigure(ctx); } catch (e) { bad.push(`${id} planFigure ${e.message}`); }
        pl.steps.forEach((st, s) => {
          try { const html = (st.figure ? st.figure(ctx) : '') + st.answer(ctx); if (/undefined|NaN|Infinity/.test(html)) bad.push(`${id} 第${s + 1}步畫面有 undefined/NaN`); } catch (e) { bad.push(`${id} 第${s + 1}步畫面 ${e.message}`); }
          try { if (!st.check(ctx)) bad.push(`${id} 第${s + 1}步沒作答也過`); st.solve(ctx); const r = st.check(ctx); if (r) bad.push(`${id} ${level} ${i} 第${s + 1}步照示範做卻沒過：${r.msg}`); } catch (e) { bad.push(`${id} 第${s + 1}步 ${e.message}`); }
        });
        try { pl.done(ctx); } catch (e) { bad.push(`${id} done ${e.message}`); }
      }
    }
    return { bad, n: ids.length, paths: Object.keys(A.packages.frac.paths), core: A.packages.frac.activities.filter(a => a.core).map(a => a.id), pre: A.packages.frac.activities.filter(a => a.pretest).map(a => a.id) };
  });
  assert.equal(out.n, 40); assert.deepEqual(out.bad, []); assert.deepEqual(out.paths, ['early', 'g4', 'g56', 'life', 'all']);
  assert.deepEqual(out.core, ['frRead', 'frAdd', 'frSplit', 'frLine', 'frUnlike', 'frOfFrac', 'frRecipe']); assert.deepEqual(out.pre, ['frSame', 'frCut']);
  assert.deepEqual(p.errors, []);
});

test('第 33 版：2-2 看分數五步：分母寫成塗色的份數記 partToPart、分子分母寫反記 numDenSwap；做完寫出幾分之幾', { skip: skip || !distReady }, async () => {
  const p = await act('frRead', { difficulty: 'standard', ...FRAC_MAP(['frRead']) });
  await p.page.waitForSelector('.fr-svg');
  const { den, k } = await p.page.evaluate(() => { const svg = document.querySelector('.fr-svg'); return { den: svg.querySelectorAll('.fr-part').length, k: svg.querySelectorAll('.fr-part.fr-on').length }; });
  await p.choose('whole', 'part'); await p.check(); assert.match(await p.text('#feedback0'), /整體/);
  await p.choose('whole', 'whole'); await p.check(); await p.next();
  await p.choose('equal', 'yes'); await p.check(); await p.next();
  await p.page.fill('#den', String(k)); await p.check(); assert.match(await p.text('#feedback2'), /塗色/);
  await p.page.fill('#den', String(den)); await p.check(); await p.next();
  await p.page.fill('#num', String(k)); await p.check(); await p.next();
  await p.page.fill('#fN', '0.5'); await p.page.fill('#fD', String(den)); await p.check(); assert.match(await p.text('#feedback4'), /整數/, '分數格不能填小數');
  await p.page.fill('#fN', String(den)); await p.page.fill('#fD', String(k)); await p.check(); assert.match(await p.text('#feedback4'), /放反/);
  await p.page.fill('#fN', String(k)); await p.page.fill('#fD', String(den)); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`${den} 分之 ${k}`));
  const rec = await records(p);
  for (const code of ['partToPart', 'numDenSwap', 'wrongWhole']) assert.match(rec, new RegExp(code));
  assert.deepEqual(p.errors, []);
});

test('第 33 版：學習地圖換成分數、單元 0 是先測、有分數小幫手；教師頁可以換成分數教材', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { pkg: 'frac', assigned: ['frSame', 'frCut', 'frRecipe'], sequential: true } });
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/seven.html'); await page.waitForSelector('.map-card');
  const units = await page.$$eval('.map-unit h2', h => h.map(x => x.innerText.trim()).join('|'));
  assert.match(units, /準備好了嗎/); assert.match(units, /分數小幫手/); assert.doesNotMatch(units, /時間小管家/);
  assert.match(await page.innerText('[data-map="frSame"]'), /先測/);
  assert.ok(await page.$('.map-card.locked[data-map="frCut"]'), '0-1 還沒全對，0-2 鎖住');
  const tp = await browser.newPage(); await tp.goto(base + '/teacher.html'); await tp.waitForSelector('[data-pkg="frac"]');
  assert.match(await tp.innerText('[data-pkg="frac"]'), /分數/);
  assert.deepEqual(errs, []); await ctx.close(); await tp.close();
  await publish({});
});

test('第 33 版：手機 390px 開注音，分數的輸入格、長條圖、分數圖卡不跑出卡片', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ ...FRAC_MAP(['frAdd']) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { if (!sessionStorage.getItem('area-reading-v18')) sessionStorage.setItem('area-reading-v18', JSON.stringify({ zhuyin: true })); });
  await page.goto(`${base}/seven.html?a=frAdd`); await page.waitForSelector('#start');
  await begin({ page, choose: (k, v) => page.click(`[data-choice="${k}"][data-value="${v}"]`) }); await page.waitForSelector('.fr-svg');
  // 照示範一路做到第 4 步（分數輸入格）
  await page.click('[data-choice="same"][data-value="yes"]'); await page.click('#check'); await page.waitForTimeout(60); await page.click('#next'); await page.waitForTimeout(60);
  const m = await page.evaluate(() => { const svg = document.querySelector('.fr-svg'); return [null, svg.querySelectorAll('.fr-part.fr-on:not(.b)').length, 0, svg.querySelectorAll('.fr-part.fr-on.b').length]; });
  assert.ok(m[1] > 0 && m[3] > 0, '圖上有早上和下午兩段');
  await page.click('.fr-aid summary'); await page.waitForTimeout(60);
  await page.fill('#na', String(m[1])); await page.fill('#nb', String(m[3])); await page.click('#check'); await page.waitForTimeout(60); await page.click('#next'); await page.waitForTimeout(60);
  await page.fill('#tot', String(m[1] + m[3])); await page.click('#check'); await page.waitForTimeout(60); await page.click('#next'); await page.waitForTimeout(60);
  await page.waitForSelector('.fr-fin');
  const fit = await page.evaluate(() => { const vw = document.documentElement.clientWidth, bad = []; for (const el of document.querySelectorAll('.fr-fin, .fr-svg, .fr-aid')) { const r = el.getBoundingClientRect(); if (r.right > vw + 1 || r.left < -1) bad.push(el.className + ' ' + Math.round(r.left) + '–' + Math.round(r.right)); } return { bad, scroll: document.documentElement.scrollWidth > vw + 1 }; });
  assert.deepEqual(fit.bad, []); assert.equal(fit.scroll, false, '沒有橫向捲動');
  assert.match(await page.evaluate(() => sessionStorage.getItem('area-records-v16') || ''), /開分數圖卡/);
  assert.deepEqual(errors, []); await ctx.close();
});

test('第 32 版修正：時間線上兩個時刻很近時（例如 60 分和 63 分），下面的字不會疊在一起；示範影片也一樣', { skip: skip || !distReady }, async () => {
  const p = await act('tmRead1', { difficulty: 'standard', ...TIME_MAP(['tmRead1']) });
  const out = await p.page.evaluate(async () => {
    const A = window.areaActs, T = window.timeFig, bad = [], host = document.createElement('div'); host.style.width = '560px'; document.body.prepend(host);
    const overlaps = where => { const labs = [...host.querySelectorAll('svg.tm-line text')].map(t => ({ t: t.textContent, r: t.getBoundingClientRect() }));
      for (let i = 0; i < labs.length; i++) for (let j = i + 1; j < labs.length; j++) { const a = labs[i].r, b = labs[j].r;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) bad.push(`${where}：「${labs[i].t}」和「${labs[j].t}」重疊`); } };
    host.innerHTML = T.lineSVG(0, 63, { marks: [0, 60, 63], fmt: t => `${t} 分`, jumps: [[0, 60, '1 時'], [60, 63, '3 分']] }); overlaps('60 分和 63 分');
    host.innerHTML = T.lineSVG(700, 730, { marks: [705, 720, 728], fmt: T.say12, jumps: [[705, 720, '15 分鐘'], [720, 728, '8 分鐘']] }); overlaps('跨午很近');
    if (host.querySelector('svg.tm-line text').getBoundingClientRect().left < host.querySelector('svg.tm-line').getBoundingClientRect().left - 1) bad.push('最左邊的字超出時間線');
    for (const a of A.packages.time.activities) { const pl = A.get(a.id); if (!pl) continue;
      for (const level of ['easy', 'standard', 'challenge']) for (let s = 0; s < pl.steps.length; s++) for (let k = 0; k < 4; k++) {
        for (const sc of A.demoScenes(pl, s, level, {}, null)) { host.innerHTML = sc.html(); overlaps(`${a.no} ${level} 第 ${s + 1} 步示範`); } } }
    host.remove(); return [...new Set(bad)].slice(0, 10);
  });
  assert.deepEqual(out, []); assert.deepEqual(p.errors, []);
});

// ---------- 第 34 版：各教材包的跨領域生活單元 ----------
const LIFE_IDS = { area: ['arMat', 'arBorder', 'arRoom', 'arGarden'], surface: ['sGift', 'sPaint', 'sSave', 'sLabel'], line: ['lnWeather', 'lnHealth', 'lnGrow', 'lnMoney'], factor: ['fmGroup', 'fmPack', 'fmBags', 'fmDuty', 'fmDesk'] };
test('第 34 版：四個教材包的 17 個生活應用活動都能出題、畫圖，照示範做完每一步都對；空白的不會過；畫面沒有 undefined；因數倍數不超過等級上限', { skip: skip || !distReady }, async () => {
  const p = await act('arMat', { difficulty: 'standard' });
  const out = await p.page.evaluate(L => {
    const A = window.areaActs, bad = [], seen = {};
    for (const [pkg, ids] of Object.entries(L)) for (const id of ids) {
      const pl = A.get(id); if (!pl) { bad.push(id + ' 沒有註冊'); continue; }
      if (A.pkgOf(id).id !== pkg) bad.push(`${id} 不在 ${pkg}`);
      for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 10; i++) for (const h of [0, 3]) {
        const problem = pl.makeProblem(level, i, Math.random), answers = {}, state = {};
        seen[id] = (seen[id] || new Set()).add(JSON.stringify(problem.dims));
        if (/undefined|NaN/.test(problem.prompt || '')) bad.push(`${id} 題目有 undefined/NaN`);
        if (pkg === 'factor') { const cap = { easy: 24, standard: 50, challenge: 100 }[level], nums = [], walk = v => { if (typeof v === 'number') nums.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); }; walk(problem); if (nums.some(n => n > cap)) bad.push(`${id} ${level} 超過 ${cap}：${Math.max(...nums)}`); }
        const ctx = { answers, state, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => h, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => { if (new Set(items.map(x => x[0])).size !== items.length) bad.push(`${id} ${k} 選項代號重複`); if (new Set(items.map(x => x[1])).size !== items.length) bad.push(`${id} ${k} 選項文字重複：${items.map(x => x[1])}`); return t + items.map(x => x[1]).join('|'); } };
        try { const f = pl.planFigure && pl.planFigure(ctx); if (/undefined|NaN/.test(f || '')) bad.push(`${id} planFigure 有 undefined/NaN`); } catch (e) { bad.push(`${id} planFigure ${e.message}`); }
        pl.steps.forEach((st, s) => {
          if (!/^[一-鿿0-9A-Za-z ，、（）？]{1,16}$/.test(st.title)) bad.push(`${id} 第${s + 1}步標題不合格式：${st.title}`);
          if (st.hints.length !== 3 || st.hints.some(x => typeof x !== 'string')) bad.push(`${id} 第${s + 1}步提示不是三層文字`);
          try { const html = (st.figure ? st.figure(ctx) : '') + st.answer(ctx); if (/undefined|NaN|Infinity/.test(html)) bad.push(`${id} 第${s + 1}步畫面有 undefined/NaN`); } catch (e) { bad.push(`${id} 第${s + 1}步畫面 ${e.message}`); }
          try { if (!st.check(ctx)) bad.push(`${id} 第${s + 1}步沒作答也過`); st.solve(ctx); const r = st.check(ctx); if (r) bad.push(`${id} ${level} ${i} 第${s + 1}步照示範做卻沒過：${r.msg}`); if (typeof st.say === 'function' && /undefined|NaN/.test(st.say({ problem }))) bad.push(`${id} 第${s + 1}步示範的話有 undefined`); } catch (e) { bad.push(`${id} 第${s + 1}步 ${e.message}`); }
        });
        try { if (/undefined|NaN/.test(pl.done(ctx))) bad.push(`${id} done 有 undefined`); } catch (e) { bad.push(`${id} done ${e.message}`); }
      }
    }
    const few = Object.entries(seen).filter(([, s]) => s.size < 5).map(([k, s]) => `${k}:${s.size}`);
    const P = A.packages;
    return { bad, few, paths: { area: Object.keys(P.area.paths), surface: Object.keys(P.surface.paths) }, core: Object.fromEntries(Object.keys(L).map(k => [k, P[k].activities.filter(a => a.core && L[k].includes(a.id)).map(a => a.id)])), units: [P.area, P.surface, P.line, P.factor].map(p => p.units.find(u => p.activities.some(a => a.id === L[p.id][0] && a.unit === u.id)).title) };
  }, LIFE_IDS);
  assert.deepEqual(out.bad, []); assert.deepEqual(out.few, [], '每個活動的題目要有變化');
  assert.deepEqual(out.paths, { area: ['g3', 'g4', 'life', 'g5', 'all'], surface: ['basic', 'grade6', 'life', 'all'] });
  assert.deepEqual(out.core, { area: ['arMat'], surface: ['sGift'], line: ['lnWeather'], factor: ['fmPack'] });
  assert.deepEqual(out.units, ['家裡的小設計師（生活應用）', '包裝小達人（生活應用）', '生活小觀察家（生活應用）', '分組分裝小幫手（生活應用）']);
  assert.deepEqual(p.errors, []);
});

test('第 34 版：5-2 鋪地墊（生活決策五步）：選周長記 chosePerimeter、算成周長記 eqPerimeter、少買一包記 roundDown；做完說出買幾包', { skip: skip || !distReady }, async () => {
  const p = await act('arMat', { difficulty: 'standard' });
  let t = await p.page.innerText('.lesson-prompt'), [w, h, k] = t.match(/長 (\d+) 公尺、寬 (\d+) 公尺.*一包有 (\d+) 塊/s).slice(1).map(Number);
  await p.choose('goal', 'per'); await p.check(); assert.match(await p.text('#feedback0'), /鋪滿/);
  await p.choose('goal', 'area'); await p.check(); await p.next();
  await p.page.fill('#need', String(2 * (w + h))); await p.check(); assert.match(await p.text('#feedback1'), /一圈/);
  await p.page.fill('#need', String(w * h)); await p.check(); await p.next();
  await p.choose('how', 'div'); await p.check(); await p.next();
  const need = w * h, packs = Math.ceil(need / k);
  if (need % k) { await p.page.fill('#packs', String(Math.floor(need / k))); await p.check(); assert.match(await p.text('#feedback3'), /多買一包/); }
  await p.page.fill('#packs', String(packs)); await p.check(); await p.next();
  await p.choose('enough', packs * k === need ? 'just' : 'more'); await p.check(); await p.next();
  assert.match(await p.text('.done-banner'), new RegExp(`買 ${packs} 包`));
  const rec = await records(p);
  for (const code of ['chosePerimeter', 'eqPerimeter', ...(need % k ? ['roundDown'] : [])]) assert.match(rec, new RegExp(code));
  assert.deepEqual(p.errors, []);
});

test('第 34 版：學習地圖有四個新的生活單元；因數倍數換成生活應用路徑；手機 390px 開注音，生活單元的圖和輸入格不跑出畫面', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { pkg: 'factor', assigned: LIFE_IDS.factor, path: 'life' } });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/seven.html'); await page.waitForSelector('.map-card');
  assert.match(await page.$$eval('.map-unit h2', h => h.map(x => x.innerText).join('|')), /分組分裝小幫手/);
  await page.evaluate(() => sessionStorage.setItem('area-reading-v18', JSON.stringify({ zhuyin: true })));
  for (const [id, pkg] of [['fmPack', 'factor'], ['arRoom', 'area'], ['sSave', 'surface'], ['lnWeather', 'line']]) {
    await publish({ __map: { pkg, assigned: [id], path: 'all' } });
    await page.goto(`${base}/seven.html?a=${id}`); await page.waitForSelector('#start');
    await begin({ page, choose: (k, v) => page.click(`[data-choice="${k}"][data-value="${v}"]`) });
    const fit = await page.evaluate(() => { const vw = document.documentElement.clientWidth, bad = []; for (const el of document.querySelectorAll('svg, input, .options button, .lf-pair')) { const r = el.getBoundingClientRect(); if (r.width && (r.right > vw + 1 || r.left < -1)) bad.push(el.tagName + '.' + el.className.baseVal + el.className + ' ' + Math.round(r.right)); } return { bad, scroll: document.documentElement.scrollWidth > vw + 1 }; });
    assert.deepEqual(fit.bad, [], `${id} 有東西跑出畫面`); assert.equal(fit.scroll, false, `${id} 沒有橫向捲動`);
  }
  assert.deepEqual(errs, []); await ctx.close(); await publish({});
});

test('第 34 版第 1 輪複測：5-3 寬至少 2；5-4 一般、挑戰一定有「周長長、面積反而小」；4-5、4-6 邊長和高都在 9 以內；6-5 從 0 數記 ignoreBreak；生活活動重新整理接著做', { skip: skip || !distReady }, async () => {
  const p = await act('arMat', { difficulty: 'standard' });
  const bad = await p.page.evaluate(() => {
    const A = window.areaActs, out = [];
    for (let i = 0; i < 4000; i++) {
      const level = ['easy', 'standard', 'challenge'][i % 3];
      const b = A.get('arBorder').makeProblem(level, i, Math.random); if (b.b < 2) out.push(`5-3 寬 ${b.b}`);
      const r = A.get('arRoom').makeProblem(level, i, Math.random), dA = r.A - r.B, dP = (r.a + r.b) - (r.c + r.d);
      if (!dA || (level !== 'easy' && dA * dP >= 0)) out.push(`5-4 ${level} ${r.dims}`);
      const s = A.get('sSave').makeProblem(level, i, Math.random); if ([s.a, s.b].some(d => Math.max(d.l, d.w, d.h) > 9)) out.push(`4-5 ${s.dims}`);
      const l = A.get('sLabel').makeProblem(level, i, Math.random); if (l.h > 9 || (l.dia && l.d > 9)) out.push(`4-6 ${l.dims}`);
    }
    return [...new Set(out)].slice(0, 5);
  });
  assert.deepEqual(bad, []);
  // 6-5 挑戰：從 0 開始數（140 填成 40）記 ignoreBreak，不是 scaleAsOne
  const obs = await p.page.evaluate(() => {
    const pl = window.areaActs.get('lnGrow'), out = [];
    for (const level of ['standard', 'challenge']) for (let i = 0; i < 30; i++) {
      const problem = pl.makeProblem(level, i, Math.random), st = pl.steps[1];
      const answers = {}; const ctx = { answers, state: {}, problem, plugin: pl, settings: {}, level, hint: () => 0, checked: () => false };
      answers[st.ids[0]] = String(problem.v[problem.k] - 100); const r = st.check(ctx); out.push(r?.obs);
    }
    return [...new Set(out)];
  });
  assert.deepEqual(obs, ['ignoreBreak']);
  // 面積的生活活動：做到一半重新整理，題目和作答都還在
  await p.choose('goal', 'area'); await p.check(); await p.next();
  await p.page.fill('#need', '7');
  const draft = () => p.page.evaluate(() => JSON.parse(sessionStorage.getItem('act-draft-v28') || 'null')?.problem?.dims);
  const before = await draft(); assert.ok(before, '有存草稿');
  await p.page.reload(); await p.page.waitForSelector('#need');
  assert.deepEqual(await draft(), before, '題目一樣');
  assert.equal(await p.page.inputValue('#need'), '7', '填的數還在');
  assert.match(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || ''), /重新整理後接著做/);
  // 第 2 輪：表面積的生活活動也接著做；原本的面積、表面積活動（鋪方格、長方體）不暫存
  await publish({ __map: { pkg: 'surface', assigned: ['sGift', 'cuboid'], path: 'all' } });
  await p.page.goto(`${base}/seven.html?a=sGift`); await p.page.waitForSelector('#start'); await begin(p);
  await p.choose('goal', 'surf'); await p.check(); await p.next();
  await p.page.fill('#half', '5');
  const g = await draft(); await p.page.reload(); await p.page.waitForSelector('#half');
  assert.deepEqual(await draft(), g); assert.equal(await p.page.inputValue('#half'), '5', '表面積：填的數還在');
  const kind = () => p.page.evaluate(() => JSON.parse(sessionStorage.getItem('act-draft-v28') || 'null')?.type);
  for (const [id, pkg] of [['cuboid', 'surface'], ['tile', 'area']]) {
    await publish({ __map: { pkg, assigned: [id], path: 'all' } });
    await p.page.goto(`${base}/seven.html?a=${id}`); await p.page.waitForSelector('#start'); await begin(p);
    assert.notEqual(await kind(), id, `${id} 不暫存`);
  }
  await publish({});
  assert.deepEqual(p.errors, []);
});

// ---------- 第 35 版：整數四則運算教材包 ----------
const INT_MAP = ids => ({ __map: { pkg: 'int', assigned: ids, path: 'all' } });

test('第 35 版：整數四則運算 43 個活動都能出題、畫圖，照示範做完每一步都對；空白的不會過；畫面沒有 undefined；數字不超過課綱上限', { skip: skip || !distReady }, async () => {
  const p = await act('inWhich', { difficulty: 'standard', ...INT_MAP(['inWhich']) });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, I = window.intFig, OBS = window.areaObs.OBS, bad = [];
    const ids = A.packages.int.activities.map(a => a.id);
    for (const id of ids) {
      const pl = A.get(id); if (!pl) { bad.push(id + ' 沒有註冊'); continue; }
      for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 12; i++) {
        const problem = pl.makeProblem(level, i, Math.random), answers = {}, state = {}, obs = [];
        const ctx = { answers, state, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => 3, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => items.map(x => x[1]).join('|') };
        if (/undefined|NaN|Infinity/.test(problem.prompt || '')) bad.push(`${id} 題目有 undefined/NaN：${problem.prompt}`);
        if ((problem.dims || []).some(n => typeof n !== 'number' || !Number.isFinite(n))) bad.push(`${id} dims 不是數字`);
        try { pl.planFigure && pl.planFigure(ctx); } catch (e) { bad.push(`${id} planFigure ${e.message}`); }
        pl.steps.forEach((st, s) => {
          let opts = null; const c2 = { ...ctx, choice: (k, t, items) => { opts = items; return items.map(x => x[1]).join('|'); } };
          try { const html = (st.figure ? st.figure(c2) : '') + st.answer(c2); if (/undefined|NaN|Infinity/.test(html)) bad.push(`${id} ${level} 第${s + 1}步畫面有 undefined/NaN`); } catch (e) { bad.push(`${id} 第${s + 1}步畫面 ${e.message}`); }
          if (opts) { const keys = opts.map(o => o[0]), labels = opts.map(o => o[1]); if (new Set(keys).size !== keys.length || new Set(labels).size !== labels.length) bad.push(`${id} ${level} 第${s + 1}步選項重複：${labels.join('／')}`); }
          try { if (!st.check(ctx)) bad.push(`${id} 第${s + 1}步沒作答也過`); st.solve(ctx); const r = st.check(ctx); if (r) bad.push(`${id} ${level} ${i} 第${s + 1}步照示範做卻沒過：${r.msg}`);
            if (opts && !opts.some(o => o[0] === answers[st.ids[0]])) bad.push(`${id} ${level} 第${s + 1}步正確答案不在選項裡`);
            for (const k of st.ids) if (/^\d/.test(String(answers[k])) && (!Number.isInteger(Number(answers[k])) || Number(answers[k]) < 0)) bad.push(`${id} ${level} 第${s + 1}步答案不是 0 以上的整數：${answers[k]}`);
          } catch (e) { bad.push(`${id} 第${s + 1}步 ${e.message}`); }
          try { if (st.say) st.say({ problem, answers }); } catch (e) { bad.push(`${id} 第${s + 1}步 say ${e.message}`); }
        });
        try { pl.done(ctx); } catch (e) { bad.push(`${id} done ${e.message}`); }
        // 課綱上限
        const P = problem;
        if (['inWhich', 'inJoin', 'inTake', 'inMoreLess'].includes(id)) { const sum = id === 'inJoin' || (id === 'inWhich' && ['more', 'join'].includes(P.kind)); if (Math.max(P.a, P.b, sum ? P.a + P.b : 0) > 10) bad.push(`${id} 一年級超過 10：${P.a}、${P.b}`); }
        if (id === 'inAddCol' && (P.s > 999 || I.carries(P.a, P.b) > 2)) bad.push(`${id} 二年級加法超過三位數或進位超過二次：${P.a}+${P.b}`);
        if (id === 'inSubCol' && level !== 'challenge' && (P.a > 999 || I.borrows(P.a, P.b) !== 1)) bad.push(`${id} 二年級減法不是退位一次：${P.a}-${P.b}`);
        if ((id === 'inMissAdd' || id === 'inMissSub') && P.c > 999) bad.push(`${id} 超過三位數：${P.c}`);
        if (['inGroups', 'inTimes', 'inArray', 'inPack', 'inShare'].includes(id) && (P.n || P.a || P.r) > 9) bad.push(`${id} 超過九九範圍`);
        if (id === 'inDivCol' && (P.n > 999 || P.n < 10)) bad.push(`${id} 被除數不是二、三位數：${P.n}`);
        if (id === 'inDivCol' && level === 'challenge' && !/0/.test(String(P.q).slice(1, -1))) bad.push(`${id} 挑戰的商中間沒有 0：${P.q}`);
        if ((id === 'inDiv2' || id === 'inEstQ') && P.d > 999) bad.push(`${id} 除數超過三位`);
        if (id === 'inOrder' && (!Number.isInteger(P.v) || P.v < 0 || !Number.isInteger(P.fv))) bad.push(`${id} 不是整數：${P.text}`);
      }
    }
    // 程式裡寫到的 obs 代碼都在 observations.js
    return { bad, n: ids.length, paths: Object.keys(A.packages.int.paths), core: A.packages.int.activities.filter(a => a.core).map(a => a.id), pre: A.packages.int.activities.filter(a => a.pretest).map(a => a.id), obsKeys: Object.keys(OBS) };
  });
  assert.equal(out.n, 43); assert.deepEqual(out.bad, []); assert.deepEqual(out.paths, ['g1', 'addsub', 'muldiv', 'word', 'life', 'all']);
  assert.deepEqual(out.core, ['inWhich', 'inSubCol', 'inDivCol', 'inTwoStep', 'inOrder', 'inEnough']); assert.deepEqual(out.pre, ['inCount', 'inTens']);
  const code = ['act-int.js', 'act-int2.js', 'act-int3.js', 'act-int4.js'].map(f => fs.readFileSync(new URL('../public/' + f, import.meta.url), 'utf8')).join('\n');
  const used = [...new Set([...code.matchAll(/obs: '([a-zA-Z0-9]+)'/g)].map(m => m[1]))];
  assert.deepEqual(used.filter(k => !out.obsKeys.includes(k)), [], '錯誤觀察代碼都要寫在 observations.js');
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 35 版：學習地圖換成整數四則運算、單元 0 是先測、有算數小幫手；教師頁可以換成整數教材', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { pkg: 'int', assigned: ['inCount', 'inTens', 'inSubCol'], sequential: true } });
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/seven.html'); await page.waitForSelector('.map-card');
  const units = await page.$$eval('.map-unit h2', h => h.map(x => x.innerText.trim()).join('|'));
  assert.match(units, /準備好了嗎/); assert.match(units, /算數小幫手/); assert.doesNotMatch(units, /分數小幫手/);
  assert.match(await page.innerText('[data-map="inCount"]'), /先測/);
  assert.ok(await page.$('.map-card.locked[data-map="inTens"]'), '0-1 還沒全對，0-2 鎖住');
  const tp = await browser.newPage(); await tp.goto(base + '/teacher.html'); await tp.waitForSelector('[data-pkg="int"]');
  assert.match(await tp.innerText('[data-pkg="int"]'), /整數/);
  assert.deepEqual(errs, []); await ctx.close(); await tp.close();
  await publish({});
});

test('第 35 版第 2 輪：商寫在對的位上、提示不露出答案、退位小格、商中間的 0、9-1 漏算、整數才算對、公車人數合理', { skip: skip || !distReady }, async () => {
  const p = await act('inDivCol', { difficulty: 'standard', ...INT_MAP(['inDivCol']) });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, I = window.intFig, r = [];
    const mk = (pl, problem, o = {}) => ({ answers: {}, state: {}, problem, plugin: pl, settings: {}, method: 'mark', level: o.level || 'standard', hint: () => o.hint ?? 0, checked: s => (o.checked || []).includes(s), invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => items.map(x => x[1]).join('|') });
    const cells = html => { const d = document.createElement('div'); d.innerHTML = html; return [...d.querySelectorAll('tr')].map(tr => [...tr.children].map(td => td.textContent.trim())); };
    // 1. 39 ÷ 3：第一個商 1 寫在十位（3）上面
    const dv = A.get('inDivCol'), dp = { n: 39, d: 3, q: 13, r: 0, startLen: 1, q1: 1, r1: 0 };
    r.push(['div2', cells(dv.steps[2].figure(mk(dv, dp)))[0]]);
    r.push(['div3', cells(dv.steps[3].figure(mk(dv, dp)))[0]]);
    r.push(['div3done', cells(dv.steps[3].figure(mk(dv, dp, { checked: [3] })))[0]]);
    const dp2 = { n: 680, d: 4, q: 170, r: 0, startLen: 1, q1: 1, r1: 2 };
    r.push(['div680', cells(dv.steps[2].figure(mk(dv, dp2)))[0]]);
    // 2、4. 681 － 444：提示第三層也不露答案；退位小格 7、11，原來的 8、1 劃掉
    const sb = A.get('inSubCol'), sp = { a: 681, b: 444, d: 237, t: ['跳繩', '下'] };
    const h3 = sb.steps[3].figure(mk(sb, sp, { hint: 3 }));
    r.push(['subHint', /237/.test(h3)]);
    r.push(['subDone', /237/.test(sb.steps[3].figure(mk(sb, sp, { checked: [3] })))]);
    r.push(['borrow', cells(h3).find(row => row.includes('11')), (h3.match(/in-x/g) || []).length]);
    r.push(['borrow0', I.borrowRow(503, 127).join(',')]);
    r.push(['step2before', /11/.test(sb.steps[2].figure(mk(sb, sp)))]);
    // 第三層提示用了 shown 的其他直式也不露答案
    const leak = [];
    for (const id of ['inAddCol', 'inMulti', 'inMul1', 'inMul2', 'inEstQ', 'inDiv2', 'inDivCol', 'inSubCol']) { const pl = A.get(id); for (let i = 0; i < 6; i++) { const pr = pl.makeProblem('standard', i, Math.random), ans = String(pr.v ?? pr.q ?? pr.d ?? pr.s);
      pl.steps.forEach(st => { if (!st.figure) return; const c2 = mk(pl, pr); st.solve(c2); if (!Object.values(c2.answers).map(String).includes(ans)) return; const d = document.createElement('div'); d.innerHTML = st.figure(mk(pl, pr, { hint: 3 })); const res = d.querySelector('tr.in-res'); if (res && res.textContent.replace(/\s/g, '') === ans) leak.push(`${id} 第${pl.steps.indexOf(st) + 1}步`); }); } }
    r.push(['leak', [...new Set(leak)]]);
    // 3. 挑戰：商中間有 0
    const qs = Array.from({ length: 300 }, (_, i) => dv.makeProblem('challenge', i, Math.random).q);
    r.push(['mid0', qs.filter(q => !/0/.test(String(q).slice(1, -1))).length]);
    // 5. 9-1 只算第一步
    const mg = A.get('inMerge'), mp = mg.makeProblem('standard', 2, Math.random), mc = mk(mg, mp); mc.answers.v = String(mp.s1[1]);
    r.push(['merge', mp.s1[1] === mp.ans ? 'skipStep' : (mg.steps[2].check(mc) || {}).obs]);
    // 6. 小數不算對
    const ct = A.get('inCount'), cp = ct.makeProblem('standard', 0, Math.random), cc = mk(ct, cp); const st = ct.steps.find(s => s.ids && s.ids.length === 1 && /^\d+$/.test(String((() => { const c2 = mk(ct, cp); s.solve(c2); return c2.answers[s.ids[0]]; })())));
    st.solve(cc); const okv = cc.answers[st.ids[0]]; cc.answers[st.ids[0]] = okv + '.0000000001';
    const tryV = v => { cc.answers[st.ids[0]] = v; return st.check(cc); }, fw = s => String(s).replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
    r.push(['dec', [okv + '.0000000001', okv + '.0', okv + '.0000000000000001', okv + '．0'].map(v => tryV(v) !== null), tryV(okv), tryV(fw(okv)), tryV(` ${fw(okv)} `)]);
    const d0 = A.get('inDivCol'), z = mk(d0, { n: 39, d: 3, q: 13, r: 0, startLen: 1, q1: 1, r1: 0 }); z.answers.r1 = '０';
    r.push(['fw0', d0.steps[2].check(z)]);
    // 7. 公車最多 45 人；人多的不是公車
    let bus = 0;
    for (const lv of ['easy', 'standard', 'challenge']) for (let i = 0; i < 300; i++) { const q = A.get('inTwoStep').makeProblem(lv, i, Math.random); if (/公車/.test(q.prompt) && Math.max(q.s1[1], q.ans, ...(q.prompt.match(/\d+/g) || []).map(Number)) > 45) bus++; }
    for (let i = 0; i < 300; i++) { const q = mg.makeProblem('standard', i, Math.random); if (/公車/.test(q.prompt) && Math.max(q.ans, ...(q.prompt.match(/\d+/g) || []).map(Number)) > 45) bus++; }
    r.push(['bus', bus]);
    return Object.fromEntries(r.map(x => [x[0], x.slice(1)]));
  });
  assert.deepEqual(out.div2[0], ['', '1', ''], '39 ÷ 3 第一個商在十位上面');
  assert.deepEqual(out.div3[0], ['', '1', ''], '答對前第三步還是只有第一個商');
  assert.deepEqual(out.div3done[0], ['', '1', '3']);
  assert.deepEqual(out.div680[0], ['', '1', '', ''], '680 ÷ 4 第一個商在百位上面');
  assert.equal(out.subHint[0], false, '第三層提示不顯示 237'); assert.equal(out.subDone[0], true);
  assert.ok(out.borrow[0] && out.borrow[0].includes('7') && out.borrow[0].includes('11'), JSON.stringify(out.borrow)); assert.equal(out.borrow[1], 2);
  assert.equal(out.borrow0[0], '13,9,4'); assert.equal(out.step2before[0], false, '借位小格是第 2 步的答案，答對前不顯示');
  assert.deepEqual(out.leak[0], [], '答對前直式不顯示答案'); assert.equal(out.mid0[0], 0);
  assert.equal(out.merge[0], 'skipStep');
  assert.deepEqual(out.dec[0], [true, true, true, true], '有小數點的都不算對'); assert.equal(out.dec[1], null); assert.equal(out.dec[2], null, '全形數字也算對'); assert.equal(out.dec[3], null);
  assert.equal(out.fw0[0], null, '餘數填全形 ０ 算對');
  assert.equal(out.bus[0], 0);
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 35 版第 3 輪：原本的面積圖形也接受全形數字；填負號、逗號、中間空格會說哪裡要改，不說「沒填」', { skip: skip || !distReady }, async () => {
  // 第 40 版：避免繼承前一項建議設定的先判斷，這項測試從原本的列算式頁開始。
  await setup(); await publish({ flow: 'custom', keep: [], difficulty: 'standard', practice: false, judgeFirst: false, tryFirst: false, confidence: true, guide: false });   // 前面的測試可能套用過「輕度智能障礙建議」，這裡寫清楚
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } }); const s = await ctx.newPage(); const errs = []; s.on('pageerror', e => errs.push(e.message));
  await s.goto(`${base}/seven.html?shape=square`); await s.waitForSelector('#start');
  await s.click('[data-choice="goal"][data-value="g1"]'); await s.click('[data-choice="confidence"][data-value="high"]'); await s.click('[data-choice="method"][data-value="self"]'); await s.click('#start');
  const side = Number((await s.textContent('.activity')).match(/(\d+) 公分/)[1]), fw = n => String(n).replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
  await s.click('[data-choice="formula"][data-value="product"]'); await s.fill('#a', '－' + fw(side)); await s.fill('#b', String(side)); await s.click('#check'); await s.waitForTimeout(60);
  assert.match(await s.textContent('.activity'), /不用加負號/, '兩格一起檢查時，也說出哪裡要改');
  const recs = async () => JSON.parse(await s.evaluate(() => sessionStorage.getItem('area-records-v16') || '[]'));
  assert.ok((await recs()).some(r => r.event === '步驟檢核' && r.obs === 'format' && r.issue === 'a' && /－/.test(r.choice || '')), '記 format，也存下那一格填的字');
  await s.fill('#a', String(side)); await s.fill('#b', '　'); await s.click('#check'); await s.waitForTimeout(60);
  const last = (await recs()).filter(r => /步驟檢核|提醒還沒作答/.test(r.event)).pop(); assert.equal(last.event, '提醒還沒作答', '一格只有空白：算沒填，不算答錯'); assert.equal(last.issue, 'b');
  assert.match(await s.textContent('.activity'), /還有一格沒填/, '提醒的是空的那一格');
  await s.fill('#a', fw(side)); await s.fill('#b', `　${fw(side)}　`); await s.click('#check');
  await s.waitForTimeout(80); assert.equal(await s.$('#next.locked'), null, '全形邊長可以過'); await s.click('#next');
  const fb = async v => { await s.fill('#total', v); await s.click('#check'); await s.waitForTimeout(60); return s.textContent('.activity:last-of-type .feedback, [id^="feedback"]:not([hidden])'); };
  assert.match(await fb('-9'), /負號/); assert.match(await fb('9,0'), /不要加「，」/); assert.match(await fb('9 9'), /空格/);
  assert.match(await fb(fw(side * side)), /答對/);
  assert.deepEqual(errs, []); await ctx.close();
});

test('第 35 版第 4 輪：只填全形空白算沒填（blank），不算答錯', { skip: skip || !distReady }, async () => {
  const p = await act('inCount', { difficulty: 'standard', ...INT_MAP(['inCount']) });
  const box = await p.page.$('.activity input[inputmode="decimal"]'); await box.fill('　'); await p.check();
  const recs = JSON.parse(await p.page.evaluate(() => sessionStorage.getItem('area-records-v16') || '[]')).filter(r => /步驟檢核|提醒還沒作答/.test(r.event));
  assert.equal(recs.pop().obs, 'blank');
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

// ---------- 第 36 版：錢幣與購物教材包 ----------
const MONEY_MAP = ids => ({ __map: { pkg: 'money', assigned: ids, path: 'all' } });
test('第 36 版：錢幣與購物 32 個活動都能出題、畫圖，照示範做完每一步都對；空白的不會過；畫面沒有 undefined；金額不超過課綱上限', { skip: skip || !distReady }, async () => {
  const p = await act('moMixed', { difficulty: 'standard', ...MONEY_MAP(['moMixed']) });
  const out = await p.page.evaluate(() => {
    const A = window.areaActs, M = window.moneyFig, I = window.intFig, OBS = window.areaObs.OBS, bad = [];
    const ids = A.packages.money.activities.map(a => a.id);
    const G1 = ['moSame', 'moMixed', 'moTrade', 'moExact', 'moNextUp', 'moCountUp', 'moCheckChange'];
    for (const id of ids) {
      const pl = A.get(id); if (!pl) { bad.push(id + ' 沒有註冊'); continue; }
      for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 12; i++) {
        const problem = pl.makeProblem(level, i, Math.random), answers = {}, state = {};
        const ctx = { answers, state, problem, plugin: pl, settings: {}, method: 'mark', level, hint: () => 3, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, choice: (k, t, items) => items.map(x => x[1]).join('|') };
        if (/undefined|NaN|Infinity/.test(problem.prompt || '')) bad.push(`${id} 題目有 undefined/NaN：${problem.prompt}`);
        if ((problem.dims || []).some(n => typeof n !== 'number' || !Number.isFinite(n))) bad.push(`${id} dims 不是數字`);
        try { pl.planFigure && pl.planFigure(ctx); } catch (e) { bad.push(`${id} planFigure ${e.message}`); }
        pl.steps.forEach((st, s) => {
          let opts = null; const c2 = { ...ctx, choice: (k, t, items) => { opts = items; return items.map(x => x[1]).join('|'); } };
          try { const html = (st.figure ? st.figure(c2) : '') + st.answer(c2); if (/undefined|NaN|Infinity/.test(html)) bad.push(`${id} ${level} 第${s + 1}步畫面有 undefined/NaN`); } catch (e) { bad.push(`${id} 第${s + 1}步畫面 ${e.message}`); }
          if (opts) { const keys = opts.map(o => o[0]), labels = opts.map(o => o[1]); if (new Set(keys).size !== keys.length || new Set(labels).size !== labels.length) bad.push(`${id} ${level} 第${s + 1}步選項重複：${labels.join('／')}`); }
          try { if (!st.check(ctx)) bad.push(`${id} 第${s + 1}步沒作答也過`); st.solve(ctx); const r = st.check(ctx); if (r) bad.push(`${id} ${level} ${i} 第${s + 1}步照示範做卻沒過：${r.msg}`);
            if (opts && !opts.some(o => o[0] === answers[st.ids[0]])) bad.push(`${id} ${level} 第${s + 1}步正確答案不在選項裡`);
            if (opts && Array.isArray(st.hints)) { const right = answers[st.ids[0]], lab = (opts.find(o => o[0] === right) || [])[1];
              // 第 3 輪複測：提示和選錯的回饋都不能說出答案（含已知的改寫說法）
              const msgs = opts.filter(o => o[0] !== right).map(o => { answers[st.ids[0]] = o[0]; const w = st.check(ctx); return w && w.msg || ''; }); answers[st.ids[0]] = right;
              const said = [...st.hints, ...msgs].filter(h => typeof h === 'string');
              if (lab && lab.length > 2 && said.some(h => h.includes(lab))) bad.push(`${id} 第${s + 1}步提示或回饋直接說出答案：${lab}`);
              const NO = { moTrade: { 2: ['還是一樣多'] }, moBarter: { 1: ['要換兩次'], 2: ['剛好想要你東西的人。'], 3: ['再用錢買'] }, moHistory: { 1: ['下面是「貝」', '這個部件是「貝」'] }, moWork: { 0: ['工作才有薪水'], 1: ['用錢互相買'], 2: ['要先把錢存進'], 3: ['工作很辛苦，錢會用完', '用完就沒有了'] }, moCard: { 0: ['要先把錢存進卡片'], 3: ['要先加值'] }, moNextUp: { 0: ['湊不出個位', '沒有零錢，就'] }, moChangeSub: { 0: ['減掉價錢', '付的錢 －'] }, moShopFlow: { 0: ['寫清單'], 4: ['拿發票'] }, moBudgetChoice: { 3: ['先存起來'] }, moWait: { 0: ['錢就變少了'], 2: ['先停下來想三個問題'] }, moLedger: { 2: ['用加的'] }, moSavePlan: { 1: ['一週一週加', '加到夠'], 3: ['多存一點'] }, moSpendSave: { 0: ['以後需要時才有', '更想要'] }, moPlanner: { 3: ['先不買想要的', '先拿掉想要的'] } };
              for (const w of ((NO[id] || {})[s] || [])) if (said.some(h => h.includes(w))) bad.push(`${id} 第${s + 1}步提示或回饋又說出答案：${w}`); }
            if (['moPassbook', 'moBank'].includes(id) && st.ids.length === 1 && /^b\d$/.test(st.ids[0]) && /^\d+$/.test(String(answers[st.ids[0]]))) { const keep = answers[st.ids[0]]; answers[st.ids[0]] = String(Number(keep) + 1); const w = st.check(ctx); if (!w || w.obs !== 'balanceWrong') bad.push(`${id} 第${s + 1}步餘額算錯沒記 balanceWrong：${w && w.obs}`); answers[st.ids[0]] = keep; }
            for (const k of st.ids) if (/^\d/.test(String(answers[k])) && (!Number.isInteger(Number(answers[k])) || Number(answers[k]) < 0)) bad.push(`${id} ${level} 第${s + 1}步答案不是 0 以上的整數：${answers[k]}`);
          } catch (e) { bad.push(`${id} 第${s + 1}步 ${e.message}`); }
          try { if (st.say) st.say({ problem, answers, state }); } catch (e) { bad.push(`${id} 第${s + 1}步 say ${e.message}`); }
        });
        try { pl.done(ctx); } catch (e) { bad.push(`${id} done ${e.message}`); }
        // 課綱上限：一年級（N-1-4）100 元內，只用 1、5、10、50、100 元；二年級（N-2-5）1000 元內；課綱沒有 20、200、2000 元
        const P = problem, nums = JSON.stringify(P).match(/\d+/g) || [];
        if (G1.includes(id) && level !== 'challenge') { const big = [P.n, P.price, P.B, P.p, P.ch, P.w].filter(x => typeof x === 'number'); if (big.some(x => x > 100)) bad.push(`${id} ${level} 一年級超過 100 元：${JSON.stringify(big)}`); }
        if (['moCountBig', 'moEstimate', 'moChangeSub', 'moTwo', 'moShopFlow', 'moFewest', 'moEnough'].includes(id)) { const big = [P.n, P.s, P.B, P.price, P.w, P.p].filter(x => typeof x === 'number'); if (big.some(x => x > 1000)) bad.push(`${id} 二年級超過 1000 元：${JSON.stringify(big)}`); }
        for (const c of [P.c, P.wallet, P.got, P.cash, P.g].filter(Boolean)) for (const d of Object.keys(c)) if (![1, 5, 10, 50, 100, 500, 1000].includes(Number(d))) bad.push(`${id} 用了課綱沒有的錢：${d}`);
        if (['moChangeSub', 'moTwo', 'moShopFlow'].includes(id) && level !== 'challenge') { const [a, b] = id === 'moChangeSub' ? [P.B, P.p] : [P.B, P.s]; if (I.borrows(a, b) > 1) bad.push(`${id} ${level} 二年級減法退位超過一次：${a}-${b}`); }
        if (id === 'moEstimate' && (P.e <= P.B) !== (P.s <= P.B)) bad.push(`${id} 估的和真的結果不一樣：${P.e}/${P.s}/${P.B}`);
        if (id === 'moNextUp' && M.greedy(P.price, M.kinds(P.wallet), P.wallet)) bad.push(`${id} 錢包竟然可以剛好付：${P.price}`);
        // 第 1 輪複測：入門不在提款機領小錢；不夠題的價錢不超過該程度上限；小金額不買書
        if (id === 'moBank' && level === 'easy' && P.place && P.place[1] === 'atm') bad.push(`${id} 入門出現提款機領 ${P.m} 元`);
        if (id === 'moEnough' && P.p > { easy: 50, standard: 100, challenge: 1000 }[level]) bad.push(`${id} ${level} 價錢超過上限：${P.p}`);
        if (id === 'moPiggy' && P.X < 20 && /本/.test(P.bk)) bad.push(`${id} ${P.X} 元買${P.bk}`);
        void nums;
      }
    }
    return { bad, n: ids.length, paths: Object.keys(A.packages.money.paths), core: A.packages.money.activities.filter(a => a.core).map(a => a.id), pre: A.packages.money.activities.filter(a => a.pretest).map(a => a.id), obsKeys: Object.keys(OBS) };
  });
  assert.equal(out.n, 32); assert.deepEqual(out.bad, []); assert.deepEqual(out.paths, ['g1', 'g2', 'shop', 'money', 'all']);
  assert.deepEqual(out.core, ['moMixed', 'moExact', 'moCountUp', 'moShopFlow', 'moNeedWant', 'moBank', 'moLedger']); assert.deepEqual(out.pre, ['moCount', 'moSkip']);
  const code = ['act-money.js', 'act-money2.js', 'act-money3.js'].map(f => fs.readFileSync(new URL('../public/' + f, import.meta.url), 'utf8')).join('\n');
  const used = [...new Set([...code.matchAll(/obs: '([a-zA-Z0-9]+)'/g)].map(m => m[1]))];
  assert.deepEqual(used.filter(k => !out.obsKeys.includes(k)), [], '錯誤觀察代碼都要寫在 observations.js');
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 36 版：4-1 付款盤：點錢放進盤子、點盤子拿回來；不夠記 payShort、太多記 payOver；剛好才過；畫面上數得到', { skip: skip || !distReady }, async () => {
  const p = await act('moExact', { difficulty: 'standard', ...MONEY_MAP(['moExact']) });
  const price = await p.page.evaluate(() => Number(document.querySelector('.mo-tag-p').innerText.replace(/\D/g, '')));
  await p.page.fill('#price', String(price)); await p.check(); await p.next();
  const top = await p.page.evaluate(pr => [...document.querySelectorAll('[data-choice="top"]')].map(b => Number(b.dataset.value)).filter(d => d <= pr).sort((a, b) => b - a)[0], price);
  await p.choose('top', String(top)); await p.check(); await p.next();
  // 先放一個最小的 → 不夠
  const smallest = await p.page.evaluate(() => Math.min(...[...document.querySelectorAll('[data-pay="pay"]:not([disabled])')].map(b => Number(b.dataset.d))));
  await p.page.click(`[data-pay="pay"][data-d="${smallest}"]`); await p.check();
  assert.match(await p.text('#feedback2'), /不夠/);
  // 拿回來，照最少個放到剛好
  await p.page.click('[data-unpay="pay"]');
  assert.match(await p.text('.mo-tray'), /盤子是空的/);
  const plan = await p.page.evaluate(pr => { const w = {}; document.querySelectorAll('[data-pay="pay"]').forEach(b => { w[b.dataset.d] = Number((b.innerText.match(/還有 (\d+)/) || [])[1] || 0); }); return window.moneyFig.greedy(pr, Object.keys(w).map(Number), w); }, price);
  for (const [d, k] of Object.entries(plan)) for (let j = 0; j < k; j++) await p.page.click(`[data-pay="pay"][data-d="${d}"]`);
  await p.check(); assert.match(await p.text('#feedback2'), /答對了/); await p.next();
  await p.page.fill('#got', String(price)); await p.check(); await p.next();
  assert.match(await p.page.textContent('h1'), /完成了/);
  const recs = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16') || '[]'));
  assert.ok(recs.some(r => r.event === '步驟檢核' && r.obs === 'payShort'), '不夠記 payShort');
  assert.ok(recs.some(r => r.event === '放錢'), '放錢有記錄');
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 36 版：學習地圖換成錢幣與購物、單元 0 是先測、有錢錢小管家；教師頁可以換成錢幣教材；手機 390px 付款盤不跑出畫面', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ __map: { pkg: 'money', assigned: ['moCount', 'moSkip', 'moExact'], sequential: true } });
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + '/seven.html'); await page.waitForSelector('.map-card');
  const units = await page.$$eval('.map-unit h2', h => h.map(x => x.innerText.trim()).join('|'));
  assert.match(units, /準備好了嗎/); assert.match(units, /錢錢小管家/); assert.match(units, /想要與需要/); assert.doesNotMatch(units, /算數小幫手/);
  assert.match(await page.innerText('[data-map="moCount"]'), /先測/);
  const tp = await browser.newPage(); await tp.goto(base + '/teacher.html'); await tp.waitForSelector('[data-pkg="money"]');
  assert.match(await tp.innerText('[data-pkg="money"]'), /錢幣/);
  assert.deepEqual(errs, []); await ctx.close(); await tp.close();
  const m = await browser.newContext({ viewport: { width: 390, height: 844 } }); const mp = await m.newPage(); await publish({ difficulty: 'challenge', ...MONEY_MAP(['moFewest']) });
  await mp.goto(`${base}/seven.html?a=moFewest`); await mp.waitForSelector('#start'); await begin({ page: mp, choose: (k, v) => mp.click(`[data-choice="${k}"][data-value="${v}"]`) });
  const price = await mp.evaluate(() => Number(document.querySelector('.mo-tag-p').innerText.replace(/\D/g, '')));
  const top = await mp.evaluate(pr => [...document.querySelectorAll('[data-choice="top"]')].map(b => Number(b.dataset.value)).filter(d => d <= pr).sort((a, b) => b - a)[0], price);
  await mp.click(`[data-choice="top"][data-value="${top}"]`); await mp.click('#check'); await mp.click('#next'); await mp.waitForSelector('.mo-bank');
  for (let j = 0; j < 9; j++) await mp.click('[data-pay="pay"][data-d="1"]');
  const over = await mp.evaluate(() => [...document.querySelectorAll('.mo-pay, .mo-bank, .mo-tray, .mo-tray button')].filter(e => { const r = e.getBoundingClientRect(); return r.right > window.innerWidth + 1 || r.left < -1; }).length);
  assert.equal(over, 0, '付款盤在手機上不跑出畫面');
  assert.ok(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '手機沒有橫向捲動');
  await m.close(); await publish({});
});

test('第 36 版第 4 輪：這一步沒有圖時，選錯不亮空圖框，改說「先看題目和選項再選」；有圖照舊', { skip: skip || !distReady }, async () => {
  const p = await act('moWork', { difficulty: 'standard', ...MONEY_MAP(['moWork']) });
  await p.choose('from', 'atm'); await p.check();
  assert.match(await p.text('#feedback0'), /先看圖再選/, '有圖的步驟照舊');
  await p.choose('from', 'work'); await p.check(); await p.next();
  await p.choose('trade', 'buy'); await p.check(); await p.next();
  await p.choose('atm', 'mine'); await p.check(); await p.next();
  await p.choose('why', 'never'); await p.check();
  assert.match(await p.text('#feedback3'), /先看題目和選項再選/);
  assert.doesNotMatch(await p.text('#feedback3'), /先看圖再選/);
  assert.equal(await p.page.$('#figure3.look-here'), null, '空圖框不亮');
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 36 版第 5 輪：高對比下，還不能按的「下一步」是白底虛線框，看得出鎖住；答對後變回黑底', { skip: skip || !distReady }, async () => {
  const p = await act('moWork', { difficulty: 'standard', ...MONEY_MAP(['moWork']) });
  await p.page.evaluate(() => document.documentElement.classList.add('contrast'));   // 和學生按「高對比」一樣，加在 html 上
  const look = () => p.page.$eval('#next', b => { const s = getComputedStyle(b); return [b.classList.contains('locked'), s.backgroundColor, s.borderTopStyle]; });
  assert.deepEqual(await look(), [true, 'rgb(255, 255, 255)', 'dashed']);
  await p.choose('from', 'work'); await p.check();
  const after = await look(); assert.equal(after[0], false); assert.equal(after[1], 'rgb(0, 0, 0)');
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 39 版：不在研究名單的測試教師也看得到「現場試用紀錄」，可以改教師與學生人數；研究資料區仍藏起來', { skip: skip || !distReady }, async () => {
  const ctx = await browser.newContext(), page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/portal.html');
  assert.equal(await page.evaluate(async () => (await fetch('/api/test-login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'test', password: 'e2e-pass', teacher: 'T09' }) })).status), 200);
  await page.goto(base + '/teacher.html'); await page.waitForSelector('#researchStudents', { state: 'attached' });
  await page.waitForFunction(() => document.querySelector('#studyDataSection')?.hidden === true);
  assert.equal(await page.$eval('#researchSection', e => e.hidden), false, '現場試用紀錄要看得到');
  assert.equal(await page.$eval('.tnav a[href="#researchSection"]', e => e.hidden), false);
  await page.click('.tnav a[href="#researchSection"]');
  await page.fill('#researchTeachers', '10'); await page.fill('#researchStudents', '8'); await page.click('#saveDraft');
  await page.waitForFunction(async () => { const d = await (await fetch('/api/teacher/lessons')).json(); return d.draft?.research?.students === 8 && d.draft?.research?.teachers === 10; });
  assert.deepEqual(errors, []); await ctx.close();
});

test('第 40 版：八個設定的預設值、建議設定、教師表單儲存與驗證', { skip: skip || !distReady }, async () => {
  await setup(); await publish({});
  const page = await browser.newPage();
  await page.goto(base + '/teacher.html'); await page.waitForSelector('#judgeFirst', { state: 'attached' });
  const off = { judgeFirst: false, paperLast: 0, mixReview: 0, demoFirst: false, modeLadder: false, autoRead: false, leastPrompt: false, calcAid: 'off' };
  const mid = { judgeFirst: true, paperLast: 2, mixReview: 2, demoFirst: true, modeLadder: true, autoRead: true, leastPrompt: true, calcAid: 'add' };
  const keys = Object.keys(off);
  const values = await page.evaluate(keys => {
    const F = window.learningFlow, pick = obj => Object.fromEntries(keys.map(k => [k, obj[k]]));
    return [pick(F.settings({})), pick(F.PROFILES.mid.settings), F.valid(F.defaults),
      keys.filter(k => F.valid({ ...F.defaults, [k]: k === 'paperLast' ? 3 : k === 'mixReview' ? 1 : 'bad' }))];
  }, keys);
  assert.deepEqual(values, [off, mid, true, []]);
  await page.click('[data-profile="mid"]');
  assert.deepEqual(await page.evaluate(() => window.learningFlow.readAids()), mid);
  await page.selectOption('#shape', 'perimeter');
  await page.uncheck('#judgeFirst'); await page.selectOption('#paperLast', '1');
  await page.selectOption('#mixReview', '3'); await page.selectOption('#calcAid', 'times');
  await page.click('#quickPublish'); await page.waitForFunction(() => /已發布/.test(document.querySelector('#quickSection').textContent));
  const saved = await page.evaluate(async keys => {
    const c = (await (await fetch('/api/teacher/lessons')).json()).published;
    return [c.activities.perimeter, c.rectangle].map(a => Object.fromEntries(keys.map(k => [k, a.settings[k]])));
  }, keys);
  assert.deepEqual(saved, [{ ...mid, judgeFirst: false, paperLast: 1, mixReview: 3, calcAid: 'times' }, mid]);
  await page.close();
});

test('第 40 版：2-1 走一圈逐邊描線、手指沿外框、算周長逐項累加再作答', { skip: skip || !distReady }, async () => {
  const { page } = await act('perimeter');
  const results = await page.evaluate(async () => {
    const run = async step => {
      const host = document.createElement('div'); document.body.appendChild(host);
      const scenes = areaActs.demoScenes(areaActs.get('perimeter'), step);
      const player = stepDemo.mount(host, { scenes }), q = sel => host.querySelector(sel);
      const counts = [], sums = [], sides = [], errors = [];
      let frames = 0, moving = false, lastX;
      const sample = () => {
        if (!q('.sd-count').textContent.startsWith('第 2')) return;
        const on = [...host.querySelectorAll('.ac-side.on')], n = on.length;
        if (counts.at(-1) !== n) {
          counts.push(n);
          if (n) sides.push(on.at(-1).classList[1]);
          if (n && step === 2) sums.push(q('.sd-sum')?.textContent);
          if (!n && q('.sd-ans [aria-pressed=true],.sd-filled')) errors.push('預填答案');
        }
        if (!n || !q('.sd-finger.show') || q('.sd-ans [aria-pressed=true]')) return;
        const path = on.at(-1), r = path.getBoundingClientRect(), finger = q('.sd-finger').getBoundingClientRect();
        const x = finger.left + 10, y = finger.top + 4;
        if (step === 1 && (x < r.left - 3 || x > r.right + 3 || y < r.top - 3 || y > r.bottom + 3)) errors.push([x, y, n]);
        if (n === 1 && lastX !== undefined && x > lastX + 1) moving = true;
        frames++; lastX = x;
      };
      const timer = setInterval(sample, 35);
      try { await player.play(); } finally { clearInterval(timer); }
      const lengths = [...host.querySelectorAll('.ac-len')].map(el => parseInt(el.textContent));
      const result = { counts, sums, sides, errors, frames, moving, lengths, answer: q('input')?.value, text: q('.sd-ans').textContent, chosen: !!q('[aria-pressed=true]') };
      host.remove(); return result;
    };
    return [await run(1), await run(2)];
  });
  for (const r of results) {
    assert.deepEqual(r.counts, [0, 1, 2, 3, 4]); assert.deepEqual(r.sides, ['side-top', 'side-right', 'side-bottom', 'side-left']);
    assert.deepEqual(r.errors, []); assert.ok(r.frames > 4 && r.moving);
  }
  assert.match(results[0].text, /已經走了 4／4 條邊/);
  const { lengths, sums, answer, chosen } = results[1], total = lengths.reduce((a, b) => a + b);
  assert.deepEqual(sums, lengths.map((_, i) => lengths.slice(0, i + 1).join(' + ') + (i === 3 ? ' = ' + total : '')));
  assert.equal(answer, String(total)); assert.ok(chosen);
  await page.context().close();
});

test('第 40 版：6×2 與三種難度的 2-1、2-3 周長標籤完整，提示只列加數', { skip: skip || !distReady }, async () => {
  const { page } = await act('perimeter');
  const bad = await page.evaluate(() => {
    const box = document.createElement('div'), errors = []; document.body.appendChild(box);
    box.style.width = '340px';
    for (const id of ['perimeter', 'samePerimeter']) for (const level of ['easy', 'standard', 'challenge']) for (let i = 0; i < 3; i++) {
      const pl = areaActs.get(id), problem = pl.makeProblem(level, i), step = id === 'perimeter' ? 2 : 1;
      const sizes = problem.rects || [problem.size], ctx = { problem, state: {}, hint: () => 2 };
      box.innerHTML = pl.steps[step].figure(ctx);
      const svg = box.querySelector('svg'), r = svg.getBoundingClientRect(), labels = [...svg.querySelectorAll('.ac-len')];
      if (!r.width || labels.length !== sizes.length * 4 || svg.querySelectorAll('.ac-pulse-line').length !== labels.length || box.querySelector('.figure-note')) errors.push(problem);
      for (const el of labels) {
        const b = el.getBoundingClientRect();
        if (!b.width || b.left < r.left || b.right > r.right || b.top < r.top || b.bottom > r.bottom || getComputedStyle(el).opacity === '0') errors.push([problem, el.textContent]);
      }
      box.innerHTML = pl.steps[step].figure({ ...ctx, hint: () => 3 });
      sizes.forEach(([a, b], j) => {
        if (!box.querySelectorAll('.figure-note')[j]?.textContent.endsWith(`長 + 寬 + 長 + 寬 = ${a} + ${b} + ${a} + ${b}`)) errors.push(problem);
      });
    }
    box.remove(); return errors;
  });
  assert.deepEqual(bad, []); await page.context().close();
});

test('第 40 版：教師觀察可以替個別學生覆寫八項設定，重整後仍保留', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { judgeFirst: false, paperLast: 0, mixReview: 0, demoFirst: false, modeLadder: false, autoRead: false, leastPrompt: false, calcAid: 'off',
    __research: { url: '', key: '', teachers: 4, students: 6, server: true } });
  await pickWho(p.page, { teacher: 'T04', num: '06' });
  await p.page.waitForSelector('#start'); await p.start(); await p.page.click('#teacher');
  const changes = { judgeFirst: true, paperLast: 1, mixReview: 3, demoFirst: true, modeLadder: true, autoRead: true, leastPrompt: true, calcAid: 'times' };
  for (const [k, v] of Object.entries(changes)) {
    if (v === true) await p.page.check('#' + k);
    else await p.page.selectOption('#' + k, String(v));
  }
  await p.page.selectOption('#reason', 'lowAccuracy'); await p.page.click('#apply');
  await p.page.waitForFunction(() => !document.querySelector('#tools').open);
  await p.page.reload(); await p.page.waitForFunction(() => window.areaResearch.overrides('rectangle')?.calcAid === 'times');
  assert.deepEqual(await p.page.evaluate(() => window.areaResearch.overrides('rectangle')), changes);
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 40 版：2-3 兩圖各自描邊加總與逐排算面積，長方形和正方形先示範排數', { skip: skip || !distReady }, async () => {
  const { page } = await act('samePerimeter');
  const errors = await page.evaluate(async () => {
    const errors = [], host = document.createElement('div'); document.body.appendChild(host);
    for (const step of [1, 2]) {
      const scenes = areaActs.demoScenes(areaActs.get('samePerimeter'), step);
      const player = stepDemo.mount(host, { scenes });
      await player.play();
      const [a, b, c, d] = host.querySelector('svg').getAttribute('aria-label').match(/\d+/g).map(Number);
      if (step === 1 && (host.querySelectorAll('.ac-side.on').length !== 8 || host.querySelectorAll('.sd-sum').length !== 2)) errors.push('周長');
      if (step === 2 && host.querySelectorAll('.ac-row-lit').length !== a * b + c * d) errors.push('面積');
      const expected = step === 1 ? [2 * (a + b), 2 * (c + d)] : [a * b, c * d];
      host.querySelectorAll('input').forEach((el, i) => { if (Number(el.value) !== expected[i]) errors.push(el.value); });
    }
    for (const type of ['rectangle', 'square']) for (const step of [4, 5]) {
      const ex = stepDemo.example(type), script = stepDemo.script(type, step, 'mark', ex), rows = [];
      await script[0].act({ markRow: async r => rows.push(r) });
      if (script[0].stage !== 'grid' || !script[0].sum || rows.length !== ex[1] || !script[0].say.includes(ex[0] + ' × ' + ex[1])) errors.push([type, step]);
    }
    return errors;
  });
  assert.deepEqual(errors, []); await page.context().close();
});

test('第 40 版：長方形列式與計算提示顯示兩邊及格線，寫單位提示閃爍內部', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { flow: 'custom', keep: [], grid: false, tryFirst: false });
  await p.start();
  for (const step of [4, 5, 6]) {
    const fig = p.page.locator('#figure' + step), hint = p.page.locator('#hint' + step);
    await hint.click(); await hint.click();
    if (step === 6) {
      assert.equal(await fig.locator('.pulse-fill').count(), 1);
      assert.match(await fig.innerText(), /蓋滿裡面 → 平方公分/); break;
    }
    assert.equal(await fig.locator('.pulse-line').count(), 2);
    const before = await fig.locator('path').count(); await hint.click();
    assert.ok(await fig.locator('path').count() > before + 1);
    const [a, b] = await fig.locator('.lbl').evaluateAll(els => els.map(el => parseInt(el.textContent)));
    if (step === 4) {
      await p.choose('formula', 'product'); await p.page.fill('#a', String(a)); await p.page.fill('#b', String(b));
    } else await p.page.fill('#total', String(a * b));
    await p.check(); await p.next();
  }
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 40 版：先判斷面積或周長與單位，原生圖形必答、立即記錄、關閉保留舊畫面', { skip: skip || !distReady }, async () => {
  for (const shape of ['rectangle', 'square']) {
    const p = await student(shape, { judgeFirst: true, fading: false });
    await p.start();
    await p.choose('target', 'border'); assert.match(await p.text('#feedback0'), /周長.*面積/);
    await p.check(); assert.equal(await p.page.getAttribute('#next', 'aria-disabled'), 'true');
    await p.choose('target', 'inside'); await p.check(); assert.match(await p.text('#feedback0'), /單位/);
    await p.choose('unitFirst', 'cm'); assert.match(await p.text('#feedback0'), /平方公分/);
    await p.check(); assert.equal(await p.page.getAttribute('#next', 'aria-disabled'), 'true');
    const wrong = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).filter(r => r.event === '步驟檢核' && !r.correct).map(r => [r.issue, r.obs, r.choice]));
    assert.deepEqual(wrong, [['judge', 'chosePerimeter', '周長（沿著邊走一圈）'], ['unitFirst', 'unitLength', '公分']]);
    await p.choose('unitFirst', 'cm2'); await p.check(); await p.next(); assert.ok(await p.page.$('#figure1'));
    assert.deepEqual(p.errors, []); await p.page.context().close();
  }
  const old = await student('rectangle', { judgeFirst: false }); await old.start();
  assert.equal(await old.page.locator('[data-choice="target"]').count(), 3);
  assert.equal(await old.page.locator('[data-choice="unitFirst"]').count(), 0);
  await old.choose('target', 'inside'); await old.check(); await old.next(); assert.ok(await old.page.$('#figure1'));
  await old.page.context().close();
});

test('第 40 版：先判斷涵蓋周長、找邊長、複合圖形及平方公尺，原步驟與示範都能完成', { skip: skip || !distReady }, async () => {
  for (const [id, judge, unit, original, value] of [
    ['perimeter', 'per', 'cm', 'what', 'edge'], ['inverse', 'area', 'cm', 'known', 'area'],
    ['composite', 'area', 'cm2', 'cut', 'v'], ['squareMeter', 'area', 'm2', 'what', 'm']
  ]) {
    const p = await act(id, { judgeFirst: true, fading: false, mode: 'demo' });
    await p.choose('judge', judge === 'area' ? 'per' : 'area'); await p.check();
    assert.match(await p.text('#feedback0'), /周長/);
    await p.choose('judge', judge); await p.choose('unitFirst', unit === 'cm' ? 'cm2' : unit === 'm2' ? 'm' : 'cm');
    await p.check(); assert.match(await p.text('#feedback0'), /長度/);
    const obs = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).filter(r => r.event === '步驟檢核').map(r => r.obs));
    assert.deepEqual(obs, [judge === 'area' ? 'chosePerimeter' : 'choseArea', unit === 'cm' ? 'unitArea' : 'unitLength']);
    await p.choose('unitFirst', unit); await p.check(); assert.equal(await p.page.getAttribute('#next', 'aria-disabled'), 'true');
    await p.page.click('#demo0');
    for (const [k, v] of [['judge', judge], ['unitFirst', unit], [original, value]]) assert.equal(await p.page.getAttribute(`[data-choice="${k}"][data-value="${v}"]`, 'aria-pressed'), 'true');
    await p.check(); await p.next(); assert.ok(await p.page.$('[data-stage="1"]'));
    assert.deepEqual(p.errors, []); await p.page.context().close();
  }
});

test('第 40 版：混合練習可完成面積與周長，跨題和重整後仍各半，錯用乘法提醒面積', { skip: skip || !distReady }, async () => {
  const p = await act('mixAP', { judgeFirst: false, fading: false, guide: false, buddy: false, difficulty: 'standard' });
  const kinds = [];
  for (let i = 0; i < 5; i++) {
    if (i === 2) { await p.page.reload(); await p.page.waitForSelector('[data-choice="judge"]'); }
    const prompt = await p.text('.lesson-prompt'), per = /周長|一圈/.test(prompt);
    const [a, b = a] = prompt.match(/\d+/g).map(Number), scale = prompt.includes('公尺') ? 'm' : 'cm';
    kinds.push(per ? 'per' : 'area');
    await p.choose('judge', per ? 'per' : 'area'); await p.check(); await p.next();
    if (per) { await p.choose('formula', 'area'); await p.check(); assert.match(await p.text('#feedback1'), /長 × 寬算的是面積/); }
    await p.choose('formula', per ? 'sum' : 'area');
    await p.page.fill('#answer', String(per ? 2 * (a + b) : a * b)); await p.check(); await p.next();
    await p.choose('unit', per ? scale : scale + '2'); await p.check(); await p.next();
    assert.match(await p.text('.done-banner'), /圍一圈算周長，蓋滿算面積/);
    if (i === 4) break;
    await p.choose('reason', 'alone'); await p.choose('nextMethod', 'mark'); await p.page.click('#new');
    await begin(p); await p.page.waitForSelector('[data-choice="judge"]');
  }
  for (let i = 0; i < 2; i++) assert.equal(kinds.slice(i, i + 4).filter(x => x === 'area').length, 2);
  assert.deepEqual(p.errors, []); await p.page.context().close();
});

test('第 40 版：混合練習的學習地圖與教師路徑、出題分布、情境、三層提示和示範', { skip: skip || !distReady }, async () => {
  await setup(); await publish({ judgeFirst: false });
  const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('[data-path="g4"]');
  await page.click('[data-path="g4"]'); await page.selectOption('#shape', 'mixAP');
  assert.equal(await page.locator('[data-hint]').count(), 3);
  await page.click('#publish'); await page.waitForFunction(() => /已發布/.test(document.querySelector('#status').textContent));
  await page.goto(base + '/seven.html'); await page.waitForSelector('[data-map="mixAP"]');
  const result = await page.evaluate(() => {
    const A = window.areaActs, pl = A.get('mixAP'), errors = [], themes = { area: new Set(), per: new Set() };
    for (const level of ['easy', 'standard', 'challenge']) {
      for (const order of ['aapp', 'apap', 'appa', 'ppaa', 'papa', 'paap'].map(x => [...x].map(c => c === 'a' ? 'area' : 'per'))) {
        const kinds = [];
        for (let i = 0; i < 24; i++) {
          const problem = pl.makeProblem(level, i % 3, () => (Math.floor(i / 4) + .5) / 6, { done: i, order });
          const { kind, prompt, size: [a, b] } = problem; kinds.push(kind); themes[kind].add(prompt.split('，')[1]);
          if (problem.answer !== (kind === 'area' ? a * b : 2 * (a + b))) errors.push(prompt);
          const ctx = { problem, state: {}, answers: {}, settings: {}, choice: () => '', hint: () => 0 };
          for (const st of pl.steps) {
            if (!st.check(ctx) || st.hints.length !== 3 || !st.hints.every(Boolean) || !st.think || !st.together || !st.say(ctx) || !st.demo) errors.push(st.title);
            st.solve(ctx); if (st.check(ctx)) errors.push(prompt);
          }
          if (i >= 3 && kinds.slice(-4).filter(k => k === 'area').length !== 2) errors.push(kinds.join());
          if (i >= 2 && new Set(kinds.slice(-3)).size === 1) errors.push(kinds.join());
        }
      }
    }
    return { errors, counts: [themes.area.size, themes.per.size], ids: A.PATHS.g4.ids, total: A.available().length };
  });
  assert.deepEqual(result.errors, []); assert.deepEqual(result.counts, [5, 5]);
  assert.equal(result.total, 22); assert.equal(result.ids.length, 19); assert.equal(result.ids[result.ids.indexOf('samePerimeter') + 1], 'mixAP');
  await page.close();
});

test('第 40 版：精簡與自訂流程也要先判斷，示範會選面積與平方公分', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { flow: 'three', judgeFirst: true, fading: false });
  await p.start(); assert.match(await p.text('#planFeedback'), /單位/);
  await p.choose('unitFirst', 'cm'); await p.page.click('#start'); assert.match(await p.text('#planFeedback'), /平方公分/);
  await p.choose('unitFirst', 'cm2'); await p.page.click('#start'); assert.ok(await p.page.$('#a'));
  await p.page.context().close();
  const q = await student('square', { flow: 'custom', keep: [], judgeFirst: true, mode: 'demo', fading: false });
  await q.start(); assert.ok(await q.page.$('[data-choice="unitFirst"]'));
  await q.page.click('#demo0');
  for (const [id, value] of [['target', 'inside'], ['unitFirst', 'cm2']]) assert.equal(await q.page.getAttribute(`[data-choice="${id}"][aria-pressed=true]`, 'data-value'), value);
  await q.next(); assert.ok(await q.page.$('#a'));
  assert.deepEqual(q.errors, []); await q.page.context().close();
});

test('第 40 版：混合練習播放同類型不同答案的示範，面積亮整排、周長沿邊加總', { skip: skip || !distReady }, async () => {
  const { page } = await act('mixAP', { judgeFirst: false, fading: false });
  const results = await page.evaluate(async () => {
    const pl = areaActs.get('mixAP'), host = document.createElement('div'); document.body.appendChild(host);
    const results = [];
    for (const kind of ['area', 'per']) {
      const cur = pl.makeProblem('easy', 0, () => 0, { kind, scale: 'm' });
      const scenes = areaActs.demoScenes(pl, 1, 'easy', {}, cur);
      await stepDemo.mount(host, { scenes }).play();
      const [w, h] = [...host.querySelectorAll('.ac-len')].map(el => parseInt(el.textContent));
      const expected = kind === 'area' ? w * h : 2 * (w + h);
      results.push([Number(host.querySelector('input').value) === expected, expected !== cur.answer,
        host.querySelector('.sd-ans [aria-pressed=true]')?.textContent,
        kind === 'area' ? host.querySelectorAll('.ac-row-lit').length === w * h : host.querySelectorAll('.ac-side.on').length === 4 && host.querySelector('.sd-sum').textContent === `${w} + ${h} + ${w} + ${h} = ${expected}`]);
    }
    host.remove(); return results;
  });
  assert.deepEqual(results, [[true, true, '長 × 寬', true], [true, true, '長 + 寬 + 長 + 寬', true]]);
  await page.context().close();
});

const read40 = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16') || '[]'));
async function finish40(p) {
  await p.choose('reason', 'alone'); await p.choose('nextMethod', 'mark'); await p.page.click('#new');
}
async function write40(page, value, unit) {
  await page.fill('#paperNum', String(value)); await page.click('[data-paper-unit="' + unit + '"]'); await page.click('#paperSubmit');
  await page.waitForSelector('#paperNext');
}

test('第 40 版：自己挑戰題分開回饋、續做、CSV 與研究上傳', { skip: skip || !distReady }, async () => {
  const p = await student('square', { flow: 'three', lessonGoal: 2, paperLast: 1, judgeFirst: false, fading: false,
    __research: { url: '', key: '', teachers: 4, students: 6, server: true } }), { page } = p;
  await pickWho(page, { teacher: 'T02', num: '05' });
  await page.waitForFunction(() => window.areaResearch.active());
  const [first, second] = await page.evaluate(async () => (await (await fetch('/api/lessons')).json()).config.square.problems.map(q => q.a));
  const total = second * second, full = String(total).replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
  await p.start(); await threeStep(p, first);
  await page.fill('#myReflection', '王小明私下反思'); await finish40(p);
  await page.waitForSelector('#paper');
  assert.match(await p.text('h1'), /自己挑戰題：像紙本一樣，自己想、自己寫/);
  assert.equal(await page.locator('#app input').count(), 1);
  assert.equal(await page.$('.progress,.step-meter,.hint-btn,.stuck-btn,.video-slot,.think-aloud,#buddy,#paperNext,#paper .ac-grid[d]:not([d=""])'), null);
  await page.fill('#paperNum', full); await page.click('[data-paper-unit="cm"]');
  await page.reload(); await page.waitForSelector('#paperNum');
  assert.equal(await page.inputValue('#paperNum'), full);
  assert.equal(await p.text('#paperFeedback'), '');
  await page.click('#paperSubmit');
  assert.match(await p.text('#paperFeedback'), new RegExp('數字對了！單位要寫平方公分.*' + total + ' 平方公分'));
  await page.reload(); await page.waitForSelector('#paperNext'); assert.equal(await page.$('#paperSubmit'), null);
  await page.click('#paperNext'); await page.waitForSelector('#lessonSummary');
  assert.match(await p.text('#lessonSummary'), /共完成 2 題.*一般題 1 題/);
  const rows = (await read40(page)).filter(r => r.event === '獨立作答');
  assert.equal(rows.length, 1); assert.equal(rows[0].actId, 'square'); assert.ok(rows[0].secs >= 0);
  await page.click('#researchFlush');
  await page.waitForFunction(async () => (await (await fetch('/api/teacher/research?student=T02-S05')).json()).events.some(r => r.event === '獨立作答'));
  const events = await page.evaluate(async () => (await (await fetch('/api/teacher/research?student=T02-S05')).json()).events);
  assert.ok(!JSON.stringify(events).includes('王小明'));
  const upload = events.find(r => r.event === '獨立作答');
  assert.equal(upload.actId, 'square');
  assert.deepEqual(JSON.parse(upload.detail), { prompt: '正方形邊長 ' + second + ' 公分，面積是多少？', answerNum: total, answerUnit: 'cm', numCorrect: true, unitCorrect: false, review: false, secs: rows[0].secs });
  await page.click('#teacher'); await page.click('#export');
  assert.match(await page.inputValue('#csvText'), new RegExp(`"square","正方形邊長 ${second} 公分，面積是多少？","${total}","cm","是","否","否"`));
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版：四項全開，示範、一起做、自己做、穿插複習與最後兩題挑戰', { skip: skip || !distReady }, async () => {
  await setup();
  const teacher = await browser.newPage(); await teacher.goto(base + '/teacher.html');
  const mid = await teacher.evaluate(() => window.learningFlow.PROFILES.mid.settings); await teacher.close();
  const p = await student('mixAP', { ...mid, fading: false, __map: { assigned: ['tile', 'perimeter', 'mixAP', 'square'] } }), { page } = p;
  const plain = sel => page.$eval(sel, el => { const c = el.cloneNode(true); c.querySelectorAll('rt,.say').forEach(x => x.remove()); return c.textContent; });
  await p.start();
  for (let i = 0; i < 3; i++) {
    assert.equal(await page.locator('.mode-demo').count(), Number(i === 0));
    assert.equal(await page.locator('.mode-together').count(), Number(i === 1));
    if (!i) {
      await page.waitForSelector('#videoSlot0 .sd-play'); assert.match(await plain('.sd-play'), /停止/);
      for (let j = 0; j < 3; j++) { await page.click('#demo' + j); await p.next(); }
    } else {
      assert.equal(await page.$('.video-slot'), null);
      if (i === 1) { await page.reload(); await page.waitForSelector('[data-choice="judge"]'); assert.ok(await page.$('.mode-together')); }
      const prompt = await plain('.lesson-prompt'), per = /周長|一圈/.test(prompt);
      const [a, b = a] = prompt.match(/\d+/g).map(Number), scale = prompt.includes('公尺') ? 'm' : 'cm';
      await p.choose('judge', per ? 'per' : 'area'); await p.check(); await p.next();
      await p.choose('formula', per ? 'sum' : 'area'); await page.fill('#answer', String(per ? 2*(a+b) : a*b)); await p.check(); await p.next();
      await p.choose('unit', per ? scale : scale + '2'); await p.check(); await p.next();
    }
    await finish40(p);
    if (i === 1) {
      await page.waitForSelector('#paper[data-review="true"][data-act="tile"]');
      assert.ok(await page.$('#paper .ac-grid')); await write40(page, 0, 'cm2');
      assert.match(await plain('#paperFeedback'), /數字要寫.*單位對了/); await page.click('#paperNext');
    }
    if (i < 2) await p.start(); else await page.click('#restDone');
  }
  for (let i = 4; i <= 5; i++) {
    await page.waitForSelector('#paper[data-review="false"][data-act="mixAP"]');
    assert.match(await plain('.lesson-goal'), new RegExp('第 ' + i + '／5'));
    assert.equal(await page.$('#buddy,.video-slot,.stuck-btn,.mode-banner'), null);
    await write40(page, 0, await page.locator('[data-paper-unit]').first().getAttribute('data-paper-unit')); await page.click('#paperNext');
  }
  await page.reload(); await page.waitForSelector('#lessonSummary');
  assert.match(await plain('#lessonSummary'), /一般題 3 題[\s\S]*自己挑戰題 2 題[\s\S]*另外複習 1 題/);
  const records = await read40(page);
  assert.deepEqual(records.filter(r => r.event === '整題完成').map(r => r.mode), ['demo', 'together', 'self']);
  assert.deepEqual(records.filter(r => r.event === '看示範影片' && r.auto).map(r => r.activity), [1,2,3]);
  assert.deepEqual(records.filter(r => r.event === '獨立作答').map(r => [r.actId, r.review, r.mode, !!r.badges]), [['tile',true,'self',false],['mixAP',false,'self',false],['mixAP',false,'self',false]]);
  await page.click('#teacher'); await page.click('#clearRecords'); await page.click('#clearRecords'); await page.click('#closeTools');
  assert.ok(await page.$('.mode-demo')); await p.start(); await page.waitForSelector('#videoSlot0 .sd-play');
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版：複習只取已指派的前面活動，面積周長輪流，不計入一般題與地圖星星', { skip: skip || !distReady }, async () => {
  const p = await act('mixAP', { lessonGoal: 5, mixReview: 2, mode: 'demo', fading: false, buddy: false,
    __map: { assigned: ['compare', 'tile', 'perimeter', 'mixAP', 'rectangle'] } }), { page } = p;
  for (let i = 1; i <= 5; i++) {
    for (let j = 0; j < 3; j++) { await page.click('#demo' + j); await p.next(); }
    await finish40(p);
    if (i % 2 === 0) {
      const id = i === 2 ? 'tile' : 'perimeter';
      await page.waitForSelector('#paper[data-review="true"][data-act="' + id + '"]');
      await write40(page, 1, 'cm'); await page.click('#paperNext');
    }
    if (i < 5) await begin(p);
  }
  assert.match(await p.text('#lessonSummary'), /一般題 5 題/);
  const records = await read40(page);
  assert.deepEqual(records.filter(r => r.review).map(r => r.actId), ['tile', 'perimeter']);
  assert.equal(records.filter(r => r.event === '整題完成').length, 5);
  await page.click('.map-link'); await page.waitForSelector('[data-map="tile"]');
  for (const id of ['tile', 'perimeter']) assert.match(await p.text('[data-map="' + id + '"] .map-status'), /還沒開始/);
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版：八種紙本題的圖、答案與單位，沒有 paper 不替換，probe 不套四項', { skip: skip || !distReady }, async () => {
  const settings = { lessonGoal: 2, paperLast: 2, mixReview: 2, modeLadder: false, demoFirst: true, buddy: false, fading: false };   // 第 40 版第 1 輪後：開分階段時挑戰題會讓出前兩題，這裡只測紙本題
  await setup(); await publish(settings);
  const page = await browser.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  for (const id of ['tile','perimeter','mixAP','rectangle','square','inverse','composite','squareMeter']) {
    await page.goto(base + '/seven.html?a=' + id); await page.waitForSelector('#paper');
    const [answer, unit] = await page.evaluate(() => {
      const { paper: { id, problem: p } } = JSON.parse(sessionStorage.getItem('area-run-v40'));
      if (id === 'inverse') return [p.area / p.a,'cm'];
      if (id === 'composite') return [p.W*p.H - p.cw*p.ch,'cm2'];
      const [a,b] = p.size || p.calc || [p.a,p.b], per = id === 'perimeter' || p.kind === 'per';
      return [per ? 2*(a+b) : a*b, (p.scale || (p.calc ? 'm' : 'cm')) + (per ? '' : '2')];
    });
    assert.equal(!!(await page.$('#paper .ac-grid:not([d=""])')), id === 'tile', id);
    assert.equal(await page.$('#paper .ac-fill, .hint-btn, .mode-banner, .video-slot'), null);
    await write40(page, answer, unit);
    assert.match(await page.innerText('#paperFeedback'), /數字對了！單位對了！/);
  }
  await page.goto(base + '/seven.html?a=compare'); await page.waitForSelector('#start'); assert.equal(await page.$('#paper'), null);
  await page.close();
  const q = await student('rectangle', { ...settings, mode: 'probe' });
  assert.ok(await q.page.$('.mode-probe')); await q.start();
  assert.equal(await q.page.$('.video-slot, .hint-btn, #paper, .mode-demo, .mode-together'), null);
  assert.deepEqual([...errors,...q.errors], []); await q.page.context().close();
});

test('第 40 版：無合格前置活動時跳過複習，示範播放結束後提示換你做，第二題不重播', { skip: skip || !distReady }, async () => {
  const p = await act('mixAP', { lessonGoal: 3, mixReview: 2, demoFirst: true, mode: 'demo', buddy: false,
    __map: { assigned: ['compare','mixAP','square'] } }), { page } = p;
  await page.waitForSelector('#videoSlot0 .sd-end:not([hidden])', { timeout: 60000 });
  assert.match(await p.text('#videoSlot0 .sd-end'), /換你做做看/);
  for (let i = 0; i < 2; i++) {
    if (i) assert.equal(await page.$('.video-slot'), null);
    for (let j = 0; j < 3; j++) { await page.click('#demo' + j); await p.next(); }
    await finish40(p); await begin(p);
  }
  assert.equal(await page.$('#paper'), null);
  assert.equal((await read40(page)).filter(r => r.event === '看示範影片' && r.auto && r.activity === 1).length, 1);
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版：例題漸撤只依一般題調整，獨立作答不改進度或取得徽章', { skip: skip || !distReady }, async () => {
  const p = await act('mixAP', { fading: true, lessonGoal: 2, paperLast: 1, buddy: false }), { page } = p;
  for (let j = 0; j < 3; j++) { assert.ok(await page.$('.worked-tag')); await p.next(); }
  await finish40(p); await page.waitForSelector('#paper');
  const fade = () => page.evaluate(() => sessionStorage.getItem('area-fading-v21'));
  const before = await fade(); assert.ok(before);
  await write40(page, 0, await page.locator('[data-paper-unit]').first().getAttribute('data-paper-unit'));
  await page.click('#paperNext'); await page.waitForSelector('#lessonSummary');
  assert.equal(await fade(), before);
  const records = await read40(page);
  assert.equal(records.filter(r => r.event === '例題退除調整').length, 1);
  assert.equal(records.filter(r => r.event === '整題完成').length, 1);
  assert.equal(records.filter(r => r.badges).length, 1);
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版：最少協助逐層給提示、示範、答錯再請老師，關閉影片改提供老師和休息', { skip: skip || !distReady }, async () => {
  for (const video of ['hint', 'off']) {
    const p = await student('rectangle', { video, leastPrompt: true, tryFirst: true, buddy: false, fading: false }), { page } = p;
    await p.start();
    for (let i = 1; i <= 3; i++) {
      await page.click('#stuck0');
      assert.match(await p.text('#hintText0'), new RegExp('提示 ' + i + '／3'));
      assert.equal(await page.$('[data-stuck-pick], .video-slot'), null);
    }
    await page.click('#stuck0');
    if (video !== 'off') {
      await page.waitForSelector('#videoSlot0 .sd-play');
      assert.equal(await page.$('[data-stuck-pick="teacher"]'), null);
      await page.waitForSelector('#videoSlot0 .sd-end:not([hidden])', { timeout: 90000 });   // 第 1 輪複測：看完示範再答錯，才提供請老師
      await p.choose('target', 'border'); await p.check(); await page.click('#stuck0');
    } else assert.equal(await page.$('.video-slot'), null);
    assert.deepEqual(await page.$$eval('[data-stuck-pick]', xs => xs.map(x => x.dataset.stuckPick)), ['teacher', 'rest']);
    await page.click('[data-stuck-pick="teacher"]');
    const events = (await read40(page)).filter(r => r.event === '卡住時選擇');
    assert.deepEqual(events.map(r => r.ladder), video === 'off' ? [1,2,3,5,5] : [1,2,3,4,5,5]);
    assert.equal(events.at(-1).askTeacher, 1); assert.match(events.at(-1).choice, /請老師/);
    assert.deepEqual(p.errors, []); await page.context().close();
  }
});

test('第 40 版：連加條逐排操作才出現總和，九九表只亮一列，請老師次數送到研究摘要', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { flow: 'three', calcAid: 'add', leastPrompt: true, video: 'off', fading: false, buddy: false,
    __research: { url: '', key: '', teachers: 4, students: 6, server: true } }), { page } = p;
  await pickWho(page, { teacher: 'T03', num: '04' }); await page.waitForFunction(() => window.areaResearch.active());
  await p.start();
  const { a, b } = await page.evaluate(async () => (await (await fetch('/api/lessons')).json()).config.rectangle.problems[0]);
  assert.equal(await page.locator('.calc-toggle').count(), 2);
  const box = page.locator('[data-calc="5"]'); await box.locator('.calc-toggle').click();
  for (let i = 1; i <= b; i++) {
    assert.equal(await box.locator('.calc-sum').innerText(), Array(i).fill(a).join(' + ') + (i > 1 ? ' = ' + a*i : ''));
    if (i < b) { assert.ok(!(await box.innerText()).includes(String(a*b))); await box.locator('[data-add]').click(); }
  }
  assert.ok(await box.locator('[data-add]').isDisabled());
  for (let i = 0; i < 4; i++) await page.click('#stuck5');
  await page.click('[data-stuck-pick="teacher"]');
  await p.choose('formula','product'); await page.fill('#a',String(a)); await page.fill('#b',String(b)); await page.fill('#total',String(a*b));
  await p.check(); await p.next(); await p.choose('unit','cm2'); await p.check(); await finish40(p);
  const records = await read40(page);
  assert.deepEqual(records.filter(r => r.event === '計算輔助').map(r => r.aid), Array(b).fill('add'));
  assert.equal(records.find(r => r.event === '整題完成').askTeacher, 1);
  await page.waitForFunction(async () => (await (await fetch('/api/teacher/research?student=T03-S04')).json()).events.some(r => r.sheet === '每題摘要' && r.askTeacher === 1));
  assert.deepEqual(p.errors, []); await page.context().close();
  const q = await student('rectangle', { flow: 'three', calcAid: 'times', buddy: false }); await q.start();
  await q.page.click('[data-calc="4"] .calc-toggle');
  assert.equal(await q.page.locator('.times-table tbody tr').count(), 9);
  assert.deepEqual(await q.page.locator('.times-table .related th').allTextContents(), [String(a)]);
  assert.deepEqual(q.errors, []); await q.page.context().close();
});

test('第 40 版：單位圖示不改朗讀、無障礙名稱和紀錄，先判斷與外掛都使用', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { judgeFirst: true, buddy: false }), { page } = p;
  await p.start();
  const unit = page.locator('[data-choice-group="unitFirst"]');
  assert.ok(await unit.getByRole('button', { name: '公分', exact: true }).locator('svg[aria-hidden="true"] path').count());
  assert.ok(await unit.getByRole('button', { name: '平方公分', exact: true }).locator('svg[aria-hidden="true"] rect').count());
  await page.evaluate(() => {
    window.lines = []; speechSynthesis.speak = u => { window.lines.push(u.text); queueMicrotask(() => u.onend?.()); };
    document.querySelector('.unit-icon').innerHTML += '<title>不能唸的圖示</title>';
  });
  await page.click('#read'); const lines = await page.evaluate(() => window.lines);
  assert.ok(lines.includes('平方公分') && lines.includes('公分')); assert.doesNotMatch(lines.join(''), /圖示/);
  await p.choose('target','inside'); await p.choose('unitFirst','cm');
  assert.ok((await read40(page)).some(r => r.event === '步驟檢核' && r.choice.includes('公分') && !r.choice.includes('圖示')));
  assert.deepEqual(p.errors, []); await page.context().close();
  const q = await act('squareMeter', { mode: 'demo' }); await q.page.click('#demo0'); await q.next();
  assert.equal(await q.page.locator('.choice .unit-icon rect').count(), 6);
  assert.deepEqual(q.errors, []); await q.page.context().close();
});

test('第 40 版：表面積和分數預設不新增計算按鈕、圖示或自動示範', { skip: skip || !distReady }, async () => {
  for (const [id,map] of [['cuboid',SURFACE_MAP],['frRead',FRAC_MAP(['frRead'])]]) {
    const p = await act(id, map);
    assert.ok(await p.page.$('#check')); assert.ok(await p.page.$('#stuck0'));
    assert.equal(await p.page.$('.calc-toggle,.unit-icon,.video-slot,.mode-demo'), null);
    await p.page.click('#stuck0'); assert.ok(await p.page.$('[data-stuck-pick="hint"]'));
    assert.deepEqual(p.errors, []); await p.page.context().close();
  }
});

// 第 40 版：瀏覽器中的可控語音，逐句記下示範與自動讀題是否同時播放。
function voice40() {
  window.lines40 = []; window.overlap40 = 0; window.cancel40 = 0;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  speechSynthesis.getVoices = () => [{ lang: 'zh-TW', name: '測試中文' }];
  speechSynthesis.cancel = () => { if (window.playing40) window.cancel40++; window.playing40 = null; };
  speechSynthesis.speak = u => {
    if (window.playing40) window.overlap40++;
    window.playing40 = u;
    const demo = !!document.querySelector('[data-auto-playing]');
    window.lines40.push({ text: u.text, demo, lang: u.voice.lang });
    if (demo) setTimeout(() => { if (window.playing40 === u) { window.playing40 = null; u.onend?.(); } }, 35);
  };
}
test('第 40 版：輕度智能障礙建議全部開啟，先播示範再朗讀，選項不唸、按鈕停止', { skip: skip || !distReady }, async () => {
  await setup(); const teacher = await browser.newPage(); await teacher.goto(base + '/teacher.html');
  const mid = await teacher.evaluate(() => window.learningFlow.PROFILES.mid.settings); await teacher.close();
  const p = await student('rectangle', mid, undefined, { init: voice40 }), { page } = p;
  await p.start(); await page.waitForSelector('.sd-end:not([hidden])');
  await page.waitForFunction(() => window.lines40.some(l => !l.demo));
  const data = await page.evaluate(() => {
    const clean = sel => { const el = document.querySelector(sel).cloneNode(true); el.querySelectorAll('rt,.say').forEach(e => e.remove()); return el.textContent.trim(); };
    return [window.lines40,window.overlap40,window.cancel40,window.speech.fix(clean('.lesson-prompt') + ' ' + clean('.answer legend'))];
  });
  const [lines,overlap,cancelled,expected] = data;
  assert.ok(lines.length > 1 && lines.slice(0,-1).every(l => l.demo && l.lang === 'zh-TW'));
  assert.deepEqual(lines.at(-1), { text: expected, demo: false, lang: 'zh-TW' });
  assert.equal(overlap,0); assert.equal(cancelled,0);
  await p.choose('target','inside');
  assert.equal(await page.evaluate(() => window.cancel40),1);
  assert.equal(await page.isVisible('.cue'),false);
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版：自動讀題只在換步時唸，沒有中文語音不唸，挑戰題只唸題幹', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { autoRead: true, simple: true, buddy: false, fading: false }, undefined, { init: voice40 }), { page } = p;
  await p.start(); assert.equal(await page.evaluate(() => lines40.length),1);
  await page.click('#stuck0'); assert.equal(await page.evaluate(() => lines40.length),1);
  await p.choose('target','inside'); await p.check(); await p.next();
  assert.equal(await page.evaluate(() => lines40.length),2);
  assert.deepEqual(p.errors, []); await page.context().close();
  const q = await student('square', { autoRead: true, buddy: false }, undefined, { init: voice40 });
  await q.page.evaluate(() => { speechSynthesis.getVoices = () => [{ lang:'en-US',name:'English' }]; });
  await q.start(); assert.equal(await q.page.evaluate(() => lines40.length),0); await q.page.context().close();
  await publish({ autoRead: true, lessonGoal: 2, paperLast: 2, calcAid: 'add' });
  const r = await browser.newPage(); await r.addInitScript(voice40); await r.goto(base + '/seven.html?a=square'); await r.waitForSelector('#paper');
  assert.deepEqual(await r.evaluate(() => lines40.map(l => l.text)), [await r.evaluate(() => speech.fix(document.querySelector('.lesson-prompt').firstChild.textContent))]);
  await r.click('.calc-toggle'); assert.equal(await r.evaluate(() => window.cancel40),1);
  await write40(r,1,'cm'); assert.ok((await read40(r)).find(x => x.event === '獨立作答').aidUsed);
  await r.close();
});

test('第 40 版：紙本連加按邊、按 L 形逐排算，找邊長不能提前顯示未知數', { skip: skip || !distReady }, async () => {
  await setup(); const page = await browser.newPage();
  const open = async (id, difficulty, calcAid = 'add') => {
    await publish({ difficulty, calcAid, lessonGoal:2, paperLast:2, buddy:false });
    await page.goto(base + '/seven.html?a=' + id); await page.waitForSelector('#paper');
    assert.equal(await page.locator('#paper .unit-icon').count(),2);
    await page.click('.calc-toggle');
    return page.evaluate(() => JSON.parse(sessionStorage.getItem('area-run-v40')).paper.problem);
  };
  const { size: [a,b] } = await open('perimeter','standard');
  assert.equal(await page.locator('.calc-sides span').count(),4);
  for (let i = 0; i < 3; i++) { assert.ok(!(await page.innerText('.calc-body')).includes(String(2*(a+b)))); await page.click('[data-add]'); }
  assert.equal(await page.innerText('.calc-sum'), [a,b,a,b].join(' + ') + ' = ' + 2*(a+b));
  const { W,H,cw,ch } = await open('composite','standard');
  for (let i=1; i<H; i++) await page.click('[data-add]');
  assert.equal(await page.innerText('.calc-sum'), [...Array(ch).fill(W-cw),...Array(H-ch).fill(W)].join(' + ') + ' = ' + (W*H-cw*ch));
  const rect = await open('inverse','standard');
  assert.equal(await page.innerText('.calc-sum'),String(rect.a)); assert.match(await page.innerText('.calc-body'),new RegExp(String(rect.area)));
  const sq = await open('inverse','challenge');
  assert.equal(await page.innerText('.calc-sum'),'1'); assert.ok(!(await page.innerText('.calc-sum')).includes(String(sq.b)));
  await open('inverse','challenge','times'); assert.equal(await page.locator('.related').count(),0);
  await page.click('[data-row="2"]'); assert.deepEqual(await page.locator('.related th').allTextContents(),['2']);
  await page.close();
});

test('第 40 版：複合圖形用自己填的長寬連加，分塊後才合計，混合題依題意選加法', { skip: skip || !distReady }, async () => {
  const p = await act('composite', { difficulty: 'standard', calcAid: 'add', buddy: false, fading: false }), { page } = p;
  await p.choose('cut','v'); await p.check(); await p.next();
  for (const [i,b] of [[0,5],[1,3]]) {
    await page.click('.calc-toggle'); assert.equal(await page.$('.calc-sum'),null);
    await page.fill('#l'+i,'3'); await page.fill('#w'+i,String(b));
    assert.equal(await p.text('.calc-sum'),'3');
    for (let j=1; j<b; j++) await page.click('[data-add]');
    assert.ok((await p.text('.calc-sum')).endsWith(' = ' + 3*b));
    await page.fill('#a'+i,String(3*b)); await p.check(); await p.next();
  }
  await page.click('.calc-toggle'); assert.equal(await p.text('.calc-sum'),'15');
  await page.click('[data-add]'); assert.equal(await p.text('.calc-sum'),'15 + 9 = 24');
  assert.deepEqual(p.errors, []); await page.context().close();
  const q = await act('mixAP', { calcAid: 'add' });
  const per = /周長|一圈/.test(await q.text('.lesson-prompt'));
  await q.choose('judge', per ? 'per' : 'area'); await q.check(); await q.next(); await q.page.click('.calc-toggle');
  assert.equal(await q.text('[data-add]'),per ? '再加一條邊' : '再加一排');
  assert.deepEqual(q.errors, []); await q.page.context().close();
});

// ---------- 第 40 版第 1 輪複測修正 ----------
test('第 40 版複測：示範沒播完就答錯，先重播示範，第二次後才提供請老師', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { video: 'hint', leastPrompt: true, buddy: false, fading: false }), { page } = p;
  await p.start(); for (let i = 0; i < 4; i++) await page.click('#stuck0');
  await page.waitForSelector('#videoSlot0 .sd-play'); await p.choose('target', 'border'); await p.check();
  await page.click('#stuck0'); assert.equal(await page.$('[data-stuck-pick="teacher"]'), null, '示範沒播完，不跳到請老師');
  await page.waitForSelector('#videoSlot0 .sd-play');
  await page.click('#stuck0'); assert.ok(await page.$('[data-stuck-pick="teacher"]'), '示範開過兩次，提供請老師');
  assert.deepEqual((await read40(page)).filter(r => r.event === '卡住時選擇').map(r => r.ladder), [1, 2, 3, 4, 4, 5]);
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版複測：再做一次這題保留原題、不多算題數，挑戰與複習不會插進來', { skip: skip || !distReady }, async () => {
  const p = await student('mixAP', { lessonGoal: 3, paperLast: 2, mixReview: 2, buddy: false, fading: false, __map: { assigned: ['tile', 'perimeter', 'mixAP'] } }), { page } = p;
  const prompt = () => page.$eval('.lesson-prompt', el => { const c = el.cloneNode(true); c.querySelectorAll('rt,.say').forEach(x => x.remove()); return c.textContent; });
  const solve = async () => {
    const q = await prompt(), per = /周長|一圈/.test(q), [a, b = a] = q.match(/\d+/g).map(Number), scale = q.includes('公尺') ? 'm' : 'cm';
    await p.choose('judge', per ? 'per' : 'area'); await p.check(); await p.next();
    await p.choose('formula', per ? 'sum' : 'area'); await page.fill('#answer', String(per ? 2 * (a + b) : a * b)); await p.check(); await p.next();
    await p.choose('unit', per ? scale : scale + '2'); await p.check(); await p.next(); return q;
  };
  await p.start(); const first = await solve();
  await p.choose('reason', 'alone'); await p.choose('nextMethod', 'mark'); await page.click('#retry');
  assert.equal(await page.$('#paper'), null); await p.start(); assert.equal(await solve(), first, '重做是同一題');
  await finish40(p); await page.waitForSelector('#paper[data-review="false"]');
  assert.match(await page.$eval('.lesson-goal', e => { const c = e.cloneNode(true); c.querySelectorAll('rt,.say').forEach(x => x.remove()); return c.textContent; }), /第 2／3/);
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版複測：周長與面積示範不會切斷自己的開場句', { skip: skip || !distReady }, async () => {
  const { page } = await act('perimeter', { video: 'always' });
  const cuts = await page.evaluate(async () => {
    let now = null, cut = [];
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    speechSynthesis.getVoices = () => [{ lang: 'zh-TW', name: '測試中文' }];
    speechSynthesis.cancel = () => { if (now) { cut.push(now.text); now = null; } };
    speechSynthesis.speak = u => { if (now) cut.push(now.text); now = u; setTimeout(() => { if (now === u) { now = null; u.onend?.(); } }, 700); };
    const run = (id, step) => new Promise(done => {
      const host = document.createElement('div'); document.body.append(host);
      const scenes = areaActs.demoScenes(areaActs.get(id), step, 'easy', {}, null);
      stepDemo.mount(host, { type: id, step, settings: {}, dims: [3, 2], scenes, onEvent: e => { if (e === 'end') { host.remove(); done(); } } }).play();
    });
    await run('perimeter', 1); await run('perimeter', 2); await run('samePerimeter', 2);
    return cut;
  });
  assert.deepEqual(cuts, []); await page.context().close();
});

test('第 40 版複測：老師影片不能自動播放時，提示自己按，朗讀不會一直等', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { demoFirst: true, autoRead: true, video: 'always', buddy: false, fading: false }, undefined, { init: voice40 }), { page } = p;
  await page.route('**/api/lessons*', async route => { const r = await route.fetch(), d = await r.json(); d.config.rectangle.videos = { 0: 'blocked-demo' }; await route.fulfill({ response: r, json: d }); });
  await page.reload(); await page.waitForSelector('#start');
  await page.evaluate(() => {
    window.areaVideoSrc = async () => 'data:video/mp4;base64,AAAA';
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'));
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, set() {}, get() { return ''; } });
  });
  await p.start(); await page.waitForSelector('.video-blocked');
  assert.equal(await page.$('[data-auto-playing]'), null); await page.waitForFunction(() => window.lines40.length === 1);
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版複測：只開精簡畫面時保留原有說明，加開自動朗讀才再精簡', { skip: skip || !distReady }, async () => {
  for (const autoRead of [false, true]) {
    const p = await student('square', { simple: true, autoRead, buddy: false, fading: false }), { page } = p;
    await p.start();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('area-simple')), autoRead);
    assert.equal(await page.locator('.lock-reason:visible').count() > 0, !autoRead);
    await page.context().close();
  }
});

test('第 40 版複測：3-2 先判斷後改問要找什麼；手機上 2-3 兩圖上下排；教師頁先說明題目組合', { skip: skip || !distReady }, async () => {
  const { page } = await act('inverse', { judgeFirst: true });
  const legends = await page.$$eval('.answer legend', xs => xs.map(x => { const c = x.cloneNode(true); c.querySelectorAll('rt,.say').forEach(e => e.remove()); return c.textContent; }));
  assert.deepEqual(legends, ['題目已經告訴你什麼？', '答案的單位是？', '接下來要找什麼？']);
  const boxes = async width => { await page.setViewportSize({ width, height: 844 }); return page.evaluate(() => {
    const d = document.createElement('div'); d.style.width = '340px'; document.body.append(d);
    const pl = areaActs.get('samePerimeter'), problem = pl.makeProblem('challenge', 2);
    d.innerHTML = pl.steps[1].figure({ problem, state: {}, hint: () => 1 });
    const svg = d.querySelector('svg').getBoundingClientRect(), r = [0, 1].map(i => d.querySelector('.per-' + i).getBoundingClientRect());
    const inside = [...d.querySelectorAll('text')].every(t => { const b = t.getBoundingClientRect(); return b.left >= svg.left && b.right <= svg.right && b.top >= svg.top && b.bottom <= svg.bottom; });
    const out = { stacked: r[1].top >= r[0].bottom, beside: r[1].left >= r[0].right, inside, size: d.querySelector('.ac-len').getBoundingClientRect().height }; d.remove(); return out; }); };
  const wide = await boxes(1024), phone = await boxes(390);
  assert.ok(wide.beside && wide.inside && phone.stacked && phone.inside); assert.ok(phone.size > wide.size * 1.2, '手機標籤變大');
  const plans = await page.evaluate(() => [[5, 2], [3, 2], [3, 1], [0, 2]].map(([g, paperLast]) => learningFlow.aidPlan(g, { paperLast, mixReview: 2, modeLadder: true })));
  assert.match(plans[0], /一般題 3 題、自己挑戰 2 題，另外複習最多 1 題。$/); assert.match(plans[1], /一般題 2 題、自己挑戰 1 題.*最多 1 題。學生不會練到「自己做」/);
  assert.match(plans[2], /一般題 2 題.*最多 1 題。學生不會練到「自己做」/); assert.equal(plans[3], '');
  await page.context().close();
  const teacher = await browser.newPage(); await teacher.goto(base + '/teacher.html'); await teacher.waitForSelector('#aidPlan', { state: 'attached' });
  await teacher.click('[data-profile="mid"]'); assert.match(await teacher.textContent('#aidPlan'), /這次 5 題：一般題 3 題/);
  await teacher.evaluate(() => { const g = document.querySelector('#lessonGoal'); g.value = '3'; g.dispatchEvent(new Event('change', { bubbles: true })); });
  assert.match(await teacher.textContent('#aidPlan'), /這次 3 題：一般題 2 題、自己挑戰 1 題/); await teacher.close();
});

// ---------- 第 40 版第 2 輪複測修正 ----------
const plain40 = (page, sel) => page.$eval(sel, el => { const c = el.cloneNode(true); c.querySelectorAll('rt,.say').forEach(x => x.remove()); return c.textContent; });
async function showAll40(p) { for (let j = 0; j < 3; j++) { await p.page.click('#demo' + j); await p.next(); } }
async function retry40(p) { await p.choose('reason', 'alone'); await p.choose('nextMethod', 'mark'); await p.page.click('#retry'); }

test('第 40 版第 2 輪：重做老師示範題仍是示範、第幾題不變，看示範不算學生答對', { skip: skip || !distReady }, async () => {
  const p = await student('mixAP', { lessonGoal: 2, paperLast: 2, mixReview: 0, modeLadder: true, buddy: false, fading: false }), { page } = p;
  await p.start('mark', 'g3'); const first = await plain40(page, '.lesson-prompt');
  for (let i = 0; i < 2; i++) {
    await showAll40(p);
    assert.match(await page.$eval('#app', e => e.textContent.replace(/\s/g, '')), /你看完老師的示範了/);
    await retry40(p); assert.equal(await page.$('#restDialog[open], #lessonSummary'), null, '同一題重做不算完成兩題');
    assert.ok(await page.$('.mode-demo'), '重做第 1 題仍是老師示範');
    await p.start('mark', 'g3'); assert.equal(await plain40(page, '.lesson-prompt'), first);
  }
  await showAll40(p); await finish40(p); await p.start('mark', 'g3'); assert.ok(await page.$('.mode-together'), '換第 2 題才是一起做');
  const done = (await read40(page)).filter(r => r.event === '整題完成');
  assert.deepEqual(done.map(r => [r.mode, !!r.again, r.watched, r.steps, r.firstTry, r.goalMet, r.badges]), [['demo', true, true, 0, 0, false, ['done']], ['demo', true, true, 0, 0, false, ['done']], ['demo', false, true, 0, 0, false, ['done']]]);
  await page.goto(base + '/portal.html'); await page.goto(base + '/seven.html?shape=mixAP'); await page.waitForSelector('#start'); assert.ok(await page.$('.mode-together'), '離開再回來，依不同題目還原階段');
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 40 版第 2 輪：題目組合說明分辨沒有挑戰題的活動與 BC 階段', { skip: skip || !distReady }, async () => {
  await setup(); await publish({}); const page = await browser.newPage(); await page.goto(base + '/teacher.html'); await page.waitForSelector('#aidPlan', { state: 'attached' });
  await page.click('[data-profile="mid"]'); await page.selectOption('#shape', 'compare');
  assert.match(await page.textContent('#aidPlan'), /^這個活動沒有自己挑戰題。這次 5 題：一般題 5 題、自己挑戰 0 題/);
  await page.selectOption('#shape', 'mixAP'); assert.match(await page.textContent('#aidPlan'), /^這次 5 題：一般題 3 題、自己挑戰 2 題.*研究 BC 階段/);
  const bc = await page.evaluate(() => [3, 2].map(g => learningFlow.aidPlan(g, { paperLast: 2, mixReview: 2, modeLadder: true }, { bc: true })));
  assert.match(bc[0], /一般題 1 題、自己挑戰 2 題，另外複習最多 0 題/); assert.doesNotMatch(bc[0], /一起做/); assert.match(bc[1], /一般題 0 題.*不會練到小老師/);
  await page.close();
});

test('第 40 版第 2 輪：三種字級的示範手指都沿著邊走', { skip: skip || !distReady }, async () => {
  for (const textSize of ['normal', 'large', 'xlarge']) {
    const p = await student('samePerimeter', { textSize, video: 'always', difficulty: 'challenge', buddy: false }, { width: 390, height: 844 }), { page } = p;
    const far = await page.evaluate(async () => {
      const host = document.createElement('div'); document.querySelector('#app').append(host); let worst = 0, seen = 0, ended = false;
      stepDemo.mount(host, { type: 'samePerimeter', step: 1, settings: {}, dims: [3, 2], scenes: areaActs.demoScenes(areaActs.get('samePerimeter'), 1, 'challenge', {}, null), onEvent: e => { if (e === 'end') ended = true; } }).play();
      const z = document.querySelector('#app').getBoundingClientRect().width / document.querySelector('#app').offsetWidth;
      const t0 = performance.now();
      while (!ended && performance.now() - t0 < 20000 && seen < 60) {
        await new Promise(r => setTimeout(r, 50));
        const f = host.querySelector('.sd-finger'), on = [...host.querySelectorAll('.ac-side.on')].at(-1); if (!on || !f.classList.contains('show')) continue;
        const a = f.getBoundingClientRect(), x = a.left + 10 * z, y = a.top + 4 * z, g = on.closest('g').getBoundingClientRect();
        const boxes = [...on.closest('g').querySelectorAll('.ac-side')].map(e => e.getBoundingClientRect());
        worst = Math.max(worst, Math.min(...boxes.map(b => Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom))))); seen++;
      }
      return [worst, seen];
    });
    assert.ok(far[1] > 10, '有量到手指'); assert.ok(far[0] < 8, `${textSize} 手指離邊 ${far[0]} px`);
    await page.context().close();
  }
});

test('第 40 版第 2 輪：第一步答案不會蓋掉學習目標；影片自己按播放後拿掉提示', { skip: skip || !distReady }, async () => {
  // publish() 只改已經有的活動設定；空的資料庫要先建立 arMat，這項測試單獨跑才會套用。
  await setup(); const seed = await browser.newPage(); await seed.goto(base + '/teacher.html');
  assert.equal(await seed.evaluate(async () => { const r = await (await fetch('/api/teacher/lessons')).json(), c = r.draft || r.published; c.activities = c.activities || {}; c.activities.arMat = c.activities.arMat || { settings: learningFlow.settings({}) }; return (await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'draft', config: c }) })).status; }), 200); await seed.close();
  const p = await act('arMat', { mode: 'demo', buddy: false }), { page } = p;
  for (let j = 0; j < 5; j++) { await page.click('#demo' + j); await p.next(); }
  assert.equal(await page.$('[data-choice="selfMet"]'), null, '不限目標就不問有沒有達到');
  await finish40(p); const done = (await read40(page)).find(r => r.event === '整題完成'); assert.equal(done.goal, 'any'); assert.equal(done.goalMet, true);
  assert.deepEqual(p.errors, []); await page.context().close();
  const q = await student('rectangle', { demoFirst: true, video: 'always', buddy: false, fading: false }), v = q.page;
  await v.route('**/api/lessons*', async route => { const r = await route.fetch(), d = await r.json(); d.config.rectangle.videos = { 0: 'blocked-demo' }; await route.fulfill({ response: r, json: d }); });
  await v.reload(); await v.waitForSelector('#start');
  await v.evaluate(() => { window.areaVideoSrc = async () => 'data:video/mp4;base64,AAAA'; HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('blocked', 'NotAllowedError')); Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, set() {}, get() { return ''; } }); });
  await q.start(); await v.waitForSelector('.video-blocked'); await v.$eval('.teacher-video video', e => e.dispatchEvent(new Event('play')));
  assert.equal(await v.$('.video-blocked'), null); await v.context().close();
});

// ---------- 第 40 版第 3 輪複測修正 ----------
test('第 40 版第 3 輪：只開分階段時重做不會提前做完；CSV 分得出重做和只看示範', { skip: skip || !distReady }, async () => {
  for (const [shape, extra] of [['mixAP', { paperLast: 0 }], ['compare', { paperLast: 2 }]]) {
    const p = await student(shape, { lessonGoal: 2, mixReview: 0, modeLadder: true, buddy: false, fading: false, ...extra }), { page } = p;
    const showAll = async () => { while (await page.$('#next')) { if (await page.$('[id^="demo"]')) await page.click('[id^="demo"]'); await p.next(); } };
    await p.start();
    for (let i = 0; i < 2; i++) { await showAll(); await retry40(p); assert.equal(await page.$('#restDialog[open], #lessonSummary'), null, shape + ' 重做不算做完 2 題'); assert.ok(await page.$('.mode-demo')); await p.start(); }
    await showAll(); await finish40(p); assert.ok(await page.$('.mode-together'), shape + ' 下一題才一起做');
    if (shape === 'mixAP') {
      await page.click('#teacher');
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
      const rows = fs.readFileSync(await d.path(), 'utf8').split('\r\n').map(l => l.replace(/^\uFEFF/, '').slice(1, -1).split('","'));
      assert.deepEqual(rows.filter(r => r[4] === '整題完成').map(r => r.slice(-2)), [['是', '是'], ['是', '是'], ['否', '是']]);
      assert.deepEqual(rows.find(r => r[4] === '看示範').slice(-2), ['', '']);
    }
    assert.deepEqual(p.errors, []); await page.context().close();
  }
});

test('第 40 版第 3 輪：換目標種類要重新問；答錯後由老師做完，不說現在會了；沒有挑戰題的說明不消失', { skip: skip || !distReady }, async () => {
  const p = await student('mixAP', { goalKind: 'hints', srlAsk: 'first', lessonGoal: 3, modeLadder: true, judgeFirst: true, buddy: false, fading: false }), { page } = p;
  await p.start('mark', 'g0');
  const right = await page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).length);
  assert.ok(right > 0);
  await page.click('.activity [data-choice] >> nth=0'); await p.check();
  if (await page.$eval('#next', b => !b.disabled && !b.getAttribute('aria-disabled')).catch(() => false) && await page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).some(r => r.event === '步驟檢核' && r.correct))) { await page.click('.activity [data-choice] >> nth=1'); await p.check(); }
  const missed = await page.evaluate(() => JSON.parse(sessionStorage.getItem('area-records-v16')).some(r => r.event === '步驟檢核' && !r.correct));
  while (await page.$('#next')) { if (await page.$('[id^="demo"]')) await page.click('[id^="demo"]'); await p.next(); }
  const text = await page.$eval('#app', e => { const c = e.cloneNode(true); c.querySelectorAll('rt,.say').forEach(x => x.remove()); return c.textContent; });
  if (missed) { assert.match(text, /看過老師怎麼做了，下次自己試試看/); assert.doesNotMatch(text, /現在會了/); }
  await page.evaluate(() => sessionStorage.removeItem('area-draft-v28'));
  await publish({ goalKind: 'firstTry', srlAsk: 'first', modeLadder: false, buddy: false, fading: false });
  await page.goto(base + '/portal.html'); await page.goto(base + '/seven.html?shape=mixAP'); await page.waitForSelector('#start');
  assert.ok(await page.$('[data-choice="goal"][data-value="all"]'), '目標種類換了，要重新問');
  await page.context().close(); assert.ok(missed, '有測到答錯的情形');
  const t = await browser.newPage(); await t.goto(base + '/teacher.html'); await t.waitForSelector('#aidPlan', { state: 'attached' });
  const plan = await t.evaluate(() => [learningFlow.aidPlan(3, { paperLast: 2, mixReview: 0, modeLadder: true }, { paper: false }), learningFlow.aidPlan(3, { paperLast: 0, mixReview: 0, modeLadder: true }, { paper: false })]);
  assert.match(plan[0], /這個活動沒有自己挑戰題。這次 3 題：一般題 3 題、自己挑戰 0 題/); assert.equal(plan[1], ''); await t.close();
});

// ---------- 小老師小方修正版（前導研究前的模擬走查） ----------
let tutorNo = 8;   // 每次用不同學生：同一位學生的紀錄會讓階段自動升降
async function tutorStudent(shape, stage, settings = {}, opts = {}, ready = '#tutorBubble [data-tutor]') {
  const n = ++tutorNo, teacher = n > 20 ? 'T03' : 'T04', num = String(n > 20 ? n - 10 : n).padStart(2, '0'), code = `${teacher}-S${num}`;
  const p = await student(shape, { buddyVoice: false, buddy: false, __research: { url: '', key: '', teachers: 4, students: 20, server: true }, ...settings }, undefined, opts);
  await p.page.evaluate(async participant => { await fetch('/api/study/phases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'student', participant, phase: 'BC' }) }); }, code);
  await tutorEnv.DB.prepare('INSERT OR REPLACE INTO tutor_stages (workspace,student,act,stage,since_session,evaluated_through,updated_at) VALUES (?,?,?,?,?,?,?)').bind('main', code, shape, stage, 0, 0, Date.now()).run();
  if (opts.track) await p.page.evaluate(async ([participant, phase]) => { await fetch('/api/study/phases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'track', participant, phase }) }); }, [code, opts.track]);
  await pickWho(p.page, { teacher, num }); await p.page.waitForSelector('#tutorStage'); if (await p.page.$('#pSkip')) await p.page.click('#pSkip'); await p.start(opts.method); await p.page.waitForSelector(ready);
  return { ...p, code };
}
test('小老師小方：停頓提醒不會蓋掉選項，學生還是可以往下做', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('rectangle', 'demo', {}, { clock: true }), { page } = p;
  const names = () => page.$$eval('#tutorBubble [data-tutor]', bs => bs.map(b => b.innerText)), before = await names();
  for (let i = 0; i < 13; i++) await page.clock.runFor(1000);
  assert.deepEqual(await names(), before, '選項還在，順序不變');
  await page.click('#tutorBubble [data-tutor]'); assert.equal(await page.$eval('[data-demo]', b => b.disabled), false);
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師小方：不蓋住作答區；題末對照寫選項的文字，不寫程式代號', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('mixAP', 'guided'), { page } = p;
  const clear = async () => assert.deepEqual(await page.evaluate(() => { const t = document.querySelector('#tutor').getBoundingClientRect(); return [...document.querySelectorAll('.activity [data-choice], .activity input, #check, #next')].filter(e => { const r = e.getBoundingClientRect(); return e.offsetParent && r.left < t.right && t.left < r.right && r.top < t.bottom && t.top < r.bottom; }).length; }), 0);
  const q = await p.text('.lesson-prompt'), per = /周長|一圈/.test(q), [a, b = a] = q.match(/\d+/g).map(Number), sc = q.includes('公尺') ? 'm' : 'cm';
  await clear(); await p.choose('judge', per ? 'area' : 'per'); await p.check(); await p.choose('judge', per ? 'per' : 'area'); await p.check(); await p.next();
  await clear(); await p.choose('formula', per ? 'sum' : 'area'); await page.fill('#answer', String(per ? 2 * (a + b) : a * b)); await p.check(); await p.next();
  await clear(); await p.choose('unit', per ? sc : sc + '2'); await p.check(); await p.next();
  await p.choose('reason', 'alone'); await p.choose('nextMethod', 'mark'); await page.click('#new'); await page.waitForSelector('#tutorCompare[open]');
  const cells = await page.$$eval('#tutorCompare tbody td:nth-child(2), #tutorCompare tbody td:nth-child(3)', l => l.map(x => x.innerText));
  assert.equal(cells.length, 6); for (const c of cells) assert.doesNotMatch(c, /[a-z]/i, c);
  assert.notEqual(cells[0], cells[1], '第一次答錯的那一步，兩邊不同'); assert.match(cells[4], /公/);
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師小方：等題目念完才開口，不打斷朗讀；挑戰題時不出現', { skip: skip || !distReady }, async () => {
  const init = `(() => { let cur = null, q = []; window.__cut = []; window.__said = []; const pump = () => { if (cur || !q.length) return; const u = q.shift(); window.__said.push(u.text); cur = { u, h: setTimeout(() => { cur = null; u.onend && u.onend({}); pump(); }, 1500) }; };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { get speaking() { return !!cur; }, pending: false, paused: false, getVoices: () => [{ name: 'zh', lang: 'zh-TW', localService: true, default: true }], speak: u => { q.push(u); pump(); }, cancel: () => { q = []; if (cur) { clearTimeout(cur.h); window.__cut.push(cur.u.text); const u = cur.u; cur = null; u.onerror && u.onerror({ error: 'canceled' }); } }, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {} } });
    window.SpeechSynthesisUtterance = function (t) { this.text = t; }; })()`;
  const p = await tutorStudent('mixAP', 'guided', { autoRead: true }, { init }), { page } = p;
  await page.waitForFunction(() => window.__said.some(t => /你要先做什麼/.test(t)));
  const said = await page.evaluate(() => window.__said), i = said.findIndex(t => /你要先做什麼/.test(t));
  assert.ok(i > 0, '題目先念，小方後念'); assert.deepEqual(await page.evaluate(() => window.__cut), []);
  assert.deepEqual(p.errors, []); await page.context().close();
});
const mixKey = async p => { const q = await p.page.$eval('.lesson-prompt', e => { const c = e.cloneNode(true); c.querySelectorAll('rt,.say').forEach(x => x.remove()); return c.textContent; }), per = /周長|一圈/.test(q), [a, b = a] = q.match(/\d+/g).map(Number), sc = q.includes('公尺') ? 'm' : 'cm'; return { judge: per ? 'per' : 'area', bad: per ? 'area' : 'per', formula: per ? 'sum' : 'area', answer: String(per ? 2 * (a + b) : a * b), unit: per ? sc : sc + '2' }; };
test('小老師小方：做到一半重新整理，題末對照仍有每一步，第一次答錯的不會被當成全對', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('mixAP', 'guided'), { page } = p, k = await mixKey(p);
  await p.choose('judge', k.bad); await p.check(); await p.choose('judge', k.judge); await p.check(); await p.next();
  await p.choose('formula', k.formula); await page.fill('#answer', k.answer); await p.check(); await p.next();
  await page.reload(); await page.waitForSelector('[data-choice="unit"]');
  await p.choose('unit', k.unit); await p.check(); await p.next();
  await p.choose('reason', 'alone'); await p.choose('nextMethod', 'mark'); await page.click('#new'); await page.waitForSelector('#tutorCompare[open]');
  assert.equal(await page.$$eval('#tutorCompare tbody tr', l => l.length), 3); await page.click('#tutorCompareDone');
  await page.$eval('#researchFlush', b => b.click()); await page.waitForTimeout(500);
  const ev = await page.evaluate(async c => (await (await fetch('/api/teacher/research?student=' + c)).json()).events.filter(r => r.event === '題末對照').map(r => JSON.parse(r.detail)), p.code);
  assert.deepEqual(ev.at(-1).different, [1]);
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師小方：動手做的步驟也列在題末對照，不寫代號', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('conserve', 'guided', { leastPrompt: true }), { page } = p;
  await p.choose('guess', 'same'); await p.check(); await p.next();
  await page.click('#cutBtn'); await page.click('#moveBtn'); await p.check();
  const shown = await page.evaluate(() => { dispatchEvent(new Event('pagehide')); return JSON.parse(sessionStorage.getItem('area-run-v40')).shownText; });
  assert.equal(shown[0], '一樣大'); assert.equal(shown[1], '', '動作代號 yes 不當成答案文字，對照表會寫「做完了」');
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師小方：換學生後重新提問；按上一步時收起下一步的問題，回來再問；選項不因回饋移位', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('rectangle', 'demo'), { page } = p;
  await page.click('#tutorBubble [data-tutor]'); await page.click('[data-demo="0"]'); await page.waitForFunction(() => !document.querySelector('#next').classList.contains('locked')); await p.next();
  await page.waitForSelector('#tutorBubble [data-tutor]'); assert.equal(await page.$eval('[data-demo="1"]', b => b.disabled), true);
  await page.click('#back'); assert.equal(await page.$eval('#tutorBubble', b => b.hidden), true, '看上一步時不能先答下一步');
  await p.next(); assert.equal(await page.$eval('#tutorBubble', b => b.hidden), false); assert.equal(await page.$eval('[data-demo="1"]', b => b.disabled), true);
  // 換另一位學生做同一個活動，不重新整理
  await page.evaluate(async () => { await fetch('/api/study/phases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'student', participant: 'T04-S20', phase: 'BC' }) }); await fetch('/api/study/phases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'track', participant: 'T04-S20', phase: 'ai' }) }); });
  await tutorEnv.DB.prepare('INSERT OR REPLACE INTO tutor_stages (workspace,student,act,stage,since_session,evaluated_through,updated_at) VALUES (?,?,?,?,?,?,?)').bind('main', 'T04-S20', 'rectangle', 'guided', 0, 0, Date.now()).run();
  await page.click('#researchNext'); await page.click('#researchEndSkip'); await pickWho(page, { teacher: 'T04', num: '20' });
  await page.waitForFunction(() => /陪做/.test(document.querySelector('#tutorStage')?.innerText || '')); await p.start(); await page.waitForSelector('#tutorBubble:not([hidden]) [data-tutor]');
  const top = () => page.$$eval('#tutorBubble [data-tutor]', l => l.map(b => Math.round(b.getBoundingClientRect().top + scrollY))), before = await top();
  await page.route('**/api/tutor/line', async r => { await new Promise(x => setTimeout(x, 700)); await r.fulfill({ json: { text: '慢慢來，再看一次。', source: 'ai' } }); });
  await p.choose('target', 'border'); await p.check(); await page.waitForFunction(() => /慢慢來/.test(document.querySelector('.tutor-note')?.innerText || ''));
  assert.deepEqual(await top(), before, '回饋出現時選項不移位');
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師小方：晚回來的話不會跑到下一步', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('mixAP', 'guided', {}, { track: 'ai' }), { page } = p, k = await mixKey(p);
  await page.route('**/api/tutor/line', async r => { await new Promise(x => setTimeout(x, 1200)); await r.fulfill({ json: { text: '遲到的提示。', source: 'ai' } }); });
  await p.choose('judge', k.bad); await p.check(); await p.choose('judge', k.judge); await p.check(); await p.next(); await page.waitForTimeout(1600);
  assert.doesNotMatch(await p.text('#tutorBubble'), /遲到/); assert.match(await p.text('#tutorBubble'), /做什麼/);
  // 沒回答就按上一步再回來，還是會問
  await page.click('#back'); await p.next(); assert.ok(await page.$('#tutorBubble:not([hidden]) [data-tutor]'));
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('第 41 版：第二年研究管理：情境組檢查、教師名單、同步指派、計分總表；維持期名稱', { skip: skip || !distReady }, async () => {
  await setup();
  const ctx = await browser.newContext({ acceptDownloads: true }), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/study.html'); await page.waitForSelector('#y2Save', { state: 'attached' });
  assert.doesNotMatch(await page.innerText('body'), /追蹤期/);
  assert.equal(await page.locator('[data-phase-teacher="T04"] option[value=followup]').textContent(), '維持期');
  // 不符合條件：先列出原因，不會直接匯入
  await page.setInputFiles('#setFile', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...JSON.parse(fs.readFileSync(new URL('../scenarios/demo-set.json', import.meta.url), 'utf8')), id: 'y2bad' })) });
  await page.waitForSelector('#setForce'); assert.match(await page.innerText('#setPre'), /S5：在第 6 節觸發/);
  assert.equal(await page.evaluate(async () => (await (await fetch('/api/study/scenarios')).json()).sets.some(s => s.id === 'y2bad@1')), false);
  await page.setInputFiles('#setFile', fileURLToPath(new URL('../scenarios/demo-y2-set.json', import.meta.url)));
  await page.waitForFunction(() => /已匯入 demo-y2@1/.test(document.querySelector('#setMsg')?.textContent || '')); assert.match(await page.innerText('#setPre'), /符合正式探試的條件/);
  // 名單
  await page.waitForFunction(() => document.querySelector('[data-y2-role="T04"]')); await page.locator('#y2Section details').first().evaluate(d => { d.open = true; });
  await page.selectOption('[data-y2-role="T04"]', 'main'); await page.click('#y2Save');
  await page.waitForFunction(() => /沒有儲存/.test(document.querySelector('#y2Msg').textContent));
  await page.fill('[data-y2-order="T04"]', '1'); await page.selectOption('[data-y2-role="T05"]', 'standby'); await page.click('#y2Save');
  await page.waitForSelector('[data-y2-row="T05"]'); assert.match(await page.innerText('[data-y2-row="T04"]'), /先在上面設定研究階段/);
  for (const t of ['T04', 'T05']) { await page.selectOption(`[data-phase-teacher="${t}"]`, 'baseline'); await page.waitForFunction(x => new RegExp(`${x} 切換到 基線期`).test(document.querySelector('#phaseMsg').textContent), t); }
  await page.waitForFunction(() => document.querySelector('[data-y2-asg="T04"]')?.checked && document.querySelector('[data-y2-asg="T05"]')?.checked);
  // 選到不符合正式條件的情境組（前一個測試匯入的 demo@1）：不指派，改排別組
  if (await page.locator('[data-y2-set="T04"] option[value="demo@1"]').count()) {
    await page.selectOption('[data-y2-set="T04"]', 'demo@1'); await page.click('#y2Assign');
    await page.waitForFunction(() => /還沒有指派：demo@1 不符合/.test(document.querySelector('#y2Msg').textContent)); assert.equal(await page.locator('[data-y2-set="T04"] option[value="demo@1"]').count(), 0);
  }
  for (const t of ['T04', 'T05']) await page.selectOption(`[data-y2-set="${t}"]`, 'demo-y2@1');
  await page.fill('#y2Probe', 'P1'); await page.click('#y2Assign');
  await page.waitForFunction(() => /已指派 P1：T04、T05/.test(document.querySelector('#y2Msg').textContent)); assert.match(await page.innerText('[data-y2-row="T04"]'), /P1（0／35）/);
  // T04 做完整份：S1 觸發節次就對、S2 晚一節、S3 提早調整、S5 都維持 → 25%
  const tctx = await browser.newContext(), tp = await tctx.newPage(); await tp.goto(base + '/portal.html');
  const statuses = await tp.evaluate(async () => {
    const post = (u, b) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    await post('/api/test-login', { username: 'test', password: 'e2e-pass', teacher: 'T04' });
    const id = (await (await fetch('/api/scenario')).json()).assignments[0].id, change = { S1: { 3: { mode: 'demo' } }, S2: { 4: { support: 'faded' } }, S3: { 2: { mode: 'together' } } }, out = [];
    for (const s of ['S1', 'S2', 'S3', 'S4', 'S5']) for (let n = 1; n <= 7; n++) { const c = change[s]?.[n]; out.push((await post(`/api/scenario/${id}/decide`, { scenario: s, sessionNo: n, decision: c ? 'change' : 'keep', ...(c ? { changes: c } : {}), reason: 'other', shownAt: Date.now() - 5000, activeMs: 3000, totalMs: 6000, aiWaitMs: 0 })).status); }
    return out;
  });
  assert.ok(statuses.every(s => s === 200), JSON.stringify(statuses));
  await page.click('#y2Reload'); await page.waitForFunction(() => /已重新計算/.test(document.querySelector('#y2Msg').textContent));
  const text = await page.innerText('#y2Section'); assert.match(text, /25%（1／4）/); assert.match(text, /提早調整/); assert.match(text, /基線 1／6 點/); assert.match(text, /方向混淆表/);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#y2Csv')]); const csv = fs.readFileSync(await dl.path(), 'utf8');
  assert.match(csv, /"T04","P1","基線期","demo-y2@1"/); assert.match(csv, /"25","1","4","100","5","25","2","2","0.5"/);
  if (process.env.SHOT) { await page.setViewportSize({ width: 1200, height: 900 }); await page.locator('#y2Section').screenshot({ path: process.env.SHOT }); }
  assert.deepEqual(errors, []);
  await ctx.close(); await tctx.close();
});
test('小老師小方：長的話不推動下面的答案；先答錯再答對，晚到的「答錯」不蓋過「答對」；重新整理不重問', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('mixAP', 'guided', { textSize: 'xlarge', zhuyin: true }, { track: 'ai' }), { page } = p, k = await mixKey(p);
  await page.waitForTimeout(150); await page.click('#tutorBubble [data-tutor]'); await page.waitForTimeout(150);
  const top = () => page.$eval('.activity [data-choice="judge"]', b => { const r = b.getBoundingClientRect(); return Math.round(r.top + scrollY); });
  let slow = true; await page.route('**/api/tutor/line', async r => { const wrong = r.request().postDataJSON().event === 'wrong'; if (wrong && slow) await new Promise(x => setTimeout(x, 1500)); await r.fulfill({ json: { text: wrong ? '再看一次圖，想一想哪一邊是要沿著走一圈的邊喔。' : '答對的話。', source: 'ai' } }); });
  await p.choose('judge', k.bad); await p.check(); await p.choose('judge', k.judge); await p.check(); await page.waitForTimeout(1900);
  assert.match(await page.$eval('#tutorBubble', b => { const c = b.cloneNode(true); c.querySelectorAll('rt').forEach(x => x.remove()); return c.textContent; }), /對了，你做得很仔細/);
  await p.next(); await page.waitForSelector('#tutorBubble:not([hidden]) [data-tutor]'); await page.click('#tutorBubble [data-tutor]'); await page.reload(); await page.waitForSelector('[data-choice="formula"]'); await page.waitForTimeout(400);
  assert.equal(await page.$('#tutorBubble [data-tutor]'), null, '回答過的步驟重新整理後不再問');
  slow = false; await page.click('#back'); await page.waitForTimeout(150); const before = await top();
  await page.evaluate(() => window.areaTutor.wrong(0)); await page.waitForFunction(() => document.querySelector('.tutor-line')); await page.waitForTimeout(150);
  assert.ok(Math.abs(await top() - before) <= 1, `答案移動了 ${await top() - before}px`);
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師小方：找高先選對線、第一次長度填錯，題末對照要列為不一樣', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('parallelogram', 'guided'), { page } = p;
  await p.choose('target', 'inside'); await p.check(); await p.next();
  await page.click('#transform'); await page.click('#transform'); await p.choose('relation', 'same'); await p.check(); await p.next();
  const size = async (n, w) => (await page.$eval(`#figure${n} svg`, x => x.textContent)).match(new RegExp(w + ' (\\d+)'))[1];   // 前面的測試可能換過難度，數字從圖上讀
  await page.click('#revealBase'); const base1 = await size(2, '底'); await page.fill('#first', base1); await p.check(); await p.next();
  const line = await page.$$eval('#figure3 [data-line]', l => l.find(x => x.getAttribute('stroke') === '#c2410c').dataset.line);
  await p.choose('height', line); await p.check(); const high = await size(3, '高'), bad = String(Number(high) + 5); await page.fill('#second', bad); await p.check(); await page.fill('#second', high); await p.check(); await p.next();
  await p.choose('formula', 'product'); await page.fill('#a', base1); await page.fill('#b', high); await p.check(); await p.next();
  await page.fill('#total', String(base1 * high)); await p.check(); await p.next(); await p.choose('unit', 'cm2'); await p.check(); await p.next();
  await p.choose('reason', 'alone'); await p.choose('nextMethod', 'mark'); await page.click('#new'); await page.waitForSelector('#tutorCompare[open]');
  const row = await page.$$eval('#tutorCompare tbody tr', l => l.map(r => [...r.cells].slice(1, 3).map(c => c.innerText)));
  assert.equal(row.length, 7); assert.ok(row[3][0].includes(high)); assert.ok(row[3][1].includes(bad));
  await page.click('#tutorCompareDone'); await page.$eval('#researchFlush', b => b.click()); await page.waitForTimeout(500);
  const ev = await page.evaluate(async c => (await (await fetch('/api/teacher/research?student=' + c)).json()).events.filter(r => r.event === '題末對照').map(r => JSON.parse(r.detail)), p.code);
  assert.deepEqual([ev.at(-1).different, ev.at(-1).correct], [[4], false]);
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師小方：學生頁實際做完的題目，第三年「每節教學劑量」算得一樣', { skip: skip || !distReady }, async () => {
  const doseFor = async p => {
    await p.page.$eval('#researchFlush', b => b.click()); await p.page.waitForTimeout(600);
    const s = await p.page.context().newPage(); await s.goto(base + '/study.html'); await s.waitForFunction(() => window.areaY3);
    return s.evaluate(async c => { const ev = (await (await fetch('/api/teacher/research?student=' + c)).json()).events[0], r = await (await fetch(`/api/study/y3-events?student=${c}&ws=${encodeURIComponent(ev.workspace || 'main')}`)).json(); return window.areaY3.doseOf(r.rows, [], []); }, p.code);
  };
  const clearMood = async page => { await page.waitForTimeout(400); await page.evaluate(() => { const d = document.querySelector('#researchMood[open]'); d && [...d.querySelectorAll('button')].at(-1).click(); }); };
  // 陪做：第 1 題先錯後對並有 1 次教師手勢提示，第 2 題全部自己做對
  const p = await tutorStudent('mixAP', 'guided', { modeLadder: false, lessonGoal: 0, paperLast: 0, mixReview: 0 }), { page } = p;
  for (const n of [1, 2]) {
    if (n === 2) { await clearMood(page); await p.start(); }
    const k = await mixKey(p);
    if (n === 1) { await page.click('[data-tp="gesture"]'); await p.choose('judge', k.bad); await p.check(); }
    await p.choose('judge', k.judge); await p.check(); await p.next(); await clearMood(page);
    await p.choose('formula', k.formula); await page.fill('#answer', k.answer); await p.check(); await p.next(); await clearMood(page);
    await p.choose('unit', k.unit); await p.check(); await p.next(); await clearMood(page);
    await p.choose('reason', 'alone'); await p.choose('nextMethod', 'mark'); await page.click('#new'); await page.waitForSelector('#tutorCompare[open]'); await page.click('#tutorCompareDone'); await page.waitForTimeout(200);
  }
  await clearMood(page); const [d, ...more] = await doseFor(p); assert.equal(more.length, 0);
  assert.deepEqual([d.phase, d.mixed, d.items, d.demo, d.self, d.independent, d.prompts, d.level.gesture, d.stages, d.acts], ['BC', false, 2, 0, 2, 1, 1, 1, ['guided'], ['mixAP']]);
  assert.deepEqual(p.errors, []); await page.context().close();
  // 示範：看小方做完一題，算示範題，不算獨立完成
  const q = await tutorStudent('perimeter', 'demo', { modeLadder: false, lessonGoal: 0, paperLast: 0, mixReview: 0 });
  for (let i = 0; i < 4; i++) { await q.page.waitForSelector('#tutorBubble:not([hidden]) [data-tutor]'); await q.page.click('#tutorBubble [data-tutor]'); await q.page.click(`[data-demo="${i}"]`); await q.page.waitForFunction(() => !document.querySelector('#next').classList.contains('locked')); await q.next(); await clearMood(q.page); }
  await q.choose('reason', 'hint').catch(() => {}); await q.page.evaluate(() => { for (const g of ['reason', 'nextMethod']) if (!document.querySelector(`[data-choice="${g}"][aria-pressed="true"]`)) document.querySelector(`[data-choice="${g}"]`)?.click(); });
  await q.page.click('#new'); await q.page.waitForSelector('#tutorCompare[open]'); await q.page.click('#tutorCompareDone'); await q.page.waitForTimeout(200); await clearMood(q.page);
  const [e] = await doseFor(q); assert.deepEqual([e.phase, e.items, e.demo, e.self, e.independent, e.stages], ['BC', 1, 1, 0, 0, ['demo']]);
  assert.deepEqual(q.errors, []); await q.page.context().close();
});
test('小老師小方：分頁暫存格式損壞時從頭開始，示範還是可以往下做', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('perimeter', 'demo'), { page } = p;
  for (const bad of ['{"asked":[],"predicted":[],"guesses":[["x",null],3]}', '{"asked":5,"predicted":{},"guesses":"abc"}', '{"asked":[]}', 'null', '不是 JSON']) {
    await page.evaluate(v => sessionStorage.setItem('tutor-progress-v40', v), bad); await page.reload();
    // 重新載入後開始鈕可能晚一點才出現，先等到開始鈕或小方其中一個
    await page.waitForFunction(() => ['#start', '#tutorBubble:not([hidden]) [data-tutor]'].some(q => document.querySelector(q)?.offsetParent));
    if (await page.locator('#start').isVisible().catch(() => false)) await p.start();
    await page.waitForSelector('#tutorBubble:not([hidden]) [data-tutor]'); await page.click('#tutorBubble [data-tutor]'); await page.waitForTimeout(300);
    assert.equal(await page.locator('#tutorBubble [data-tutor]').count(), 0, bad); assert.deepEqual(p.errors, [], bad);
  }
  await page.context().close();
});
test('小老師小方：每一步是獨立小題的活動（2-2 等）問小方選哪個答案，不問「情境 1、2、3」；陪做不問哪一步', { skip: skip || !distReady }, async () => {
  for (const [act, opts, title, method, pkg] of [['which', ['面積（蓋滿裡面）', '周長（沿著邊一圈）'], /^.+[？。]小方會選哪一個？按一個答案。$/, 'mark', 'area'], ['fmWhich', ['最大公因數', '最小公倍數'], /^.+[？。]小方會找哪一個？按一個答案。$/, 'mark', 'factor'], ['lnThree', ['長條圖', '折線圖', '圓形圖'], /^要畫「.+」，小方會選哪一種圖？按一個答案。$/, 'mark', 'line']]) {
    const p = await tutorStudent(act, 'demo', { modeLadder: false, lessonGoal: 0, paperLast: 0, mixReview: 0, ...(pkg === 'area' ? {} : { __map: { pkg, assigned: [act], path: 'all' } }) }, { method }), { page } = p, seen = [];
    for (let s = 0; s < 3; s++) {
      await page.waitForSelector('#tutorBubble:not([hidden]) [data-tutor]');
      assert.match(await page.$eval('#tutorBubble > p', e => e.textContent), title);
      if (process.env.SHOT && s === 0) await page.screenshot({ path: `${process.env.SHOT}-${act}.png` });
      assert.deepEqual(await page.$$eval('#tutorBubble [data-tutor]', bs => bs.map(b => b.textContent)), opts, act);
      assert.equal(await page.$eval(`[data-demo="${s}"]`, b => b.disabled), true, '先猜才能看示範');
      await page.click('#tutorBubble [data-tutor="0"]');
      const said = await page.$eval('#tutorBubble > p', e => e.textContent); assert.match(said, /^(對！)?小方要選「.+」。按「看小方做」。$/);
      await page.click(`[data-demo="${s}"]`); await page.waitForFunction(() => !document.querySelector('#next').classList.contains('locked'));
      const picked = await page.$eval(`[data-stage="${s}"] [data-choice][aria-pressed="true"]`, b => b.textContent.trim());
      assert.equal(said.match(/「(.+?)」/)[1], picked, '說的和小方真的選的一樣'); assert.equal(said.startsWith('對！'), picked === opts[0]); seen.push(picked);
      await p.next(); await page.evaluate(() => { const d = document.querySelector('#researchMood[open]'); d && [...d.querySelectorAll('button')].at(-1).click(); });
    }
    await page.evaluate(() => { for (const g of ['reason', 'nextMethod']) document.querySelector(`[data-choice="${g}"]`)?.click(); });
    await page.click('#new'); await page.waitForSelector('#tutorCompare[open]');
    assert.equal(await page.$eval('#tutorCompare h2', e => e.textContent), '小方選了什麼？');
    assert.deepEqual(await page.$$eval('#tutorCompare tbody tr', rs => rs.map(r => r.cells[1].textContent)), seen); assert.deepEqual(p.errors, []);
    await page.context().close();
  }
  const g = await tutorStudent('which', 'guided', {}, {}, '#tutorBubble:not([hidden]) p');
  assert.equal(await g.page.locator('#tutorBubble [data-tutor]').count(), 0); assert.equal(await g.page.$eval('#tutorBubble > p', e => e.textContent), '換你了。往下看題目，選一個答案。');
  assert.deepEqual(g.errors, []); await g.page.context().close();
});
test('小老師小方：每個面積活動的問句都具體（要做什麼、做到哪裡、按一個答案），選項是動作', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('composite', 'demo'), { page } = p, seen = [];
  const table = await page.evaluate(() => window.lessonPackages.area.activities.map(a => { const g = window.areaActs.get(a.id), n = g?.steps?.length ?? 7, l = window.areaTutorLines[a.id]; return { id: a.id, item: !!g?.steps?.[0]?.tutorAsk, n, l }; }));
  for (const { id, item, n, l } of table) {
    if (item) continue;
    assert.ok(l?.goal, id); assert.equal(l.steps.length, n, id + ' 的步驟數'); assert.equal(new Set(l.steps.map(x => x[0])).size, n, id + ' 的動作不能重複');
    for (const [a, d] of l.steps) { assert.ok([...a].length <= 14, a); assert.match(d, /了$/, d); }
  }
  for (let s = 0; s < 5; s++) {
    await page.waitForSelector('#tutorBubble:not([hidden]) [data-tutor]'); seen.push(await page.$eval('#tutorBubble > p', e => e.textContent));
    assert.equal(await page.$eval(`[data-demo="${s}"]`, b => b.textContent), '▶ 看小方做');
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-composite${s}.png` });
    // 猜以前，步驟名稱、老師的想法和題目都不能先說出答案；猜完才顯示
    const seenNow = () => page.evaluate(() => [...document.querySelectorAll('#app h1, #app .activity')].map(e => e.innerText).join(' ')), title = await page.evaluate(i => window.areaActs.get('composite').steps[i].title, s);
    assert.equal((await seenNow()).includes(title), false, `第 ${s + 1} 步先說出了「${title}」`); assert.equal(await page.$eval(`[data-demo="${s}"]`, b => !!b.closest('.think-aloud').offsetParent), false);
    await page.evaluate(() => { window.__hiddenOk = [...document.querySelectorAll('#app .answer')].every(e => e.hidden); }); assert.equal(await page.evaluate(() => window.__hiddenOk), true);
    await page.click('#tutorBubble [data-tutor="0"]'); assert.match(await page.$eval('#tutorBubble > p', e => e.textContent), /^(對！)?小方要.+。按「看小方做」。$/);
    assert.ok((await page.$eval('#app h1', e => e.textContent)).includes(title)); assert.ok(await page.isVisible(`[data-demo="${s}"]`));
    if (process.env.SHOT && !s) await page.screenshot({ path: `${process.env.SHOT}-composite-after.png` });
    await page.click(`[data-demo="${s}"]`); assert.equal(await page.$eval('#tutorBubble', b => b.hidden), true);
    await page.waitForFunction(() => !document.querySelector('#next').classList.contains('locked')); await p.next();
    await page.waitForTimeout(400); await page.evaluate(() => { const d = document.querySelector('#researchMood[open]'); d && [...d.querySelectorAll('button')].at(-1).click(); });
  }
  assert.deepEqual(seen, ['我們要算這個圖形的面積。小方要先做什麼？按一個答案。', '小方切好了。接下來要做什麼？按一個答案。', '小方算好第一塊了。接下來要做什麼？按一個答案。', '小方算好第二塊了。接下來要做什麼？按一個答案。', '小方加好了。接下來要做什麼？按一個答案。']);
  assert.deepEqual(p.errors, []); await page.context().close();
  const g = await tutorStudent('composite', 'guided'); assert.equal(await g.page.$eval('#tutorBubble > p', e => e.textContent), '我們要算這個圖形的面積。你要先做什麼？按一個答案。');
  await g.page.click('#tutorBubble [data-tutor="0"]'); assert.match(await g.page.$eval('#tutorBubble > p', e => e.textContent), /往下看，自己做做看。$/); assert.deepEqual(g.errors, []); await g.page.context().close();
});
test('小老師小方：示範階段每節第 1 題由小方示範，第 2 題起學生自己做；重新整理不重看，新的一節再示範一題', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('composite', 'demo'), { page } = p, modeNow = () => page.evaluate(() => window.areaResearch.phasePatch('composite').mode);
  const closeMood = () => page.evaluate(() => { const d = document.querySelector('#researchMood[open]'); d && [...d.querySelectorAll('button')].at(-1).click(); });
  const label = () => page.$eval('#tutorStage', e => e.textContent);
  assert.equal(await label(), '小老師小方・示範'); assert.equal(await modeNow(), 'demo');
  for (let s = 0; s < 5; s++) {
    await page.waitForSelector('#tutorBubble:not([hidden]) [data-tutor]'); await page.click('#tutorBubble [data-tutor="0"]'); await page.click(`[data-demo="${s}"]`);
    await page.waitForFunction(() => !document.querySelector('#next').classList.contains('locked')); await p.next();
  }
  await page.waitForSelector('[data-choice="reason"]'); await page.click('[data-choice="reason"]'); await page.click('[data-choice="nextMethod"]'); await page.click('#new');
  await page.waitForSelector('#tutorCompare[open]'); assert.match(await p.text('#tutorCompare'), /小方做的[\s\S]*你猜的/, '示範題的對照是猜的下一步'); await page.click('#tutorCompareDone');
  assert.match(await page.$eval('#tutorBubble', e => e.textContent), /下一題換你試試看。/);
  // 第 2 題：學生自己做，小方陪著
  assert.equal(await modeNow(), 'self'); await page.waitForTimeout(1800); await closeMood(); await p.start();
  await page.waitForSelector('#tutorBubble:not([hidden]) [data-tutor]'); assert.equal(await label(), '小老師小方・換你試');
  assert.equal(await page.$('[data-demo]'), null, '不再由小方示範'); assert.ok(await page.$('#check'), '學生自己作答');
  assert.equal(await page.$eval('#tutorBubble > p', e => e.textContent), '我們要算這個圖形的面積。你要先做什麼？按一個答案。');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-try.png` });
  await page.click('#tutorBubble [data-tutor="0"]');
  await page.click('#researchFlush'); await page.waitForTimeout(600);
  const ev = await page.evaluate(async c => (await (await fetch('/api/teacher/research?student=' + c)).json()).events, p.code), of = e => ev.filter(r => r.event === e);
  assert.equal(of('小方示範選擇').length, 5); assert.ok(of('小方示範選擇').every(r => r.mode === 'demo')); assert.equal(of('整題完成')[0].mode, 'demo');
  assert.equal(of('小方陪做選擇').length, 1); assert.equal(of('小方陪做選擇')[0].mode, 'self'); assert.equal(JSON.parse(of('小方陪做選擇')[0].detail).tutorStage, 'demo', '支持階段仍是示範，升階段的規則不變');
  // 重新整理：不必再看一次示範
  await page.reload(); await page.waitForSelector('#tutorStage'); assert.equal(await modeNow(), 'self'); assert.equal(await label(), '小老師小方・換你試');
  // 新的一節：再由小方示範一題
  await page.click('#researchNext'); await page.click('#researchEndSkip'); await pickWho(page, { teacher: p.code.slice(0, 3), num: p.code.slice(-2) });
  await page.waitForFunction(() => document.querySelector('#tutorStage')?.textContent === '小老師小方・示範'); assert.equal(await modeNow(), 'demo');
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師雙軌：固定語句版不呼叫 AI，同一步再錯換一句，紀錄寫下軌道和第幾次；研究管理頁設定軌道', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('rectangle', 'guided'), { page } = p; let calls = 0;
  await page.route('**/api/tutor/line', async r => { calls++; await r.abort(); });
  await page.click('#tutorBubble [data-tutor]');
  const said = x => page.waitForFunction(x => (document.querySelector('#tutorBubble')?.innerText || '').includes(x), x);
  await p.choose('target', 'border'); await p.check(); await said('題目要的是裡面，還是邊邊？');
  await p.choose('target', 'corner'); await p.check(); await said('題目要找的是角嗎？');
  await p.choose('target', 'border'); await p.check(); await said('用手指摸摸看，題目說的是哪個地方？');
  // 對話框捲到畫面外時，畫面下方也看得到同一句
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForFunction(() => { const e = document.querySelector('#tutorEcho'), r = e?.getBoundingClientRect(); return e && /用手指摸摸看/.test(e.textContent) && r.top >= 0 && r.bottom <= innerHeight; });
  if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/fixed.png' });
  await p.choose('target', 'inside'); await p.check(); await said('對了，你做得很仔細。');
  assert.equal(calls, 0);
  await page.click('#researchFlush'); await page.waitForTimeout(600);
  const ev = await page.evaluate(async c => (await (await fetch('/api/teacher/research?student=' + c)).json()).events, p.code), said4 = ev.filter(r => r.event === '小方語句').map(r => JSON.parse(r.detail)).filter(d => d.tutorHint);
  assert.deepEqual(said4.map(d => [d.tutorTrack, d.tutorHint, d.attempt, d.obs]).sort((a, b) => String(a).localeCompare(String(b))), [['fixed', 'corner', 1, 'wrongChoice'], ['fixed', 'perForArea', 1, 'chosePerimeter'], ['fixed', 'perForArea', 2, 'chosePerimeter']]);
  // 研究管理頁：BC 期間未設定過可以補設，設好就鎖住；回到 B 才能改
  const study = await page.context().newPage(); await study.goto(base + '/study.html'); const sel = `[data-track="${p.code}"]`; await study.waitForSelector(sel);
  assert.equal(await study.$eval(sel, s => s.disabled), false); await study.selectOption(sel, 'ai'); await study.waitForFunction(() => /設為「AI 提示」/.test(document.querySelector('#phaseMsg')?.textContent || ''));
  assert.equal(await study.$eval(sel, s => s.disabled && s.value), 'ai');
  if (process.env.SHOT_DIR) { await study.setViewportSize({ width: 1100, height: 900 }); await study.locator('#phaseSection').screenshot({ path: process.env.SHOT_DIR + '/study.png' }); }
  // 試說全部錯誤類型：45 種各兩句，列出合格和被擋的原句
  let n = 0; await study.route('**/api/tutor/line', r => { const b = r.request().postDataJSON(); assert.ok(b.trial && b.hint); return r.fulfill({ json: n++ % 3 ? { text: '看看圖。', source: 'ai', promptVersion: 'tutor-v33' } : { text: '再算。', source: 'fallback', error: 'rejected:number', rejected: '有三個', promptVersion: 'tutor-v31' } }); });
  await study.click('#tutorTrial'); await study.waitForFunction(() => /試完了：90 句有 60 句合格（67%）/.test(document.querySelector('#tutorTrialMsg').textContent));
  assert.match(await study.innerText('#tutorTrialOut'), /擋下：有數字/);
  if (process.env.SHOT_DIR) await study.locator('#aiSection').screenshot({ path: process.env.SHOT_DIR + '/trial.png' });
  const [dl] = await Promise.all([study.waitForEvent('download'), study.click('#phaseCsv')]); assert.match(fs.readFileSync(await dl.path(), 'utf8'), new RegExp(`"小方語句","${p.code}","AI 提示"`));
  assert.deepEqual(p.errors, []); await page.context().close();
});
test('小老師雙軌：AI 提示版送出錯誤類型、第幾次和正確選項，伺服器退回時說同一格的固定語句', { skip: skip || !distReady }, async () => {
  const p = await tutorStudent('triangle', 'faded', {}, { track: 'ai' }, '#tutorStage'), { page } = p, sent = [];
  let reply = { json: { text: '看看題目，是裡面還是邊邊呢？', source: 'ai', promptVersion: 'tutor-v30' } };
  await page.route('**/api/tutor/line', async r => { sent.push(r.request().postDataJSON()); reply ? await r.fulfill(reply) : await r.abort(); });
  const said = x => page.waitForFunction(x => (document.querySelector('#tutorBubble')?.innerText || '').includes(x), x);
  await p.choose('target', 'border'); await p.check(); await said('看看題目，是裡面還是邊邊呢？');
  assert.equal(sent[0].hint, 'perForArea'); assert.equal(sent[0].again, false); assert.equal(sent[0].avoid.length, 1); assert.doesNotMatch(sent[0].avoid[0], /邊|角/);
  if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/ai.png' });
  reply = null; await p.choose('target', 'corner'); await p.check(); await said('題目要找的是角嗎？');
  await p.choose('target', 'border'); await p.check(); await said('用手指摸摸看'); assert.equal(sent.at(-1).again, true);
  assert.equal(await page.$eval('[data-choice="target"][data-value="border"]', b => b.getAttribute('aria-pressed')), 'true', '算正確選項時不會動到學生的作答');
  assert.deepEqual(p.errors, []); await page.context().close();
});

test('第 46 版：我的學習紀錄：地圖按鈕、總覽與單一活動、只和上一次比；老師開關；研究中的學生要確認才打開', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { buddyVoice: false, __research: { url: '', key: '', teachers: 4, students: 10, server: true } }), { page } = p;
  await pickWho(page, { teacher: 'T02', num: '09' });
  await page.waitForFunction(() => window.areaResearch.recordOn());
  // 直接放兩題「每題摘要」進資料庫（第 1 次 4 個提示，第 2 次 2 個提示）
  await page.evaluate(async () => {
    const row = (i, actId, hints, goalMet) => ({ rid: 'e2e46-' + i, sheet: '每題摘要', time: `2026-12-2${i} 10:00:00`, version: 'v40', student: 'T02-S09', sessionNo: 1, actId, mode: 'self', hints, firstTry: i, steps: 5, goalMet, watched: '否' });
    await fetch('/api/records', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rows: [row(1, 'rectangle', 4, '否'), row(2, 'rectangle', 2, '否'), row(3, 'square', 0, '是')] }) });
  });
  await page.goto(base + '/seven.html'); await page.waitForSelector('[data-my-record]');
  await page.click('.record-entry [data-my-record]');
  await page.waitForSelector('#myRecordDlg .record-list');
  assert.match(await p.text('#myRecordDlg .record-msg'), /最近你有 1 題達到自己的目標/);
  assert.equal(await page.$$eval('#myRecordDlg .record-list li', l => l.length), 2);
  await page.click('#myRecordDlg [data-my-record="rectangle"]');
  await page.waitForSelector('#myRecordDlg .record-cards');
  assert.equal(await page.$$eval('#myRecordDlg .record-cards li', l => l.length), 2);
  assert.match(await p.text('#myRecordDlg .record-msg'), /比上次少用 2 個提示/);
  assert.match(await p.text('#myRecordDlg'), /後面的活動比較難，用比較多提示是正常的/);
  assert.match(await p.text('#myRecordDlg .record-cards li.latest'), /一次就答對 2／5 步/);
  await page.click('#myRecordDlg [data-record-close]');
  assert.equal(await page.$eval('#myRecordDlg', d => d.open), false);
  // 注音打開時，對話框也有注音（對話框在 #app 外面）
  await page.click('#aidZhuyin'); await page.click('.record-entry [data-my-record]'); await page.waitForSelector('#myRecordDlg .record-list');
  assert.ok(await page.$('#myRecordDlg ruby.zy'), '對話框有注音');
  await page.keyboard.press('Escape'); await page.click('#aidZhuyin');
  // 老師關掉：地圖上的按鈕不見了；學生打不開
  await page.click('#researchRecord');
  await page.waitForFunction(() => !document.querySelector('.record-entry'));
  assert.match(await p.text('#researchRecord'), /關/);
  // 主持人把這位學生設成研究階段後，老師要打開得先確認
  await page.evaluate(() => fetch('/api/study/phases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'student', participant: 'T02-S09', phase: 'B' }) }));
  await page.click('#researchRecord');
  await page.waitForSelector('#researchRecordDlg[open]');
  assert.match(await p.text('#researchRecordDlg'), /研究階段/);
  await page.click('#researchRecordNo');
  assert.equal(await page.evaluate(() => window.areaResearch.recordOn()), false, '先不要：維持關閉');
  await page.click('#researchRecord'); await page.waitForSelector('#researchRecordDlg[open]'); await page.click('#researchRecordYes');
  await page.waitForSelector('.record-entry [data-my-record]');
  const ch = await page.evaluate(async () => (await (await fetch('/api/study/export?type=changes')).json()).rows.filter(r => r.field === 'myRecord').map(r => r.after));
  assert.deepEqual(ch, ['false', 'true']);
  assert.deepEqual(p.errors, []);
});

test('第 46 版：研究管理頁列出學生的學習紀錄開關；研究中的學生按兩次才打開', { skip: skip || !distReady }, async () => {
  await setup();
  const ctx = await browser.newContext(), page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/study.html'); await page.waitForSelector('#recordSection h2');
  await page.evaluate(() => fetch('/api/study/phases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'student', participant: 'T12-S19', phase: 'A' }) }));
  await page.reload(); await page.waitForSelector('#recordSection [data-record="T12-S19"]');
  const row = () => page.$eval('#recordSection [data-record="T12-S19"]', b => b.closest('tr').innerText);
  assert.match(await row(), /A 基線[\s\S]*關（預設）/);
  await page.click('#recordSection [data-record="T12-S19"]');
  assert.match(await p2(page), /再按一次/);
  await page.click('#recordSection [data-record="T12-S19"]');
  await page.waitForFunction(() => /開（已設定）/.test(document.querySelector('#recordSection [data-record="T12-S19"]')?.closest('tr').innerText || ''));
  // 輸入代號也可以關
  await page.fill('#recordStudent', 't12-s19'); await page.click('#recordOff');
  await page.waitForFunction(() => /關（已設定）/.test(document.querySelector('#recordSection [data-record="T12-S19"]')?.closest('tr').innerText || ''));
  // 一次關閉多位（只做紙本探測的受試者）
  await page.fill('#recordBulk', 'T12-S18\nt12-s16'); await page.click('#recordBulkOff');
  await page.waitForFunction(() => /已登記 2 位/.test(document.querySelector('#recordMsg')?.innerText || ''));
  assert.match(await page.$eval('#recordSection [data-record="T12-S16"]', b => b.closest('tr').innerText), /研究中，尚未設定階段[\s\S]*關（已設定）/);
  // 登記過的受試者要打開，也要按兩次
  await page.click('#recordSection [data-record="T12-S16"]');
  assert.match(await p2(page), /再按一次/);
  await page.click('#recordSection [data-record="T12-S16"]');
  await page.waitForFunction(() => /開（已設定）/.test(document.querySelector('#recordSection [data-record="T12-S16"]')?.closest('tr').innerText || ''));
  // 剛在上面設了研究階段、沒有重新整理：按兩次「打開」就能打開
  await page.fill('#phaseStudent', 'T12-S17'); await page.selectOption('#phaseStudentSel', 'A'); await page.click('#phaseStudentSave');
  await page.waitForFunction(() => /T12-S17 切換到/.test(document.querySelector('#phaseMsg')?.innerText || ''));
  await page.fill('#recordStudent', 'T12-S17'); await page.click('#recordOn');
  await page.waitForFunction(() => /再按一次/.test(document.querySelector('#recordMsg')?.innerText || ''));
  await page.click('#recordOn');
  await page.waitForFunction(() => /開（已設定）/.test(document.querySelector('#recordSection [data-record="T12-S17"]')?.closest('tr').innerText || ''));
  assert.deepEqual(errors, []);
  await ctx.close();
});
const p2 = page => page.$eval('#recordMsg', m => m.innerText);

test('第 46 版：解除綁定或開始本節一直沒回應，下一位最多等十幾秒就能開始；等待時選項與「老師自己試用」都鎖住', { skip: skip || !distReady }, async () => {
  const p = await student('rectangle', { buddyVoice: false, __research: { url: '', key: '', teachers: 4, students: 20, server: true } }), { page } = p;
  await pickWho(page, { teacher: 'T03', num: '11' });
  await page.waitForFunction(() => window.areaResearch.recordOn() !== undefined);
  let unbinds = 0; await page.route('**/api/my-record/unbind', () => { unbinds++; });   // 不回應
  await page.click('#researchNext'); await page.click('#researchEndSkip');
  await page.waitForSelector('#researchWho[open]');
  for (const [g, v] of [['teacher', 'T03'], ['num', '12'], ['device', '電腦'], ['camera', 'no']]) await page.click(`#researchWho [data-pick="${g}"] [data-v="${v}"]`);
  const t0 = Date.now(); await page.click('#researchStart');
  assert.equal(await page.$eval('#researchSkip', b => b.disabled), true, '等待時不能切到老師試用');
  await page.waitForFunction(() => !document.querySelector('#researchWho[open]'), null, { timeout: 20000 });
  assert.ok(Date.now() - t0 < 16000, '沒有卡住'); assert.equal(unbinds, 3, '每次逾時後重試，共 3 次');
  assert.match(await p.text('#researchBar'), /T03-S12/);
  await page.unroute('**/api/my-record/unbind');
  // 開始本節的請求一直不回應：選項和按鈕都鎖住，逾時後用這台電腦的節次開始，不會一直卡住
  await page.route('**/api/sessions/start', () => {});
  await page.click('#researchNext'); await page.click('#researchEndSkip'); await page.waitForSelector('#researchWho[open]');
  for (const [g, v] of [['teacher', 'T03'], ['num', '13'], ['device', '電腦'], ['camera', 'no']]) await page.click(`#researchWho [data-pick="${g}"] [data-v="${v}"]`);
  const t1 = Date.now(); await page.click('#researchStart');
  assert.equal(await page.$eval('#researchWho [data-pick="num"] [data-v="14"]', b => b.disabled), true, '等待時不能改學生號碼');
  // 逾時：不改用這台電腦的節次（會和正式節次重號），請老師再按一次；按鈕放開
  await page.waitForFunction(() => /網路太慢/.test(document.getElementById('researchWhyNot')?.textContent || ''), null, { timeout: 20000 });
  assert.ok(Date.now() - t1 < 12000, '開始本節沒有卡住');
  assert.equal(await page.$eval('#researchStart', b => b.disabled), false);
  await page.unroute('**/api/sessions/start');
  // 真的斷線（連不上）：也不用這台電腦的節次，請老師網路恢復後再按
  await page.route('**/api/sessions/start', r => r.abort('internetdisconnected'));
  await page.click('#researchStart');
  await page.waitForFunction(() => /連不上網站/.test(document.getElementById('researchWhyNot')?.textContent || ''));
  assert.equal(await page.$eval('#researchStart', b => b.disabled), false);
  await page.unroute('**/api/sessions/start');
  await page.click('#researchStart'); await page.waitForFunction(() => !document.querySelector('#researchWho[open]'));
  assert.match(await p.text('#researchBar'), /T03-S13/);
  // 正式節次也記在這台電腦
  const local = await page.evaluate(() => Object.entries(JSON.parse(localStorage.getItem('area-research-sessions-v26') || '{}')).find(([k]) => k.endsWith('|T03-S13'))?.[1]);
  assert.equal(local, await page.evaluate(() => JSON.parse(sessionStorage.getItem('area-research-who-v22')).sessionNo), '本機記下伺服器給的正式節次');
  assert.deepEqual(p.errors, []);
});
