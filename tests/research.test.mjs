// 第 22 版現場試用紀錄：在 Node 裡用假的 Google 試算表執行 research/試用紀錄.gs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function fakeBook() {
  const sheets = new Map();
  const sheet = name => {
    const rows = [], size = { rows: 1000, cols: 26 };   // 和 Google 試算表的新工作表一樣
    const sh = {
      name, rows, size,
      getLastRow: () => rows.length,
      getMaxRows: () => size.rows, getMaxColumns: () => size.cols,
      insertRowsAfter: (after, n) => { size.rows += n; }, insertColumnsAfter: (after, n) => { size.cols += n; },
      getRange: (r, c, nr = 1, nc = 1) => {
        if (r + nr - 1 > size.rows || c + nc - 1 > size.cols) throw new Error('範圍超出工作表');
        return {
        setValues(v) { assert.equal(v.length, nr); v.forEach((row, i) => { assert.equal(row.length, nc); rows[r - 1 + i] = [...(rows[r - 1 + i] || [])]; row.forEach((x, j) => { rows[r - 1 + i][c - 1 + j] = x; }); }); return this; },
        setFontWeight() { return this; },
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? ''))
      }; },
      getDataRange: () => ({ getValues: () => rows.map(r => [...r]) }),
      setFrozenRows() {}, clearContents() { rows.length = 0; }
    };
    return sh;
  };
  return {
    sheets,
    getName: () => '試用紀錄',
    getSheetByName: n => sheets.get(n) || null,
    insertSheet: n => { const s = sheet(n); sheets.set(n, s); return s; }
  };
}
function load(passcode = 'field-2026') {
  const book = fakeBook(), cache = new Map();
  const clearCache = () => cache.clear();
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => book },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ getAll: keys => Object.fromEntries(keys.filter(k => cache.has(k)).map(k => [k, cache.get(k)])), putAll: m => Object.entries(m).forEach(([k, v]) => cache.set(k, v)) }) }
  };
  const src = fs.readFileSync(new URL('../research/試用紀錄.gs', import.meta.url), 'utf8').replace("const PASSCODE = '請改成你的通行碼';", `const PASSCODE = '${passcode}';`);
  vm.createContext(ctx); vm.runInContext(src + '\nthis.api = { setup, doPost, buildSummaries, summaries, SHEETS };', ctx);
  const post = body => ctx.api.doPost({ postData: { contents: JSON.stringify(body) } });
  return { book, api: ctx.api, post, clearCache };
}
const row = (sheet, extra = {}) => ({ rid: Math.random().toString(36).slice(2), sheet, time: '2026-10-27 09:00:00', version: 'v22', sessionId: '20261027-T01-S01-ab12', teacher: 'T01', student: 'T01-S01', ...extra });

test('試用紀錄：setup 建立工作表與標題；通行碼不對就拒收；ping 回傳試算表名稱', () => {
  const { book, api, post } = load();
  api.setup();
  for (const n of ['場次', '操作紀錄', '每題摘要', '教師設定', '教師觀察', '學生回饋', '教師回饋', '技術問題', '代號表', '學生摘要', '教師摘要']) assert.ok(book.sheets.has(n), n);
  assert.deepEqual(book.sheets.get('場次').rows[0].slice(0, 6), ['紀錄編號', '時間', '版本', '場次編號', '教師代號', '學生代號']);
  api.setup(); assert.equal(book.sheets.get('場次').rows.length, 1, '重複執行不會再加標題');
  assert.deepEqual(post({ key: 'wrong', rows: [row('場次')] }), { ok: false, error: 'bad_key' });
  assert.equal(book.sheets.get('場次').rows.length, 1);
  assert.deepEqual(post({ key: 'field-2026', ping: true }), { ok: true, spreadsheet: '試用紀錄' });
  assert.equal(load('請改成你').post({ key: '請改成你', ping: true }).ok, true);
  assert.deepEqual(load('abc').post({ key: 'abc', ping: true }), { ok: false, error: 'bad_key' }, '通行碼太短不能用');
});

