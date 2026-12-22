// 第 41 版：第二年計分、轉換條件與同步探試的計算（public/study-y2.js 的純函式）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const box = { window: {} }; vm.runInNewContext(fs.readFileSync(new URL('../public/study-y2.js', import.meta.url), 'utf8'), box);
const Y = box.window.areaY2, plain = v => JSON.parse(JSON.stringify(v)), DAY = 86400000, T0 = Date.UTC(2027, 1, 1);
const IN = 'insufficient', M = 'maintain', I = 'increase', D = 'decrease', A = 'advance';
const EXP = { S1: [IN, IN, I, I, I, I, I], S2: [IN, IN, D, D, D, D, D], S3: [IN, IN, M, A, A, A, A], S4: [IN, IN, M, M, M, M, M], S5: [IN, IN, M, I, I, I, I] };
const list = (s, given, at = T0, asg = 'a') => EXP[s].map((expected, i) => ({ assignment: asg, scenario: s, sessionNo: i + 1, expected, direction: given[i], aiOn: 0, rawViewed: 0, savedAt: at + i, activeMs: 1000, totalMs: 2000 }));
const right = s => EXP[s].map(e => e === IN ? M : e);

test('計分：觸發節次那一次決定才算一致；延遲從觸發節次起算；提早與先錯後對另外標出', () => {
  assert.equal(Y.scoreScenario(list('S1', right('S1'))).hit, true);
  const late = Y.scoreScenario(list('S3', [M, M, M, M, D, A, A]));
  assert.equal(late.hit, false); assert.equal(late.delay, 2); assert.equal(late.wrongFirst, true); assert.equal(late.trigger, 4);
  const early = Y.scoreScenario(list('S5', [M, I, M, M, M, M, M]));
  assert.equal(early.early, true); assert.equal(early.hit, false); assert.equal(early.delay, null, '觸發前的調整不算完成');
  assert.equal(Y.scoreScenario(list('S2', [M, M, A, M, M, M, M])).hit, false);
  const alt = Y.scoreScenario(list('S2', [M, M, A, M, M, M, M]), [A]); assert.equal(alt.hit, true); assert.equal(alt.byAccept, true);
  assert.equal(Y.scoreScenario(list('S1', [M, M, 'mixed', I, I, I, I])).delay, 1);
  const keep = Y.scoreScenario(list('S4', [I, M, M, M, I, M, M])); assert.deepEqual([keep.need, keep.keepN, keep.keepHit], [false, 5, 4], '資料不足的節次不算');
});

const meta = Object.keys(EXP).map(s => ({ setId: 'x', scenario: s, sessions: 7, accept: [] }));
test('計分總表：每次 4 個情境、每個 25%；沒做完的不算；AI 開關和階段不符的不列入', () => {
  const dec = [...list('S1', right('S1')), ...list('S2', right('S2')), ...list('S3', [M, M, M, M, A, A, A]), ...list('S4', right('S4')), ...list('S5', Array(7).fill(M))], a = { id: 'a', teacher: 'T01', probe: 'P1', setId: 'x', phase: 'baseline', createdAt: T0 };
  const p = Y.scorePoint(a, dec, meta);
  assert.deepEqual([p.rate, p.keepRate, p.earlyRate, p.delayDone, p.delayOpen, p.delayMedian, p.activeMs, p.totalMs, p.usable], [50, 100, 0, 3, 1, 0, 7000, 14000, true]);
  assert.equal(Y.scorePoint(a, dec.slice(1), meta).complete, false);
  assert.equal(Y.scorePoint({ ...a, phase: 'intervention' }, dec, meta).usable, false);
  const c = plain(Y.confusion([p], dec)); assert.deepEqual(c, { increase: { increase: 1, maintain: 1 }, decrease: { decrease: 1 }, advance: { maintain: 1 }, maintain: { maintain: 5 } });
});

