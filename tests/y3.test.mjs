// 第 42 版：第三年學生端研究流程的計算、名單 API 與研究管理頁
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import vm from 'node:vm';

const ctx = { window: {}, Date, Math, JSON, Set, Map, Number, String, Object, Array }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../public/study-y3.js', import.meta.url), 'utf8'), ctx);
const Y = ctx.window.areaY3, plain = x => JSON.parse(JSON.stringify(x));
const T0 = Date.parse('2026-03-01T09:00:00+08:00'), DAY = 86400000, MIN = 60000;
const local = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
const run = (n, acc, o = {}) => ({ id: 'p' + n, student: 'T01-S01', workspace: 'T01', setId: 'area@1', formId: 'F1', sessionNo: n, phase: '', status: 'done', startedAt: T0 + n * DAY, endedAt: T0 + n * DAY + 10 * MIN, summary: { firstSubmitAccuracy: acc, dataPoint: true, valid: 10, items: 10, independentStepRate: 50, errorSteps: 0, selfCorrected: 0, selfCorrectionRate: null, minutes: 10 }, ...o });
const ev = (n, phase, min, event, x = {}, d = {}) => ({ sessionNo: n, sessionId: 's' + n, phase, time: local(T0 + n * DAY + min * MIN), event, mode: 'self', actId: 'rectangle', cycle: 1, detail: JSON.stringify(d), ...x });
// 一節教學：探試 0–10 分，之後 12–32 分做一題
const lesson = (n, phase, act = 'rectangle') => [ev(n, phase, 12, '步驟檢核', { correct: '是', actId: act }), ev(n, phase, 32, '整題完成', { actId: act }, { maxHintLevel: 0, errors: 0 })];
const hist = (...l) => l.map(([phase, n, code = 'T01-S01']) => ({ kind: 'student', participant: code, phase, at: T0 + n * DAY - MIN }));
const seq = (from, vals) => vals.map((v, i) => run(from + i, v));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test('課前探試歸屬先前接受的教學條件：切換到 B 當天課前的探試仍算 A', () => {
  const s = Y.student({ code: 'T01-S01', runs: [...seq(1, [20, 20, 20, 30, 20, 20]), run(7, 20, { phase: 'B' }), run(8, 60, { phase: 'B' })], events: [...lesson(7, 'B'), ...lesson(8, 'B')], history: hist(['A', 1], ['B', 7]) });
  assert.deepEqual(plain(s.points.map(p => p.phase)), ['A', 'A', 'A', 'A', 'A', 'A', 'A', 'B']);
  assert.deepEqual(plain(s.by.B), [60]);
});

test('階段最後一節教學之後另做的探試，仍算那個階段；切到維持期才算維持', () => {
  const after = { sessionNo: 8, startedAt: T0 + 8 * DAY + 60 * MIN, endedAt: T0 + 8 * DAY + 70 * MIN, phase: 'BC' };
  const s = Y.student({ code: 'T01-S01', runs: [run(8, 70, { phase: 'BC' }), run(9, 90, after), run(24, 90, { phase: 'maintain' })], events: [...lesson(7, 'B'), ...lesson(8, 'BC')], history: hist(['B', 7], ['BC', 8], ['maintain', 9]) });
  assert.deepEqual(plain(s.points.map(p => p.phase)), ['B', 'BC', 'maintain']);
  const f = plain(Y.followUp(s, T0 + 40 * DAY)); assert.deepEqual(f.weeks.map(w => !!w.done), [true, false, false]); assert.equal(f.weeks[1].late, true);
});

test('A 轉 B：6 點、全距 20 以內、平穩或下降；上升或全距太大就不行', () => {
  const next = vals => { const s = Y.student({ code: 'T01-S01', runs: seq(1, vals), history: hist(['A', 1]) }); return Y.transition(s, [s]); };
  assert.equal(next([20, 30, 20, 30, 20, 20]).ready, true);
  assert.equal(next([20, 30, 20, 40, 30, 20]).ready, true, '全距剛好 20、下降');
  assert.equal(next([20, 30, 20, 20, 30, 40]).ready, false, '上升');
  assert.equal(next([20, 30, 20, 50, 20, 20]).ready, false, '全距 30');
  assert.equal(next([20, 20, 20, 20, 20]).ready, false, '只有 5 點');
});

