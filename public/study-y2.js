'use strict';
// 第 41 版：第二年研究流程（跨教師多探試）。上半是純計算（tests/study-y2.test.mjs 直接測），下半畫研究管理頁的區塊。
// 規則依 116 計畫書第二年：計分、階段轉換、同步探試。這裡只提示條件是否達到，要不要轉換由主持人看圖決定。
(() => {
  const DAY = 86400000, NEAR = 3, TZ = { timeZone: 'Asia/Taipei' }; // 前後 3 天內算「同時探試」（看日期，不看時刻）
  const dayNo = t => Math.floor((t + 8 * 3600000) / DAY), apart = (a, b) => Math.abs(dayNo(a) - dayNo(b)); // 臺灣日期
  const RULE = { baseN: 6, range: 25, prevN: 5, prevRun: 3, prevGiveUp: 9, endN: 5, endRate: 75, endRun: 3, maxN: 12, syncFirst: 3, perWeek: 2, followDays: [14, 21, 28] };
  const ADJ = ['increase', 'decrease', 'advance'], adj = d => ADJ.includes(d) || d === 'mixed';
  const median = l => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const mean = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;

  // ---------- 計分：一次探試（一個指派）＝ 一個資料點 ----------
  function scoreScenario(list, accept = []) {
    const trigger = list.find(d => ADJ.includes(d.expected)), base = { scenario: list[0].scenario, activeMs: list.reduce((n, d) => n + d.activeMs, 0), totalMs: list.reduce((n, d) => n + d.totalMs, 0) };
    if (!trigger) { const keep = list.filter(d => d.expected === 'maintain'); return { ...base, need: false, keepN: keep.length, keepHit: keep.filter(d => d.direction === 'maintain').length }; }
    const good = new Set([trigger.expected, ...accept]), after = list.filter(d => d.sessionNo >= trigger.sessionNo), first = after.find(d => good.has(d.direction));
    const early = list.some(d => d.sessionNo < trigger.sessionNo && adj(d.direction)), wrongFirst = after.some(d => adj(d.direction) && !good.has(d.direction) && (!first || d.sessionNo < first.sessionNo));
    return { ...base, need: true, trigger: trigger.sessionNo, expected: trigger.expected, given: trigger.direction, hit: good.has(trigger.direction), byAccept: accept.includes(trigger.direction) && trigger.direction !== trigger.expected, delay: first ? first.sessionNo - trigger.sessionNo : null, early, wrongFirst, mixed: after.some(d => d.direction === 'mixed') };
  }
  // 正式情境組：5 個情境各 7 節；4 個需調整（三種方向都有，第 3、4 節觸發各 2 個，之後方向不變）、1 個維持。用作答當時存下的應有方向判斷，之後改判準也不受影響
  const stable = list => { const i = list.findIndex(d => ADJ.includes(d.expected)); return i < 0 ? list.at(-1).expected === 'maintain' : list.slice(i).every(d => d.expected === list[i].expected); };
  const formal = (scenarios, meta) => { const need = scenarios.filter(s => s.need), at = n => need.filter(s => s.trigger === n).length; return scenarios.length === 5 && meta.every(c => c.sessions === 7) && need.length === 4 && at(3) === 2 && at(4) === 2 && ADJ.every(d => need.some(s => s.expected === d)) && scenarios.every(s => s.stable); };
  function scorePoint(a, decisions, meta) {
    const total = meta.reduce((n, c) => n + c.sessions, 0), done = decisions.length, out = { id: a.id, teacher: a.teacher, probe: a.probe, setId: a.setId, phase: a.phase, createdAt: a.createdAt, done, total, complete: total > 0 && done >= total, scenarios: [], flags: [] };
    if (!out.complete) return out;
    out.at = Math.max(...decisions.map(d => d.savedAt));
    out.scenarios = meta.map(c => scoreScenario(decisions.filter(d => d.scenario === c.scenario).sort((x, y) => x.sessionNo - y.sessionNo), c.accept));
    out.scenarios.forEach((s, i) => { s.stable = stable(decisions.filter(d => d.scenario === meta[i].scenario).sort((x, y) => x.sessionNo - y.sessionNo)); });
    const need = out.scenarios.filter(s => s.need), keep = out.scenarios.filter(s => !s.need), late = need.filter(s => s.delay !== null), keepN = keep.reduce((n, s) => n + s.keepN, 0);
    Object.assign(out, { needN: need.length, hits: need.filter(s => s.hit).length, rate: need.length ? need.filter(s => s.hit).length / need.length * 100 : null,
      keepN, keepRate: keepN ? keep.reduce((n, s) => n + s.keepHit, 0) / keepN * 100 : null, earlyRate: need.length ? need.filter(s => s.early).length / need.length * 100 : null,
      delayDone: late.length, delayOpen: need.length - late.length, delayMedian: median(late.map(s => s.delay)), activeMs: mean(out.scenarios.map(s => s.activeMs)), totalMs: mean(out.scenarios.map(s => s.totalMs)), rawN: decisions.filter(d => d.rawViewed).length });
    // 指派當時的匯入檢查結果（題數、判準）也要合格；作答時存下的應有方向另外再看一次
    if (a.setOk === false || !formal(out.scenarios, meta)) out.flags.push('情境組不符合正式探試的條件（練習用）');
    if (!a.phase) out.flags.push('指派時還沒設定研究階段');
    if (a.phase === 'baseline' ? decisions.some(d => d.aiOn) : a.phase && decisions.some(d => !d.aiOn)) out.flags.push('作答途中 AI 摘要的開關和這個階段不符');
    out.usable = !out.flags.length;
    const review = [...new Set(need.flatMap(s => [s.early && '提早調整', s.wrongFirst && s.delay !== null && '先錯後對', s.mixed && '同時不同方向', s.byAccept && '用了專家認可的替代答案']).filter(Boolean))];
    out.review = review;
    return out;
  }
  // 方向混淆表：需調整的情境看觸發節次那一次決定；維持的情境看每一個應維持的節次
  function confusion(points, decisions) {
    const t = {}; const add = (e, d) => { t[e] = t[e] || {}; t[e][d] = (t[e][d] || 0) + 1; };
    for (const p of points) for (const s of p.scenarios) {
      if (s.need) add(s.expected, s.given);
      else for (const d of decisions) if (d.assignment === p.id && d.scenario === s.scenario && d.expected === 'maintain') add('maintain', d.direction);
    }
    return t;
  }

  // ---------- 階段 ----------
  const day = t => t ? new Date(t).toLocaleDateString('zh-TW', TZ) : '—';
  const RANK = { baseline: 0, intervention: 1, followup: 2 };
  // 按錯的切換（一天內又改掉，中間也沒有指派探試）不算，連續相同的階段只留最早那一筆
  // 一串連續的誤切：最後的階段在這一串裡更早就選過，中間又沒有退回更前面的階段，就從那時算起；
  // 中間退回過更前面的階段（例如 基線→介入→基線→介入），分不出哪一次才是真的，從最後一次算起並放進 doubt 請主持人確認
  function history(data, t) {
    const all = data.phases.filter(p => p.teacher === t), out = [], brief = i => all[i + 1] && all[i + 1].at - all[i].at < DAY && !data.assignments.some(a => a.teacher === t && a.createdAt >= all[i].at && a.createdAt < all[i + 1].at);
    out.doubt = [];
    for (let i = 0; i < all.length; i++) {
      let from = i; while (brief(i)) i++;
      const last = all[i]; if (out.at(-1)?.phase === last.phase) continue;
      let k = i; while (k > from && RANK[all[k - 1].phase] >= RANK[last.phase]) k--;
      const first = all.slice(k, i + 1).find(p => p.phase === last.phase);
      if (all.slice(from, k).some(p => p.phase === last.phase)) out.doubt.push(last.at);
      out.push({ ...last, at: first.at });
    }
    return out;
  }
  const phaseAt = (data, t, at) => history(data, t).filter(p => p.at <= at).at(-1)?.phase || '';
  // 進入某階段的時間（退回前一階段後再進入，算後來那一次）
  function entered(data, t, phase) {
    const h = history(data, t), rank = RANK, now = h.at(-1)?.phase;
    if (!now || rank[now] < rank[phase]) return null;
    let at = null; h.forEach((p, i) => { if (rank[p.phase] >= rank[phase] && (i === 0 || rank[h[i - 1].phase] < rank[phase])) at = p.at; }); return at;
  }
  // 計畫書沒有退回前一階段的設計；發生時日期沒有一定的算法，只提醒，不判定
  function phaseWarn(data, t) {
    const h = history(data, t), back = h.filter((p, i) => i && RANK[p.phase] < RANK[h[i - 1].phase]);
    return [...back.map(p => `${day(p.at)} 曾退回前一個階段，條件和同步日期可能不準，請主持人看紀錄判斷`), ...h.doubt.map(at => `${day(at)} 前一天內切換過好幾次階段，請確認開始日`)];
  }
  const rise = l => l.at(-1) > l[0];
  function baselineCheck(points) {
    const rates = points.map(p => p.rate), last = rates.slice(-3), enough = rates.length >= RULE.baseN, spread = last.length === 3 ? Math.max(...last) - Math.min(...last) : null;
    return [{ ok: enough, text: `基線 ${rates.length}／${RULE.baseN} 點` }, { ok: spread !== null && spread <= RULE.range, text: spread === null ? '最近 3 點：還不到 3 點' : `最近 3 點差距 ${spread} 個百分點（要 ≤${RULE.range}）` }, { ok: spread !== null && !rise(last), text: spread === null ? '趨勢：還不到 3 點' : rise(last) ? '最近 3 點呈上升' : '最近 3 點沒有上升' }];
  }
  function previousCheck(prev) {
    if (!prev) return [{ ok: true, text: '第一位，不用等前一位' }];
    if (prev.back) return [{ ok: false, text: `${prev.teacher} 曾退回前一個階段，請主持人確認能不能開始` }];
    const n = prev.intervention.length, last = prev.intervention.slice(-RULE.prevRun).map(p => p.rate), mid = median(prev.baseline.map(p => p.rate));
    const above = mid !== null && last.length === RULE.prevRun && last.every(r => r > mid);
    if (n >= RULE.prevGiveUp && !above) return [{ ok: true, note: true, text: `${prev.teacher} 已介入 ${n} 次，最近 3 點仍沒有都高於基線中位數，可依預定時點開始（結果要說明）` }];
    return [{ ok: n >= RULE.prevN, text: `${prev.teacher} 介入 ${n}／${RULE.prevN} 次` }, { ok: above, text: `${prev.teacher} 最近 ${RULE.prevRun} 點都高於基線中位數${mid === null ? '' : `（${mid}%）`}` }];
  }
  // 第一次達到條件就算結束，之後再多做的探試不會讓它變回「繼續」
  function endCheck(points) {
    for (let i = RULE.endN; i <= points.length; i++) {
      const run = points.slice(i - RULE.endRun, i).every(p => p.rate >= RULE.endRate);
      if (run || i >= RULE.maxN) return { met: true, n: points.length, at: points[i - 1].at ?? null, reason: run ? `第 ${i} 次時已連續 ${RULE.endRun} 次達 ${RULE.endRate}%` : `已滿 ${RULE.maxN} 次，未達標（結果要說明）` };
    }
    return { met: false, n: points.length, at: null, reason: '' };
  }
  // 維持期：第 2、3、4 週各配對一次探試（預定日前後 3 天內，每次探試只配一週）
  const followWeeks = (from, points, now) => RULE.followDays.map(d => { const at = from + d * DAY, hit = points.find(p => apart(p.at, at) <= NEAR); return { week: d / 7, at, ok: !!hit, open: !hit && apart(now, at) <= NEAR, missed: !hit && dayNo(now) > dayNo(at) + NEAR }; });

  // ---------- 整合：每位教師的狀態、同步探試、現在該安排什麼 ----------
  function analyze(data) {
    const metaOf = id => data.scenarios.filter(s => s.setId === id), byAsg = new Map();
    for (const d of data.decisions) { if (!byAsg.has(d.assignment)) byAsg.set(d.assignment, []); byAsg.get(d.assignment).push(d); }
    const points = data.assignments.map(a => scorePoint(a, byAsg.get(a.id) || [], metaOf(a.setId))), finished = points.filter(p => p.complete).sort((a, b) => a.at - b.at);
    const active = data.roster.list.filter(t => t.role !== 'out').sort((a, b) => (a.role !== 'main') - (b.role !== 'main') || a.order - b.order);
    const rows = active.map(t => {
      const mine = finished.filter(p => p.teacher === t.teacher && p.usable), of = ph => mine.filter(p => p.phase === ph);
      return { ...t, phase: phaseAt(data, t.teacher, data.now), warn: phaseWarn(data, t.teacher), back: history(data, t.teacher).some((p, i, h) => i && RANK[p.phase] < RANK[h[i - 1].phase]), baseline: of('baseline'), intervention: of('intervention'), followup: of('followup'), open: points.filter(p => p.teacher === t.teacher && !p.complete) };
    });
    // 同步探試：開始的前 3 次；之後每次有人開始介入或達到結束條件
    const sync = [], near = (t, at) => {
      const mine = points.filter(p => p.teacher === t && p.phase === 'baseline'), inTime = mine.filter(p => p.complete && apart(p.at, at) <= NEAR), given = mine.filter(p => apart(p.createdAt, at) <= NEAR);
      return inTime.some(p => p.usable) ? 'done' : given.some(p => !p.complete) ? 'open' : inTime.length ? 'invalid' : given.some(p => p.usable) ? 'late' : 'missing';
    };
    for (let k = 0; k < RULE.syncFirst; k++) {
      const at = rows.map(r => r.baseline[k]?.at).filter(Boolean);
      sync.push({ kind: 'first', k: k + 1, at: at.length ? Math.min(...at) : null, wide: at.length > 1 && apart(Math.max(...at), Math.min(...at)) > NEAR, who: rows.map(r => ({ teacher: r.teacher, state: r.baseline[k] ? 'done' : r.phase !== 'baseline' && r.phase !== '' ? 'none' : r.baseline.length === k && r.open.length ? 'open' : 'missing' })) });
    }
    const events = rows.flatMap(r => [{ kind: 'start', teacher: r.teacher, at: entered(data, r.teacher, 'intervention') }, { kind: 'end', teacher: r.teacher, at: r.back ? null : endCheck(r.intervention).at }]).filter(e => e.at).sort((a, b) => a.at - b.at);
    for (const e of events) sync.push({ ...e, who: rows.filter(r => r.teacher !== e.teacher && phaseAt(data, r.teacher, e.at) === 'baseline').map(r => ({ teacher: r.teacher, state: near(r.teacher, e.at), past: dayNo(data.now) > dayNo(e.at) + NEAR })) });

    const main = rows.filter(r => r.role === 'main');
    for (const r of rows) {
      const due = [], prev = r.role === 'main' ? main[main.indexOf(r) - 1] : null, week = finished.filter(p => p.teacher === r.teacher && p.phase === 'intervention' && p.usable && dayNo(data.now) - dayNo(p.at) < 7).length;
      r.mean = mean(r.baseline.map(p => p.rate)); r.median = median(r.baseline.map(p => p.rate));
      if (!r.phase) due.push('先在上面設定研究階段');
      if (r.phase === 'baseline') {
        const own = baselineCheck(r.baseline), before = previousCheck(prev);
        r.checks = r.role === 'main' ? [...own, ...before] : own; r.ready = r.role === 'main' && r.checks.every(c => c.ok);
        if (r.baseline.length < RULE.syncFirst) due.push(`開始的同步探試第 ${r.baseline.length + 1} 次`);
        else if (r.role === 'main' && before.every(c => c.ok) && !r.ready) due.push('進入介入期前的連續探試');
        for (const e of sync) if (e.kind !== 'first') for (const w of e.who) if (w.teacher === r.teacher && ['missing', 'invalid'].includes(w.state) && !w.past) due.push(`同步探試（${e.teacher} ${e.kind === 'start' ? '開始介入' : '達到結束條件'}）`);
      } else if (r.phase === 'intervention') {
        const end = endCheck(r.intervention); r.end = end; r.ready = end.met && !r.back;
        r.checks = [{ ok: end.met, text: end.met ? end.reason : end.n < RULE.endN ? `介入 ${end.n}／${RULE.endN} 次，還沒滿 ${RULE.endN} 次` : `介入 ${end.n} 次；還沒連續 ${RULE.endRun} 次達 ${RULE.endRate}%，也未滿 ${RULE.maxN} 次` }];
        if (!end.met && week < RULE.perWeek) due.push(`介入期探試（最近 7 天做了 ${week}／${RULE.perWeek} 次）`);
      } else if (r.phase === 'followup') {
        const weeks = followWeeks(r.intervention.at(-1)?.at || entered(data, r.teacher, 'followup'), r.followup, data.now);
        r.checks = weeks.map(w => ({ ok: w.ok, text: `第 ${w.week} 週（${day(w.at)} 前後 ${NEAR} 天）${w.missed ? '：沒有做到' : ''}` })); r.ready = !r.back && weeks.every(w => w.ok); r.over = !r.back && weeks.every(w => w.ok || w.missed);
        for (const w of weeks) if (w.open) due.push(`維持期第 ${w.week} 週探試`);
      }
      r.checks = r.checks || []; r.due = due;
    }
    return { points, finished, rows, sync };
  }
  // 平衡輪替：每位老師從不同的情境組開始，依序輪；用過的不再用
  function suggestSet(data, teacher, index, skip = new Set()) {
    const n = data.sets.length, used = new Set(data.assignments.filter(a => a.teacher === teacher).map(a => a.setId));
    for (let i = 0; i < n; i++) { const s = data.sets[(used.size + index + i) % n].id; if (!used.has(s) && !skip.has(s)) return s; }
    return '';
  }

  // ---------- 畫面 ----------
  const $ = id => document.getElementById(id), ROLE = { main: '正式', standby: '候補', out: '退出' }, STATE = { done: '✓ 完成', open: '已指派，還沒做完', missing: '還沒安排', invalid: '做了，但不列入，要補做', late: '超過 3 天才完成', none: '—' };
  const n1 = v => v === null || v === undefined ? '—' : Math.round(v * 10) / 10, pct = v => v === null || v === undefined ? '—' : n1(v) + '%', min = v => v === null || v === undefined ? '—' : n1(v / 60000);
  const notFormal = new Set(); // 指派時檢查過、不符合正式探試條件的情境組（不再排給教師）
  async function draw(note = '') {
    const S = window.areaStudy, esc = S.esc, box = $('y2Section'); if (!box) return;
    let data; try { data = await S.api('/api/study/y2'); } catch { box.innerHTML = '<h2>📋 第二年：教師探試進度與計分</h2><p>讀不到資料。</p>'; return; }
    const r = analyze(data), all = Array.from({ length: 12 }, (_, i) => 'T' + String(i + 1).padStart(2, '0')), who = Object.fromEntries(data.roster.list.map(t => [t.teacher, t]));
    const mark = c => `<li>${c.ok ? '✅' : '⬜'} ${esc(c.text)}</li>`, next = 'P' + (Math.max(0, ...data.assignments.map(a => Number(/^P(\d+)$/.exec(a.probe)?.[1] || 0))) + 1);
    const conf = confusion(r.finished.filter(p => p.usable), data.decisions), cols = ['increase', 'decrease', 'advance', 'maintain', 'mixed', 'load', 'other'];
    const table = (head, rows) => `<div class="table-scroll"><table class="study-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
    box.innerHTML = `<h2>📋 第二年：教師探試進度與計分</h2><p class="subtle">依計畫書的條件自動計算。這裡只做提示，要不要轉換階段由主持人看圖決定，再到「研究階段」切換。</p>
      <button type="button" id="y2Reload">重新計算</button><p id="y2Msg" class="msg" role="status">${esc(note)}</p>
      ${data.showAdvice && r.rows.some(t => ['baseline', 'intervention'].includes(t.phase)) ? '<p class="warn">「學生頁教師工具顯示支持增減建議」目前是開的。計畫書規定基線期與介入期要關閉，開始正式實驗前要在「判準」改成 0。這個設定全網站共用，會一起影響同時進行的其他試用。</p>' : ''}
      <h3>參與教師名單</h3><details${r.rows.length ? '' : ' open'}><summary>設定正式、候補與介入順序</summary><p class="subtle">正式教師在介入前退出時：把他改成「退出」，把候補改成「正式」並填同一個順序。</p>
        ${table(['教師', '身分', '介入順序'], all.map(t => `<tr><td>${t}</td><td><select data-y2-role="${t}" aria-label="${t} 身分"><option value="">不參加</option>${Object.entries(ROLE).map(([k, v]) => `<option value="${k}"${who[t]?.role === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td><td><input type="number" min="1" max="12" data-y2-order="${t}" aria-label="${t} 介入順序" value="${who[t]?.order || ''}"></td></tr>`))}
        <label>異動說明（可不填）<input id="y2Note" maxlength="100"></label> <button type="button" id="y2Save">儲存名單</button>
        ${(data.roster.history || []).length ? `<details><summary>名單異動歷程</summary><ul>${[...data.roster.history].reverse().map(h => `<li>${esc(new Date(h.at).toLocaleString('zh-TW', TZ))}　${h.list.map(t => `${esc(t.teacher)} ${ROLE[t.role]}${t.role === 'main' ? t.order : ''}`).join('、')}　${esc(h.note)}</li>`).join('')}</ul></details>` : ''}</details>
      ${r.rows.length ? `<h3>轉換條件與現在該做的事</h3>${table(['教師', '目前階段', '基線平均／中位數', '條件', '結果', '現在該安排'], r.rows.map(t => `<tr data-y2-row="${t.teacher}"><td>${t.teacher}<br><small>${ROLE[t.role]}${t.role === 'main' ? '・第 ' + t.order + ' 位' : ''}</small></td><td>${esc(S.PHASE[t.phase] || '未設定')}</td><td>${pct(t.mean)}／${pct(t.median)}</td><td><ul class="y2-checks">${t.checks.map(mark).join('')}</ul>${t.warn.map(w => `<span class="warn">⚠️ ${esc(w)}</span>`).join('<br>')}</td><td>${t.role === 'standby' && t.phase === 'baseline' ? '候補，只做同步探試' : !t.phase ? '—' : t.phase === 'baseline' ? t.ready ? '<b>可以開始介入</b>' : '還不能開始介入' : t.phase === 'intervention' ? t.ready ? '<b>可以結束介入</b>' : '繼續介入' : t.ready ? '<b>維持期完成</b>' : t.over ? '<b>維持期結束，有缺次</b>' : '維持期'}</td><td>${t.due.map(esc).join('<br>') || '—'}${t.open.length ? `<br><small>還沒做完：${t.open.map(p => `${esc(p.probe)}（${p.done}／${p.total}）`).join('、')}</small>` : ''}</td></tr>`))}
      <h3>同步探試</h3><p class="subtle">前 3 次全體同時做；有人開始介入或達到結束條件時，還在基線期的教師（含候補）也要同時做。完成日在前後 3 天內都算同時；不列入計分的探試不算。</p>
      ${table(['時機', '日期', '其他教師'], r.sync.map(e => `<tr><td>${e.kind === 'first' ? `開始的第 ${e.k} 次` : `${e.teacher} ${e.kind === 'start' ? '開始介入' : '達到結束條件'}`}</td><td>${day(e.at)}${e.wide ? '<br><span class="warn">各教師相差超過 3 天</span>' : ''}</td><td>${e.who.map(w => `${w.teacher}：${w.state !== 'done' && w.past ? `<span class="warn">${w.state === 'late' ? STATE.late : w.state === 'invalid' ? '做了，但不列入' : '沒有做到'}</span>` : STATE[w.state]}`).join('<br>') || '沒有還在基線期的教師'}</td></tr>`))}
      <h3>一次指派給多位教師</h3><p class="subtle">已依輪替排好每位教師還沒用過的情境組，可以改。勾選的是現在該安排的教師。不符合正式探試條件的情境組不會指派出去；練習用的請到「情境探試」單獨指派。</p>
      ${table(['指派', '教師', '情境組'], r.rows.map((t, i) => { const pick = suggestSet(data, t.teacher, i, notFormal), used = new Set(data.assignments.filter(a => a.teacher === t.teacher).map(a => a.setId)); return `<tr><td><input type="checkbox" data-y2-asg="${t.teacher}" aria-label="指派給 ${t.teacher}"${t.phase && t.due.length && !t.open.length && pick ? ' checked' : ''}></td><td>${t.teacher}</td><td><select data-y2-set="${t.teacher}" aria-label="${t.teacher} 情境組">${data.sets.filter(s => !used.has(s.id) && !notFormal.has(s.id)).map(s => `<option value="${esc(s.id)}"${s.id === pick ? ' selected' : ''}>${esc(s.id)}　${esc(s.title)}</option>`).join('') || '<option value="">沒有還沒用過的情境組</option>'}</select></td></tr>`; }))}
      <label>第幾次探試<input id="y2Probe" maxlength="20" value="${next}"></label> <button type="button" id="y2Assign" class="primary">指派勾選的教師</button>` : '<p>先設定名單，才會計算轉換條件與同步探試。</p>'}
      <h3>每次探試的計分總表</h3><p class="subtle">規則一致回應率：在觸發節次那一次決定就和應有方向（或專家認可的替代答案）一致的情境數 ÷ 需調整情境數。維持一致率：維持情境中，應維持的節次裡選「維持」的比例。提早調整：觸發節次之前就調整過的情境比例。反應延遲：觸發後第幾節才第一次一致，當節是 0。決策時間：每個情境 7 節加總後，5 個情境的平均。</p>
      ${r.finished.length ? table(['教師', '探試', '階段', '完成日', '規則一致回應率', '維持一致率', '提早調整', '延遲：完成／未完成', '延遲中位數（節）', '主動操作（分）', '總經過（分）', '備註'], [...r.finished].sort((a, b) => a.teacher.localeCompare(b.teacher) || a.at - b.at).map(p => `<tr><td>${esc(p.teacher)}</td><td>${esc(p.probe)}</td><td>${esc(S.PHASE[p.phase] || '未設定')}</td><td>${day(p.at)}</td><td><b>${pct(p.rate)}</b>（${p.hits}／${p.needN}）</td><td>${pct(p.keepRate)}</td><td>${pct(p.earlyRate)}</td><td>${p.delayDone}／${p.delayOpen}</td><td>${n1(p.delayMedian)}</td><td>${min(p.activeMs)}</td><td>${min(p.totalMs)}</td><td>${p.usable ? '' : `<span class="warn">不列入轉換條件：${p.flags.map(esc).join('；')}</span>`}${p.review.length ? `${p.usable ? '' : '<br>'}依計分手冊確認：${p.review.join('、')}` : ''}</td></tr>`)) : '<p>還沒有做完的探試。</p>'}
      ${Object.keys(conf).length ? `<h3>方向混淆表</h3><p class="subtle">需調整的情境看觸發節次那一次決定；維持的情境看每一個應維持的節次。不列入的探試不算。</p>${table(['應有方向＼教師方向', ...cols.map(c => S.DIRECTION[c])], ['increase', 'decrease', 'advance', 'maintain'].map(e => `<tr><td>${S.DIRECTION[e]}</td>${cols.map(c => `<td>${e === c ? '<b>' : ''}${conf[e]?.[c] || 0}${e === c ? '</b>' : ''}</td>`).join('')}</tr>`))}` : ''}
      <button type="button" id="y2Csv"${r.finished.length ? '' : ' disabled'}>下載計分總表 CSV</button> <button type="button" id="y2ScnCsv"${r.finished.length ? '' : ' disabled'}>下載每個情境的計分 CSV</button>`;
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), msg = t => { $('y2Msg').textContent = t; };
    $('y2Reload').onclick = () => draw('✓ 已重新計算');
    $('y2Save').onclick = async () => {
      const list = all.map(t => ({ teacher: t, role: box.querySelector(`[data-y2-role="${t}"]`).value, order: Number(box.querySelector(`[data-y2-order="${t}"]`).value || 0) })).filter(t => t.role);
      try { await S.api('/api/study/teachers', { list, note: $('y2Note').value }); draw('✓ 已儲存名單'); } catch { msg('沒有儲存：每位正式教師都要填介入順序（1～12），而且不能重複。'); }
    };
    if ($('y2Assign')) $('y2Assign').onclick = async () => {
      const probe = $('y2Probe').value.trim(), picks = [...box.querySelectorAll('[data-y2-asg]:checked')].map(x => x.dataset.y2Asg); if (!picks.length || !probe) { msg('請勾選教師，並填「第幾次探試」。'); return; }
      $('y2Assign').disabled = true; const ok = [], bad = [], sets = Object.fromEntries(picks.map(t => [t, box.querySelector(`[data-y2-set="${t}"]`).value])), fail = [];
      for (const id of new Set(Object.values(sets))) if (id) { try { if (!(await S.api('/api/study/scenario-check?set=' + encodeURIComponent(id))).check.ok) { notFormal.add(id); fail.push(id); } } catch { msg('檢查不了情境組，還沒有指派，請再試一次。'); $('y2Assign').disabled = false; return; } }
      if (fail.length) { draw(`還沒有指派：${fail.join('、')} 不符合正式探試的條件，已改排別的情境組，請確認後再按一次。`); return; }
      for (const t of picks) { try { await S.api('/api/study/assignments', { setId: sets[t], teacher: t, probe }); ok.push(t); } catch { bad.push(t); } }
      draw(`${ok.length ? `✓ 已指派 ${probe}：${ok.join('、')}` : ''}${bad.length ? `　沒有成功：${bad.join('、')}（情境組用過或沒有可用的情境組）` : ''}`);
    };
    const phase = p => S.PHASE[p.phase] || '未設定', num = v => v === null || v === undefined ? '' : Math.round(v * 100) / 100;
    $('y2Csv').onclick = () => S.download(`y2_scores_${today}.csv`, S.toCsv([['教師', '探試', '階段', '情境組', '完成時間', '規則一致回應率(%)', '一致情境數', '需調整情境數', '維持一致率(%)', '應維持節數', '提早調整比例(%)', '延遲完成數', '延遲未完成數', '延遲中位數(節)', '平均主動操作毫秒', '平均總經過毫秒', '回查原始紀錄節數', '列入轉換條件', '不列入原因', '依計分手冊確認'], ...r.finished.map(p => [p.teacher, p.probe, phase(p), p.setId, new Date(p.at).toISOString(), num(p.rate), p.hits, p.needN, num(p.keepRate), p.keepN, num(p.earlyRate), p.delayDone, p.delayOpen, num(p.delayMedian), num(p.activeMs), num(p.totalMs), p.rawN, p.usable ? '是' : '否', p.flags.join('；'), p.review.join('、')])]));
    const yn = v => v ? '是' : '否';
    $('y2ScnCsv').onclick = () => S.download(`y2_scenarios_${today}.csv`, S.toCsv([['教師', '探試', '階段', '情境組', '情境', '類型', '觸發節次', '應有方向', '觸發節次的教師方向', '一致', '用替代答案', '反應延遲(節)', '提早調整', '先錯後對', '同時不同方向', '應維持節數', '其中維持', '主動操作毫秒', '總經過毫秒'], ...r.finished.flatMap(p => p.scenarios.map(s => [p.teacher, p.probe, phase(p), p.setId, s.scenario, ...(s.need ? ['需調整', s.trigger, S.DIRECTION[s.expected], S.DIRECTION[s.given] || s.given, yn(s.hit), yn(s.byAccept), s.delay === null ? '未完成' : s.delay, yn(s.early), yn(s.wrongFirst && s.delay !== null), yn(s.mixed), '', ''] : ['維持', '', '維持', '', '', '', '', '', '', '', s.keepN, s.keepHit]), s.activeMs, s.totalMs]))]));
  }
  window.areaY2 = { RULE, median, scoreScenario, scorePoint, confusion, followWeeks, baselineCheck, previousCheck, endCheck, analyze, suggestSet, draw };
})();