const pts = (...r) => r.map(rate => ({ rate })), ok = l => l.every(c => c.ok);
test('轉換條件：基線 6 點、最近 3 點 ≤25 且沒有上升；前一位 ≥5 次且最近 3 點高於基線中位數；9 次沒變化可依預定時點', () => {
  assert.equal(ok(Y.baselineCheck(pts(25, 50, 25, 50, 50, 50))), true);
  assert.equal(ok(Y.baselineCheck(pts(50, 50, 50, 50, 50))), false, '只有 5 點');
  assert.equal(ok(Y.baselineCheck(pts(0, 0, 0, 75, 50, 25))), false, '差距 50');
  assert.equal(ok(Y.baselineCheck(pts(0, 0, 0, 25, 25, 50))), false, '上升');
  assert.equal(ok(Y.baselineCheck(pts(0, 0, 0, 50, 25, 25))), true, '下降不算上升');
  const prev = (b, i) => ({ teacher: 'T01', baseline: pts(...b), intervention: pts(...i) }), base = [25, 25, 50, 50, 25, 50];
  assert.equal(Y.median(base), 37.5);
  assert.equal(ok(Y.previousCheck(prev(base, [50, 50, 75, 50, 50]))), true);
  assert.equal(ok(Y.previousCheck(prev(base, [50, 75, 75, 75]))), false, '只有 4 次');
  assert.equal(ok(Y.previousCheck(prev(base, [75, 75, 75, 75, 25]))), false);
  assert.equal(ok(Y.previousCheck(prev(base, Array(8).fill(25)))), false);
  assert.equal(Y.previousCheck(prev(base, Array(9).fill(25)))[0].note, true);
  assert.equal(ok(Y.previousCheck(null)), true);
});
test('結束條件：至少 5 次、連續 3 次達 75%，或滿 12 次', () => {
  assert.equal(Y.endCheck(pts(75, 75, 75, 75)).met, false);
  assert.equal(Y.endCheck(pts(50, 50, 75, 100, 75)).met, true);
  assert.equal(Y.endCheck(pts(...Array(11).fill(50))).met, false);
  assert.match(Y.endCheck(pts(...Array(12).fill(50))).reason, /未達標/);
});