test('後續學生要等前一位有效果；前一位滿 9 節仍沒有改善時可以依預定時點進入', () => {
  const second = Y.student({ code: 'T01-S02', runs: seq(1, [20, 20, 20, 20, 20, 20]), history: hist(['A', 1, 'T01-S02']) });
  const first = (b, lessons) => Y.student({ code: 'T01-S01', runs: [...seq(1, [20, 20, 20, 20, 20, 20, 20]), ...seq(8, b)], events: range(7, 6 + lessons).flatMap(n => lesson(n, 'B')), history: hist(['A', 1], ['B', 7]) });
  const ready = p => Y.transition(second, [p, second]);
  assert.equal(ready(first([30, 40, 50, 50], 4)).ready, false, '只有 4 點');
  assert.equal(ready(first([20, 20, 30, 40, 50], 5)).ready, true, '5 點而且連續 3 點高於中位數');
  assert.equal(ready(first([30, 20, 30, 20, 30], 5)).ready, false, '沒有連續 3 點');
  const late = ready(first([20, 20, 20, 20, 20, 20, 20, 20, 20], 9)); assert.equal(late.ready, true); assert.match(late.notes[0], /預定時點/);
});

test('B 轉 BC：全距 10 以內，而且離上一位轉入至少 5 次探試；達 90% 要提醒', () => {
  const make = (code, vals, h) => Y.student({ code, runs: [run(1, 20), ...seq(3, vals)], events: range(2, 2 + vals.length).flatMap(n => lesson(n, 'B')), history: h });
  const a = make('T01-S01', [90, 90, 100, 90, 90], hist(['B', 2])), t = Y.transition(a, [a]);
  assert.equal(t.ready, true); assert.match(t.notes[0], /90%/);
  const other = Y.student({ code: 'T01-S02', history: hist(['B', 2, 'T01-S02'], ['BC', 5, 'T01-S02']) });
  assert.equal(Y.transition(a, [other, a]).ready, false, '轉入後只做了 3 次探試');
  const c = make('T01-S01', [60, 60, 70, 60, 80], hist(['B', 2])); assert.equal(Y.transition(c, [c]).ready, false, '全距 20');
});

test('結束介入：BC 至少 5 點，而且最近連續 3 點達 80%', () => {
  const bc = vals => { const s = Y.student({ code: 'T01-S01', runs: seq(2, vals), events: range(1, vals.length).flatMap(n => lesson(n, 'BC')), history: hist(['BC', 1]) }); return Y.transition(s, [s]).ready; };
  assert.equal(bc([80, 80, 80, 80]), false); assert.equal(bc([60, 70, 80, 80, 90]), true); assert.equal(bc([80, 80, 80, 70, 90]), false); assert.equal(bc([60, 70, 80, 80, 90, 70]), true, '達到以後多做一次變低，仍算達到');
});

test('退回前一階段要請主持人確認，下一位也不能自動判定；一天內改回來當成按錯', () => {
  const h = (d, c = 'T01-S01') => [['A', 1, c], ['B', 7, c], ['A', 7 + d, c]], runs = seq(1, [20, 20, 20, 20, 20, 20]);
  const next = d => { const s = Y.student({ code: 'T01-S01', runs, history: hist(...h(d)) }), b = Y.student({ code: 'T01-S02', runs, history: hist(['A', 1, 'T01-S02']) }); return [Y.transition(s, [s, b]), Y.transition(b, [s, b])]; };
  const [self, second] = next(3); assert.equal(self.ready, false); assert.match(self.checks[0].text, /主持人確認/); assert.match(second.checks.at(-1).text, /T01-S01 曾退回/);
  assert.equal(next(0.5)[0].ready, true);
  // 重複送出同一階段，不會把退回變成按錯；按錯又改回來，進入時間用原來那一次
  const dup = Y.student({ code: 'T01-S01', runs, history: hist(['A', 1], ['B', 7], ['B', 9], ['A', 9.5]) }); assert.equal(dup.back, true);
  const slip = Y.student({ code: 'T01-S01', runs, history: hist(['B', 7], ['A', 9], ['B', 9.1]) }); assert.equal(slip.back, false); assert.equal(slip.enteredB, T0 + 7 * DAY - MIN);
  // 別人退回過階段時，B 轉 BC 也要請主持人確認
  const cur = Y.student({ code: 'T01-S02', runs: [run(1, 20), ...seq(3, [60, 60, 60, 60, 60])], events: range(2, 7).flatMap(n => lesson(n, 'B')), history: hist(['B', 2, 'T01-S02']) });
  assert.equal(Y.transition(cur, [cur]).ready, true); assert.equal(Y.transition(cur, [dup, cur]).ready, false);
});