test('試用紀錄：依工作表分開寫入、欄位對齊標題、多的欄位放進「其他」、重送不重複、公式開頭的文字不會被執行、不認得的工作表不寫', () => {
  const { book, post } = load();
  const a = row('操作紀錄', { activity: '長方形', event: '步驟檢核', correct: '否', detail: '{"x":1}', mystery: 'yes' });
  const b = row('教師觀察', { kind: '教師即時紀錄', tag: '老師幫忙了', note: '=HYPERLINK("x")' });
  const out = post({ key: 'field-2026', rows: [a, b, row('不存在的表'), { sheet: '場次' }] });
  assert.equal(out.ok, true); assert.deepEqual(out.saved, [a.rid, b.rid]);
  const ops = book.sheets.get('操作紀錄').rows, head = ops[0];
  assert.equal(ops.length, 2);
  assert.equal(ops[1][head.indexOf('事件')], '步驟檢核'); assert.equal(ops[1][head.indexOf('學生代號')], 'T01-S01');
  assert.equal(ops[1][head.indexOf('其他')], '{"mystery":"yes"}');
  const obs = book.sheets.get('教師觀察').rows;
  assert.equal(obs[1][obs[0].indexOf('實際行為')], `'=HYPERLINK("x")`);
  assert.ok(!book.sheets.has('不存在的表'));
  assert.deepEqual(post({ key: 'field-2026', rows: [a] }).saved, [a.rid], '重送也回報已存，網站才會從佇列拿掉');
  assert.equal(book.sheets.get('操作紀錄').rows.length, 2, '重送不重複寫');
});

test('試用紀錄：學生摘要與教師摘要（接受率、專心提醒、老師幫忙、代號表的背景與前後測）', () => {
  const { book, api, post } = load();
  api.setup();
  book.sheets.get('代號表').rows.push(['T01-S01', 'T01', '四年級', '輕度智能障礙', '是', 40, 70, '有', '有', '']);
  const q = extra => row('每題摘要', { activity: '長方形', cycle: 1, secs: 100, errors: 2, hints: 1, buddyOffers: 2, buddyAccepted: 1, attentionReminds: 1, teacherHelp: 0, buddyWrong: 0, ...extra });
  post({ key: 'field-2026', rows: [row('場次', { kind: '開始' }), q(), q({ secs: 60, errors: 0, buddyOffers: 2, buddyAccepted: 2, teacherHelp: 1 }), row('學生回饋', { kind: '學生心情', mood: '😀 很好' }),
    row('教師回饋', { engage: '4', buddyUseful: '5 很有幫助', fix: '提醒太快' }), row('每題摘要', { teacher: 'T02', student: 'T02-S01', secs: 30, buddyOffers: 0 })] });
  api.buildSummaries();
  const s = book.sheets.get('學生摘要').rows, h = s[0], s1 = s.find(r => r[0] === 'T01-S01');
  const get = k => s1[h.indexOf(k)];
  assert.equal(get('完成題數'), 2); assert.equal(get('平均秒數'), 80); assert.equal(get('平均答錯'), 1);
  assert.equal(get('小方主動問'), 4); assert.equal(get('接受率'), '75%'); assert.equal(get('專心提醒'), 2); assert.equal(get('老師幫忙'), 1);
  assert.equal(get('障礙類別'), '輕度智能障礙'); assert.equal(get('前測'), 40); assert.equal(get('後測'), 70); assert.equal(get('每題心情'), '😀');
  const t = book.sheets.get('教師摘要').rows, th = t[0], t1 = t.find(r => r[0] === 'T01');
  assert.equal(t1[th.indexOf('學生數')], 1); assert.equal(t1[th.indexOf('平均學生投入')], 4); assert.equal(t1[th.indexOf('平均小方有幫助')], 5); assert.equal(t1[th.indexOf('最需要改的地方')], '提醒太快');
  assert.ok(t.find(r => r[0] === 'T02'), '第二位老師也有摘要');
});

test('試用紀錄（第 37 版）：試用後學生問卷寫在學生回饋的「其他」欄，更新摘要時拆成「學生問卷」表一題一欄', () => {
  const { book, api, post } = load();
  api.setup();
  post({ key: 'field-2026', rows: [row('學生回饋', { kind: '試用後問卷', answers: '1=是;2=有一點;3=沒用過;4=略;5=不是;6=是;7=是;8=是;9=是;10=是;11=是;12=是;13=是;14=是', favorite: '1-2 鋪方格', hardest: '2-2 面積還是周長', again: '想', assist: '老師唸題', note: '周長那題看不懂' })] });
  api.buildSummaries();
  const s = book.sheets.get('學生問卷').rows, h = s[0], r1 = s.find(r => r[0] === 'T01-S01');
  assert.ok(r1, '有一列');
  assert.equal(r1[h.indexOf('1 字看得清楚')], '是'); assert.equal(r1[h.indexOf('2 唸給我聽有幫助')], '有一點'); assert.equal(r1[h.indexOf('4 知道每一步要做什麼')], '略');
  assert.equal(r1[h.indexOf('最難的活動')], '2-2 面積還是周長'); assert.equal(r1[h.indexOf('老師協助')], '老師唸題'); assert.equal(r1[h.indexOf('學生說的原因或補充')], '周長那題看不懂');
  assert.equal(h.length, 3 + 14 + 5);
});