// 用真的資料格式組出一段研究流程
function study(probes, phases, now, roster) {
  const data = { now, showAdvice: 0, roster: { list: roster }, phases, sets: [{ id: 'x' }, { id: 'y' }, { id: 'z' }], scenarios: meta, assignments: [], decisions: [] };
  probes.forEach(([teacher, day, phase, hits, open], i) => {
    const id = 'a' + i, at = T0 + day * DAY; data.assignments.push({ id, setId: 'x', teacher, probe: 'P', phase, createdAt: at });
    if (open) return;
    ['S1', 'S2', 'S3', 'S5'].forEach((s, k) => data.decisions.push(...list(s, k < hits ? right(s) : Array(7).fill(M), at, id))); data.decisions.push(...list('S4', right('S4'), at, id));
    if (phase !== 'baseline') data.decisions.filter(d => d.assignment === id).forEach(d => { d.aiOn = 1; });
  });
  return data;
}
const roster = [{ teacher: 'T01', role: 'main', order: 1 }, { teacher: 'T02', role: 'main', order: 2 }, { teacher: 'T09', role: 'standby', order: 0 }];
const start = ['T01', 'T02', 'T09'].map(teacher => ({ teacher, phase: 'baseline', at: T0 - DAY }));
test('同步探試：前 3 次全體；有人開始介入時，基線期教師（含候補）要同時做；每次提醒該安排的人', () => {
  const first = ['T01', 'T02', 'T09'].flatMap(t => [0, 4, 8].map(d => [t, d, 'baseline', 1]));
  let r = Y.analyze(study(first, start, T0 + 9 * DAY, roster)), row = t => r.rows.find(x => x.teacher === t);
  assert.ok(r.sync.every(e => e.who.every(w => w.state === 'done')));
  assert.match(row('T01').due.join(), /連續探試/); assert.deepEqual(plain(row('T02').due), [], '第二位要等第一位');
  const more = [...first, ...[10, 11, 12].map(d => ['T01', d, 'baseline', 1])];
  r = Y.analyze(study(more, start, T0 + 13 * DAY, roster)); assert.equal(row('T01').ready, true); assert.equal(row('T02').ready, false);
  // T01 開始介入：T02 已同時做、候補漏掉
  const phases = [...start, { teacher: 'T01', phase: 'intervention', at: T0 + 14 * DAY }], done = [...more, ['T01', 14, 'intervention', 3], ['T02', 15, 'baseline', 1]];
  r = Y.analyze(study(done, phases, T0 + 15 * DAY, roster));
  assert.deepEqual(plain(r.sync.at(-1).who.map(w => [w.teacher, w.state, w.past])), [['T02', 'done', false], ['T09', 'missing', false]]);
  assert.match(row('T09').due.join(), /T01 開始介入/); assert.match(row('T01').due.join(), /1／2/);
  r = Y.analyze(study(done, phases, T0 + 20 * DAY, roster)); assert.equal(r.sync.at(-1).who[1].past, true); assert.deepEqual(plain(row('T09').due), [], '過期的不再提醒，改列為沒有做到');
  // 達到結束條件也要同步；第二位的前一位條件成立
  const end = [...done, ...[17, 21, 24, 28].map(d => ['T01', d, 'intervention', 3])];
  r = Y.analyze(study(end, phases, T0 + 28 * DAY, roster));
  assert.equal(row('T01').ready, true); assert.equal(r.sync.at(-1).kind, 'end'); assert.equal(r.sync.at(-1).at, T0 + 28 * DAY + 6);
  assert.ok(row('T02').checks.slice(3).every(c => c.ok)); assert.match(row('T02').due.join(), /連續探試/);
  // 按錯介入又改回基線，不算開始介入
  r = Y.analyze(study(first, [...start, { teacher: 'T01', phase: 'intervention', at: T0 + 9 * DAY }, { teacher: 'T01', phase: 'baseline', at: T0 + 9 * DAY + 1 }], T0 + 10 * DAY, roster));
  assert.equal(r.sync.filter(e => e.kind === 'start').length, 0);
});
test('維持期在最後一次介入後第 2、3、4 週；退出的教師不列；情境組依輪替且不重複', () => {
  const phases = [...start, { teacher: 'T01', phase: 'intervention', at: T0 }, { teacher: 'T01', phase: 'followup', at: T0 + 21 * DAY }];
  const data = study([['T01', 20, 'intervention', 3], ['T01', 34, 'followup', 3]], phases, T0 + 41 * DAY, [...roster.slice(0, 2), { teacher: 'T09', role: 'out', order: 0 }]);
  const r = Y.analyze(data); assert.equal(r.rows.length, 2); assert.deepEqual(plain(r.rows[0].checks.map(c => c.ok)), [true, false, false]); assert.match(r.rows[0].due.join(), /第 3 週/);
  assert.deepEqual(['T01', 'T02', 'T03'].map((t, i) => Y.suggestSet({ ...data, assignments: [] }, t, i)), ['x', 'y', 'z']);
  assert.equal(Y.suggestSet({ ...data, assignments: [{ teacher: 'T01', setId: 'x' }] }, 'T01', 0), 'y');
  assert.equal(Y.suggestSet({ ...data, assignments: ['x', 'y', 'z'].map(setId => ({ teacher: 'T01', setId })) }, 'T01', 0), '');
});