test('同一天連續切換：保留 B 的進入時間並提醒；誤按再改回，用原來的進入時間', () => {
  const s = l => Y.student({ code: 'T01-S01', history: hist(...l) }), a = s([['A', 1], ['B', 7], ['B', 7.01], ['BC', 7.05]]), b = s([['A', 1], ['B', 7], ['BC', 7.1], ['B', 7.11]]), c = s([['A', 1], ['BC', 7], ['B', 7.01]]);
  assert.equal(a.enteredB, T0 + 7 * DAY - MIN); assert.equal(a.phase, 'BC'); assert.ok(a.warnings.some(w => /不到一天內換了兩個階段/.test(w)));
  assert.equal(b.enteredB, T0 + 7 * DAY - MIN); assert.equal(b.phase, 'B'); assert.equal(b.enteredBC, null); assert.equal(b.back, false);
  assert.deepEqual([c.phase, c.enteredBC, c.back], ['B', null, false]);
});

test('老師提早結束、還有題目沒做的探試不列入；都做完才按結束、或時間到的照算', () => {
  const p = (n, status, unanswered) => run(n, 20, { status, summary: { firstSubmitAccuracy: 20, dataPoint: true, unanswered } }), s = Y.student({ code: 'T01-S01', runs: [p(1, 'stopped', 8), p(2, 'stopped', 0), p(3, 'timeout', 3)] });
  assert.deepEqual(plain(s.all.map(x => x.skip)), ['老師提早結束，8 題沒做', '', '']);
});

test('教學劑量：扣掉探試、題數分類、教師提示與獨立完成', () => {
  const events = [
    ev(1, 'BC', -2, '進入步驟'),                                    // 探試前只打開頁面
    ev(1, 'BC', 3, '步驟檢核', { mode: 'probe' }),
    ev(1, 'BC', 12, '小方示範選擇', { mode: 'demo' }, { tutorStage: 'demo' }), ev(1, 'BC', 15, '整題完成', { mode: 'demo' }, { tutorStage: 'demo' }),
    ev(1, 'BC', 18, '教師提示', { cycle: 2 }, { level: 'gesture' }), ev(1, 'BC', 20, '整題完成', { cycle: 2 }, { maxHintLevel: 0, errors: 0 }),
    ev(1, 'BC', 25, '整題完成', { cycle: 3 }, { maxHintLevel: 0, errors: 0 }), ev(1, 'BC', 28, '整題完成', { cycle: 4 }, { maxHintLevel: 2, errors: 1 }),
    ev(1, 'BC', 30, '實物操作', { cycle: 5 }, { by: '老師' }), ev(1, 'BC', 31, '教師接手', { cycle: 5 }), ev(1, 'BC', 32, '獨立作答', { cycle: 6 }, { numCorrect: true, unitCorrect: true })];
  const [d] = plain(Y.doseOf(events, [{ sessionNo: 1 }], [run(1, 50)]));
  assert.equal(d.minutes, 20); assert.equal(d.probeMinutes, 10); assert.equal(d.items, 5); assert.equal(d.demo, 1); assert.equal(d.self, 4);
  assert.equal(d.independent, 2, '沒有提示的一題加自己挑戰一題；老師提示過的不算');
  assert.equal(d.prompts, 2); assert.equal(d.promptRate, 0.4); assert.deepEqual(d.level, { verbal: 0, gesture: 1, model: 0, handsOn: 1 }); assert.equal(d.takeovers, 1); assert.deepEqual(d.stages, ['demo']);
  // 教學 30 分鐘，中間插入 5 分鐘探試：25 分鐘
  const mid = plain(Y.doseOf([ev(1, 'B', 0, '步驟檢核'), ev(1, 'B', 5, '步驟檢核'), ev(1, 'B', 20, '步驟檢核'), ev(1, 'B', 30, '整題完成')], [], [run(1, 50, { startedAt: T0 + DAY + 10 * MIN, endedAt: T0 + DAY + 15 * MIN })]))[0];
  assert.equal(mid.minutes, 25); assert.equal(mid.idle, 10);
  // 教學後另做探試，之後只留下一筆打開頁面的紀錄：不算進教學時間
  const tail = plain(Y.doseOf([ev(1, 'B', 0, '步驟檢核'), ev(1, 'B', 20, '整題完成'), ev(1, 'B', 45, '進入步驟')], [], [run(1, 50, { startedAt: T0 + DAY + 25 * MIN, endedAt: T0 + DAY + 35 * MIN })]))[0];
  assert.equal(tail.minutes, 20);
  assert.equal(Y.doseOf([ev(1, 'B', 1, '進入步驟')], [], []).length, 0, '只打開頁面不算一節教學');
});