test('試用紀錄：超過 1000 列、超過 26 欄也寫得進去；快取過期或同一批重複也不重複寫；前面有空白的公式也擋下', () => {
  const { book, api, post, clearCache } = load();
  api.setup();
  assert.ok(book.sheets.get('每題摘要').rows[0].length > 26, '每題摘要的標題超過 26 欄');
  for (let i = 0; i < 11; i++) assert.equal(post({ key: 'field-2026', rows: Array.from({ length: 100 }, () => row('操作紀錄', { event: '步驟檢核' })) }).ok, true);
  assert.equal(book.sheets.get('操作紀錄').rows.length, 1101);
  const a = row('教師觀察', { note: ' \t=1+1' });
  post({ key: 'field-2026', rows: [a, a] });
  clearCache();   // 超過 6 小時，快取已經沒有了
  assert.deepEqual(post({ key: 'field-2026', rows: [a] }).saved, [a.rid]);
  const obs = book.sheets.get('教師觀察').rows;
  assert.equal(obs.length, 2, '只寫一次');
  assert.equal(obs[1][obs[0].indexOf('實際行為')], "' \t=1+1");
});

test('第 40 版：每題摘要保留舊欄位，新欄位另外寫在最後', () => {
  // 兩種舊表：三欄都沒有；只有「請老師次數」
  for (const missing of [3, 2]) {
  const { book, api, post } = load(); api.setup();
  const rows = book.sheets.get('每題摘要').rows;
  assert.deepEqual(rows[0].splice(-missing), ['請老師次數', '重做同一題', '只看示範或例題'].slice(-missing));
  const old = Array(rows[0].length).fill(''); old[0] = 'old'; old[rows[0].indexOf('其他')] = '舊備註'; rows.push(old);
  post({ key: 'field-2026', rows: [row('每題摘要', { deadClicks: 3, askTeacher: 2, again: '是', watched: '否', extra: 'test' })] });
  const [header, previous, data] = rows;
  const at = header.indexOf('請老師次數');
  assert.equal(at, header.indexOf('其他') + 1); assert.equal(previous[at - 1], '舊備註');
  assert.equal(data[at - 2], 3); assert.equal(JSON.parse(data[at - 1]).extra, 'test'); assert.deepEqual(data.slice(at, at + 3), [2, '是', '否']);
  assert.deepEqual(header.slice(at), ['請老師次數', '重做同一題', '只看示範或例題']);
  }
});

test('第 40 版：更早建立的試算表（欄位較少、順序不同）依標題名稱寫入，不會放錯欄', () => {
  const { book, api, post, clearCache } = load(); api.setup();
  const sh = book.sheets.get('每題摘要'), late = ['第一次動作秒數', '無效點擊次數', '請老師次數', '重做同一題', '只看示範或例題'];
  // 正式試算表的樣子：「自己按我卡住了」後面直接是「其他」
  const old = sh.rows[0].filter(t => !late.includes(t)); assert.equal(old.at(-1), '其他'); assert.equal(old.at(-2), '自己按我卡住了'); assert.equal(old.length, 29);
  const oldRow = old.map((t, i) => '舊' + i); sh.rows.length = 0; sh.rows.push([...old], [...oldRow]);
  const got = r => Object.fromEntries(sh.rows[0].map((t, i) => [t, r[i]]));
  api.setup(); api.setup();
  assert.deepEqual(sh.rows[0], [...old, ...late]); assert.deepEqual(sh.rows[1], oldRow, '舊資料不動');
  const a = row('每題摘要', { stuckPressed: 4, steps: 3, firstActionSecs: 8.5, deadClicks: 3, askTeacher: 2, again: '否', watched: '是', classCode: 'ABC' });
  post({ key: 'field-2026', rows: [a] }); clearCache(); post({ key: 'field-2026', rows: [a] });
  assert.equal(sh.rows.length, 3, '重送不會重複');
  const d = got(sh.rows[2]);
  assert.deepEqual([d['紀錄編號'], d['自己按我卡住了'], d['步數'], ...late.map(t => d[t])], [a.rid, 4, 3, 8.5, 3, 2, '否', '是']);
  assert.deepEqual(JSON.parse(d['其他']), { classCode: 'ABC' });
  // 沒有重新執行 setup、老師在中間自己加了一欄，也不會錯位
  const ob = book.sheets.get('教師觀察'), head = ob.rows[0].filter(t => !['教學階段', '研究階段'].includes(t)); head.splice(7, 0, '我的備註'); ob.rows.length = 0; ob.rows.push(head);
  post({ key: 'field-2026', rows: [row('教師觀察', { note: '舉手', mode: 'self', tag: '分心' })] });
  const o = Object.fromEntries(ob.rows[0].map((t, i) => [t, ob.rows[1][i]]));
  assert.deepEqual([o['實際行為'], o['教學階段'], o['快速紀錄'], o['我的備註'], o['學生代號']], ['舉手', 'self', '分心', '', 'T01-S01']);
});