// ---------- Codex 第 1 輪交叉驗證找到的問題 ----------
const asg = (id, teacher, day, phase, extra = {}) => ({ id, setId: 'x', teacher, probe: 'P', phase, createdAt: T0 + day * DAY, ...extra });
const full = (id, day, aiOn = 0) => ['S1', 'S2', 'S3', 'S4', 'S5'].flatMap(s => list(s, right(s), T0 + day * DAY, id)).map(d => ({ ...d, aiOn }));
test('練習用的情境組不列入：觸發後方向改變、觸發節次不對、缺方向', () => {
  const a = asg('a', 'T01', 0, 'baseline'); assert.equal(Y.scorePoint(a, full('a', 0), meta).usable, true);
  const change = (s, f) => full('a', 0).map(d => d.scenario === s ? { ...d, expected: f(d) } : d);
  for (const dec of [change('S1', d => d.sessionNo >= 5 ? M : d.expected), change('S5', d => d.sessionNo === 3 ? I : d.expected), change('S3', d => d.expected === A ? I : d.expected), change('S4', d => IN)]) {
    const p = Y.scorePoint(a, dec, meta); assert.equal(p.complete, true); assert.equal(p.usable, false); assert.match(p.flags[0], /練習用/);
  }
});
test('維持期依日期配對週次：同一週做三次只算一次，第 21 天算第 3 週', () => {
  const w = (now, ...d) => plain(Y.followWeeks(T0, d.map(x => ({ at: T0 + x * DAY })), T0 + now * DAY).map(x => [x.ok, x.open, x.missed]));
  assert.deepEqual(w(15, 14, 14.1, 14.2), [[true, false, false], [false, false, false], [false, false, false]]);
  assert.deepEqual(w(21, 21), [[false, false, true], [true, false, false], [false, false, false]]);
  assert.deepEqual(w(24, 14), [[true, false, false], [false, true, false], [false, false, false]]);
});
test('達到結束條件後再做低分，仍是可以結束', () => {
  assert.equal(Y.endCheck(pts(75, 75, 75, 75, 75, 0)).met, true); assert.equal(Y.endCheck(pts(75, 75, 75, 0, 0)).met, false);
});
test('同步探試看完成日；不列入的要補做；介入期不列入的不算本週次數', () => {
  const phases = [...start, { teacher: 'T01', phase: 'intervention', at: T0 }], data = (now, assignments, decisions) => ({ now: T0 + now * DAY, showAdvice: 0, roster: { list: roster }, phases, sets: [], scenarios: meta, assignments, decisions });
  const state = d => Y.analyze(d).sync.find(e => e.kind === 'start').who.find(w => w.teacher === 'T02').state;
  assert.equal(state(data(8, [asg('b', 'T02', 0, 'baseline')], full('b', 8))), 'late');
  assert.equal(state(data(1, [asg('b', 'T02', 0, 'baseline')], [])), 'open');
  assert.equal(state(data(3, [asg('b', 'T02', 0, 'baseline')], full('b', 3))), 'done');
  const bad = data(1, [asg('b', 'T02', 1, 'baseline')], full('b', 1, 1)); assert.equal(state(bad), 'invalid');
  assert.match(Y.analyze({ ...bad, assignments: [asg('i', 'T01', 1, 'intervention')], decisions: full('i', 1, 0) }).rows[0].due.join(), /0／2/);
});
test('介入期誤切基線又馬上改回：開始日不變；中間有指派就算真的切換', () => {
  const phases = [...start, { teacher: 'T01', phase: 'intervention', at: T0 }, { teacher: 'T01', phase: 'baseline', at: T0 + 16 * DAY }, { teacher: 'T01', phase: 'intervention', at: T0 + 16.01 * DAY }];
  const at = assignments => Y.analyze({ now: T0 + 17 * DAY, showAdvice: 0, roster: { list: roster }, phases, sets: [], scenarios: meta, assignments, decisions: [] }).sync.find(e => e.kind === 'start').at;
  assert.equal(at([]), T0); assert.equal(at([asg('z', 'T01', 16.005, 'baseline')]), T0 + 16.01 * DAY);
});