test('學生裝置的時間或時區不對時要提醒', () => {
  const warn = at => Y.student({ code: 'T01-S01', events: lesson(2, 'B'), sessions: [{ sessionNo: 2, startedAt: at }] }).warnings.some(w => /裝置的時間/.test(w)), t = T0 + 2 * DAY;
  assert.equal(warn(t), false); assert.equal(warn(t + 8 * 3600000), true); assert.equal(warn(t - 8 * 3600000), true);
});

test('作廢的節次、有效題數不足不列入；沒有錯誤記為無修正機會', () => {
  const s = Y.student({ code: 'T01-S01', runs: [run(1, 20), run(2, 80), run(3, 50, { summary: { firstSubmitAccuracy: 50, dataPoint: false } }), run(4, null, { status: 'running', summary: {} })], sessions: [{ sessionNo: 2, invalidAt: 1, invalidReason: 'unwell' }] });
  assert.deepEqual(plain(s.all.map(p => p.skip)), ['', '本節作廢', '有效題數不足', '沒有做完']); assert.deepEqual(plain(s.by.A), [20]); assert.equal(s.points[0].selfCorrection, null);
  const inv = Y.student({ code: 'T01-S01', runs: [run(3, 20)], events: lesson(2, 'B'), sessions: [{ sessionNo: 2, invalidAt: 1 }] }); assert.equal(inv.points[0].phase, 'A', '作廢的 B 節次不改變下一次探試的歸屬');
});

test('轉期的同步探試與活動範圍；按錯階段又改回來時，進入時間用後來那一次', () => {
  const a = Y.student({ code: 'T01-S01', events: [...range(1, 3).flatMap(n => lesson(n, 'B')), ...range(4, 6).flatMap(n => lesson(n, 'BC', 'square'))], history: hist(['B', 1], ['A', 2], ['B', 3], ['BC', 4]) });
  assert.equal(a.enteredB, T0 + 3 * DAY - MIN); assert.equal(Y.scopeCheck(a).same, false);
  const b = Y.student({ code: 'T01-S04', role: 'standby', runs: [run(5, 20)], history: hist(['A', 1, 'T01-S04']) }), sync = plain(Y.syncProbes([a, b]));
  assert.deepEqual(sync.map(m => [m.phase, m.others[0].days]), [['B', 2], ['BC', 1]]);
});

test('同時事件發生時的研究階段：跨階段都列、研究開始以前是空的', () => {
  const s = Y.student({ code: 'T01-S01', history: hist(['A', 1], ['B', 7], ['BC', 12]) }), d = n => new Date(T0 + n * DAY + 8 * 3600000).toISOString().slice(0, 10), at = (a, b = a) => plain(Y.phasesDuring(s, d(a), d(b)));
  assert.deepEqual(at(0), []); assert.deepEqual(at(3), ['A']); assert.deepEqual(at(5, 8), ['A', 'B']); assert.deepEqual(at(7), ['B']); assert.deepEqual(at(1, 40), ['A', 'B', 'BC']);
});

