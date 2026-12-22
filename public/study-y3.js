'use strict';
// 第 42 版：第三年（學生端）研究流程。依 116 國科會申請書（12/17 送出版）PDF 第 32–40 頁。
// 上半部是純計算（window.areaY3，測試直接載入），下半部是研究管理頁的「第三年」區塊。只讀現有紀錄，不改學生頁。
(() => {
  // 申請書寫定的門檻
  const RULES = { aMin: 6, aRange: 20, bMin: 5, bRange: 10, bcMin: 5, bcTarget: 80, last: 3, prevB: 5, prevRun: 3, prevSessions: 9, bcGap: 5, bCeil: 90, maintainWeeks: [2, 3, 4], genMin: 2, scope: 3, probeMin: 15, lessonMin: 40 };
  const DAY = 86400000, MIN = 60000;
  // 真的有在教或練的紀錄；只是打開頁面不算教過
  const CORE = new Set(['步驟檢核', '整題完成', '獨立作答', '小方示範選擇', '小方陪做選擇']);
  // 和教學無關的紀錄，不算進教學時間
  const NOT_TEACHING = new Set(['本節作廢', '學生問卷', '學生回饋', '學生心情', '教師觀察', '技術中斷', '重新整理後接著做', '操作練習']);
  const LEVELS = { verbal: '口語', gesture: '手勢', model: '示範', handsOn: '實物' };
  const yes = v => v === true || v === '是';
  const round1 = n => Math.round(n * 10) / 10;
  const median = l => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : round1((s[m - 1] + s[m]) / 2); };
  const detail = r => { if (r && typeof r.detail === 'object' && r.detail) return r.detail; try { const d = JSON.parse(r.detail); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };
  // 紀錄的時間是學校裝置的當地時間（台灣），沒有時區；伺服器時間是毫秒
  const stamp = t => typeof t === 'number' ? t : Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(t || '') ? t : String(t || '').replace(' ', 'T') + '+08:00');
  // 日期一律用台灣時間
  const day = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
  const range = l => Math.max(...l) - Math.min(...l);
  // 平穩或下降：最近幾點的最小平方斜率不大於 0
  const slope = l => { const mx = (l.length - 1) / 2, my = l.reduce((a, b) => a + b, 0) / l.length; let n = 0, d = 0; l.forEach((v, i) => { n += (i - mx) * (v - my); d += (i - mx) ** 2; }); return d ? n / d : 0; };
  const runOf = (l, n, ok) => { let k = 0; for (const v of l) { k = ok(v) ? k + 1 : 0; if (k >= n) return true; } return false; };

  // ---------- 每節教學劑量 ----------
  // events：一位學生的操作紀錄；sessions：開始本節的紀錄；runs：這位學生的探試（用來扣掉探試時間）
  function doseOf(events, sessions, runs) {
    const bySession = new Map(), info = new Map(sessions.map(s => [Number(s.sessionNo), s]));
    for (const e of events) {
      const no = Number(e.sessionNo); if (!no || e.mode === 'probe' || NOT_TEACHING.has(e.event)) continue;
      const at = stamp(e.time); if (!Number.isFinite(at)) continue;
      if (!bySession.has(no)) bySession.set(no, []); bySession.get(no).push({ ...e, at, d: detail(e) });
    }
    const out = [];
    for (const [no, raw] of [...bySession].sort((a, b) => a[0] - b[0])) {
      const list = raw.map((e, i) => [e, i]).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map(x => x[0]);
      const core = list.filter(e => CORE.has(e.event)); if (!core.length) continue;
      const probes = runs.filter(r => Number(r.sessionNo) === no);
      // 教學時間：從教學開始到最後一筆操作，扣掉中間的探試。探試前只打開頁面、沒有作答的那段不算
      const tests = probes.map(p => [p.startedAt, p.endedAt || p.startedAt + RULES.probeMin * MIN]), busy = (x, y) => tests.reduce((n, [p, q]) => n + Math.max(0, Math.min(y, q) - Math.max(x, p)), 0);
      const lead = tests.filter(([p]) => p <= core[0].at).map(([, q]) => q), from = list.find(e => e.at >= Math.min(core[0].at, Math.max(0, ...lead))) || core[0];
      const lastCore = core.at(-1).at; const tail = tests.filter(([p]) => p >= lastCore).map(([p]) => p), used = list.filter(e => e.at >= from.at && e.at <= Math.min(Infinity, ...tail));
      const end = used.at(-1).at, idle = Math.max(0, ...used.slice(1).map((e, i) => e.at - used[i].at - busy(used[i].at, e.at)));
      const key = e => [e.sessionId || '', e.actId, e.cycle].join('|');
      const prompts = list.filter(e => e.event === '教師提示' || e.event === '實物操作'), takeovers = list.filter(e => e.event === '教師接手');
      const helped = new Set([...prompts, ...takeovers].map(key));
      const done = list.filter(e => e.event === '整題完成'), paper = list.filter(e => e.event === '獨立作答');
      const demo = done.filter(e => e.mode === 'demo'), self = done.filter(e => e.mode === 'self');
      const alone = self.filter(e => Number(e.d.maxHintLevel) === 0 && e.d.maxHintLevel !== '' && e.d.maxHintLevel !== null && Number(e.d.errors) === 0 && !e.d.watched && !helped.has(key(e))).length
        + paper.filter(e => e.d.numCorrect === true && e.d.unitCorrect === true && !e.d.aidUsed && !helped.has(key(e))).length;
      const items = done.length + paper.length, s = info.get(no) || {};
      const level = Object.fromEntries(Object.keys(LEVELS).map(k => [k, prompts.filter(e => k === 'handsOn' ? e.event === '實物操作' : e.event === '教師提示' && e.d.level === k).length]));
      const phases = [...new Set(core.map(e => e.phase || ''))];
      out.push({ no, at: core[0].at, date: day(core[0].at), phase: phases[0], mixed: phases.length > 1, invalid: s.invalidAt ? s.invalidReason || 'other' : '',
        minutes: round1((end - from.at - busy(from.at, end)) / MIN), idle: round1(idle / MIN),
        probeMinutes: round1(tests.reduce((n, [p, q]) => n + q - p, 0) / MIN),
        items, demo: demo.length, together: done.length - demo.length - self.length, self: self.length + paper.length, independent: alone,
        prompts: prompts.length, promptRate: items ? Math.round(prompts.length / items * 100) / 100 : null, level, takeovers: takeovers.length,
        acts: [...new Set(core.map(e => e.actId).filter(Boolean))].sort(), stages: [...new Set(core.map(e => e.d.tutorStage).filter(Boolean))], clockOff: Number.isFinite(s.startedAt) && (list[0].at < s.startedAt - 5 * MIN || list[0].at > s.startedAt + 3 * 60 * MIN), coreTimes: core.map(e => e.at) });
    }
    return out;
  }

  // ---------- 探試資料點：依「先前接受的教學條件」歸屬階段 ----------
  // 探試在課前做，所以切換到 B 當天課前的那一次仍屬於 A；維持期以研究管理的設定為準
  function pointsOf(runs, dose, sessions) {
    const bad = new Set(sessions.filter(s => s.invalidAt).map(s => Number(s.sessionNo)));
    // 老師提早結束而且還有題目沒做：那次探試沒有完成，不列入
    return [...runs].sort((a, b) => a.startedAt - b.startedAt).map(r => {
      const no = r.sessionNo == null ? null : Number(r.sessionNo), m = r.summary || {};
      let before = '';
      for (const s of dose) {
        if (s.invalid) continue;   // 作廢的節次不算接受過那個階段的教學
        const past = no !== null && s.no !== no ? s.no < no : s.coreTimes.some(t => t < r.startedAt);
        if (past && ['B', 'BC'].includes(s.phase)) before = s.phase;
      }
      const phase = r.phase === 'maintain' ? 'maintain' : before || 'A';
      const skip = r.status === 'running' ? '沒有做完' : r.status === 'stopped' && m.unanswered > 0 ? `老師提早結束，${m.unanswered} 題沒做` : no !== null && bad.has(no) ? '本節作廢' : !m.dataPoint || m.firstSubmitAccuracy == null ? '有效題數不足' : '';
      return { id: r.id, setId: r.setId, formId: r.formId, no, at: r.startedAt, date: day(r.startedAt), phase, recorded: r.phase || '', skip, stopped: r.status === 'stopped', unanswered: m.unanswered ?? 0, valid: m.valid ?? null, items: m.items ?? null,
        accuracy: m.firstSubmitAccuracy ?? null, independent: m.independentStepRate ?? null, errorSteps: m.errorSteps ?? null, corrected: m.selfCorrected ?? null, selfCorrection: m.errorSteps ? m.selfCorrectionRate : null, minutes: m.minutes ?? null };
    });
  }

  // 階段歷程：重複送出同一階段只留最早那筆；不到一天就改回去（或退回較前面的階段）的當成按錯，不算
  const ORDER = ['A', 'B', 'BC', 'maintain'], RANK = h => ORDER.indexOf(h.phase);
  function tidy(l) {
    const out = [];
    for (const h of l) {
      while (out.length && h.at - out.at(-1).at < DAY && (RANK(h) < RANK(out.at(-1)) || out.length > 1 && h.phase === out.at(-2).phase)) out.pop();
      if (!out.length || out.at(-1).phase !== h.phase) out.push(h);
    }
    return out;
  }

  // ---------- 一位學生 ----------
  function student({ code, role = 'formal', runs = [], genRuns = [], sessions = [], events = [], history = [] }) {
    const phases = tidy(history.filter(h => h.kind === 'student' && h.participant === code).sort((a, b) => a.at - b.at));
    const dose = doseOf(events, sessions, [...runs, ...genRuns]), all = pointsOf(runs, dose, sessions), gen = pointsOf(genRuns, dose, sessions);
    const points = all.filter(p => !p.skip), of = ph => points.filter(p => p.phase === ph).map(p => p.accuracy);
    // 進入時間：按錯又改回較前面的階段時，前一次的進入不算
    const entered = {};
    for (const h of phases) { const i = ORDER.indexOf(h.phase); ORDER.slice(i + 1).forEach(p => delete entered[p]); if (!entered[h.phase]) entered[h.phase] = h.at; }
    // 申請書沒有退回前一階段的設計。一天內改回來當成按錯；超過一天就請主持人判斷，不自動下結論
    const back = phases.filter((h, i) => i && RANK(h) < RANK(phases[i - 1]));
    const enter = ph => entered[ph] || null;
    const s = { code, role, phase: phases.length ? phases.at(-1).phase : '', phases, dose, all, points, gen, by: { A: of('A'), B: of('B'), BC: of('BC'), maintain: of('maintain') }, enteredB: enter('B'), enteredBC: enter('BC'), enteredMaintain: enter('maintain'), warnings: [] };
    s.median = median(s.by.A); s.back = back.length > 0;
    if (s.back) s.warnings.push(`${back.map(h => day(h.at)).join('、')} 曾退回前一個階段，轉換條件可能不準，請主持人看紀錄判斷。`);
    const lastBC = dose.filter(d => d.phase === 'BC').at(-1); s.lastBC = lastBC ? lastBC.coreTimes.at(-1) : null;
    if (!s.phase) s.warnings.push('還沒有設定研究階段，先當成基線期。');
    if (dose.some(d => !d.phase)) s.warnings.push(`第 ${dose.filter(d => !d.phase).map(d => d.no).join('、')} 節有練習紀錄，但那時沒有設定研究階段。`);
    if (dose.some(d => d.mixed)) s.warnings.push(`第 ${dose.filter(d => d.mixed).map(d => d.no).join('、')} 節的紀錄裡有兩種研究階段，請核對。`);
    const off = dose.filter(d => d.clockOff).map(d => d.no);
    if (off.length) s.warnings.push(`第 ${off.join('、')} 節學生裝置的時間和伺服器差很多，課前探試的階段歸屬和教學分鐘可能不準。請檢查裝置的時間和時區（臺北）。`);
    const quick = phases.filter((h, i) => i && h.at - phases[i - 1].at < DAY);
    if (quick.length) s.warnings.push(`${quick.map(h => day(h.at)).join('、')} 不到一天內換了兩個階段，請確認是不是按錯。`);
    const early = points.filter(p => p.phase === 'maintain' && s.lastBC && p.at - s.lastBC < 7 * DAY);
    if (early.length) s.warnings.push(`${early.map(p => p.date).join('、')} 的探試離最後一節 BC 教學不到 7 天，卻記成維持期。如果這是階段結束後的另行探試，應屬於 BC。`);
    return s;
  }

  // ---------- 階段轉換條件 ----------
  const check = (ok, text) => ({ ok, text });
  function stable(list, min, max, name) {
    const l = list.slice(-RULES.last), full = l.length === RULES.last;
    return [check(list.length >= min, `${name}至少 ${min} 個資料點（現在 ${list.length} 點）`),
      check(full && range(l) <= max, `最近 3 點全距不超過 ${max} 個百分點（${full ? `${l.join('、')}，全距 ${round1(range(l))}` : '還不到 3 點'}）`),
      check(full && slope(l) <= 0, `最近 3 點平穩或下降（${full ? (slope(l) > 0 ? '上升' : slope(l) < 0 ? '下降' : '平穩') : '還不到 3 點'}）`)];
  }
  function transition(s, others) {
    const phase = s.phase || 'A', formal = others.filter(o => o.role === 'formal'), i = formal.findIndex(o => o.code === s.code), prev = i > 0 ? formal[i - 1] : null, notes = [];
    if (s.role !== 'formal') return { next: '', checks: [], notes: ['候補學生：在研究開始時和各次轉期時一起做探試。'], ready: false };
    const confirm = o => check(false, `${o.code} 曾退回前一個階段，請主持人確認能不能轉換`);
    if (s.back) return { next: { A: 'B', B: 'BC', BC: 'maintain' }[phase] || '', checks: phase === 'maintain' ? [] : [confirm(s)], notes, ready: false };
    if (phase === 'A') {
      const checks = stable(s.by.A, RULES.aMin, RULES.aRange, '基線期');
      if (prev && prev.back) checks.push(confirm(prev));
      else if (prev) {
        const b = prev.by.B, lastB = b.slice(-RULES.prevRun), better = prev.median !== null && lastB.length === RULES.prevRun && lastB.every(v => v > prev.median), n = prev.dose.filter(d => d.phase === 'B' && !d.invalid).length;
        const improved = b.length >= RULES.prevB && better, late = !better && n >= RULES.prevSessions;
        checks.push(check(improved || late, `前一位 ${prev.code} 至少 5 個 B 資料點（${b.length} 點），而且最近連續 3 點高於基線中位數 ${prev.median ?? '—'}（${better ? '有' : '還沒有'}）`));
        if (late) notes.push(`${prev.code} 做滿 ${n} 節 B 仍沒有改善，可以依預定時點讓 ${s.code} 進入。`);
      }
      return { next: 'B', checks, notes, ready: checks.every(c => c.ok) };
    }
    if (phase === 'B') {
      const checks = stable(s.by.B, RULES.bMin, RULES.bRange, 'B 階段');
      const entered = formal.filter(o => o.code !== s.code && o.enteredBC).sort((a, b) => b.enteredBC - a.enteredBC)[0];
      const unsure = formal.filter(o => o.code !== s.code && o.back); checks.push(...unsure.map(confirm));
      if (entered) { const n = s.points.filter(p => p.at > entered.enteredBC).length; checks.push(check(n >= RULES.bcGap, `距離 ${entered.code} 轉入 BC 至少 5 次探試（${s.code} 之後做了 ${n} 次）`)); }
      if (runOf(s.by.B, RULES.last, v => v >= RULES.bCeil)) notes.push('B 階段已經連續 3 點達 90%：BC 階段改以獨立完成、自行修正和教師提示的變化為分析重點。');
      return { next: 'BC', checks, notes, ready: checks.every(c => c.ok) };
    }
    if (phase === 'BC') {
      // 第一次達到條件就算達到，之後多做的探試不會讓它變回「還沒」
      const bc = s.by.BC, met = bc.findIndex((_, i) => i + 1 >= RULES.bcMin && bc.slice(i + 1 - RULES.last, i + 1).every(v => v >= RULES.bcTarget)) + 1;
      const checks = [check(bc.length >= RULES.bcMin, `BC 階段至少 5 個資料點（現在 ${bc.length} 點）`), check(met > 0, met ? `第 ${met} 點時已連續 3 點達 80%（${bc.slice(met - RULES.last, met).join('、')}）` : bc.length < RULES.bcMin ? '有 5 個資料點以後，連續 3 點達 80%' : `連續 3 點達 80%（最近：${bc.slice(-RULES.last).join('、') || '還沒有資料點'}）`)];
      return { next: 'maintain', checks, notes, ready: checks.every(c => c.ok) };
    }
    return { next: '', checks: [], notes, ready: false };
  }

  // 維持期探試（BC 最後一節之後第 2、3、4 週）與類化評量次數
  function followUp(s, now = Date.now()) {
    // 用台灣日期算，預定日前後 3 天內，每次探試只配一週
    const dayNo = ms => Math.floor((ms + 8 * 3600000) / DAY), NEAR = 3;
    const weeks = s.lastBC && s.phase === 'maintain' ? RULES.maintainWeeks.map(w => { const due = s.lastBC + w * 7 * DAY, hit = s.points.find(p => p.phase === 'maintain' && Math.abs(dayNo(p.at) - dayNo(due)) <= NEAR); return { week: w, due: day(due), done: hit ? hit.date : '', late: !hit && dayNo(now) > dayNo(due) + NEAR }; }) : [];
    const count = ph => s.gen.filter(p => p.phase === ph && !p.skip).length;
    return { weeks, genA: count('A'), genM: count('maintain') };
  }
  // 轉入 BC 前後各 3 節的活動範圍
  function scopeCheck(s) {
    const ok = s.dose.filter(d => !d.invalid), b = ok.filter(d => d.phase === 'B').slice(-RULES.scope), c = ok.filter(d => d.phase === 'BC').slice(0, RULES.scope);
    if (!c.length) return null;
    const set = l => [...new Set(l.flatMap(d => d.acts))].sort(), x = set(b), y = set(c);
    return { before: x, after: y, sessions: [b.length, c.length], full: b.length === RULES.scope && c.length === RULES.scope, same: JSON.stringify(x) === JSON.stringify(y) };
  }
  // 各次轉期時，還在基線期的學生（含候補）最接近的一次探試差幾天
  function syncProbes(list) {
    const moves = list.filter(s => s.role === 'formal').flatMap(s => [['B', s.enteredB], ['BC', s.enteredBC]].filter(x => x[1]).map(([phase, at]) => ({ code: s.code, phase, at, date: day(at) }))).sort((a, b) => a.at - b.at);
    return moves.map(m => ({ ...m, others: list.filter(o => o.code !== m.code && (!o.enteredB || o.enteredB > m.at)).map(o => {
      const near = [...o.points].sort((a, b) => Math.abs(a.at - m.at) - Math.abs(b.at - m.at))[0];
      return { code: o.code, date: near ? near.date : '', days: near ? Math.round(Math.abs(Date.parse(near.date) - Date.parse(m.date)) / DAY) : null };
    }) }));
  }
  // 各階段的教學劑量（中位數），看 B 和 BC 是不是一樣
  function doseSummary(s) {
    return ['B', 'BC'].map(ph => { const l = s.dose.filter(d => d.phase === ph && !d.invalid); return { phase: ph, sessions: l.length, minutes: median(l.map(d => d.minutes)), items: median(l.map(d => d.items)), demo: median(l.map(d => d.demo)), independent: median(l.map(d => d.independent)), promptRate: median(l.filter(d => d.promptRate !== null).map(d => d.promptRate)) }; });
  }
  // 同時事件發生時，學生在哪些研究階段（跨階段就都列；開始研究以前是空的）
  function phasesDuring(s, fromDay, toDay) {
    return [...new Set(s.phases.filter((h, i) => day(h.at) <= toDay && (i === s.phases.length - 1 || day(s.phases[i + 1].at) > fromDay)).map(h => h.phase))];
  }
  window.areaY3 = { phasesDuring, RULES, LEVELS, median, slope, runOf, stamp, doseOf, pointsOf, student, transition, followUp, scopeCheck, syncProbes, doseSummary, draw: null };

  // ---------- 研究管理頁 ----------
  const box = typeof document === 'undefined' ? null : document.getElementById('y3Section'); if (!box) return;
  const S = window.areaStudy, esc = S.esc, $ = id => document.getElementById(id), today = () => day(Date.now());
  const PH = { A: 'A 基線', B: 'B 網站＋固定提示', BC: 'BC 加入小老師小方', maintain: '維持／類化期' }, STAGE = { demo: '示範', guided: '陪做', faded: '撤除' };
  const INVALID = { device: '設備或網路問題', unwell: '學生身體不適或情緒', interrupted: '課程中斷', other: '其他' };
  const v = x => x ?? '—', pc = x => x == null ? '—' : x + '%';
  const KIND = { class: '原班教學', home: '家庭練習', tech: '其他科技支持', other: '其他' }, ABOUT = { yes: '有', no: '沒有', unsure: '不確定' };
  let list = [], turn = 0, outside = [], openOutside = false;

  // 三位學生上下對齊同一條時間軸；同一階段的點連線，階段之間斷開
  function chart(s, from, to) {
    const W = 720, H = 190, L = 44, R = 14, T = 26, B = 26, x = t => L + 14 + (t - from) / Math.max(DAY, to - from) * (W - L - R - 28), y = n => T + (100 - n) / 100 * (H - T - B);
    const grid = [0, 20, 40, 60, 80, 100].map(n => `<line x1="${L}" x2="${W - R}" y1="${y(n)}" y2="${y(n)}" class="y3-grid"/><text x="${L - 6}" y="${y(n) + 4}" text-anchor="end">${n}</text>`).join('');
    const segs = ['A', 'B', 'BC', 'maintain'].map(ph => ({ ph, l: s.points.filter(p => p.phase === ph) })).filter(g => g.l.length);
    const lines = segs.slice(1).map((g, i) => { const m = (x(segs[i].l.at(-1).at) + x(g.l[0].at)) / 2; return `<line x1="${m}" x2="${m}" y1="${T - 6}" y2="${H - B}" class="y3-phase"/>`; }).join('');
    const label = segs.map(g => `<text x="${(x(g.l[0].at) + x(g.l.at(-1).at)) / 2}" y="${T - 12}" text-anchor="middle" class="y3-name">${g.ph === 'maintain' ? '維持' : g.ph}</text>`).join('');
    const marks = segs.map(g => `<polyline points="${g.l.map(p => `${x(p.at).toFixed(1)},${y(p.accuracy).toFixed(1)}`).join(' ')}" class="y3-line"/>` + g.l.map(p => `<g><circle cx="${x(p.at).toFixed(1)}" cy="${y(p.accuracy).toFixed(1)}" r="13" fill="transparent"/><circle cx="${x(p.at).toFixed(1)}" cy="${y(p.accuracy).toFixed(1)}" r="4.5" class="y3-dot"/><title>${esc(`${p.date}　${PH[p.phase]}\n首次提交正確率 ${p.accuracy}%`)}</title></g>`).join('')).join('');
    const events = outside.filter(e => e.student === s.code && !e.voidAt && e.toDay >= day(from) && e.fromDay <= day(to)).map(e => {
      const a = Math.max(L, x(Date.parse(e.fromDay + 'T00:00:00+08:00'))), b = Math.min(W - R, x(Date.parse(e.toDay + 'T00:00:00+08:00') + DAY));
      return `<g><rect x="${a.toFixed(1)}" y="${y(0) + 3}" width="${Math.max(6, b - a).toFixed(1)}" height="6" rx="2" class="y3-event"/><title>${esc(`${e.fromDay}～${e.toDay}　${KIND[e.kind]}${e.note ? '：' + e.note : ''}`)}</title></g>`;
    }).join('');
    return `<svg class="y3-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(s.code)} 首次提交正確率折線圖，數值在下方表格">${grid}<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" class="y3-axis"/>${lines}${label}${marks}${events}<text x="${x(from)}" y="${H - 6}">${day(from)}</text><text x="${x(to)}" y="${H - 6}" text-anchor="end">${to - from > 6 * DAY ? day(to) : ''}</text></svg>`;
  }

  const table = (head, rows) => `<div class="table-scroll"><table class="study-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const mark = ok => ok ? '<span class="y3-ok">✓ 達到</span>' : '<span class="y3-wait">○ 還沒</span>';

  function drawStudent(s, from, to) {
    const t = transition(s, list), f = followUp(s), sc = scopeCheck(s), acts = l => l.map(a => esc(S.actName(a))).join('、') || '—';
    const checks = t.checks.length ? `<h4>轉入${esc(PH[t.next])}的條件</h4><ul class="y3-checks">${t.checks.map(c => `<li>${mark(c.ok)}　${esc(c.text)}</li>`).join('')}</ul><p><b>${t.ready ? (s.phase || 'A') === 'A' ? '條件都達到了，可以到上面「研究階段」切換。同一天其他還在基線期的學生和候補學生也要做探試。' : '條件都達到了。最後一節教學後另做一次探試，再到上面「研究階段」切換。' : '條件還沒有全部達到。'}</b></p>` : '';
    const weeks = f.weeks.length ? `<p>維持探試：${f.weeks.map(w => `第 ${w.week} 週（${w.due} 前後）${w.done ? '✓ ' + w.done : w.late ? '<b class="warn">已過，沒有紀錄</b>' : '還沒做'}`).join('；')}</p>` : '';
    const scope = sc ? `<p>轉入 BC 前後各 3 節的活動範圍：${sc.same ? '✓ 相同' : '<b class="warn">不同</b>'}（前 ${sc.sessions[0]} 節：${acts(sc.before)}；後 ${sc.sessions[1]} 節：${acts(sc.after)}）</p>` : '';
    return `<div class="scn-panel"><h3>${esc(s.code)}${s.role === 'standby' ? '（候補）' : ''}　${esc(PH[s.phase] || '未設定階段')}</h3>
      ${s.warnings.map(w => `<p class="warn">⚠️ ${esc(w)}</p>`).join('')}${s.points.length ? chart(s, from, to) : '<p>還沒有探試資料點。</p>'}
      ${checks}${t.notes.map(n => `<p>${esc(n)}</p>`).join('')}${weeks}<p>類化評量：基線期 ${f.genA}／2 次，維持／類化期 ${f.genM}／2 次。</p>${scope}
      <details><summary>探試資料點（${s.all.length} 次）</summary>${s.all.length ? table(['日期', '節', '歸屬階段', '首次提交正確率', '獨立完成步驟', '自行修正', '有效題數', '備註'], s.all.map(p => [p.date, v(p.no), esc(PH[p.phase]), pc(p.accuracy), pc(p.independent), p.errorSteps === 0 ? '無修正機會' : `${pc(p.selfCorrection)}（${v(p.corrected)}／${v(p.errorSteps)}）`, `${v(p.valid)}／${v(p.items)}`, esc([p.skip && '不列入：' + p.skip, p.recorded && p.recorded !== p.phase && '施測時設定為 ' + (PH[p.recorded] || p.recorded)].filter(Boolean).join('；'))])) : ''}</details>
      <details><summary>每節教學劑量（${s.dose.length} 節）</summary>${s.dose.length ? table(['節', '日期', '階段', '教學分鐘', '最長停頓', '探試分鐘', '練習題數', '示範', '一起做', '自己做', '獨立完成', '教師提示', '每題提示率', '口語／手勢／示範／實物', '教師接手', '小方支持階段', '活動'], s.dose.map(d => [d.no + (d.invalid ? '（作廢）' : ''), d.date, esc(d.phase || '未設定'), d.minutes, d.idle, d.probeMinutes || '—', d.items, d.demo, d.together, d.self, d.independent, d.prompts, v(d.promptRate), Object.keys(LEVELS).map(k => d.level[k]).join('／'), d.takeovers, d.stages.map(x => STAGE[x] || esc(x)).join('、') || '—', acts(d.acts)]))
        + '<h4>B 和 BC 的劑量是不是一樣（每節中位數，不含作廢）</h4>' + table(['階段', '節數', '教學分鐘', '練習題數', '示範題數', '獨立完成題數', '每題提示率'], doseSummary(s).map(d => [d.phase, d.sessions, v(d.minutes), v(d.items), v(d.demo), v(d.independent), v(d.promptRate)])) : '<p>還沒有教學紀錄。</p>'}</details></div>`;
  }

  // 同時事件紀錄：一張表加一個表單
  function outsideHtml() {
    const rows = outside.filter(e => !e.voidAt && list.some(s => s.code === e.student));
    return `<details id="y3Outside"${openOutside ? ' open' : ''}><summary>同時事件紀錄（${rows.length} 筆）</summary>
      <p class="subtle">記下研究期間可能影響成績的事，解釋結果時參考。折線圖橫軸下方的灰色橫條就是這些事件。不要寫姓名。</p>
      ${rows.length ? table(['學生', '日期', '類別', '和面積有關', '大約分鐘', '說明', '當時的階段', ''], rows.map(e => [esc(e.student), e.fromDay === e.toDay ? e.fromDay : `${e.fromDay}～${e.toDay}`, KIND[e.kind], ABOUT[e.area], v(e.minutes), esc(e.note), phasesDuring(list.find(s => s.code === e.student), e.fromDay, e.toDay).map(p => p === 'maintain' ? '維持' : p).join('、') || '—', `<button type="button" data-y3-void="${e.id}">刪除</button>`])) : ''}
      <div class="study-grid"><label>學生<select id="y3oStudent">${list.map(s => `<option>${esc(s.code)}</option>`).join('')}</select></label>
        <label>類別<select id="y3oKind">${Object.entries(KIND).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <label>開始日期<input type="date" id="y3oFrom" value="${today()}"></label><label>結束日期<input type="date" id="y3oTo" value="${today()}"></label>
        <label>和面積有關嗎<select id="y3oArea">${Object.entries(ABOUT).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <label>大約幾分鐘（可不填）<input type="number" id="y3oMin" min="0" max="6000"></label>
        <label>說明（100 字以內）<input id="y3oNote" maxlength="100" placeholder="例如：原班教到長方形面積"></label></div>
      <button type="button" id="y3oAdd">新增一筆</button> <button type="button" id="y3oCsv">下載同時事件 CSV</button><p id="y3oMsg" class="msg" role="status"></p></details>`;
  }
  function bindOutside() {
    const send = async (body, msg) => { try { await S.api('/api/study/y3-outside', body); openOutside = true; await draw(msg); } catch (e) { $('y3oMsg').textContent = e.message === 'invalid_input' ? '沒有存：請檢查日期（結束不能早於開始）、分鐘和說明。' : '沒有存成功，請再試一次。'; } };
    $('y3Outside').ontoggle = () => { openOutside = $('y3Outside').open; };
    $('y3oAdd').onclick = () => send({ student: $('y3oStudent').value, kind: $('y3oKind').value, fromDay: $('y3oFrom').value, toDay: $('y3oTo').value, area: $('y3oArea').value, minutes: $('y3oMin').value === '' ? null : Number($('y3oMin').value), note: $('y3oNote').value }, '✓ 已新增同時事件');
    // 按兩次才刪除
    box.querySelectorAll('[data-y3-void]').forEach(b => b.onclick = () => { if (b.dataset.sure) send({ void: Number(b.dataset.y3Void) }, '✓ 已刪除同時事件'); else { b.dataset.sure = '1'; b.textContent = '確定刪除'; } });
    $('y3oCsv').onclick = () => S.download(`y3_outside_events_${today()}.csv`, S.toCsv([['編號', '學生', '開始日期', '結束日期', '類別', '和面積有關', '大約分鐘', '說明', '當時的階段', '記錄者', '記錄時間', '已刪除', '刪除時間'],
      ...outside.filter(e => list.some(s => s.code === e.student)).map(e => [e.id, e.student, e.fromDay, e.toDay, KIND[e.kind], ABOUT[e.area], e.minutes ?? '', e.note, phasesDuring(list.find(s => s.code === e.student), e.fromDay, e.toDay).join('、'), e.actor, new Date(e.at).toISOString(), e.voidAt ? '是' : '', e.voidAt ? new Date(e.voidAt).toISOString() : ''])]));
  }

  async function draw(note = '') {
    const mine = ++turn;   // 連續重畫時只留最後一次
    let cfg, sets, runs, sessions, history;
    try {
      const [a, b, c, d, e] = await Promise.all([S.api('/api/study/y3'), S.api('/api/probe/sets'), S.api('/api/study/export?type=probes'), S.api('/api/study/export?type=sessions'), S.api('/api/study/phases')]);
      cfg = a.config; sets = b.sets; runs = c.rows; sessions = d.rows; history = e.history;
    } catch { if (mine !== turn) return; box.innerHTML = '<h2>🎓 第三年：學生端研究流程</h2><p>讀不到第三年的資料，請重新整理。</p>'; return; }
    if (mine !== turn) return;
    const kind = { probe: '面積探試', generalization: '類化' }, usable = sets.filter(s => kind[s.kind]), spaces = code => [...new Set([...runs, ...sessions].filter(r => r.student === code).map(r => r.workspace))];
    const row = (s, i) => `<tr><td>${s.role === 'standby' ? '候補' : `第 ${i + 1} 位`}</td><td><input data-y3-code maxlength="7" placeholder="T01-S01" value="${esc(s.code || '')}" aria-label="學生代號"></td><td><select data-y3-ws aria-label="工作區"><option value="">自動</option>${[...new Set([...(s.ws ? [s.ws] : []), ...spaces(s.code)])].map(w => `<option value="${esc(w)}"${w === s.ws ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select></td></tr>`;
    const formal = cfg.students.filter(s => s.role === 'formal'), standby = cfg.students.filter(s => s.role === 'standby');
    const slots = [...formal, ...Array(Math.max(0, 3 - formal.length)).fill({ role: 'formal' }), ...(standby.length ? standby : [{ role: 'standby' }])];
    box.innerHTML = `<h2>🎓 第三年：學生端研究流程</h2><p class="subtle">依申請書計算每位學生的依變項、階段轉換條件和每節教學劑量。這裡只提示，不會自動切換階段。</p>
      <details${cfg.students.length && cfg.sets.length ? '' : ' open'}><summary>學生名單與探試題組</summary>
        <p class="subtle">依進入介入的順序填。正式學生退出時，把候補學生的代號填到該位置。</p>
        <table class="study-table" id="y3Roster"><thead><tr><th>順序</th><th>學生代號</th><th>工作區</th></tr></thead><tbody>${slots.map(row).join('')}</tbody></table>
        <fieldset><legend>第三年採用的題組</legend>${usable.length ? usable.map(s => `<label class="check"><input type="checkbox" data-y3-set="${esc(s.id)}"${cfg.sets.includes(s.id) ? ' checked' : ''}> ${kind[s.kind]}：${esc(s.title)}（${esc(s.id)}）</label>`).join('') : '還沒有題組，請先在「探試題組」匯入。'}</fieldset>
        <button type="button" id="y3Save">儲存</button></details>
      <p id="y3Msg" class="msg" role="status">${esc(note)}</p><div id="y3Out"></div>`;
    $('y3Save').onclick = async () => {
      const students = [...$('y3Roster').querySelectorAll('tbody tr')].map((tr, i) => ({ code: tr.querySelector('[data-y3-code]').value.trim().toUpperCase(), role: slots[i].role, ws: tr.querySelector('[data-y3-ws]').value })).filter(s => s.code);
      try { await S.api('/api/study/y3', { students, sets: [...box.querySelectorAll('[data-y3-set]:checked')].map(i => i.dataset.y3Set) }); draw('✓ 已儲存'); }
      catch (e) { $('y3Msg').textContent = e.message === 'invalid_input' ? '沒有儲存：請檢查代號格式（例如 T01-S01），同一位學生只能填一次。' : '沒有存成功，請再試一次。'; }
    };
    if (!cfg.students.length || !cfg.sets.length) { $('y3Out').innerHTML = '<p>先填學生代號、勾選題組並儲存，就會開始計算。</p>'; return; }
    $('y3Out').textContent = '計算中……';
    const setKind = Object.fromEntries(sets.map(s => [s.id, s.kind])), picked = cfg.sets;
    let next; try {
      next = await Promise.all(cfg.students.map(async c => {
        const all = spaces(c.code), size = w => [...runs, ...sessions].filter(r => r.student === c.code && r.workspace === w).length, ws = c.ws || [...all].sort((a, b) => size(b) - size(a))[0] || '';
        const ofStudent = r => r.student === c.code && r.workspace === ws, own = runs.filter(r => ofStudent(r) && picked.includes(r.setId));
        const ev = ws ? await S.api(`/api/study/y3-events?student=${encodeURIComponent(c.code)}&ws=${encodeURIComponent(ws)}`) : { rows: [] };
        const s = student({ code: c.code, role: c.role, runs: own.filter(r => setKind[r.setId] === 'probe'), genRuns: own.filter(r => setKind[r.setId] === 'generalization'), sessions: sessions.filter(ofStudent), events: ev.rows, history });
        if (!c.ws && all.length > 1) s.warnings.push(`這個代號在 ${all.length} 個工作區都有紀錄，現在用的是「${ws}」。請在名單指定工作區。`);
        if (ev.truncated) s.warnings.push('操作紀錄太多，只讀到一部分，教學劑量可能不完整。');
        return s;
      }));
    } catch { if (mine === turn) $('y3Out').textContent = '讀不到操作紀錄，請重新整理。'; return; }
    let extra = null; try { extra = (await S.api('/api/study/y3-outside')).rows; } catch { /* 讀不到時其他部分照常顯示 */ }
    if (mine !== turn) return; list = next; outside = extra || [];
    const times = list.flatMap(s => s.points.map(p => p.at)), from = Math.min(...times), to = Math.max(...times), sync = syncProbes(list);
    $('y3Out').innerHTML = `${table(['學生', '目前階段', 'A／B／BC／維持 資料點', '下一步'], list.map(s => { const t = transition(s, list); return [esc(s.code) + (s.role === 'standby' ? '（候補）' : ''), esc(PH[s.phase] || '未設定'), ['A', 'B', 'BC', 'maintain'].map(p => s.by[p].length).join('／'), !t.next ? (s.role === 'standby' ? '同步探試' : '維持探試與類化評量') : t.ready ? `<b class="y3-ok">✓ 可以轉入${esc(PH[t.next])}</b>` : `還差 ${t.checks.filter(c => !c.ok).length} 項條件`]; }))}
      <div class="actions"><button type="button" id="y3Points">下載探試資料點 CSV</button><button type="button" id="y3Dose">下載每節教學劑量 CSV</button></div>
      <details><summary>計算方式</summary><ul>
        <li>階段歸屬：探試在課前做，歸到「先前接受的教學條件」。例如切換到 B 當天課前的探試仍算 A。</li>
        <li>平穩或下降：最近 3 點的最後一點不高於第一點。</li>
        <li>教學分鐘：第一筆到最後一筆操作的時間，扣掉探試。沒有做完的探試以 15 分鐘計。最長停頓很長時，請對照教師紀錄。</li>
        <li>獨立完成：自己做，沒有用提示、沒有看示範、沒有答錯，老師也沒有提示或接手的題目；加上數字和單位都對的「自己挑戰」題。</li>
        <li>每題提示率：教師提示次數（口語、手勢、示範、實物）除以練習題數。教師接手另外計。</li>
        <li>作廢的節次，不算接受過那個階段的教學。</li><li>老師提早結束、還有題目沒做的探試，不列入。時間到沒作答的題目算錯，仍列入。</li><li>作廢的節次、有效題數不足的探試，不列入轉換條件。</li></ul></details>
      ${extra ? outsideHtml() : '<p class="warn">⚠️ 讀不到同時事件紀錄，請重新整理。</p>'}
      ${sync.length ? `<details><summary>各次轉期的同步探試</summary><p class="subtle">轉期時，還在基線期的學生和候補學生也要探試。表中是最接近轉期日的一次。</p>${table(['轉期', '日期', '還在基線期的學生'], sync.map(m => [`${esc(m.code)} 轉入 ${m.phase}`, m.date, m.others.map(o => `${esc(o.code)}：${o.date ? `${o.date}（差 ${o.days} 天）` : '沒有探試'}`).join('<br>') || '—']))}</details>` : ''}
      ${list.map(s => drawStudent(s, from, to)).join('')}`;
    if (extra) bindOutside();
    $('y3Points').onclick = () => S.download(`y3_points_${today()}.csv`, S.toCsv([['學生', '身分', '類別', '日期', '節次', '歸屬階段', '施測時設定的階段', '題組', '複本', '列入分析', '不列入原因', '老師提早結束', '沒作答題數', '有效題數', '首次提交正確率(%)', '獨立完成步驟比例(%)', '曾出錯步驟數', '自行修正步驟數', '自行修正比例(%)', '分鐘'],
      ...list.flatMap(s => [['探試', s.all], ['類化', s.gen]].flatMap(([k, l]) => l.map(p => [s.code, s.role === 'standby' ? '候補' : '正式', k, p.date, p.no ?? '', p.phase, p.recorded, p.setId, p.formId, p.skip ? '否' : '是', p.skip, p.stopped ? '是' : '', p.unanswered, p.valid ?? '', p.accuracy ?? '', p.independent ?? '', p.errorSteps ?? '', p.corrected ?? '', p.errorSteps === 0 ? '無修正機會' : p.selfCorrection ?? '', p.minutes ?? ''])))]));
    $('y3Dose').onclick = () => S.download(`y3_dose_${today()}.csv`, S.toCsv([['學生', '節次', '日期', '階段', '本節作廢', '教學分鐘', '最長停頓分鐘', '探試分鐘', '練習題數', '示範題數', '一起做題數', '自己做題數', '獨立完成題數', '教師提示次數', '每題提示率', '口語', '手勢', '示範', '實物', '教師接手', '小方支持階段', '活動'],
      ...list.flatMap(s => s.dose.map(d => [s.code, d.no, d.date, d.phase, d.invalid ? INVALID[d.invalid] || '是' : '', d.minutes, d.idle, d.probeMinutes, d.items, d.demo, d.together, d.self, d.independent, d.prompts, d.promptRate ?? '', ...Object.keys(LEVELS).map(k => d.level[k]), d.takeovers, d.stages.map(x => STAGE[x] || x).join('、'), d.acts.map(S.actName).join('、')]))]));
  }
  window.areaY3.draw = draw;   // 切換研究階段、匯入題組後重算
  // 只有主持人看得到這一頁；study.js 確認身分後才顯示內容
  const body = $('body'); if (body && !body.hidden) draw(); else if (body) { const o = new MutationObserver(() => { if (!body.hidden) { o.disconnect(); draw(); } }); o.observe(body, { attributes: true, attributeFilter: ['hidden'] }); }
})();