// ---------- Codex 第 2 輪交叉驗證找到的問題 ----------
test('指派當時檢查不合格的情境組不列入', () => {
  assert.equal(Y.scorePoint(asg('a', 'T01', 0, 'baseline', { setOk: false }), full('a', 0), meta).usable, false);
  assert.equal(Y.scorePoint(asg('a', 'T01', 0, 'baseline', { setOk: true }), full('a', 0), meta).usable, true);
});
const flow = (now, ...l) => Y.analyze({ now: T0 + now * DAY, showAdvice: 0, roster: { list: roster }, phases: [...start, ...l.map(([phase, d]) => ({ teacher: 'T01', phase, at: T0 + d * DAY }))], sets: [], scenarios: meta, assignments: [], decisions: [] });
const began = r => r.sync.find(e => e.kind === 'start' && e.teacher === 'T01')?.at;
test('剛開始介入就誤切：維持期可以還原開始日；退回過基線分不出來，請主持人確認', () => {
  let r = flow(15, ['intervention', 14], ['followup', 14.9], ['intervention', 14.91]); assert.equal(began(r), T0 + 14 * DAY); assert.deepEqual(plain(r.rows[0].warn), []);
  r = flow(15, ['intervention', 14], ['baseline', 14.9], ['intervention', 14.91]); assert.equal(began(r), T0 + 14.91 * DAY); assert.match(r.rows[0].warn.join(), /確認開始日/);
  r = flow(20, ['intervention', 14], ['baseline', 16], ['intervention', 16.01]); assert.equal(began(r), T0 + 14 * DAY); assert.equal(r.rows[0].warn.length, 0, '已經介入超過一天，再誤切基線不到一天，分得出來');
});
test('退回基線超過一天再重新介入：提醒主持人，不自動判定可以結束，也不列出早於開始日的結束', () => {
  const back = [...start, ...[['intervention', 1], ['baseline', 20], ['intervention', 22]].map(([phase, d]) => ({ teacher: 'T01', phase, at: T0 + d * DAY }))];
  const r = Y.analyze(study([2, 5, 9, 12, 16].map(d => ['T01', d, 'intervention', 3]), back, T0 + 22 * DAY, roster)), t = r.rows[0];
  assert.match(t.warn.join(), /曾退回前一個階段/); assert.equal(t.ready, false); assert.equal(r.sync.some(e => e.kind === 'end'), false);
});
test('介入未滿 5 次時，寫的是還沒滿 5 次', () => {
  const r = Y.analyze(study([1, 4, 8].map(d => ['T01', d, 'intervention', 3]), [...start, { teacher: 'T01', phase: 'intervention', at: T0 }], T0 + 9 * DAY, roster));
  assert.equal(r.rows[0].checks[0].text, '介入 3／5 次，還沒滿 5 次');
});
test('前一位曾退回前一階段：下一位待主持人確認；維持期退回再切回，不自動判定完成', () => {
  const back = [...start, ...[['intervention', 1], ['baseline', 20], ['intervention', 22]].map(([phase, d]) => ({ teacher: 'T01', phase, at: T0 + d * DAY }))];
  const probes = [...['T01', 'T02'].flatMap(t => [0, 0.1, 0.2, 0.3, 0.4, 0.5].map(d => [t, d, 'baseline', 1])), ...[2, 5, 9, 12, 16].map(d => ['T01', d, 'intervention', 3])];
  const second = ph => Y.analyze(study(probes, ph, T0 + 23 * DAY, roster)).rows[1];
  assert.equal(second(back.slice(0, 4)).ready, true); assert.equal(second(back).ready, false); assert.match(second(back).checks.at(-1).text, /請主持人確認/);
  const keep = [['intervention', 1], ['followup', 17], ['intervention', 40], ['followup', 44]].map(([phase, d]) => ({ teacher: 'T01', phase, at: T0 + d * DAY }));
  const fin = ph => Y.analyze(study([...[2, 5, 9, 12, 16].map(d => ['T01', d, 'intervention', 3]), ...[30, 37, 44].map(d => ['T01', d, 'followup', 3])], [...start, ...ph], T0 + 45 * DAY, roster)).rows[0];
  assert.equal(fin(keep.slice(0, 2)).ready, true); assert.equal(fin(keep).ready, false);
});