// ---------- API 與畫面 ----------
const ready = fs.existsSync(new URL('../dist/server/index.js', import.meta.url));
let chromium = null; try { ({ chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')); } catch { /* 略過 */ }
async function site() {
  const worker = (await import('../dist/server/index.js')).default, { makeD1 } = await import('../scripts/d1-sqlite.mjs');
  const env = { TEACHER_EMAIL: 'preview@example.test', DB: makeD1(), TEST_SESSION_SECRET: 'y3-session-secret-for-class-codes', TEST_PASSWORD: 'y3-pass' };
  const call = async (path, body, email = 'preview@example.test') => { const r = await worker.fetch(new Request('https://x.test' + path, { method: body ? 'POST' : 'GET', headers: { 'oai-authenticated-user-id': email, 'oai-authenticated-user-email': email, ...(body ? { 'content-type': 'application/json', origin: 'https://x.test' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), env); return { status: r.status, data: await r.json() }; };
  return { worker, env, call };
}

test('名單 API：只有主持人能用，檢查格式並留歷程', { skip: !ready }, async () => {
  const { call } = await site(), good = { students: [{ code: 'T01-S01', role: 'formal', ws: '' }, { code: 'T01-S04', role: 'standby', ws: 'T01' }], sets: ['area@1'] };
  assert.deepEqual((await call('/api/study/y3')).data.config, { students: [], sets: [], history: [] });
  assert.equal((await call('/api/study/y3', good)).status, 200);
  const cfg = (await call('/api/study/y3')).data.config; assert.deepEqual(cfg.students, good.students); assert.equal(cfg.history.length, 1);
  for (const bad of [{ ...good, students: [good.students[0], good.students[0]] }, { ...good, students: [{ code: ['T01-S01'], role: 'formal', ws: '' }] }, { ...good, students: [{ code: 'x', role: 'formal', ws: '' }] }, { ...good, sets: ['<b>'] }, { students: [null], sets: [] }, {}]) assert.equal((await call('/api/study/y3', bad)).status, 400);
  assert.ok((await call('/api/study/y3', undefined, 'other@example.test')).status >= 401); assert.ok((await call('/api/study/y3-events?student=T01-S01&ws=T01', undefined, 'other@example.test')).status >= 401);
  assert.equal((await call('/api/study/y3-events?student=bad&ws=T01')).status, 400); assert.deepEqual((await call('/api/study/y3-events?student=T01-S01&ws=T01')).data, { rows: [], truncated: false });
});

test('同時事件 API：檢查欄位、刪除只做標記、只有主持人能用', { skip: !ready }, async () => {
  const { call } = await site(), url = '/api/study/y3-outside', good = { student: 'T01-S01', kind: 'class', fromDay: '2026-03-02', toDay: '2026-03-06', area: 'yes', minutes: 80, note: '原班教長方形面積' };
  assert.equal((await call(url, good)).status, 200); assert.equal((await call(url, { ...good, minutes: null, note: '' })).status, 200);
  for (const bad of [{ student: 'x' }, { student: ['T01-S01'] }, { kind: 'z' }, { fromDay: '2026-02-30' }, { toDay: '2026-03-01' }, { area: '' }, { minutes: -1 }, { minutes: 1.5 }, { note: '<b>' }, { note: '字'.repeat(101) }]) assert.equal((await call(url, { ...good, ...bad })).status, 400, JSON.stringify(bad));
  const [first] = (await call(url)).data.rows; assert.equal(first.note, good.note); assert.equal(first.voidAt, null);
  assert.equal((await call(url, { void: first.id })).status, 200); assert.equal((await call(url, { void: 999 })).status, 404);
  const rows = (await call(url)).data.rows; assert.equal(rows.length, 2, '刪除後原始紀錄還在'); assert.ok(rows.find(r => r.id === first.id).voidAt);
  assert.ok((await call(url, undefined, 'other@example.test')).status >= 401); assert.ok((await call(url, good, 'other@example.test')).status >= 401);
});

test('研究管理頁：第三年區塊顯示資料點、轉換條件與劑量', { skip: !ready || !chromium }, async t => {
  const { worker, env, call } = await site(), db = env.DB;
  await db.prepare('INSERT INTO probe_sets (id,kind,title,set_json,created_at) VALUES (?,?,?,?,?)').bind('area@1', 'probe', '面積探試', '{"forms":[]}', 1).run();
  const save = async (code, runs, events, phases) => {
    for (const r of runs) { await db.prepare('INSERT INTO probe_runs (id,workspace,student,set_id,form_id,session_no,phase,started_at,ended_at,status,summary_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(code + r.id, 'T01', code, r.setId, r.formId, r.sessionNo, r.phase, r.startedAt, r.endedAt, r.status, JSON.stringify(r.summary)).run(); await db.prepare('INSERT INTO research_sessions (workspace,student,no,started_at) VALUES (?,?,?,?)').bind('T01', code, r.sessionNo, r.startedAt).run(); }
    let i = 0; for (const e of events) await db.prepare('INSERT INTO research_events (rid,workspace,student,session_no,sheet,time,data_json,received_at) VALUES (?,?,?,?,?,?,?,?)').bind(`${code}-${i++}`, 'T01', code, e.sessionNo, '操作紀錄', e.time, JSON.stringify(e), 1).run();
    for (const h of phases) await db.prepare('INSERT INTO participant_phases (kind,participant,phase,actor,at) VALUES (?,?,?,?,?)').bind('student', code, h.phase, 'main', h.at).run();
  };
  await save('T01-S01', [...seq(1, [20, 30, 20, 20, 30, 20, 20]), ...seq(8, [40, 50, 60, 60, 60]), ...seq(13, [70, 80, 80, 90, 90])], [...range(7, 11).flatMap(n => lesson(n, 'B')), ...range(12, 17).flatMap(n => lesson(n, 'BC'))], hist(['A', 1], ['B', 7], ['BC', 12]));
  await save('T01-S02', seq(1, [10, 20, 20, 20, 20, 20, 10, 20, 20, 20]), [], hist(['A', 1, 'T01-S02']));
  await call('/api/study/y3', { students: [{ code: 'T01-S01', role: 'formal', ws: '' }, { code: 'T01-S02', role: 'formal', ws: '' }], sets: ['area@1'] });
  let base; const server = http.createServer(async (req, res) => { const chunks = []; for await (const c of req) chunks.push(c); const headers = new Headers(req.headers); headers.set('oai-authenticated-user-id', 'local'); headers.set('oai-authenticated-user-email', 'preview@example.test'); const r = await worker.fetch(new Request(base + req.url, { method: req.method, headers, ...(req.method === 'GET' ? {} : { body: Buffer.concat(chunks) }) }), env); res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch(); t.after(async () => { await browser.close(); server.close(); });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2 }), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/study.html'); await page.waitForSelector('#y3Points');
  const text = await page.$eval('#y3Out', e => e.innerText);
  assert.match(text, /T01-S01\s+BC 加入小老師小方\s+7／5／5／0\s+✓ 可以轉入維持／類化期/); assert.match(text, /T01-S02\s+A 基線\s+10／0／0／0\s+✓ 可以轉入B/);
  assert.equal(await page.$$eval('#y3Out svg', l => l.length), 2); assert.equal(await page.$$eval('#y3Out svg:first-of-type .y3-dot', l => l.length), 27);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#y3Dose')]); const csv = fs.readFileSync(await dl.path(), 'utf8'); assert.equal(csv.trim().split('\r\n').length, 12); assert.match(csv, /"教學分鐘"/);
  // 同時事件：新增、圖上出現、刪除要按兩次
  await page.click('#y3Outside summary'); await page.fill('#y3oFrom', '2026-03-10'); await page.fill('#y3oTo', '2026-03-09'); await page.click('#y3oAdd');
  await page.waitForFunction(() => /結束不能早於開始/.test(document.querySelector('#y3oMsg')?.textContent || ''));
  await page.fill('#y3oTo', '2026-03-14'); await page.fill('#y3oNote', '原班教到長方形面積'); await page.click('#y3oAdd'); await page.waitForSelector('[data-y3-void]');
  assert.match(await page.$eval('#y3Outside', e => e.innerText), /T01-S01\s+2026-03-10～2026-03-14\s+原班教學\s+有\s+—\s+原班教到長方形面積\s+B、BC/); assert.equal(await page.$$eval('.y3-event', l => l.length), 1);
  if (process.env.LAYOUT_SHOTS) await (await page.$('#y3Out')).screenshot({ path: process.env.LAYOUT_SHOTS + '/y3o.png' });
  await page.click('[data-y3-void]'); assert.equal(await page.$$eval('.y3-event', l => l.length), 1); await page.click('[data-y3-void]'); await page.waitForFunction(() => !document.querySelector('.y3-event') && document.querySelector('#y3Outside'));
  // 切換階段後，第三年區塊跟著更新
  await page.fill('#phaseStudent', 'T01-S02'); await page.selectOption('#phaseStudentSel', 'B'); await page.click('#phaseStudentSave');
  await page.waitForFunction(() => /T01-S02\s+B 網站/.test(document.querySelector('#y3Out')?.innerText || ''));
  if (process.env.LAYOUT_SHOTS) { await page.$$eval('#y3Out details', l => l.forEach(d => { d.open = true; })); await (await page.$('#y3Section')).screenshot({ path: process.env.LAYOUT_SHOTS + '/y3.png' }); }
  await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.$eval('#y3Section', e => e.scrollWidth - e.clientWidth) <= 1, '手機寬度沒有橫向捲動');
  assert.deepEqual(errors, []);
});
