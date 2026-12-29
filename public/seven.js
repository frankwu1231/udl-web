'use strict';
// 學生解題頁（第 22 版：學習小幫手；第 21 版：例題逐步留空；第 20 版：每步自問、我卡住了、鍵盤操作；第 19 版：學習地圖與新活動；第 18 版：自我調整循環、教學階段、閱讀輔助）
(() => {
  const $ = id => document.getElementById(id);
  const F = window.learningFlow, C = window.lessonContent;
  const names = { rectangle: '長方形', square: '正方形', triangle: '三角形', parallelogram: '平行四邊形' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEYS = ['target', 'count', 'first', 'second', 'formula', 'total', 'unit'];   // 每個活動的代表欄位

  const ACT = window.areaActs, params = new URLSearchParams(location.search);
  let lessons, type = params.get('a') || params.get('shape');
  if (!(names[type] || (ACT && ACT.get(type)))) type = null;
  // 新活動（外掛）；原本的圖形解題時為 null。有些步驟只在老師開啟時出現（例如平方公尺換算）
  // 第 28 版：外掛可以依這一題換文字（forProblem，例如波浪線題不說「半格」）
  const P = () => { let pl = ACT && type && ACT.get(type); if (!pl) return null; if (pl.forProblem && pProblem) pl = pl.forProblem(pProblem); return pl.steps.some(x => x.when) ? { ...pl, steps: pl.steps.filter(x => !x.when || x.when(settings)) } : pl; };
  const nameOf = (k = type) => names[k] || ((ACT && ACT.info(k)) || {}).title || '';
  const draftQ = params.get('draft') === '1' ? '&draft=1' : '';
  const mapUrl = () => 'seven.html' + (draftQ ? '?' + draftQ.slice(1) : '');
  let pProblem = null, pState = {}, keepProblem = false, isTeacher = false;
  let index = 0, cycle = 1, phase = 'plan', page = 0, settings = { ...F.defaults }, returnTo = null, edgeFocus = '';   // returnTo：按「回去看」之前在第幾頁（或 'reflect'）
  let goal = 'check', method = 'mark', response = '自行操作';
  let answers = {}, checked = new Set(), orders = {}, frame = 0, tiles = [], revealed = {}, lineOk = false;
  let tried2 = new Set(), nudged = new Set();   // 第 25 版：看過第 2 個提示後自己試過（按檢查）的步驟；已經提醒過「先試試看」的步驟
  let hintLevel = [0, 0, 0, 0, 0, 0, 0], hintsUsed = 0, errors = 0, records = [], carry = null, hintPending = false;
  let aiMsg = {}, replay = 0, dragFrom = null, entered = new Set(), sessionApiKey = '', sessionProvider = 'openai', speechToken = 0, audio = null;
  let probeDims = null, studyPhase = '', voices = {}, recorder = null, startedAt = 0, videoOpen = new Set();
  let stuckOpen = null, stuckNote = {};   // 第 20 版：「我卡住了」面板開在哪一步、請老師後的訊息
  // 把畫面上的文字取出來（去掉注音與小喇叭），用在紀錄與朗讀
  const clean = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('rt,.say,.unit-icon').forEach(x => x.remove()); return c.textContent.replace(/^✓\s*/, '').trim(); };
  const chosenText = id => String(answers[id] ?? '').split(',').filter(Boolean).map(v => clean(document.querySelector(`[data-choice="${id}"][data-value="${v}"]`))).join('、');
  // 第 40 版：一般題、自己挑戰題和額外複習分開計數。階段只跟著一般題前進。
  const guided = () => type && ACT.pkgOf(type)?.id === 'area' && settings.mode !== 'probe' && !['A', 'maintain'].includes(window.areaResearch?.phase());
  const ladder = () => guided() && settings.modeLadder && window.areaResearch?.phase() !== 'BC';
  const separate = () => phase === 'paper' || phase === 'summary';
  const freshRun = () => ({ normal: 0, challenges: 0, reviews: 0, nextKind: 'area', results: [] });
  let run = freshRun(), paper = null, stageIndex = 0;
  const mode = () => separate() ? 'self' : (ladder() && ['demo', 'together'][stageIndex]) || settings.mode || 'self';
  const supportsPaper = id => ['rectangle', 'square'].includes(id) || !!ACT.get(id)?.paper;
  const paperCount = () => supportsPaper(type) ? F.paperCount(settings.lessonGoal, { paperLast: settings.paperLast, modeLadder: ladder() }) : 0;
  const scheduled = () => guided() && settings.lessonGoal > 0 && (ladder() || (supportsPaper(type) && settings.paperLast > 0) || settings.mixReview > 0);   // 挑戰題全讓給示範、一起做時，題數也用同一種算法
  const extended = () => guided() && (scheduled() || settings.modeLadder || settings.demoFirst || settings.leastPrompt || settings.calcAid !== 'off');
  const unitNames = { cm: '公分', cm2: '平方公分', m: '公尺', m2: '平方公尺' };
  function paperTask({ id, problem }) {
    if (ACT.get(id)) return ACT.get(id).paper(problem);
    const { a, b } = problem;
    const known = id === 'square' ? `正方形邊長 ${a} 公分` : `長方形長 ${a} 公分、寬 ${b} 公分`;
    return ACT.util.paperTask(known + '，面積是多少？', ACT.util.paperRect(a, b), a * b, 'cm2');
  }
  function reviewId() {
    const { avail, assigned } = mapState(), pos = avail.findIndex(a => a.id === type);
    const ids = avail.slice(0, Math.max(0, pos)).map(a => a.id).filter(id =>
      assigned.includes(id) && ACT.pkgOf(id)?.id === ACT.pkgOf(type)?.id && supportsPaper(id));
    const preferred = ids.filter(id => id === 'mixAP' || (id === 'perimeter') === (run.nextKind === 'per'));
    return F.shuffle(preferred.length ? preferred : ids)[0];
  }
  function startPaper(id, review) {
    const i = review ? run.reviews : index, plugin = ACT.get(id);
    let problem;
    if (!plugin) {
      const { a, b } = lessons[id].problems[i % lessons[id].problems.length];
      problem = { a: Number(a), b: Number(b) };
    } else problem = review ? plugin.makeProblem(level(), i, Math.random, { kind: run.nextKind }) : makeActivityProblem();
    paper = { id, review, problem, value: '', unit: '', start: Date.now() };
    if (review) run.nextKind = id === 'perimeter' || problem.kind === 'per' ? 'area' : 'per';
    calc = {}; phase = 'paper'; startedAt = 0; videoOpen.clear(); workedSet = null; keepProblem = false; retryQ = false;
    answers = {}; pState = {}; hintLevel.fill(0); hintsUsed = errors = 0; checked.clear();
    render(); focus();
  }
  function advanceLesson(afterNormal = false) {
    if (scheduled()) {
      if (afterNormal && run.normal % 2 === 0 && run.reviews < settings.mixReview) {
        const id = reviewId();
        if (id) return startPaper(id, true);
      }
      if (doneHere() >= settings.lessonGoal) {
        phase = 'summary'; startedAt = 0; render(); focus(); return;
      }
      if (doneHere() >= settings.lessonGoal - paperCount()) return startPaper(type, false);
    }
    startQuestion(); focus();
  }
  function paperView() {
    const q = paperTask(paper), { review, id, result } = paper;
    const label = review ? `複習題 ${run.reviews + (result ? 0 : 1)}（不算在這次的題數裡）` : `這次：第 ${doneHere() + (result ? 0 : 1)}／${settings.lessonGoal} 題`;
    shell('自己挑戰題：像紙本一樣，自己想、自己寫', `<div id="paper" data-act="${id}" data-review="${review}">
      <p class="lesson-goal" data-read>${label}</p><p class="lesson-prompt" data-read data-say>${esc(q.prompt)}</p>
      <div class="figure">${q.figure}</div>
      <label class="field"><span data-read>數字</span><input id="paperNum" inputmode="decimal" maxlength="12" autocomplete="off" value="${esc(paper.value)}" ${result ? 'disabled' : ''}></label>
      <fieldset class="choice"><legend data-read>單位</legend><div class="options">${q.units.map(u => `<button data-paper-unit="${u}" aria-pressed="${paper.unit === u}" ${result ? 'disabled' : ''}>${ACT.util.unitLabel(id, unitNames[u])}</button>`).join('')}</div></fieldset>
      ${result ? '' : calcBox(-1)}<p id="paperFeedback" role="status"></p><div class="lesson-controls">${result ? button('paperNext', '下一題 →', 'primary') : button('paperSubmit', '我寫好了', 'primary')}</div></div>`);
    if (result) {
      const why = q.unit.endsWith('2') ? '蓋滿裡面' : id === 'inverse' ? '找一條邊的長度' : '量一圈的長度';
      showStatus($('paperFeedback'), `${result.numCorrect ? '數字對了！' : '數字要寫 ' + q.answer + '。'}${result.unitCorrect ? '單位對了！' : '單位要寫' + unitNames[q.unit] + '，因為是' + why + '。'}正確答案是 ${q.answer} ${unitNames[q.unit]}。`, result.numCorrect && result.unitCorrect);
      $('paperNext').onclick = () => { if (!review) index = (index + 1) % 3; cycle++; paper = null; advanceLesson(); };
      return;
    }
    bindCalc();
    $('paperNum').oninput = e => { paper.value = e.target.value; };
    const units = document.querySelectorAll('[data-paper-unit]');
    units.forEach(b => b.onclick = () => { paper.unit = b.dataset.paperUnit; units.forEach(x => x.setAttribute('aria-pressed', x === b)); saveDraft(); });
    $('paperSubmit').onclick = () => {
      if (paper.result) return;
      const raw = halfNum(paper.value);
      if (!raw || formatMsg(raw) || !q.units.includes(paper.unit)) return showStatus($('paperFeedback'), formatMsg(raw) || '請填數字、選單位。');
      const answerNum = Number(raw), answerUnit = paper.unit;
      paper.result = { numCorrect: answerNum === q.answer, unitCorrect: answerUnit === q.unit };
      run.results.push({ review, ...paper.result });
      if (review) run.reviews++; else run.challenges++;
      log('獨立作答', { ...(paper.aidUsed ? { aidUsed: true } : {}), prompt: q.prompt, answerNum, answerUnit, ...paper.result, review,
        secs: Math.round((Date.now() - paper.start) / 1000), ...(!review && id === 'mixAP' ? { mixOrder: paper.problem.order, mixIndex: paper.problem.seq } : {}) });
      render(); $('paperNext').focus();
    };
  }
  function lessonSummary() {
    const row = (review, title) => {
      const list = run.results.filter(r => r.review === review);
      return `<p data-read>${title} ${list.length} 題，數字答對 ${list.filter(r => r.numCorrect).length} 題，單位答對 ${list.filter(r => r.unitCorrect).length} 題。</p>`;
    };
    shell('這次的題目都做完了！', `<div id="lessonSummary"><p data-read>共完成 ${doneHere()} 題，其中一般題 ${run.normal} 題。</p>
      ${row(false, '自己挑戰題')}${row(true, '另外複習')}<div class="lesson-controls"><a href="${mapUrl()}">回學習地圖</a>${button('againLesson', '再做一次', 'primary')}</div></div>`);
    $('againLesson').onclick = () => { run = freshRun(); carry = null; advanceLesson(); };
  }

  const hintTotal = () => hintLevel.reduce((x, y) => x + y, 0);

  // ---------- 小工具 ----------
  const L = () => P() ? ((lessons.activities || {})[type] || {}) : lessons[type];
  const level = () => settings.difficulty === 'custom' ? 'standard' : (settings.difficulty || 'standard');
  const dims = () => { if (P()) { const q = pProblem || {}; return Array.isArray(q.dims) ? q.dims : 'l' in q ? [q.l, q.w, q.h] : 's' in q ? [q.s, q.s, q.s] : [0, 0, 0]; } const p = probeDims || L().problems[index]; return [p.a, p.b, p.offset]; };
  const grid = () => type === 'rectangle' || type === 'square';
  const area = () => dims()[0] * dims()[1] / (type === 'triangle' ? 2 : 1);
  // 第 40 版：精簡流程在規劃頁判斷，自訂流程若省略第 0 步則補回判斷頁。
  const firstJudge = () => ACT.util.judgment(type, settings);
  const pages = () => {
    if (P()) return P().steps.map((_, i) => [i]);
    const groups = F.pages(settings);
    if (firstJudge() && settings.flow === 'custom' && !settings.keep.includes(0)) groups.unshift([0]);
    return groups;
  };
  const current = () => pages()[page];
  const has = n => P() ? n < P().steps.length : pages().flat().includes(n);
  // 第 25 版修正：老師自訂的步驟名稱拿掉 < > & 引號，不會弄壞學生頁
  const titles = () => { const names = Object.fromEntries(Object.entries(settings.stepNames || {}).map(([k, v]) => [k, String(v).replace(/[<>&"'`]/g, '').trim()]).filter(([, v]) => v)); if (P()) return P().steps.map((x, i) => names[i] || x.title); const t = C.titles(type).slice(); if (!has(1)) t[5] = '算一算'; if (method === 'row' && grid()) t[1] = '一排一排加'; return t.map((x, i) => names[i] || x); };
  // 「這次做幾題」只算這次進入活動後做完的題目（以前的紀錄仍保留在「我的進步」）
  let doneBase = 0;
  const doneAll = () => records.filter(r => r.event === '整題完成' && (r.actId || r.shapeKey) === type).length;
  const doneHere = () => scheduled() ? run.normal + run.challenges : doneAll() - doneBase;
  // 第 35 版：全形數字、全形小數點、全形空白也接受（和 act-core.js 的 num 一樣）
  const halfNum = v => String(v ?? '').trim().replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  const number = id => { const v = halfNum(answers[id]); return /^\d+(\.\d+)?$/.test(v) ? Number(v) : null; };
  // 有填東西、但不是數字（負號、逗號、中間有空格……）：說清楚哪裡要改，不要說「沒填」
  const formatMsg = raw => { const v = halfNum(raw); if (!v || /^\d+(\.\d+)?$/.test(v)) return null;
    if (/^[-－−‐]/.test(v)) return '答案是 0 以上的數，不用加負號。'; if (/^[+＋]/.test(v)) return '只要填數字，不用加「＋」。';
    if (/[,，、]/.test(v)) return '數字中間不要加「，」。'; if (/\s/.test(v)) return '數字中間不要空格。'; return '只要填數字就好（0、1、2……）。'; };
  const button = (id, text, cls = '', extra = '') => `<button id="${id}" class="${cls}" ${extra}>${text}</button>`;
  const field = (id, label, cls = '') => `<label class="field ${cls}"><span data-read data-say>${label}</span><input id="${id}" data-answer="${id}" inputmode="decimal" autocomplete="off" value="${esc(answers[id] ?? '')}"></label>`;
  const hint1 = s => (L().hints && L().hints[s]) || C.tier1[type][s];
  const tierText = (key, base, s) => { const list = L()[key]; return (Array.isArray(list) && list[s] && list[s].trim()) || base[type][s]; };
  const hintText = (s, level) => P() ? ((L()[['hints', 'hints2', 'hints3'][level - 1]] || [])[s] || '').trim() || P().steps[s].hints[level - 1]
    : level === 1 ? hint1(s) : level === 2 ? tierText('hints2', C.tier2, s) : tierText('hints3', C.tier3, s);
  // 新活動用的介面：外掛只透過 ctx 讀寫狀態
  function ctx() {
    return { answers, state: pState, problem: pProblem, plugin: P(), settings, method, level: level(),
      hint: s => hintLevel[s] || 0, checked: s => checked.has(s),
      choice: (id, title, items, fixed) => choice(id, title, items, fixed),
      invalidate: s => invalidateStep(s), refreshFigure: s => rerenderFigure(s), rerender: () => rerenderKeep(), log: (e, x) => log(e, x) };
  }

  // 第 26 版：班級設定，再套上這位學生的個別設定（老師在「教師觀察」調整、存在網站資料庫）
  function ownSettings() { return { ...F.settings(L()), ...(window.areaResearch?.overrides?.(type) || {}), ...(window.areaResearch?.phasePatch?.(type) || {}) }; }   // 第 26 版第四階段：研究階段（B、BC 關閉 AI；BC 由小老師小方取代小幫手；示範階段用老師示範模式）
  const SITE_VERSION = 'v40';
  function log(event, extra = {}) {
    const st = extra.activity && phase !== 'plan' && !separate() ? (titles()[extra.activity - 1] || '') : '';
    const actId = paper?.id || type;
    const r = { time: new Date().toISOString(), siteVersion: SITE_VERSION, shape: nameOf(actId), shapeKey: actId, actId, stepTitle: st, cycle, activity: extra.activity ?? null, event, support: settings.support, response, method, flow: settings.flow, difficulty: settings.difficulty, mode: mode(), studyPhase, ...(window.areaTutor?.stage?.() ? { tutorStage: window.areaTutor.stage() } : {}), ...extra };
    window.areaResearch?.record(r);   // 第 22 版：現場試用時加上代號並上傳到試算表
    records.push(r);
    saveRecords(); saveDraft();
  }

  // multi：可以複選，答案存成「a,b」
  function choice(id, title, items, fixed = false, multi = false) {
    if (!orders[id] || orders[id].length !== items.length || !orders[id].every(v => items.some(x => x[0] === v))) orders[id] = fixed ? items.map(x => x[0]) : F.shuffle(items.map(x => x[0]));
    const on = v => multi ? String(answers[id] ?? '').split(',').includes(v) : answers[id] === v;
    return `<fieldset class="choice${multi ? ' multi' : ''}" data-choice-group="${id}"${multi ? ' data-multi' : ''}><legend data-read data-say>${title}</legend><div class="options">${orders[id].map(v =>
      `<button type="button" data-choice="${id}" data-value="${v}" aria-pressed="${on(v)}">${ACT.util.unitLabel(type, items.find(x => x[0] === v)[1])}</button>`).join('')}</div></fieldset>`;
  }

  // ---------- 畫面骨架 ----------
  function shell(title, body) {
    stopRead();
    const total = type && phase === 'solve' ? pages().length : 0;
    const meter = total > 1 ? `<div class="step-meter" aria-label="解題步驟 ${page + 1}／${total}"><span class="meter-label">解題步驟</span>${pages().map((_, i) => `<span class="dot ${i < page ? 'done' : i === page ? 'now' : ''}">${i + 1}</span>`).join('')}</div>` : '';
    const steps = type && !separate() ? `<nav class="progress" aria-label="學習階段"><span class="stage-label">學習階段</span><span class="${phase === 'plan' ? 'active' : ''}">① 看題、選方法</span><span class="${phase === 'solve' ? 'active' : ''}">② 動手算</span><span class="${phase === 'reflect' ? 'active' : ''}">③ 檢查、回顧</span></nav>${meter}` : '';
    const banner = type ? { together: '一起做：老師和你一起想、一起做。', demo: window.areaTutor?.stage?.() ? '小方示範：先猜小方要做什麼，再看小方做。' : '老師示範：先看老師怎麼做，聽老師說出想法。', probe: '小測驗：這次沒有提示，自己試試看就好。' }[mode()] : '';
    $('app').innerHTML = `<section class="surface"><div class="head"><p class="eyebrow">${type ? `<a class="map-link" href="${mapUrl()}">🗺️ 學習地圖</a>　${(ACT && ACT.info(type) || {}).no || ''} ${nameOf()}${separate() || scheduled() ? '' : ' · 第 ' + cycle + ' 題'}${settings.lessonGoal && !separate() ? `<span class="lesson-goal">　這次：第 ${Math.min(doneHere() + 1, settings.lessonGoal)}／${settings.lessonGoal} 題</span>` : ''}` : esc(ACT ? ACT.pkg.title : '四種圖形面積')}</p><h1 tabindex="-1" data-read>${title}</h1></div>${steps}${banner ? `<p class="mode-banner mode-${mode()}" data-read data-say>${banner}</p>` : ''}<div class="body">${body}</div></section>`;
    addSayButtons($('app'));
    if (phase === 'solve') setTimeout(() => maybeTour(), 0);
    setTimeout(updateGlow, 0);
  }
  function focus() { document.querySelector('h1')?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }
  function showStatus(target, text, ok = false) {
    if (!target) return;
    target.innerHTML = `${ok ? '<span class="star" aria-hidden="true">⭐</span>' : ''}<span data-read data-say>${esc(text)}</span>`;
    target.className = 'feedback ' + (ok ? 'correct' : 'needs-work');
    addSayButtons(target);
  }

  let shownAt = Date.now(), firstAction = null, deadClicks = 0;
  // 第 40 版：依學生已完成的新題接續同一種平衡順序，重試保留原題。
  function makeActivityProblem() {
    const opts = { done: doneAll() };
    if (type === 'mixAP') {
      const last = records.filter(r => r.actId === type && (r.event === '整題完成' || (r.event === '獨立作答' && !r.review))).at(-1);
      opts.order = last?.mixOrder || F.shuffle(['area', 'area', 'per', 'per']);
      opts.done = last ? last.mixIndex + 1 : 0;
    }
    return P().makeProblem(level(), index, Math.random, opts);
  }
  const judgedWrong = new Set();
  let shownText = {};   // 小老師小方階段：每一步答對時的答案文字
  function startQuestion() {
    calc = {}; phase = 'plan'; paper = null;
    judgedWrong.clear(); shownText = {};
    answers = carry ? { method: carry.method } : {};
    startedAt = 0;   // 還沒按「開始」：離開或重新整理不記「中途離開」，也不用掉題號
    checked = new Set(); orders = {}; frame = 0; tiles = []; revealed = {}; lineOk = false; dragFrom = null; aiMsg = {}; videoOpen = new Set(); stuckOpen = null; stuckNote = {};
    hintLevel = [0, 0, 0, 0, 0, 0, 0]; tried2 = new Set(); nudged = new Set(); hintPending = false; errors = 0; hintsUsed = 0; page = 0; entered = new Set(); returnTo = null;
    shownAt = Date.now(); firstAction = null; deadClicks = 0;   // 第 30 版：第一次操作前停幾秒、按到沒作用的地方幾次
    settings = ownSettings(); applyReading();
    if (P()) { pState = {}; if (!keepProblem || !pProblem) pProblem = makeActivityProblem(); keepProblem = false; }
    probeDims = !P() && mode() === 'probe' ? F.randomProblem(type, settings.difficulty === 'custom' ? 'standard' : settings.difficulty) : null;
    if (carry && carry.method && !methodOptions().some(o => o[0] === carry.method)) delete answers.method;
    orders.lines = F.shuffle(['A', 'B', 'C']);
    fixWorked();
    window.areaBuddy?.newQuestion(); window.areaTutor?.newQuestion();
    render();
  }

  // 第 28 版：折線圖活動做到一半重新整理，接著做（題目、作答、做到第幾步存在這個分頁；換學生時清掉）
  const DRAFT_KEY = 'act-draft-v28', OWN_KEY = 'line-record-v28';
  let resumed = false;
  addEventListener('pagehide', () => saveDraft());   // 打字還沒按檢查就重新整理，也存起來
  const draftable = () => !!(P() && (['line', 'factor', 'time', 'frac', 'int', 'money'].includes(ACT?.pkgOf(type)?.id) || P().draft) && mode() !== 'probe' && mode() !== 'demo');
  // 第 40 版：續做只還原本頁重新整理前的狀態，不儲存反思文字、姓名或圖形 HTML。
  const RUN_KEY = 'area-run-v40';
  const runKey = () => JSON.stringify([type, tourWho(), window.areaResearch?.phase(), settings]);
  function saveRun() {
    const { myReflection, ...fields } = answers;
    const draftPaper = paper && { ...paper, value: formatMsg(paper.value) ? '' : paper.value };
    const d = { key: runKey(), run, calc, phase, paper: draftPaper, stageIndex, index, cycle, page, pProblem, pState, answers: fields, checked: [...checked],
      orders, frame, tiles, revealed, lineOk, hintLevel, hintsUsed, errors, goal, method, carry, retryQ, fadeFull, startedAt,
      entered: [...entered], tried2: [...tried2], nudged: [...nudged], worked: workedSet && [...workedSet], firstAction, deadClicks, shownAt, ...(Object.keys(shownText).length ? { shownText } : {}) };
    try { sessionStorage.setItem(RUN_KEY, JSON.stringify(d)); } catch { /* 第 40 版：暫存空間不足時只留本頁。 */ }
  }
  function loadRun() {
    if (!extended() || performance.getEntriesByType('navigation')[0]?.type !== 'reload') return false;
    let d;
    try { d = JSON.parse(sessionStorage.getItem(RUN_KEY)); } catch { return false; }
    if (!d || d.key !== runKey()) return false;
    ({ run, phase, paper, stageIndex, index, cycle, page, pProblem, pState, orders, frame, tiles, revealed, lineOk, hintLevel,
      hintsUsed, errors, goal, method, carry, retryQ, fadeFull, startedAt, firstAction, deadClicks, shownAt } = d);
    shownText = d.shownText || {}; calc = d.calc || {}; answers = d.answers; checked = new Set(d.checked); entered = new Set(d.entered);
    tried2 = new Set(d.tried2); nudged = new Set(d.nudged); workedSet = d.worked && new Set(d.worked);
    return true;
  }
  function saveDraft() {
    if (extended()) return saveRun();
    if (!draftable()) return;
    try { if (phase === 'solve') sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ type, index, cycle, problem: pProblem, state: pState, answers, checked: [...checked], page, hintLevel, goal, method, errors, hintsUsed, tried2: [...tried2], nudged: [...nudged], startedAt, ...(Object.keys(shownText).length ? { shownText } : {}) })); else sessionStorage.removeItem(DRAFT_KEY); } catch { /* 無法暫存就算了 */ }
  }
  function loadDraft() {
    if (!draftable()) return false;
    let d; try { d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch { d = null; }
    if (!d || d.type !== type || !d.problem) return false;
    shownText = d.shownText || {}; pProblem = d.problem; pState = d.state || {}; answers = d.answers || {}; checked = new Set(d.checked || []); index = d.index || 0;
    hintLevel = Array.isArray(d.hintLevel) ? d.hintLevel : hintLevel; goal = d.goal || goal; method = d.method || method; startedAt = d.startedAt || Date.now();
    // 同一題：題號、答錯和提示的次數都接著算（題號不要因為重新整理加 1）
    if (d.cycle) cycle = d.cycle; errors = d.errors || 0; hintsUsed = d.hintsUsed || 0; tried2 = new Set(d.tried2 || []); nudged = new Set(d.nudged || []);
    page = Math.min(d.page || 0, pages().length - 1); for (let n = 0; n < page; n++) for (const x of pages()[n]) entered.add(x);
    phase = 'solve';
    return true;
  }

  // 第 40 版：只在換步時讀題。先播示範時，等同頁最後一段播完才讀。
  let readKey = '', pendingRead = '', autoVoice = null;
  function cancelAutoRead() {
    pendingRead = '';
    if (autoVoice) { autoVoice = null; window.speechSynthesis?.cancel(); }
  }
  document.addEventListener('click', e => {
    if (e.target.closest?.('button,[role="button"]') && !e.target.closest('#tutor')) cancelAutoRead();   // 點小方的選項不打斷題目朗讀
  }, true);
  function readWhenReady() {
    if (!pendingRead || document.querySelector('[data-auto-playing], [data-slot][data-auto], dialog[open]')) return;
    const text = pendingRead; pendingRead = '';
    if (!pickVoice()) return;
    if (speechSynthesis.speaking) speechSynthesis.cancel();
    const u = window.speech.utter(text, settings.rate === 'slow' ? 0.7 : 0.9);
    autoVoice = u;
    u.onend = u.onerror = () => { if (autoVoice === u) autoVoice = null; };
    speechSynthesis.speak(u);
  }
  function readOnEntry() {
    const active = phase === 'solve' || (phase === 'paper' && !paper.result) || (phase === 'reflect' && !!$('check'));
    const key = active && settings.autoRead && guided() ? [type, cycle, phase, page].join('/') : '';
    if (key === readKey) return;
    readKey = key; cancelAutoRead();
    if (!key || !pickVoice()) return;
    const root = $('paper') || document.querySelector('.activity .answer');
    if (!root) return;
    const guess = root.hidden;   // 小老師小方：猜以前題目區是藏起來的，不念這一步的題目
    const prompt = (!guess && clean(root.querySelector('.lesson-prompt'))) || problem().prompt;
    const question = paper || guess ? '' : clean(root.querySelector('legend') || root.querySelector('.field span, p[data-read]:not(.cue,.subtle,.think-aloud)'));
    pendingRead = [prompt, question].filter((t, i) => t && (!i || !prompt?.includes(t))).join(' ');
    readWhenReady();
  }

  function render() {
    saveDraft();
    if (!type) mapView();
    else if (phase === 'paper') paperView();
    else if (phase === 'summary') lessonSummary();
    else if (phase === 'plan' && needPractice()) practiceView();
    else if (phase === 'reflect') reflect(); else if (phase === 'plan') plan(); else solve();
    window.areaBuddy?.update(); window.areaTutor?.update();
    window.areaResearch?.page();
    readOnEntry();
  }

  // ---------- 第 30 版：第一次的操作練習（不碰數學，只練點選、檢查、我卡住了、下一步；每位學生一次） ----------
  const PRACTICE_KEY = 'udl-practice-v30';
  let practice = null;
  function needPractice() {
    if (practice) return true;
    if (settings.practice === false || ['demo', 'probe'].includes(mode())) return false;
    try { return !(JSON.parse(localStorage.getItem(PRACTICE_KEY) || '[]') || []).includes(tourWho()); } catch { return false; }
  }
  function practiceDone(skipped) {
    try { const a = JSON.parse(localStorage.getItem(PRACTICE_KEY) || '[]') || []; if (!a.includes(tourWho())) a.push(tourWho()); localStorage.setItem(PRACTICE_KEY, JSON.stringify(a.slice(-200))); } catch { /* 略過 */ }
    log('操作練習', { cycle: 0, choice: skipped ? '略過' : '完成', secs: Math.round((Date.now() - practice.at) / 1000), deadClicks: practice.dead });
    practice = null; render(); focus();
  }
  function practiceView() {
    if (!practice) { practice = { at: Date.now(), stage: 'pick', pick: '', dead: 0, wrong: 0 }; log('操作練習', { cycle: 0, choice: '開始' }); }
    const P0 = practice, items = [['apple', '🍎 蘋果'], ['star', '⭐ 星星'], ['car', '🚗 汽車']];
    const say = { pick: '先練習怎麼用。請點一下「⭐ 星星」。', check: '選好了，按「✔ 檢查」。', stuck: '答對了！不會的時候，可以按「😣 我卡住了」。現在按一次看看。', next: '很好！最後按「下一步 →」，就可以開始上課了。' }[P0.stage];
    const wrong = P0.wrong && P0.stage === 'pick' ? '<p class="feedback needs-work" role="status" data-read data-say>這個不是星星，再找一找。</p>' : P0.stage !== 'pick' && P0.stage !== 'check' ? '<p class="feedback correct" role="status"><span class="star" aria-hidden="true">⭐</span><span data-read data-say>答對了！</span></p>' : '';
    const panel = P0.stage === 'next' ? '<div class="stuck-panel"><p data-read data-say>卡住的時候，這裡可以看提示、看示範、請老師來，或先休息一下。</p></div>' : '';
    shell('先練習怎麼用', `<section class="activity practice"><p class="notice" data-read data-say>${say}</p>
      <div class="options" role="group" aria-label="練習">${items.map(([k, t]) => `<button type="button" data-practice="${k}" aria-pressed="${P0.pick === k}"${P0.stage === 'pick' ? '' : ''}>${t}</button>`).join('')}</div>
      ${wrong}<div class="hint-actions"><button type="button" id="pStuck" class="hint-btn stuck-btn${P0.stage === 'stuck' ? ' glow-next' : ''}">😣 我卡住了</button></div>${panel}
      <div class="lesson-controls"><button type="button" id="pSkip">跳過練習</button><button type="button" id="pCheck"${P0.stage === 'check' ? ' class="glow-next"' : ''}>✔ 檢查</button><button type="button" id="pNext" class="primary${P0.stage === 'next' ? ' glow-next' : ' locked'}">下一步 →</button></div></section>`);
    if (P0.stage === 'pick') document.querySelector('.practice .options')?.classList.add('glow-next');
    document.querySelectorAll('[data-practice]').forEach(b => b.onclick = () => { if (P0.stage === 'pick' || P0.stage === 'check') { P0.pick = b.dataset.practice; P0.stage = 'check'; P0.wrong = 0; practiceView(); $('pCheck').focus(); } });
    $('pCheck').onclick = () => { if (P0.stage !== 'check') return; if (P0.pick === 'star') P0.stage = 'stuck'; else { P0.stage = 'pick'; P0.wrong = 1; P0.pick = ''; } practiceView(); };
    $('pStuck').onclick = () => { if (P0.stage === 'stuck') { P0.stage = 'next'; practiceView(); $('pNext').focus(); } };
    $('pNext').onclick = () => { if (P0.stage === 'next') practiceDone(false); };
    $('pSkip').onclick = () => practiceDone(true);
  }

  // ---------- ① 看題與選方法 ----------
  const goalSet = () => C.goals[settings.goalKind === 'firstTry' ? 'firstTry' : 'hints'];
  // 第 23 版：目標和把握不用每題都問（老師反映學生做久了會亂選）。從紀錄找這個活動上一次的目標，換學生時跟著清掉
  const goalRecords = () => records.filter(r => r.event === '整題定標' && (r.actId || r.shapeKey) === type && r.mode !== 'probe');
  const lastGoal = () => { const r = goalRecords().reverse().find(x => x.goal && x.goal !== 'any' && goalSet().items.some(i => i[0] === x.goal)); return r ? r.goal : ''; };   // 老師換了目標種類，舊目標不能沿用，要重新問
  function askGoal() {
    if (settings.srlAsk === 'always') return true;
    if (settings.srlAsk === 'off') return false;
    if (!lastGoal()) return true;
    return settings.srlAsk === 'every3' && goalRecords().length % 3 === 0;
  }
  const problem = () => P() ? pProblem : L().problems[index];
  function contextCard() {
    if (P()) return '';
    const c = C.contexts[problem().context || 'none'];
    return c && c[0] ? `<p class="context-card" data-read data-say><span aria-hidden="true">${c[0]}</span> 這是${c[1]}的形狀。</p>` : '';
  }
  const targetChoices = () => firstJudge()?.html(choice) || choice('target', '這題要找什麼？', C.options(type, 'target'));
  // 第 40 版：三步流程也包含規劃頁的判斷和回顧頁的單位。研究 BC 先由小老師提問。
  function shouldPlayDemo(s) {
    return guided() && settings.demoFirst && settings.video !== 'off' && window.areaResearch?.phase() !== 'BC'
      && !checked.has(s) && !document.querySelector('#researchWho[open]')
      && !records.some(r => r.actId === type && r.activity === s + 1 && r.event === '看示範影片');
  }
  function plan() {
    const inPlan = !P() && F.targetInPlan(settings);
    const tip = carry && carry.cause ? C.causeTip[carry.cause] : '';
    if (!workedSet && fadeOn() && !checked.size) fixWorked();
    if (inPlan && isWorked(0)) demoShape(0);
    const fadeNote = workedSet ? `<p class="notice fade-note" data-read data-say>${carry && carry.fadeMsg ? esc(carry.fadeMsg) + ' ' : ''}${fadePlanText()}</p>${!fadeFull && fadeLevel() > 0 ? button('fullExample', '📖 這題我想先看完整的例題') : ''}` : '';
    const prev = (carry ? `<div class="notice carry" data-read data-say>${carry.badges && carry.badges.length ? `上一題得到：${carry.badges.map(b => C.badges[b][0] + ' ' + C.badges[b][1]).join('、')}。` : ''}上一題，你說「${esc(carry.reason)}」有幫助。${tip ? ' ' + tip : ''}</div>` : '') + fadeNote;
    const probe = mode() === 'probe', ask = !probe && askGoal(), keepGoal = !probe && !ask && lastGoal();
    if (keepGoal) answers.goal = keepGoal;
    shell('看題、選方法', `${prev}${contextCard()}
      <p class="lesson-prompt" data-read data-say>${esc(problem().prompt)}</p>
      <div class="figure">${P() ? P().planFigure(ctx()) : window.sevenDiagram(type, dims(), {})}</div>
      ${inPlan ? targetChoices() : ''}
      ${inPlan && !isWorked(0) && shouldPlayDemo(0) ? '<div class="video-slot" id="videoSlot0" data-slot="0" data-auto></div>' : ''}
      ${settings.handsOn ? `<button type="button" id="handsOn" class="toggle" aria-pressed="${!!answers.handsOn}">${answers.handsOn ? '✓ ' : ''}✋ 我先用方格紙或剪紙做過了</button>` : ''}
      <div class="srl-card"><p class="srl-title" data-read data-say>開始前，先想一想</p>
      ${ask ? choice('goal', goalSet().title, goalSet().items, true) : keepGoal ? `<p class="subtle keep-goal" data-read data-say>目標和上一題一樣：${esc((goalSet().items.find(x => x[0] === keepGoal) || ['', '不限'])[1])}</p>` : ''}
      ${ask && settings.confidence ? choice('confidence', '你覺得自己有多少把握？', C.confidence, true) : ''}
      ${choice('method', '你想先怎麼做？', methodOptions())}
      <p class="subtle" data-read data-say>這些沒有對錯，選你想要的就好。</p></div>
      ${progressPanel(false)}
      <p id="planFeedback" class="feedback" role="status"></p>
      <div class="lesson-controls">${button('start', '開始 →', 'primary')}</div>`);
    bindChoices(() => {});
    if (inPlan) playNextDemo();
    if ($('fullExample')) $('fullExample').onclick = () => { fadeFull = true; fixWorked(); if (inPlan) demoShape(0); log('想先看完整例題', {}); rerenderKeep(); };
    if (inPlan && isWorked(0)) document.querySelectorAll('[data-choice="target"],[data-choice="unitFirst"]').forEach(e => { e.disabled = true; });
    if ($('handsOn')) $('handsOn').onclick = () => { answers.handsOn = !answers.handsOn; log('先用實物操作', { on: answers.handsOn }); rerenderKeep(); };
    $('start').onclick = () => {
      if (inPlan && firstJudge()) { const r = issueRaw(0); if (r) return showStatus($('planFeedback'), r.msg); }
      if (inPlan && !answers.target) return showStatus($('planFeedback'), '請先選：這題要找什麼？');
      if (probe || (!ask && !answers.goal)) answers.goal = 'any';
      const miss = [!answers.goal && '目標', ask && settings.confidence && !answers.confidence && '有多少把握', !answers.method && '先怎麼做'].filter(Boolean);
      if (miss.length) return showStatus($('planFeedback'), '請選：' + miss.join('、') + '。');
      if (inPlan && answers.target !== 'inside') {
        errors++; log('步驟檢核', { activity: 1, correct: false, issue: 'target', choice: answers.target });
        return showStatus($('planFeedback'), C.choiceFeedback.target[answers.target]);
      }
      if (inPlan) { checked.add(0); log('步驟檢核', { activity: 1, correct: true, issue: 'none' }); }
      goal = answers.goal; method = answers.method; startedAt = Date.now();
      log('整題定標', { goal, goalKind: settings.goalKind, confidence: answers.confidence || '', dimensions: dims(), carriedFrom: carry?.cycle ?? null, choice: `目標：${probe ? '小測驗' : ask ? chosenText('goal') : keepGoal ? '同上一題' : '未問'}；把握：${ask && settings.confidence ? chosenText('confidence') : '—'}；方法：${chosenText('method')}` });
      phase = 'solve'; page = 0; render(); focus();
    };
  }

  function methodOptions() {
    if (P()) { const o = P().methods || [['mark', '✋ 先動手做做看'], ['self', '🧠 先自己想，需要時看提示']]; const ok = o.filter(x => settings.methods.includes(x[0])); return ok.length ? ok : o.slice(0, 1); }
    let o = C.options(type, 'method');
    if (!has(1)) o = [['mark', '👀 先看圖，再算'], o.at(-1)];
    const allowed = o.filter(x => settings.methods.includes(x[0]));
    return allowed.length ? allowed : o.slice(0, 1);
  }

  // ---------- ② 動手算 ----------
  function labelState(s) {
    const always = settings.labels === 'always';
    const showBase = always || !has(2) || checked.has(2) || (!grid() && s === 2 && revealed.base);
    const showHeight = always || !has(3) || checked.has(3) || (!grid() && s === 3 && lineOk);
    return { showBase: s === 0 || s === 1 ? always : showBase, showHeight: s === 0 || s === 1 ? always : showHeight };
  }

  function pulseFor(s) {
    if (hintLevel[s] < 2 || checked.has(s)) return '';
    return ['inside', 'piece', 'base', 'height', 'both', grid() ? 'both' : '', 'inside'][s];
  }

  function figure(s) {
    if (P()) { const st = P().steps[s]; return st.figure ? st.figure(ctx()) : ''; }
    const level = hintLevel[s];
    if (grid() && s >= 1 && s <= 3) {
      const [a] = dims(), total = area(), rowMode = s === 1 && method === 'row';
      const cells = Array.from({ length: total }, (_, i) => {
        const order = tiles.indexOf(i), marked = order >= 0;
        if (rowMode) {   // 一排一排加：點一格就標記整排，排尾顯示累加的數字
          const row = Math.floor(i / a), rowsDone = tiles.length / a, end = i % a === a - 1;
          const pos = marked ? Math.floor(order / a) + 1 : 0;
          const tapR = tiles.length === 0 && i === 0;
          return `<button data-tile="${i}" class="${marked ? 'marked' : ''} ${tapR ? 'tap-here' : ''} ${!checked.has(1) && level >= 2 && !marked ? 'pulse-cell' : ''}" aria-label="第${row + 1}排${marked ? '，已經加上' : ''}" aria-pressed="${marked}">${marked && end ? pos * a : ''}</button>`;
        }
        const edge = (s === 2 && i < a) || (s === 3 && i % a === 0);
        const pulse = !checked.has(s) && (level >= 2 && ((s === 1 && !marked) || (s !== 1 && edge)) || (s === 1 && level >= 3 && i < a && !marked));
        const tap = s === 1 && tiles.length === 0 && i === 0 && hintPending === false;
        return `<button data-tile="${i}" ${s !== 1 ? 'disabled tabindex="-1"' : ''} class="${marked ? 'marked' : ''} ${edge ? 'edge' : ''} ${pulse ? 'pulse-cell' : ''} ${tap ? 'tap-here' : ''}" aria-label="第${Math.floor(i / a) + 1}排第${i % a + 1}格${marked && s === 1 ? '，第' + (order + 1) + '個' : ''}" aria-pressed="${marked}">${marked && s === 1 ? order + 1 : ''}</button>`;
      }).join('');
      const L = labelState(s);
      return `<div class="count-wrap">${L.showBase && s !== 2 ? `<p class="grid-label">${a} 公分</p>` : ''}<div class="count-grid" style="--cols:${a}">${cells}</div></div>
        <p class="figure-note" data-read data-say>${s === 1 ? (method === 'row' ? `點一排，排尾的數字會加上 ${a}。` : '點一格，格子裡會出現數字。') : '一小格是 1 平方公分。'}</p>`;
    }
    const L = labelState(s);
    const opts = { frame: s === 1 ? frame : 0, showBase: L.showBase, showHeight: L.showHeight, pulse: pulseFor(s), replay, dragFrom: s === 1 ? dragFrom : null, gridLines: settings.grid || (grid() && ((s === 4 || s === 5) && level >= 3 || s === 6 && level >= 2)) };
    if (s === 1 && level >= 2 && frame !== 1) opts.pulse = '';
    if (s === 4 && edgeFocus) opts.pulse = edgeFocus;   // 列算式：點哪個方格，圖上就亮哪條邊
    if (!grid() && s === 2 && !revealed.base && settings.labels !== 'always') opts.baseClickable = true;
    if (!grid() && s === 3 && !lineOk) { opts.lines = lineMap(); opts.selected = answers.height || ''; opts.showHeight = settings.labels === 'always' && false; }
    return window.sevenDiagram(type, dims(), opts) + (s === 6 && level >= 2 ? '<p class="figure-note" data-read>蓋滿裡面 → 平方公分</p>' : '');
  }
  function lineMap() { const kinds = ['height', 'side', 'dash']; const m = {}; orders.lines.forEach((l, i) => { m[l] = kinds[i]; }); return Object.fromEntries(Object.entries(m).sort()); }

  // 第 40 版：每一步各自保留進度。只用題幹已知量或學生已填的數字產生連加項。
  let calc = {};
  function calcPlan(s) {
    const id = paper?.id || type, p = paper?.problem || pProblem;
    const rows = (a, b) => ({ terms: Array(b).fill(a), row: a <= 9 ? a : b });
    if (id === 'rectangle' || id === 'square') {
      if (!paper && s !== 4 && s !== 5) return;
      return paper ? rows(p.a, p.b) : rows(...dims());
    }
    if (id === 'inverse' && (paper || s > 0)) {
      return { target: p.area, row: p.square ? null : p.a, square: p.square };
    }
    if (id === 'composite' && (paper || (s >= 1 && s <= 3))) {
      const { W, H, cw, ch } = p;
      if (paper) return { terms: [...Array(ch).fill(W - cw), ...Array(H - ch).fill(W)], row: W - cw, other: W, note: '從上往下，一排一排加。' };
      if (s === 3) return { terms: [number('a0'), number('a1')], row: number('l0'), other: number('l1'), next: '加第二塊' };
      const a = number('l' + (s - 1)), b = number('w' + (s - 1));
      if (![a,b].every(n => Number.isInteger(n) && n > 0 && n <= Math.max(W,H))) return { note: '先填這一塊的長和寬。' };
      return rows(a,b);
    }
    if (id === 'squareMeter' && (paper || s === 3)) return rows(...p.calc);
    if (id === 'tile' && paper) return rows(...p.size);
    if ((id === 'perimeter' && (paper || s === 2)) || (id === 'mixAP' && (paper || s === 1))) {
      const [a,b] = p.size;
      return p.kind === 'area' ? rows(a,b) : { terms: [a,b,a,b], row: 2, next: '再加一條邊', note: '沿著四條邊加一圈。' };
    }
  }
  function calcBox(s) {
    if (!['add','times'].includes(settings.calcAid) || !guided() || !calcPlan(s)) return '';
    return `<div class="calc-box" data-calc="${s}"><button class="calc-toggle" aria-expanded="false" aria-controls="calcBody${s}">🧮 算一算小幫手</button><div id="calcBody${s}" class="calc-body" hidden></div></div>`;
  }
  function calcContent(plan, state) {
    const { row, other, terms, square, target, next, note } = plan;
    const info = target ? `要排到 ${target} 格。` : note || '';
    const intro = info ? `<p>${info}</p>` : '';
    if (!terms && !target) return intro;
    if (settings.calcAid === 'times') {
      const range = Array.from({ length: 9 }, (_, i) => i + 1);
      const selected = state.row || row;
      const options = square ? range : other && row !== other ? [row, other] : [];
      const picks = options.map(n => `<button data-row="${n}" aria-pressed="${selected === n}">${n} 的那一列</button>`).join('');
      return intro + picks + `<div class="times-wrap"><table class="times-table"><caption>九九乘法表</caption><thead><tr><th>×</th>${range.map(n => `<th scope="col">${n}</th>`).join('')}</tr></thead>
        <tbody>${range.map(n => `<tr class="${selected === n ? 'related' : ''}"><th scope="row">${n}</th>${range.map(m => `<td>${n*m}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    const n = state.n, list = square ? Array(n).fill(n) : target ? Array(n).fill(row) : terms.slice(0,n);
    const sum = list.reduce((a,b) => a+b,0), done = target ? sum >= target : n >= terms.length;
    const slots = next === '再加一條邊' ? `<div class="calc-sides">${terms.map((_,i) => `<span>${list[i] ?? '？'}</span>`).join('')}</div>` : '';
    return intro + slots + `<p class="calc-sum" role="status">${list.join(' + ')}${n > 1 ? ' = ' + sum : ''}</p>
      <button data-add ${done ? 'disabled' : ''}>${square ? '邊長加 1' : next || '再加一排'}</button>
      <button data-reset ${n === 1 ? 'disabled' : ''}>重新算</button>`;
  }
  function bindCalc() {
    document.querySelectorAll('[data-calc]').forEach(box => {
      const s = Number(box.dataset.calc), toggle = box.querySelector('.calc-toggle'), panel = box.querySelector('.calc-body');
      const state = calc[s] ||= { n: 1, open: false };
      const draw = () => {
        panel.hidden = !state.open; toggle.setAttribute('aria-expanded', String(state.open));
        if (state.open) panel.innerHTML = calcContent(calcPlan(s), state);
      };
      draw();
      box.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        let action;
        if (b === toggle) { state.open = !state.open; action = state.open ? '打開' : '收起'; }
        else if (b.hasAttribute('data-add')) { state.n++; action = '加一次'; }
        else if (b.hasAttribute('data-reset')) { state.n = 1; action = '重新算'; }
        else { state.row = Number(b.dataset.row); action = '選一列'; }
        if (paper) paper.aidUsed = true;
        log('計算輔助', { ...(paper ? { review: paper.review } : { activity: s + 1 }), aid: settings.calcAid, action });
        draw();
        if (b !== toggle) (panel.querySelector(b.dataset.row ? `[data-row="${state.row}"]` : '[data-add]:enabled') || panel.querySelector('[data-reset]'))?.focus({ preventScroll: true });
      };
      if (type === 'composite' && !paper && s < 3) {
        for (const k of ['l','w']) $(k + (s - 1))?.addEventListener('input', () => { state.n = 1; draw(); });
      }
    });
  }

  function task(s) {
    let content = P() ? P().steps[s].answer(ctx()) : '';
    const D = dims();
    if (!P()) {
    if (s === 0) content = `<p class="lesson-prompt" data-read data-say>${esc(L().problems[index].prompt)}</p>${targetChoices()}`;
    if (s === 1) {
      if (grid()) {
        const skip = settings.support === 'faded' || method === 'self';
        content = `${skip ? `${method === 'self' && !answers.useProduct ? '<p class="subtle" data-read data-say>你選了「先自己算」，可以直接用乘法。</p>' : ''}<button type="button" id="useProduct" class="toggle" aria-pressed="${!!answers.useProduct}">${answers.useProduct ? '✓ ' : ''}我會用乘法，不用一格一格點</button>` : ''}
          ${answers.useProduct ? '<p class="subtle" data-read data-say>好，等一下用兩個邊長來算。</p>' : field('count', '點完了，一共有幾格？')}`;
      } else {
        const O = C.operate[type];
        content = `<p data-read data-say>${O.before[frame]}</p>
          <div class="actions">${frame < 2 ? button('transform', O.buttons[frame], 'primary-soft' + (hintLevel[1] >= 2 ? ' pulse-btn' : '')) : button('transform', O.buttons[2], '', 'disabled')}${frame === 2 ? button('replay', '▶ 再看一次動畫') : ''}</div>
          ${frame === 1 ? '<p class="subtle" data-read data-say>也可以用手指把橘色那一片拖過去。</p>' : ''}
          ${frame === 2 && type === 'triangle' ? choice('pieces', '數一數：拼好的圖形，是用幾片一樣的三角形拼成的？', [['1', '1 片'], ['2', '2 片'], ['3', '3 片']], true) : ''}
          ${frame === 2 && (type !== 'triangle' || answers.pieces === '2') ? choice('relation', type === 'triangle' ? '拼好的圖形是 2 片，那 1 片和拼好的圖形比，怎麼樣？' : '移動前後，面積怎麼樣？', C.options(type, 'relation')) : ''}
          ${checked.has(1) ? `<p class="notice" data-read data-say>${O.after}</p>` : ''}`;
      }
    }
    if (s === 2) {
      content = grid() ? field('first', '加粗的一排有幾格？')
        : `${!revealed.base && settings.labels !== 'always' ? `<p data-read data-say>點一下綠色的底，看它多長。</p>${button('revealBase', '👆 點底邊')}` : ''}${field('first', '底是幾公分？')}`;
    }
    if (s === 3) {
      if (grid()) content = field('second', '一共有幾排？');
      else if (!lineOk) content = `${choice('height', '哪一條是高？（可以點圖上的線）', orders.lines.slice().sort().map(l => [l, l + ' 線']))}<p class="subtle" data-read data-say>選好後按「檢查」。</p>`;
      else content = `<p class="notice" data-read data-say>找到了！高旁邊有它的長度。</p>${field('second', '高是幾公分？')}`;
    }
    if (s === 4) {
      const ops = { product: ['×', ''], half: ['×', '÷ 2'], sum: ['+', ''], slant: ['×', '（斜邊）'], perimeter: ['+', '再 × 2'] }[answers.formula] || ['?', ''];
      const nameA = grid() ? (type === 'square' ? '邊長' : '長') : '底', nameB = grid() ? (type === 'square' ? '邊長' : '寬') : '高';
      content = `${choice('formula', '選一個算面積的算式', C.options(type, 'formula'))}
        <div class="equation" aria-label="算式"><label><span>${nameA}</span><input id="a" data-answer="a" inputmode="decimal" autocomplete="off" value="${esc(answers.a ?? '')}"></label><span class="op" id="op1">${ops[0]}</span><label><span>${nameB}</span><input id="b" data-answer="b" inputmode="decimal" autocomplete="off" value="${esc(answers.b ?? '')}"></label><span class="op" id="op2">${ops[1]}</span></div>
        <p class="subtle" data-read data-say>點一個方格，圖上會亮出要填的那條邊。</p>${checked.has(4) ? `<p class="chant" data-read data-say>口訣：${C.chant[type]}</p>` : ''}`;
    }
    if (s === 5) {
      const compare = has(1);
      content = `${field('total', '算出來，面積是多少？')}
        <p class="subtle" data-read data-say>${compare ? '填好按「檢查」，會幫你和剛才數的比一比。' : '填好按「檢查」。'}</p>
        ${compare ? `<details id="compare" ${hintLevel[5] >= 2 || answers.compared ? 'open' : ''}><summary>我算的和我數的一樣嗎？</summary><p id="comparison" data-read data-say></p><div class="return-links">${returnLinks()}</div></details>` : ''}`;
    }
    if (s === 6) content = `<p class="notice" data-read data-say>你的答案：${esc(answers.total ?? '')}</p>${choice('unit', '面積用哪個單位？', C.options(type, 'unit'))}`;
    }

    const level = hintLevel[s], passed = checked.has(s), probe = mode() === 'probe';
    const auto = !probe && mode() !== 'demo' && (settings.support === 'full' && method !== 'self' || mode() === 'together') && level === 0 && !passed;
    const hintBtn = passed || probe ? '' : level < 3 ? button('hint' + s, level === 0 ? '💡 給我提示' : '💡 再給我一個提示', 'hint-btn') : button('hint' + s, '已經看完 3 個提示', 'hint-btn', 'disabled');
    const aiBtn = !probe && !passed && settings.ai && level >= 2 ? button('aiHint' + s, '🤖 問 AI', 'hint-btn') : '';
    const canVideo = !probe && !passed && settings.video !== 'off';
    const firstVideo = canVideo && shouldPlayDemo(s);
    if (firstVideo) videoOpen.add(s);
    const videoBtn = canVideo && !videoOpen.has(s) && (settings.video === 'always' || mode() === 'demo' || level >= 3) ? button('video' + s, '🎬 看示範影片', 'hint-btn video-btn', `data-video="${s}"`) : '';
    const videoSlot = videoOpen.has(s) && !passed ? `<div class="video-slot" id="videoSlot${s}" data-slot="${s}" ${firstVideo ? 'data-auto' : ''}></div>` : '';
    // 第 20 版：這一步的「問問自己」與「我卡住了」
    const askText = stepAskText(s);
    const stepAsk = askText && settings.selfAsk && !passed && mode() !== 'demo' && !probe ? `<p class="step-ask" data-read data-say>問問自己：${esc(askText)}</p>` : '';
    const stuckBtn = passed || probe || mode() === 'demo' ? '' : button('stuck' + s, '😣 我卡住了', 'hint-btn stuck-btn', `data-stuck="${s}" aria-expanded="${stuckOpen === s}" aria-controls="stuckPanel${s}"`);
    const stuckItems = least() ? C.stuckOptions.filter(([k]) => k === 'teacher' || k === 'rest') : [...C.stuckOptions, ...(settings.tour !== false ? [['tour', '👀 再看一次怎麼用']] : [])].filter(([k]) => (k !== 'hint' || level < 3) && (k !== 'video' || (canVideo && !videoOpen.has(s))));
    const stuckPanel = stuckOpen === s && !passed ? `<div class="stuck-panel" id="stuckPanel${s}" role="group" aria-labelledby="stuckLead${s}"><p id="stuckLead${s}" data-read data-say>沒關係，卡住的時候，選一個幫自己的方法：</p><div class="options">${stuckItems.map(([k, t]) => `<button type="button" data-stuck-pick="${k}" data-step="${s}">${t}</button>`).join('')}</div>${stuckNote[s] ? `<p class="notice" role="status" data-read data-say>${esc(stuckNote[s])}</p>` : ''}</div>` : '';
    const first = s === 0 && firstJudge();
    const thinkText = (first ? first.why : '') + (P() ? P().steps[s].think : C.think[type][s]);
    const togetherText = (first ? first.hints[0] : '') + (P() ? P().steps[s].together : C.together(type)[s]);
    const coach = mode() === 'demo' && !passed ? `<div class="think-aloud"><p data-read data-say>${esc(thinkText)}</p>${button('demo' + s, '▶ 看老師做這一步', 'primary-soft', `data-demo="${s}"`)}</div>`
      : mode() === 'demo' && passed ? `<p class="think-aloud done" data-read data-say>${window.areaTutor?.stage?.() ? '這一步小方做好了。按「下一步」。' : '這一步老師做好了。下一題換你試試看。'}</p>`
      : mode() === 'together' && !passed ? `<p class="think-aloud" data-read data-say>${esc(togetherText)}</p>` : '';
    const panel = level > 0 && !passed ? `<aside id="hintText${s}" class="hint-panel" role="status"><p class="hint-level">提示 ${level}／3</p><p id="hintMessage${s}" data-read data-say>${esc(hintFor(s, level))}</p>${aiMsg[s] ? `<p class="ai-msg" id="aiMsg${s}" data-read data-say>${esc(aiMsg[s])}</p>` : ''}${hintPending === s ? button('ackHint', '我看完了，回去作答', 'primary') : ''}</aside>` : `<aside id="hintText${s}" class="hint-panel" role="status" hidden></aside>`;
    const showFig = P() ? !!P().steps[s].figure : (phase !== 'solve' || current()[0] === s);   // 同一頁有兩個活動時，只放一張圖
    const showH2 = phase !== 'solve' || current().length > 1;   // 一頁只有一個活動時，大標題已經是步驟名稱
    return `<section class="activity" data-stage="${s}">${showH2 ? `<h2 data-read>${titles()[s]}</h2>` : ''}
      <div class="task-grid${showFig ? '' : ' no-figure'}">${showFig ? `<div class="figure" id="figure${s}">${figure(s)}</div>` : ''}
      <div class="answer">${isWorked(s) ? `<p class="worked-tag" data-read data-say>這一步是例題，已經做好了。看一看怎麼做的，再往下。</p>${(P() ? P().steps[s].think : C.think[type][s]) ? `<p class="think-aloud" data-read data-say>💭 ${esc(P() ? P().steps[s].think : C.think[type][s])}</p>` : ''}` : workedSet && !passed ? '<p class="your-turn" data-read data-say>換你做這一步！</p>' : ''}${coach}${auto ? `<p class="cue" data-read data-say>${esc(hintFor(s, 1))}</p>` : ''}${content}${stepAsk}
      ${passed ? '' : calcBox(s)}<p id="feedback${s}" class="feedback" role="status"></p>
      <div class="hint-actions">${hintBtn}${aiBtn}${videoBtn}${stuckBtn}</div>${stuckPanel}${panel}</div></div>${videoSlot}</section>`;
  }
  function stepAskText(s) {
    if (P()) { const t = P().steps[s].title.trim(); return P().steps[s].ask || C.stepAskByTitle[t] || C.stepAskByTitle[t.replace(/\s*\d+$/, '')] || ''; }
    // 長方形、正方形：沒有點格子（用乘法、3 步或自訂流程拿掉數格）時，不問「點的格數」
    if (grid() && s === 1 && answers.useProduct) return '一排有幾格？有幾排？我都看清楚了嗎？';
    if (grid() && s === 5 && (!has(1) || answers.useProduct)) return '我再算一次，答案還是一樣嗎？';
    return (C.stepAsk[type] || [])[s] || '';
  }
  // 學生選了卡住時的下一步：提示、示範、請老師、休息
  // 第 40 版：依這一步已用過的協助繼續。示範關閉時直接提供請老師和休息。
  const least = () => guided() && settings.leastPrompt;
  function nextSupport(s) {
    log('我卡住了', { activity: s + 1 });
    const level = hintLevel[s];
    if (level < 3) {
      log('卡住時選擇', { activity: s + 1, choice: '提示 ' + (level + 1), ladder: level + 1 });
      stuckOpen = null; showHint(s, true, true); return;
    }
    const history = records.filter(r => r.cycle === cycle && r.actId === type && r.activity === s + 1);
    const requested = history.findLastIndex(r => r.event === '卡住時選擇' && r.ladder === 4);
    const demo = history.findLastIndex(r => r.event === '看完示範影片');
    // 影片播不完（停止、收起、裝置不能播）時不能一直卡在示範，第二次開示範後就提供請老師。
    const replayed = history.filter(r => r.event === '卡住時選擇' && r.ladder === 4).length >= 2;
    const wrongAfter = requested >= 0 && demo > requested && history.slice(demo + 1).some(r => r.event === '步驟檢核' && !r.correct);
    if (settings.video !== 'off' && !wrongAfter && !replayed) return stuckPick(s, 'video');
    stuckOpen = s;
    log('卡住時選擇', { activity: s + 1, choice: '請老師或休息', ladder: 5 });
    rerenderKeep(); $('stuckPanel' + s)?.querySelector('button')?.focus();
  }
  function stuckPick(s, k) {
    log('卡住時選擇', { activity: s + 1, ...(least() ? { ladder: k === 'video' ? 4 : 5 } : {}), ...(k === 'teacher' ? { askTeacher: 1 } : {}), choice: k === 'tour' ? '再看一次怎麼用' : (C.stuckOptions.find(x => x[0] === k) || [])[1] || k });
    const back = () => $('stuck' + s)?.focus({ preventScroll: true });
    if (k === 'hint') { stuckOpen = null; showHint(s, true); const m = $('ackHint') || $('hintMessage' + s); if (m) { if (!m.matches('button')) m.setAttribute('tabindex', '-1'); m.focus({ preventScroll: true }); } return; }
    if (k === 'video') { stuckOpen = null; videoOpen.add(s); rerenderKeep(); mountVideo(s, true); const v = $('videoSlot' + s); v?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); (v?.querySelector('video, button') || $('stuck' + s))?.focus({ preventScroll: true }); return; }
    if (k === 'tour') { stuckOpen = null; rerenderKeep(); return startTour(true); }
    if (k === 'rest') { stuckOpen = null; rerenderKeep(); back(); $('restDialog')?.addEventListener('close', back, { once: true }); return openRest('self'); }
    stuckNote[s] = '請舉手，或把這個畫面給老師看。等老師的時候，可以先看看圖。';
    rerenderKeep();
  }

  // 提示要跟著操作狀態變：格子點完了就不再說「不要漏掉」
  function hintFor(s, level) {
    if (s === 0 && firstJudge()) return firstJudge().hints[level - 1] + hintText(s, level);
    if (s === 1 && grid() && !answers.useProduct && tiles.length === area()) return method === 'row' ? '每一排都加好了！把最後的數字填進方格。' : '格子都點完了！把最後一格的數字填進方格。';
    if (s === 1 && grid() && method === 'row') return C.rowHints[Math.max(0, level - 1)];
    return hintText(s, level);
  }

  function returnLinks() {
    const L = grid() ? ['回去數格子', '回去看邊長', '回去看算式'] : [type === 'triangle' ? '回去看拼合' : '回去看剪移', '回去看底和高', '回去看算式'];
    return [[1, L[0]], [has(2) ? 2 : 3, L[1]], [4, L[2]]].filter(([n]) => has(n)).map(([n, t]) => button('return' + n, t, '', `data-return="${n}"`)).join('');
  }

  function pageTitle() {
    if (settings.flow === 'three') return '算一算';
    return current().map(s => titles()[s]).join('、');
  }

  function solve() {
    for (const s of current()) if (!entered.has(s)) { entered.add(s); log('進入步驟', { activity: s + 1 }); }
    for (const s of current()) if (isWorked(s)) workStep(s);
    const last = page === pages().length - 1;
    const done = current().every(s => checked.has(s));
    // 「回到剛才那一步」：跳回按「回去看」之前的頁，但不跳過還沒檢查過的步驟
    const firstOpen = pages().findIndex(g => !g.every(s => checked.has(s)));
    const resumeTo = returnTo === null || !done ? null : firstOpen === -1 ? returnTo : Math.min(firstOpen, returnTo === 'reflect' ? Infinity : returnTo);
    if (resumeTo !== null && resumeTo !== 'reflect' && resumeTo <= page) returnTo = null;
    const ask = settings.selfAsk ? `<details class="self-ask"><summary data-read>我的自問卡</summary><ol>${C.selfAsk.map(q => `<li data-read data-say>${q}</li>`).join('')}</ol></details>` : '';
    shell(pageTitle(), `${ask}${current().map(task).join('')}
      <p id="groupFeedback" class="feedback" role="status"></p>
      <div class="lesson-controls">${button('back', '← 上一步')}${button('check', '✔ 檢查')}${button('next', last ? '完成 →' : '下一步 →', 'primary' + (done ? '' : ' locked'), done ? '' : 'aria-disabled="true"')}${resumeTo !== null && returnTo !== null ? button('resume', '↩ 回到剛才那一步') : ''}
      ${done ? '' : '<p class="lock-reason" data-read>按「檢查」答對後，才能到下一步。</p>'}</div>`);
    bindActivity(); lockWorked();
    $('back').onclick = () => { if (page === 0) { phase = 'plan'; render(); focus(); } else goPage(page - 1); };
    $('check').onclick = () => validatePage();
    if ($('resume')) $('resume').onclick = () => { const to = resumeTo; returnTo = null; log('回到剛才那一步', { to: to === 'reflect' ? '回顧' : to + 1 }); if (to === 'reflect') { phase = 'reflect'; render(); } else { page = to; render(); } focus(); };
    $('next').onclick = () => {
      if (hintPending !== false) return showStatus($('groupFeedback'), '先看完提示，按「我看完了」。');
      if (!current().every(s => checked.has(s))) return showStatus($('groupFeedback'), '先按「✔ 檢查」，答對了才能往下走。');
      if (last) { phase = 'reflect'; render(); } else { page++; render(); }
      focus();
    };
    if (hintPending !== false) lockForHint();
    if (!P() && current().includes(5)) updateComparison();
  }

  function bindChoices(change) {
    document.querySelectorAll('[data-choice]').forEach(e => e.onclick = () => {
      const id = e.dataset.choice;
      if (e.closest('[data-multi]')) {
        e.setAttribute('aria-pressed', String(e.getAttribute('aria-pressed') !== 'true'));
        answers[id] = [...document.querySelectorAll(`[data-choice="${id}"][aria-pressed="true"]`)].map(k => k.dataset.value).join(',');
        if (!answers[id]) delete answers[id];
      } else {
        answers[id] = e.dataset.value;
        document.querySelectorAll(`[data-choice="${id}"]`).forEach(k => k.setAttribute('aria-pressed', String(k === e)));
      }
      change(id);
      const first = firstJudge();
      if (first && (id === first.key || id === 'unitFirst') && (mode() !== 'probe' || phase === 'plan')) {
        const r = first.check(answers, id), box = phase === 'plan' ? $('planFeedback') : $('feedback0');
        if (box) box.textContent = '';
        judgedWrong.delete(id);
        if (r) {
          showStatus(box, r.msg);
          const firstTry = !hintLevel[0] && !records.some(x => x.cycle === cycle && x.actId === type && x.event === '步驟檢核' && x.activity === 1);
          log('步驟檢核', { activity: 1, correct: false, outcome: 'wrong', issue: r.code, obs: r.obs, hintLevel: hintLevel[0], firstTry, choice: answerText(0, r.code) });
          errors++; judgedWrong.add(id);
        }
      }
    });
  }

  const stageOf = { target: 0, unitFirst: 0, count: 1, useProduct: 1, pieces: 1, relation: 1, first: 2, height: 3, second: 3, formula: 4, a: 4, b: 4, total: 5, verify: 5, unit: 6 };
  function invalidateStep(s) {
    for (let n = s; n <= 6; n++) checked.delete(n);
    const box = $('feedback' + s); if (box) { box.innerHTML = ''; box.className = 'feedback'; }
    if ($('groupFeedback')) { $('groupFeedback').innerHTML = ''; $('groupFeedback').className = 'feedback'; }
    updateLock();
  }
  function invalidate(id) {
    if (P()) { const s = P().steps.findIndex(st => (st.ids || []).includes(id)); if (s >= 0) invalidateStep(s); return; }
    const s = stageOf[id]; if (s === undefined) return;
    for (let n = s; n <= 6; n++) checked.delete(n);
    const box = $('feedback' + s); if (box) { box.innerHTML = ''; box.className = 'feedback'; }
    if ($('groupFeedback')) { $('groupFeedback').innerHTML = ''; $('groupFeedback').className = 'feedback'; }
    if (s <= 4 && id !== 'verify') { delete answers.verify; document.querySelectorAll('[data-choice="verify"]').forEach(e => e.setAttribute('aria-pressed', 'false')); }
    if (s <= 5) delete answers.unit;
    updateLock();
  }
  function updateLock() {
    const n = $('next'); if (!n || phase !== 'solve') return;
    const done = current().every(s => checked.has(s));
    n.classList.toggle('locked', !done);
    if (done) n.removeAttribute('aria-disabled'); else n.setAttribute('aria-disabled', 'true');
  }

  function bindActivity() {
    bindChoices(id => {
      invalidate(id);
      if (P()) return;
      if (id === 'formula') { const ops = { product: ['×', ''], half: ['×', '÷ 2'], sum: ['+', ''], slant: ['×', '（斜邊）'], perimeter: ['+', '再 × 2'] }[answers.formula]; $('op1').textContent = ops[0]; $('op2').textContent = ops[1]; }
      if (id === 'height') rerenderFigure(3);
      if (id === 'verify' || id === 'pieces') { rerenderKeep(); }
    });
    document.querySelectorAll('[data-answer]').forEach(e => e.oninput = () => { answers[e.id] = e.value; invalidate(e.id); if (e.id === 'total') updateComparison(); });
    document.querySelectorAll('[data-tile]').forEach(e => {
      if (e.disabled) return;
      e.onclick = () => tileClick(Number(e.dataset.tile));
    });
    bindCalc();
    if ($('useProduct')) $('useProduct').onclick = () => { answers.useProduct = !answers.useProduct; invalidate('useProduct'); log('切換用乘法', { activity: 2, on: answers.useProduct }); rerenderKeep(); };
    if ($('transform') && !$('transform').disabled) $('transform').onclick = () => advanceFrame(null);
    if ($('replay')) $('replay').onclick = () => { replay++; dragFrom = null; log('重看動畫', { activity: 2 }); rerenderFigure(1); };
    if ($('revealBase')) $('revealBase').onclick = revealBase;
    document.querySelectorAll('[data-base]').forEach(e => e.onclick = revealBase);
    document.querySelectorAll('[data-line-hit]').forEach(e => e.onclick = () => {
      if (lineOk) return;
      answers.height = e.dataset.lineHit; invalidate('height');
      document.querySelectorAll('[data-choice="height"]').forEach(k => k.setAttribute('aria-pressed', String(k.dataset.value === answers.height)));
      rerenderFigure(3);
    });
    for (const s of (phase === 'reflect' ? [6] : current())) {
      if ($('hint' + s) && !$('hint' + s).disabled) $('hint' + s).onclick = () => showHint(s, true);
      if ($('aiHint' + s)) $('aiHint' + s).onclick = () => { hintsUsed++; log('請求AI提示', { activity: s + 1, hintLevel: hintLevel[s] }); askAI('hint', s); };
    }
    document.querySelectorAll('[data-stuck]').forEach(e => e.onclick = () => {
      const s = Number(e.dataset.stuck);
      if (least()) return nextSupport(s);
      stuckOpen = stuckOpen === s ? null : s;
      if (stuckOpen === s) log('我卡住了', { activity: s + 1 });
      rerenderKeep(); if (stuckOpen === s) $('stuckPanel' + s)?.querySelector('[data-stuck-pick]')?.focus();
    });
    document.querySelectorAll('[data-stuck-pick]').forEach(e => e.onclick = () => stuckPick(Number(e.dataset.step), e.dataset.stuckPick));
    document.querySelectorAll('[data-demo]').forEach(e => e.onclick = () => demoStep(Number(e.dataset.demo)));
    if (P() && phase === 'solve') for (const s of current()) P().steps[s].bind?.(ctx());
    document.querySelectorAll('[data-video]').forEach(e => e.onclick = () => { const s = Number(e.dataset.video); videoOpen.add(s); rerenderKeep(); mountVideo(s, true); $('videoSlot' + s)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
    document.querySelectorAll('[data-slot]:not([data-auto])').forEach(e => { if (!e.firstChild) mountVideo(Number(e.dataset.slot), false); });
    playNextDemo();
    if ($('ackHint')) $('ackHint').onclick = () => { const s = hintPending; hintPending = false; log('確認提示', { activity: s + 1 }); rerenderKeep(); };
    document.querySelectorAll('[data-return]').forEach(e => e.onclick = () => {
      const n = Number(e.dataset.return);
      if (n === 1 && answers.useProduct) answers.useProduct = false;
      returnTo = phase === 'reflect' ? 'reflect' : page;
      goPage(pages().findIndex(g => g.includes(n)));
    });
    if (!P() && $('figure4')) ['a', 'b'].forEach(k => { const e = $(k); if (!e) return; e.onfocus = () => { edgeFocus = k === 'a' ? 'base' : 'height'; $('figure4').innerHTML = figure(4); }; e.onblur = () => { edgeFocus = ''; if ($('figure4')) $('figure4').innerHTML = figure(4); }; });
    if ($('compare')) $('compare').ontoggle = () => { if ($('compare').open && !answers.compared) { answers.compared = true; log('打開比一比', { activity: 6 }); } updateComparison(); };
    bindDrag();
  }

  function tileClick(i) {
    const wasFull = tiles.length === area(), k = tiles.indexOf(i);
    if (method === 'row') {   // 整排一起加上或拿掉
      const a = dims()[0], row = Math.floor(i / a), cells = Array.from({ length: a }, (_, j) => row * a + j);
      if (k >= 0) tiles = tiles.filter(t => Math.floor(t / a) !== row).sort((x, y) => x - y);
      else tiles.push(...cells);
      // 重新照點的順序排列，讓排尾數字是累加的
      const rows = []; for (const t of tiles) { const r = Math.floor(t / a); if (!rows.includes(r)) rows.push(r); }
      tiles = rows.flatMap(r => Array.from({ length: a }, (_, j) => r * a + j));
    } else if (k >= 0) tiles.splice(k, 1); else tiles.push(i);
    invalidate('count');
    if (wasFull !== (tiles.length === area())) rerenderKeep(); else rerenderFigure(1);   // 點完或取消時，提示文字一起更新
  }

  // 紀錄存在這個分頁的暫存區：換圖形、重新整理都不會消失（關掉分頁才清除）
  const REC_KEY = 'area-records-v16';
  // ---------- 第 21 版：例題逐步留空（反向退除） ----------
  // 第 1 題每一步都是做好的例題；之後把「最後幾步」換學生做。答得順就多換一步，卡住兩次以上就退回一步。
  const FADE_KEY = 'area-fading-v21';
  const fadeOn = () => !!settings.fading && !(ladder() && stageIndex < 2) && ['self', 'together'].includes(mode());
  // 3 步流程的「要找什麼」在規劃頁、單位在回顧頁，也照順序算進來
  const fadeSteps = () => P() ? pages().flat() : [...(F.targetInPlan(settings) ? [0] : []), ...pages().flat(), ...(F.unitInReflect(settings) ? [6] : [])];
  // 進度依「活動＋步驟組合」分開存：改了流程或開關換算步驟，就從例題重新開始
  const fadeKey = () => type + '|' + fadeSteps().join(',');
  function fadeStore() { try { return JSON.parse(sessionStorage.getItem(FADE_KEY) || '{}') || {}; } catch { return {}; } }
  function fadeState() { const v = fadeStore()[fadeKey()]; return v && typeof v === 'object' ? v : { level: 0, streak: 0 }; }
  function fadeLevel() { if (fadeFull) return 0; const n = fadeSteps().length, v = Number(fadeState().level); return Math.max(0, Math.min(n, Number.isFinite(v) ? v : 0)); }
  function setFade(st) { const m = fadeStore(); m[fadeKey()] = st; try { sessionStorage.setItem(FADE_KEY, JSON.stringify(m)); } catch { /* 只留在本頁 */ } }
  // 每一題開始時就決定哪些步驟是例題；中途切換教學階段也不會改變
  let fadeFull = false, workedSet = null, retryQ = false;   // retryQ：這一題是「再做一次」的同一題
  const isWorked = s => !!workedSet && workedSet.has(s);
  function fixWorked() { const n = fadeSteps().length, k = fadeLevel(); workedSet = fadeOn() ? new Set(fadeSteps().slice(0, n - k)) : null; }
  // 例題步驟：直接做好（不算答錯、不算提示）
  function workStep(s) {
    if (checked.has(s)) return;
    if (P()) P().steps[s].solve(ctx()); else demoShape(s);
    checked.add(s); log('例題步驟', { activity: s + 1, fadeLevel: fadeLevel() });
  }
  // 例題只能看、不能改（也不會被記成答錯或提示）
  function lockWorked() {
    if (!workedSet) return;
    for (const s of workedSet) document.querySelectorAll(`.activity[data-stage="${s}"]`).forEach(sec => {
      sec.querySelectorAll('input, textarea, button[data-choice], button[data-tile], #useProduct, #transform, #revealBase').forEach(e => { e.disabled = true; });
      sec.querySelectorAll('svg [role="button"], [data-base], [data-line-hit]').forEach(e => { e.setAttribute('tabindex', '-1'); e.style.pointerEvents = 'none'; });
    });
  }
  function fadePlanText() {
    const n = fadeSteps().length, k = fadeLevel();
    return k === 0 ? '這一題是例題：每一步都已經做好了。跟著看，想一想為什麼要這樣做。'
      : k >= n ? '這一題每一步都換你做！' : `這一題前面 ${n - k} 步是例題，最後 ${k} 步換你做。`;
  }
  // 做完一題後調整：例題看完 → 換 1 步；換你做的步驟都一次答對、沒看提示 → 多換一步；答錯兩次以上 → 退回一步
  // 換學生做的步驟要「連續 2 題」都順利（沒答錯、沒看提示或示範、沒請老師、不是「一起做」），而且是新題目，才多換一步
  function adjustFade(isNew) {
    if (!workedSet) return '';
    const n = fadeSteps().length, st = fadeState(), k = fadeFull ? 0 : Math.max(0, Math.min(n, Number(st.level) || 0)), mine = fadeSteps().filter(s => !isWorked(s));
    const mineRec = records.filter(x => x.cycle === cycle && mine.includes(x.activity - 1));
    const wrong = mineRec.filter(x => x.event === '步驟檢核' && !x.correct).length;
    const helped = mine.some(s => hintLevel[s] > 0) || mineRec.some(x => ['看示範影片', '看示範', '卡住時選擇', '請求AI提示'].includes(x.event))
      || mode() === 'together';   // 一起做有老師陪著，不算獨立完成（老師設定的「完整支持」是基準，不另外扣）
    let to = k, streak = Number(st.streak) || 0, msg;
    if (fadeFull) msg = '看完例題了！下一題回到原來的步驟。';
    else if (k === 0) { to = 1; streak = 0; msg = '下一題，最後 1 步換你做。'; }
    else if (wrong >= 2) { to = Math.max(1, k - 1); streak = 0; msg = to < k ? `下一題，例題多做一步給你看，你做最後 ${to} 步。` : '下一題，一樣換你做最後 1 步，再練一次。'; }
    else if (!wrong && !helped && isNew) {
      streak++;
      if (k >= n) msg = '你每一步都會自己做了！';
      else if (streak >= 2) { to = k + 1; streak = 0; msg = `連續做得很順！下一題，換你做最後 ${to} 步。`; }
      else msg = '做得很順！再一題也這麼順，就多換一步給你。';
    } else { streak = 0; msg = k >= n ? '下一題，一樣每一步都自己做；需要時看提示。' : `下一題，一樣換你做最後 ${k} 步，再練一次。`; }
    if (!fadeFull) setFade({ level: to, streak });
    log('例題退除調整', { from: k, to, wrong, helped, streak, fullExample: fadeFull });
    fadeFull = false;
    return msg;
  }
  function saveRecords() { try { sessionStorage.setItem(REC_KEY, JSON.stringify(records)); } catch { /* 無法暫存時只留在本頁 */ } }
  function loadRecords() { try { const r = JSON.parse(sessionStorage.getItem(REC_KEY) || '[]'); if (Array.isArray(r)) { records = r; cycle = Math.max(0, ...r.map(x => x.cycle || 0)) + 1; } } catch { /* 略過 */ } }

  // 只重畫某一個活動的圖（保留輸入框焦點與捲動位置）
  function rerenderFigure(s) {
    const box = $('figure' + s); if (!box) return;
    const sel = focusKey(); setTimeout(() => restoreFocus(sel));   // 第 20 版：重畫圖之後，焦點回到剛才的格子或線
    if (P()) { box.innerHTML = figure(s); addSayButtons(box); P().steps[s].bind?.(ctx()); return; }
    box.innerHTML = figure(s); addSayButtons(box);
    box.querySelectorAll('[data-tile]').forEach(e => {
      if (e.disabled) return;
      e.onclick = () => tileClick(Number(e.dataset.tile));
    });
    box.querySelectorAll('[data-base]').forEach(e => e.onclick = revealBase);
    box.querySelectorAll('[data-line-hit]').forEach(e => e.onclick = () => {
      if (lineOk) return; answers.height = e.dataset.lineHit; invalidate('height');
      document.querySelectorAll('[data-choice="height"]').forEach(k => k.setAttribute('aria-pressed', String(k.dataset.value === answers.height)));
      rerenderFigure(3);
    });
    bindDrag();
  }
  // 重畫整頁但保留回饋訊息與捲動位置
  function rerenderKeep() {
    const y = window.scrollY, saved = {}, sel = focusKey();
    document.querySelectorAll('.feedback').forEach(e => { saved[e.id] = [e.innerHTML, e.className]; });
    render();
    for (const [id, [html, cls]] of Object.entries(saved)) if ($(id)) { $(id).innerHTML = html; $(id).className = cls; addSayButtons($(id)); }
    restoreFocus(sel);
    window.scrollTo({ top: y });
  }
  // ---------- 第 20 版：圖上的操作也能用鍵盤（Tab 移動、Enter／空白鍵按下），重畫後回到原來的位置 ----------
  function focusKey() {
    const el = document.activeElement;
    if (!el || el === document.body || !$('app').contains(el)) return '';
    if (el.id) return '#' + CSS.escape(el.id);
    const a = [...el.attributes].filter(x => x.name.startsWith('data-') && !['data-read', 'data-say'].includes(x.name));
    return a.map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('');
  }
  function restoreFocus(sel) {
    keyboardize(); if (!sel || (document.activeElement && document.activeElement !== document.body && $('app').contains(document.activeElement) && document.activeElement.matches(sel))) return;
    try { const el = document.querySelector('#app ' + sel); if (el && !el.disabled) el.focus({ preventScroll: true }); } catch { /* 略過 */ }
  }
  function keyboardize(root = $('app')) {
    // 只處理作答用的圖；示範動畫裡的圖不能操作，不加入 Tab 順序
    root.querySelectorAll('.activity .figure svg [role="button"]:not([tabindex])').forEach(e => e.setAttribute('tabindex', '0'));
    root.querySelectorAll('.sd-host svg [role="button"], .video-slot svg [role="button"]').forEach(e => { e.removeAttribute('role'); e.removeAttribute('tabindex'); });
  }
  document.addEventListener('keydown', e => {
    const t = e.target;
    if (!(t instanceof SVGElement) || t.getAttribute('role') !== 'button' || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (e.repeat || hintPending !== false) return;   // 長按不重複；要先看完提示時不能操作
    const sel = focusKey();
    t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    requestAnimationFrame(() => { keyboardize(); if (!$('app').contains(document.activeElement) || document.activeElement === document.body) restoreFocus(sel); });
  });
  new MutationObserver(() => keyboardize()).observe(document.getElementById('app'), { childList: true, subtree: true });

  function revealBase() {
    if (revealed.base) return;
    revealed.base = true; log('點底看長度', { activity: 3 });
    const y = window.scrollY; rerenderKeep(); window.scrollTo({ top: y });
    $('first')?.focus({ preventScroll: true });
  }

  function advanceFrame(from) {
    dragFrom = from; frame = Math.min(2, frame + 1);
    invalidate('relation'); log('圖形操作', { activity: 2, frame, by: from ? '拖曳' : '按鈕' });
    rerenderKeep();
    const fig = $('figure1'); if (fig) fig.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // 拖曳：橘色那一片拖到目標附近就完成
  function bindDrag() {
    const g = document.querySelector('.drag-piece'); if (!g) return;
    const svg = g.ownerSVGElement, kind = g.dataset.drag, tx = Number(g.dataset.tx);
    // 第 25 版修正：平板上拖曳不要被當成捲動（touch-action），取消事件的座標是 0，改用最後一次移動的位置判斷
    let start = null, lastPt = null; svg.style.touchAction = 'none'; g.style.touchAction = 'none';
    const scale = () => svg.viewBox.baseVal.width / svg.getBoundingClientRect().width;
    g.addEventListener('pointerdown', e => { start = [e.clientX, e.clientY]; lastPt = start; g.setPointerCapture(e.pointerId); g.classList.add('dragging'); e.preventDefault(); });
    g.addEventListener('pointermove', e => {
      if (!start) return; lastPt = [e.clientX, e.clientY]; const k = scale(), dx = (e.clientX - start[0]) * k, dy = (e.clientY - start[1]) * k;
      g.setAttribute('transform', kind === 'triangle' ? `translate(${tx + dx},${dy})` : `translate(${Math.max(0, dx)},0)`);
    });
    const end = e => {
      if (!start) return; const pt = e.type === 'pointercancel' ? lastPt : [e.clientX, e.clientY], k = scale(), dx = (pt[0] - start[0]) * k, dy = (pt[1] - start[1]) * k; start = null; g.classList.remove('dragging');
      if (kind === 'triangle' && dx < -tx * 0.4) advanceFrame([tx + dx, dy]);
      else if (kind === 'parallelogram' && dx > tx * 0.4) advanceFrame([Math.max(0, dx), 0]);
      else g.setAttribute('transform', kind === 'triangle' ? `translate(${tx},0)` : 'translate(0,0)');
    };
    g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  }

  // ---------- 示範影片：老師上傳的影片優先，沒有就播動畫示範 ----------
  const videoSrc = async id => window.areaVideoSrc ? window.areaVideoSrc(id) : '/api/videos/' + id;
  // 第 40 版：同頁有兩步時依序播放，避免兩段語音重疊。
  function playNextDemo() {
    const slot = document.querySelector('[data-slot][data-auto]');
    if (!slot) return;
    slot.removeAttribute('data-auto'); slot.dataset.autoPlaying = '1';
    mountVideo(Number(slot.dataset.slot), true, true);
  }
  function mountVideo(s, autoplay, auto = false) {
    const slot = $('videoSlot' + s); if (!slot) return;
    const close = `<button type="button" class="video-close" data-close-video="${s}">✕ 收起示範</button>`;
    const id = L().videos && L().videos[s];
    const played = source => {
      if (!slot.isConnected) return;
      log('看示範影片', { activity: s + 1, source, ...(auto ? { auto: true } : {}) });
      auto = false;
    };
    const ended = source => {
      if (!slot.isConnected) return;
      delete slot.dataset.autoPlaying;
      log('看完示範影片', { activity: s + 1, source }); playNextDemo(); readWhenReady();
    };
    const animate = note => {
      if (!slot.isConnected) return;
      slot.innerHTML = `${note ? `<p class="subtle">${note}</p>` : ''}<div class="sd-host"></div>${close}`;
      const player = window.stepDemo.mount(slot.querySelector('.sd-host'), { type, step: s, method, settings, dims: dims(), rate: settings.rate, scenes: P() ? pluginScenes(s) : null, recap: hintFor(s, 3),
        onEvent: ev => { if (ev === 'play') played('動畫示範'); if (ev === 'end') ended('動畫示範'); } });
      bindClose(); addSayButtons(slot);
      if (autoplay) player.play();
    };
    const bindClose = () => slot.querySelectorAll('[data-close-video]').forEach(b => b.onclick = () => { videoOpen.delete(s); try { speechSynthesis.cancel(); } catch { /* 略過 */ } rerenderKeep(); });
    if (!id) return animate('');
    slot.innerHTML = `<div class="teacher-video"><video controls playsinline preload="metadata"></video><p class="sd-end" hidden data-read>👉 換你做做看！</p></div>${close}`;
    const v = slot.querySelector('video'); bindClose();
    v.onerror = () => animate('老師的影片暫時不能播放，先看動畫示範。');
    v.onplay = () => { slot.querySelector('.video-blocked')?.remove(); slot.querySelector('.sd-end').hidden = true; played('老師的影片'); };
    v.onended = () => { slot.querySelector('.sd-end').hidden = false; ended('老師的影片'); };
    // 第 40 版：裝置擋下自動播放時，請學生自己按，不讓後面的示範和讀題一直等。
    const blocked = e => {
      if (!slot.isConnected || e?.name !== 'NotAllowedError') return;
      auto = false; delete slot.dataset.autoPlaying;
      v.insertAdjacentHTML('beforebegin', '<p class="subtle video-blocked" role="status">按 ▶ 看老師的示範。</p>');
      playNextDemo(); readWhenReady();
    };
    if (settings.rate === 'slow') v.playbackRate = 0.75;
    videoSrc(id).then(src => { if (!slot.isConnected) return; if (!src) return animate('老師的影片暫時不能播放，先看動畫示範。'); v.src = src; if (autoplay) v.play().catch(blocked); }).catch(() => animate('老師的影片暫時不能播放，先看動畫示範。'));
  }

  // ---------- 老師示範：自動做完一步（不算答錯） ----------
  function demoStep(s) {
    if (P()) P().steps[s].solve(ctx()); else demoShape(s);
    checked.add(s); hintPending = false;
    log('看示範', { activity: s + 1 });
    rerenderKeep();
    showStatus($('feedback' + s), '老師做好了！看看老師怎麼做。', true);
    updateLock();
    if (phase === 'reflect') render();
  }
  function demoShape(s) {
    const [a, b] = dims(), key = C.answerKey(type);
    if (s === 0) { answers.target = 'inside'; firstJudge()?.solve(answers); }
    if (s === 1) {
      if (grid()) { if (!answers.useProduct) { tiles = Array.from({ length: area() }, (_, i) => i); answers.count = String(area()); } }
      else { frame = 2; answers.relation = key.relation; if (type === 'triangle') answers.pieces = '2'; }
    }
    if (s === 2) { revealed.base = true; answers.first = String(a); }
    if (s === 3) { if (!grid()) { answers.height = Object.entries(lineMap()).find(([, k]) => k === 'height')[0]; lineOk = true; } answers.second = String(b); }
    if (s === 4) { answers.formula = key.formula; answers.a = String(a); answers.b = String(b); }
    if (s === 5) { answers.total = String(area()); if (has(1)) { answers.compared = true; answers.verify = 'match'; } }
    if (s === 6) answers.unit = 'cm2';
  }
  const pluginScenes = s => ACT.demoScenes(P(), s, level(), settings, pProblem);

  // ---------- 檢查 ----------
  const ob = (...a) => window.areaObs ? window.areaObs.numeric(...a) : 'other';   // 第 26 版：錯誤的觀察代碼（看得到的事實）
  function issue(s) {
    // 第 35 版：這一步任何一個數字格有字、但不是數字（負號、逗號、中間空格……）→ 說清楚哪裡要改，記 format；
    // 多個數字格一起檢查（長和寬、長寬高、三種面積）也一樣，不靠檢核結果的代碼找格子
    const r = issueRaw(s); if (!r || (r.obs && r.obs !== 'unfinished' && r.obs !== 'other')) return r;
    const sec = document.querySelector(`.activity[data-stage="${s}"]`);
    const boxes = sec ? [...sec.querySelectorAll('input[inputmode="decimal"][data-answer]')] : [];
    for (const b of boxes) { const id = b.dataset.answer, f = typeof answers[id] === 'string' ? formatMsg(answers[id]) : null; if (f) { const { soft, ...rest } = r; return { ...rest, code: id, obs: 'format', msg: f }; } }
    // 有一格（看得到的數字格）還是空的（只有空白也算）：提醒要填，記成沒作答，不算答錯
    const empty = boxes.find(b => b.offsetParent !== null && String(answers[b.dataset.answer] ?? '').trim() === '');
    // （這一步已經開始作答：別格有填，或已經選了選項，例如正方體選好算式、面積還沒填）
    const started = boxes.some(b => String(answers[b.dataset.answer] ?? '').trim() !== '') || !!sec?.querySelector('[data-choice][aria-pressed="true"]');
    if (empty && started) { const { soft, ...rest } = r; return { ...rest, code: empty.dataset.answer, obs: undefined, blank: true, msg: '還有一格沒填，先把它填好。' }; }
    return r;
  }
  function issueRaw(s) {
    if (P()) return P().steps[s].check(ctx());
    const D = dims(), [a, b] = D, fb = C.choiceFeedback, key = C.answerKey(type);
    if (s === 0 && firstJudge()) return firstJudge().check(answers);
    if (s === 0) { if (!answers.target) return { code: 'target', msg: '請先選一個答案。' }; return answers.target === key.target ? null : { code: 'target', obs: answers.target === 'border' ? 'chosePerimeter' : 'wrongChoice', msg: fb.target[answers.target] }; }
    if (s === 1) {
      if (grid()) {
        if (answers.useProduct) return null;
        if (tiles.length < area()) return { code: 'count', obs: 'unfinished', msg: method === 'row' ? '還有一排沒點到。看看沒有塗色的那一排。' : '還有格子沒點到。看看沒有數字的格子。' };
        if (number('count') === null) return { code: 'count', obs: 'unfinished', msg: '點完了，請把一共幾格填進方格。' };
        return number('count') === area() ? null : { code: 'count', obs: ob(number('count'), area()), msg: '看最後一格的數字，再填一次。' };
      }
      if (frame < 2) return { code: 'relation', obs: 'unfinished', msg: '先按上面的按鈕，把圖形' + (type === 'triangle' ? '拼好。' : '移好。') };
      if (type === 'triangle' && answers.pieces !== '2') return { code: 'relation', msg: answers.pieces ? '再數一次：藍色一片、橘色一片，一共幾片？' : '先數一數：拼好的圖形用了幾片？' };
      if (!answers.relation) return { code: 'relation', msg: '請選一個答案。' };
      return answers.relation === key.relation ? null : { code: 'relation', obs: 'wrongChoice', msg: fb.relation[answers.relation] };
    }
    if (s === 2) {
      if (!grid() && !revealed.base && settings.labels !== 'always') return { code: 'base', obs: 'unfinished', msg: '先點一下綠色的底。' };
      const v = number('first');
      if (v === null) return { code: 'first', msg: grid() ? '請填一排有幾格。' : '請填底是幾公分。' };
      if (v === a) return null;
      if (grid()) return { code: 'first', obs: v === b ? 'swapped' : ob(v, a), msg: v === b ? '這是另一邊。數加粗的那一排。' : '一格一格數加粗的格子。' };
      return { code: 'first', obs: ob(v, a), msg: '再看一次底下面的數字。' };
    }
    if (s === 3) {
      if (grid()) {
        const v = number('second');
        if (v === null) return { code: 'second', msg: '請填一共有幾排。' };
        if (v === b) return null;
        return { code: 'second', obs: v === a ? 'swapped' : ob(v, b), msg: v === a ? '這是一排的格數。要數有幾排。' : '從上往下，數加粗的格子。' };
      }
      if (!lineOk) {
        if (!answers.height) return { code: 'line', msg: '先選一條線。' };
        const kind = lineMap()[answers.height];
        if (kind === 'height') return { code: 'line', partial: true };
        return { code: 'line', obs: 'wrongChoice', msg: kind === 'side' ? '這是斜的邊，和底沒有成直角。' : '這條線斜斜的，沒有直角記號。' };
      }
      const v = number('second');
      if (v === null) return { code: 'second', msg: '請填高是幾公分。' };
      return v === b ? null : { code: 'second', obs: ob(v, b), msg: '看高旁邊的數字，再填一次。' };
    }
    if (s === 4) {
      if (!answers.formula) return { code: 'formula', msg: '先選一個算式。' };
      if (answers.formula !== key.formula) {
        const m = answers.formula === 'product' && type === 'triangle' ? fb.formula.product_triangle : fb.formula[answers.formula];
        return { code: 'formula', obs: { sum: 'choseSum', perimeter: 'chosePerimeter', product: type === 'triangle' ? 'choseFull' : 'wrongChoice' }[answers.formula] || 'wrongChoice', msg: m };
      }
      const x = number('a'), y = number('b');
      if (x === null || y === null) return { code: 'ab', msg: '把兩個長度填進方格。' };
      const ok = (x === a && y === b) || (x === b && y === a);
      return ok ? null : { code: 'ab', obs: 'other', msg: '方格裡要填圖上的' + (grid() ? '兩個邊長。' : '底和高。') };
    }
    if (s === 5) {
      const v = number('total');
      if (v === null) return { code: 'total', msg: '請填你算出的面積。' };
      if (v !== area()) {
        const seen = ob(v, area(), { perimeter: grid() ? 2 * (a + b) : undefined, double: type === 'triangle' ? a * b : undefined, sum: a + b });
        if (type === 'triangle' && v === a * b) return { code: 'total', obs: seen, msg: '這是兩片的面積。別忘了 ÷ 2。' };
        if (v === a + b) return { code: 'total', obs: seen, msg: '要用乘的，不是加的。' };
        return { code: 'total', obs: seen, msg: '再算一次。' + (has(1) ? '也可以打開「我算的和我數的一樣嗎？」看看。' : '') };
      }
      if (has(1)) answers.verify = 'match';   // 第 23 版：算對就自動比對，不用再按比一比
      return null;
    }
    if (!answers.unit) return { code: 'unit', msg: '選一個單位。' };
    return answers.unit === 'cm2' ? null : { code: 'unit', obs: 'unitLength', msg: fb.unit[answers.unit] };
  }

  // 小老師 AI 提示版的檢查用：這一步正確選項的文字（在一份複製的作答上算，不會動到學生的作答）
  function rightTexts(s) {
    const a = { ...answers }, buttons = [...document.querySelectorAll(`.activity[data-stage="${s}"] [data-choice]`)];
    try {
      if (P()) P().steps[s].solve({ ...ctx(), answers: a, state: structuredClone(pState || {}), invalidate() {}, refreshFigure() {}, rerender() {}, log() {} });
      else Object.assign(a, C.answerKey(type), { pieces: '2' });
      if (s === 0 && firstJudge()) firstJudge().solve(a);
    } catch { return []; }
    return buttons.filter(b => a[b.dataset.choice] === b.dataset.value).map(clean).filter(t => t.length > 1).slice(0, 4).map(t => t.slice(0, 40));
  }

  // 題末對照用：只要看得懂的文字。鋪方格、剪開再拼這類動手做的步驟沒有文字答案，回傳空白
  const readable = t => String(t).split('、').filter(x => x && !/^[a-z][A-Za-z0-9]*$/.test(x)).join('、');
  const shownAnswer = s => readable(answerText(s));

  // 把學生的作答轉成看得懂的文字，寫進紀錄
  function answerText(s, code) {
    const first = s === 0 && firstJudge();
    if (first && (code === 'judge' || code === 'unitFirst')) {
      const id = code === 'judge' ? first.key : code;
      return chosenText(id) || (code === 'judge' ? first.items : first.units).find(x => x[0] === answers[id])?.[1] || '';
    }
    if (first && !code) return [answerText(0, 'judge'), answerText(0, 'unitFirst'), ...(P() ? P().steps[0].ids.filter(id => id !== 'judge' && id !== 'unitFirst').map(id => chosenText(id) || answers[id]) : [])].filter(Boolean).join('、');
    if (first && P() && code) return chosenText(code) || String(answers[code] ?? '');
    if (P()) return (P().steps[s].ids || []).map(id => { const v = answers[id]; if (v === undefined || String(v).trim() === '') return ''; const b = document.querySelector(`[data-choice="${id}"][data-value="${v}"]`); return b ? clean(b) : String(v); }).filter(Boolean).join('、');
    const ids = { target: ['target'], count: ['count'], relation: ['relation'], base: [], first: ['first'], line: ['height'], second: ['second'], formula: ['formula'], ab: ['a', 'b'], total: ['total'], verify: ['verify'], unit: ['unit'] }[code] || (code && Object.hasOwn(answers, code) ? [code] : [KEYS[s]]);   // 第 35 版：格式錯誤記單一格（a、b）時存那一格填的字
    return ids.map(id => {
      const v = answers[id]; if (v === undefined || String(v).trim() === '') return '';
      const btn = document.querySelector(`[data-choice="${id}"][data-value="${v}"]`);
      return btn ? clean(btn) : id === 'height' ? v + ' 線' : String(v);
    }).filter(Boolean).join('、') || (code === 'count' ? `點了 ${tiles.length} 格` : '');
  }

  function blankStep(s, r = issue(s)) {
    if (r && answerText(s, r.code)) return false;   // 已經點了格子之類的，不算空白
    const sec = document.querySelector(`.activity[data-stage="${s}"]`); if (!sec) return false;
    const inputs = [...sec.querySelectorAll('.answer input:not([type=checkbox]), .answer textarea')], picks = sec.querySelectorAll('[data-choice]');
    if (!inputs.length && !picks.length) return false;   // 圖形操作的步驟（點格子、拼合）沒有「空白」可言
    return inputs.every(i => !i.value.trim()) && !sec.querySelector('[data-choice][aria-pressed="true"]');
  }
  function validatePage(list = current()) {
    const groupBox = () => $('groupFeedback') || $('reflectFeedback');
    if (hintPending !== false) { showStatus(groupBox(), '先看完提示，按「我看完了」。'); return false; }
    if ($('compare')?.open) answers.compared = true;
    let ok = true, partial = false;
    const notes = {};   // 第 25 版：答對了，但附一句提醒（例如 3-4 長和寬寫反了也算對）
    for (const s of list) {
      if (checked.has(s)) continue;
      let r = issue(s);
      if (r && r.note) { notes[s] = r.note; r = null; }
      if (r && r.partial) {   // 找高：選對線，接著填長度
        lineOk = true; partial = true; ok = false;
        log('步驟檢核', { activity: s + 1, correct: true, issue: 'line', part: '選線' });
        continue;
      }
      if (r && r.soft) { ok = false; log('提醒還差一步', { activity: s + 1, issue: r.code }); continue; }   // 算對了、只差比一比：不算答錯
      // 什麼都沒填就按「檢查」：提醒要填，但不算答錯、不自動給提示，也不算「試過」。第 26 版：不再記成一筆「步驟檢核」答錯
      if (r && (r.blank || blankStep(s, r))) { ok = false; log('提醒還沒作答', { activity: s + 1, issue: r.code, outcome: 'blank', obs: 'blank' }); continue; }
      // 第 40 版：已在點選時記過的錯誤，按檢查時只給提示，不重複計次。
      const recorded = s === 0 && r && firstJudge() && judgedWrong.has(r.code === 'judge' ? firstJudge().key : r.code);
      if (!recorded) log('步驟檢核', { activity: s + 1, correct: !r, outcome: r ? 'wrong' : 'correct', issue: r ? r.code : 'none', obs: r ? r.obs || 'other' : '', hintLevel: hintLevel[s], firstTry: !records.some(x => x.cycle === cycle && x.event === '步驟檢核' && x.activity === s + 1 && x.actId === type) && !(hintLevel[s] > 0), choice: r ? answerText(s, r.code) : undefined });
      if (r && hintLevel[s] >= 2) tried2.add(s);
      if (r) { ok = false; if (!recorded) errors++; checked.delete(s); if (hintLevel[s] < 3 && mode() !== 'probe') { hintLevel[s]++; log('自動提示', { activity: s + 1, hintLevel: hintLevel[s] }); if (settings.hintGate && hintPending === false) hintPending = s; } }
      else { checked.add(s); if (window.areaTutor?.stage?.()) shownText[s] = shownAnswer(s); }   // 題末對照要用選項的文字；到完成畫面時選項已經不在，先記下來
    }
    const msgs = {}, tried = {};   // tried：這次的錯答案，讓小幫手認出「同一個答案又試一次」
    for (const s of list) { const r = checked.has(s) ? null : issue(s); msgs[s] = r; if (r) tried[s] = r.code + '|' + answerText(s, r.code); }
    rerenderKeep();
    if (hintPending !== false) lockForHint();
    for (const s of list) {
      const r = msgs[s];
      if (!r) showStatus($('feedback' + s), notes[s] ? '答對了！' + notes[s] : '答對了！', true);
      else if (r.partial || (s === 3 && lineOk && r.code === 'second' && partial)) showStatus($('feedback' + s), '找到了！', true);
      else showStatus($('feedback' + s), r.msg);
    }
    for (const s of list) if (msgs[s] && !msgs[s].partial && !msgs[s].soft && !msgs[s].blank && !blankStep(s, msgs[s])) { window.areaBuddy?.wrong(s, tried[s]); window.areaTutor?.wrong(s, msgs[s]); }
    // 第 25 版：選擇題答錯後，圖亮框，並用這一步的提示說要看哪裡，請學生先看圖再選（不鎖按鈕）
    if (mode() !== 'demo') for (const s of list) {
      if (!msgs[s] || msgs[s].partial || msgs[s].soft || msgs[s].blank || blankStep(s, msgs[s])) continue;
      if (!document.querySelector(`.activity[data-stage="${s}"] [data-choice]`)) continue;
      const fig = $('figure' + s), box = $('feedback' + s);
      // 第 36 版：這一步沒有圖（圖區空白）就不亮框，改請學生看題目和選項
      const hasFig = !!fig && (fig.textContent.trim() !== '' || !!fig.querySelector('img, svg, canvas, table, .mo-coin, .mo-bill'));
      if (hasFig) { fig.classList.add('look-here'); setTimeout(() => fig.classList.remove('look-here'), 3000); }
      if (box) box.insertAdjacentHTML('beforeend', `<span class="look-note" data-read data-say>　${hasFig ? '先看圖再選' : '先看題目和選項再選'}：${esc(hintFor(s, 1))}</span>`);
    }
    if (ok) { showStatus(groupBox(), phase === 'reflect' ? '單位答對了！' : '全部答對了，可以按「下一步」。', true); if (phase !== 'reflect') celebrate(); window.areaBuddy?.right(list[list.length - 1]); window.areaTutor?.right(list[list.length - 1]); }
    else if (partial) showStatus(groupBox(), '找到高了！再填它的長度。', true);
    else if (list.every(s => checked.has(s) || msgs[s]?.soft)) showStatus(groupBox(), '快好了！照上面的說明再做一步。');
    else showStatus(groupBox(), mode() === 'probe' ? '有地方要再看一下，再試一次。' : '有地方要再看一下。看上面的提示。');
    const first = document.querySelector('.feedback.needs-work, .hint-panel:not([hidden])');
    if (!ok && first) first.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    updateLock();
    return ok;
  }

  function goPage(n) { log('返回修正', { to: n + 1 }); hintPending = false; page = Math.max(0, n); phase = 'solve'; render(); focus(); }

  // ---------- 提示 ----------
  // 第 3 個提示很接近答案：自己解題、還沒試過時，第一次按先提醒「要不要先試試看」，再按一次就給（不鎖按鈕；老師可以關掉）
  const waitTry = s => hintLevel[s] === 2 && settings.tryFirst !== false && mode() === 'self' && !tried2.has(s) && !nudged.has(s);
  function showHint(s, manual, direct = false) {
    if (hintLevel[s] >= 3) return;
    if (!direct && waitTry(s)) { nudged.add(s); log('提醒先試試看', { activity: s + 1 }); const f = $('feedback' + s); if (f) showStatus(f, '要不要先照著提示試一次，按「檢查」？真的不會，再按一次提示。'); return; }
    hintLevel[s]++; hintsUsed++;
    log('請求提示', { activity: s + 1, hintLevel: hintLevel[s] });
    if (settings.hintGate) hintPending = s;
    rerenderKeep();
    const panel = $('hintText' + s);
    if (panel) { panel.classList.add('hint-flash'); panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    if (settings.hintGate) lockForHint();
  }
  function lockForHint() {
    document.querySelectorAll('.activity svg [role="button"]').forEach(e => { e.setAttribute('tabindex', '-1'); e.style.pointerEvents = 'none'; });
    document.querySelectorAll('.activity input,.activity [data-choice],.activity [data-tile],#transform,#revealBase,.hint-actions button,#check,#next,#retry,#new,#useProduct').forEach(e => e.disabled = true);
  }

  // 第 25 版：把這一步的三層提示（老師可改過）一起送給 AI，AI 的提示才不會偏題；只留允許的字，最多 60 字
  const hintsForAI = s => [1, 2, 3].map(l => String(hintFor(s, l) || '').replace(/[^\u3000-\u303f\u4e00-\u9fff\uff00-\uffef0-9A-Za-z +×÷=\-()（）、，。？！：；「」.]/g, '').trim().slice(0, 60)).filter(Boolean);
  function aiPayload(kind, s) {
    const list = records.filter(r => r.cycle === cycle), wrong = list.filter(r => r.event === '步驟檢核' && !r.correct);
    const last = list.filter(r => r.event === '步驟檢核' && r.activity === s + 1).at(-1);
    if (P()) {   // 新活動：只送活動、步驟名稱與答錯情形，不送題目數字
      const n = P().steps.length;
      return { kind, shape: type, stepHints: hintsForAI(s), stepTitle: P().steps[s]?.title || P().steps[0].title, cycle: Math.min(cycle, 50), step: Math.min(s, 7), method: method === 'self' ? 'self' : 'mark', goal: ['g0', 'all'].includes(goal) ? 'independent' : 'check', hints: Math.min(hintsUsed, 50), errors: Math.min(errors, 50),
        hintLevel: hintLevel[s] || 0, incorrect: !!last && !last.correct, issue: last && !last.correct && /^[a-z][A-Za-z0-9]{0,11}$/.test(last.issue || '') ? last.issue : 'none',
        steps: Array.from({ length: Math.min(n, 8) }, (_, i) => Math.min(wrong.filter(r => r.activity === i + 1).length, 100)),
        backtracks: Math.min(list.filter(r => r.event === '返回修正').length, 100), completed: Math.min(records.filter(r => r.event === '整題完成').length, 50),
        helpRequests: Math.min(list.filter(r => r.event === '請求AI提示' || r.event === '請求提示').length, 100) };
    }
    return {
      kind, shape: type, stepHints: hintsForAI(s), cycle: Math.min(cycle, 50), step: s, method: method === 'self' ? 'self' : 'mark', goal: ['g0', 'all'].includes(goal) ? 'independent' : 'check', hints: Math.min(hintsUsed, 50), errors: Math.min(errors, 50),
      hintLevel: hintLevel[s] || 0, incorrect: !!last && !last.correct,
      operationComplete: grid() ? tiles.length === area() || !!answers.useProduct : frame === 2,
      comparisonOpened: !!$('compare')?.open, issue: last && !last.correct ? last.issue : 'none',
      steps: Array.from({ length: 7 }, (_, i) => Math.min(wrong.filter(r => r.activity === i + 1).length, 100)),
      backtracks: Math.min(list.filter(r => r.event === '返回修正').length, 100),
      completed: Math.min(records.filter(r => r.event === '整題完成').length, 50),
      helpRequests: Math.min(list.filter(r => r.event === '請求AI提示' || r.event === '請求提示').length, 100)
    };
  }
  const FIXED_REFLECT = ['你剛才用什麼方法檢查答案？', '你有沒有回去看圖，再檢查一次？', '下一題，你想先做哪一步？'];
  async function askAI(kind, s, targetEl) {
    const fallback = kind === 'hint' ? hintText(s, Math.max(1, hintLevel[s])) : FIXED_REFLECT[cycle % FIXED_REFLECT.length];   // 第 26 版：AI 暫停時改用固定的反思問題
    if (kind === 'hint' && !targetEl) { aiMsg[s] = '🤖 AI 正在想一個短提示……'; rerenderKeep(); }
    const target = targetEl || $('aiMsg' + s) || $('hintMessage' + s);
    if (target) { target.hidden = false; target.parentElement && (target.parentElement.hidden = false); if (targetEl) target.textContent = 'AI 正在想一個短提示……'; }
    const put = text => { if (kind === 'hint' && !targetEl) { aiMsg[s] = text; rerenderKeep(); } else if (target) { target.textContent = text; addSayButtons(target.parentElement || target); } };
    try {
      const payload = aiPayload(kind, s); payload.provider = sessionProvider; if (sessionApiKey) payload.apiKey = sessionApiKey;
      const res = await fetch('/api/ai-support', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), cache: 'no-store', referrerPolicy: 'same-origin' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'unavailable');
      if (!data.message?.trim()) throw new Error('invalid');
      put('🤖 ' + data.message);
      log('AI回應', { activity: s + 1, kind, message: data.message, provider: sessionProvider, model: data.model || '', promptVersion: data.promptVersion || '' });
    } catch (error) {
      put((kind === 'hint' ? 'AI 現在不能用，先看這個提示：' : 'AI 現在不能用，想一想：') + fallback);
      log('AI未啟用或暫時無法使用', { activity: s + 1, kind, provider: sessionProvider, error: error.message, fallback });
    }
  }

  // ---------- 正向回饋 ----------
  function celebrate(big = false) {
    if (!settings.reward) return;
    const host = $('app').querySelector('.surface');
    if (host) {
      const burst = document.createElement('div'); burst.className = 'burst' + (big ? ' big' : ''); burst.setAttribute('aria-hidden', 'true');
      burst.innerHTML = Array.from({ length: big ? 14 : 7 }, (_, i) => `<span style="--i:${i};--n:${big ? 14 : 7}">${i % 2 ? '✦' : '⭐'}</span>`).join('');
      host.append(burst); setTimeout(() => burst.remove(), 1600);
    }
    if (settings.sound) chime(big);
  }
  function chime(big) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const notes = big ? [523, 659, 784, 1047] : [659, 880];
      notes.forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.12;
        o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
        o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.32);
      });
    } catch { /* 沒有聲音也沒關係 */ }
  }

  function comparisonText() {
    if (grid()) return answers.useProduct ? `用乘法再算一次：${dims()[0]} × ${dims()[1]}，和你的答案一樣嗎？` : `你一共點了 ${tiles.length} 格。和你算的答案一樣嗎？`;
    return type === 'triangle' ? '兩片拼起來的面積是底 × 高。你的答案 × 2，和它一樣嗎？' : '移好的長方形，面積是長 × 寬。和你的答案一樣嗎？';
  }
  function updateComparison() { if ($('comparison')) { $('comparison').textContent = number('total') === null ? '先填你算出的面積，再比一比。' : comparisonText(); addSayButtons($('comparison')); } }

  // ---------- ③ 檢查與回顧 ----------
  // 這一題的結果：提示數、一次就答對的步數、有沒有達到目標
  function result() {
    const list = records.filter(r => r.cycle === cycle && r.event === '步驟檢核');
    const missed = new Set(list.filter(r => !r.correct).map(r => r.activity - 1));
    const steps = P() ? new Set(P().steps.map((_, i) => i)) : new Set([...pages().flat(), ...(F.targetInPlan(settings) ? [0] : []), ...(F.unitInReflect(settings) ? [6] : [])]);
    if (workedSet) for (const n of [...steps]) if (isWorked(n)) steps.delete(n);   // 例題步驟不算進結果
    // 第 40 版：分階段的「老師示範」題，老師代做、學生沒檢查過的步驟不算學生答對。
    const shown = ladder() ? new Set(records.filter(r => r.cycle === cycle && r.event === '看示範').map(r => r.activity - 1)) : new Set();
    for (const n of shown) if (!list.some(r => r.activity - 1 === n)) steps.delete(n);
    const retried = [...steps].filter(n => missed.has(n)).length;
    const watched = (!!workedSet || shown.size > 0) && steps.size === 0;   // 完整例題：沒有自己作答的步驟，不判斷目標
    const hints = workedSet ? hintLevel.reduce((t, x, i) => t + (isWorked(i) ? 0 : x), 0) : hintTotal(), g = watched ? 'any' : goal || 'any', limit = C.goalLimit[g];
    const met = g === 'any' || mode() === 'probe' ? true : settings.goalKind === 'firstTry' ? retried <= limit : hints <= limit;
    return { hints, retried, steps: steps.size, firstTry: steps.size - retried, met, goal: g, watched, shown: shown.size };
  }
  function resultLine(r) {
    if (r.watched) return workedSet ? '我的結果：這題是例題，你看完了。' : `我的結果：這題${window.areaTutor?.stage?.() ? '小方' : '老師'}做給你看，你看完了。`;
    return settings.goalKind === 'firstTry' ? `我的結果：${r.steps} 步裡，${r.firstTry} 步一次就答對。` : `我的結果：用了 ${r.hints} 個提示。`;
  }
  function earned(r) {
    const b = [];
    const watched = r.watched;   // 完整例題：只給「完成」，不給表現類的章
    if (r.met && r.goal !== 'any' && !watched) b.push('goal');
    if (r.hints > 0 || records.some(x => x.cycle === cycle && x.event === '請求AI提示')) b.push('hint');
    if (answers.compared && !isWorked(5)) b.push('check');
    if (answers.myReflection || voices[cycle] || answers.cause) b.push('think');
    b.push('done');
    return settings.badges ? b : [];
  }

  // 我的進步：每一題一根柱子（提示數），達到目標的有星星
  function progressPanel(open) {
    const done = records.filter(r => r.event === '整題完成' && r.shapeKey === type).slice(-8);
    if (!done.length) return '';
    const max = Math.max(3, ...done.map(d => d.hints || 0));
    const bars = done.map((d, i) => `<li><span class="bar-num">${d.hints ?? 0}</span><span class="bar" style="--h:${Math.round(((d.hints || 0) / max) * 100)}%"></span><span class="bar-star" aria-hidden="true">${d.goalMet ? '⭐' : ''}</span><span class="bar-label">第${i + 1}題</span></li>`).join('');
    const a = done.at(-2), b = done.at(-1);
    // 第 20 版：少用提示不是唯一的進步；會檢查、會找幫忙、達到自己的目標也是
    const got = (d, k) => (d.badges || []).includes(k);
    const msg = b && got(b, 'goal') ? '上一題你達到了自己定的目標！'
      : b && got(b, 'check') ? '上一題你有自己檢查答案，這是很好的習慣！'
      : a && b && (b.firstTry ?? 0) > (a.firstTry ?? 0) ? '上一題一次就答對的步數變多了，進步了！'
      : a && b && (b.hints ?? 0) < (a.hints ?? 0) ? `上一題少用了 ${(a.hints ?? 0) - (b.hints ?? 0)} 個提示。需要的時候看提示，也是會學習的方法。`
      : '每一題都是練習。會用提示、會檢查，都是在進步。';
    const stamps = settings.badges ? Object.entries(done.flatMap(d => d.badges || []).reduce((m, k) => (m[k] = (m[k] || 0) + 1, m), {})) : [];
    return `<details class="progress-panel" ${open ? 'open' : ''}><summary data-read>我的進步（${nameOf()}）</summary>
      <p class="subtle" data-read data-say>柱子是每一題用了幾個提示，⭐ 是達到自己的目標。</p>
      <ol class="bars" aria-label="每一題用了幾個提示：${done.map((d, i) => `第${i + 1}題 ${d.hints ?? 0} 個${d.goalMet ? '，達到目標' : ''}`).join('；')}">${bars}</ol>
      <p data-read data-say>${msg}</p>
      ${stamps.length ? `<p class="stamps" data-read data-say>我的章：${stamps.map(([k, n]) => `${C.badges[k][0]} ${C.badges[k][1]} × ${n}`).join('　')}</p>` : ''}
      ${window.areaResearch?.recordOn?.() ? `<p><button type="button" data-my-record="${esc(type)}">📒 看我以前的紀錄</button></p>` : ''}</details>`;
  }

  function reflect() {
    returnTo = null;
    const inReflect = !P() && F.unitInReflect(settings);
    if (inReflect && isWorked(6)) workStep(6);
    if (inReflect && isWorked(6)) setTimeout(lockWorked);
    const list = records.filter(r => r.cycle === cycle && r.event === '步驟檢核' && !r.correct);
    // 第 40 版：答錯後自己改對的，才說「現在會了」；最後由老師做完的，說是老師示範
    const fixed = a => records.filter(x => x.cycle === cycle && x.event === '步驟檢核' && x.activity === a).at(-1)?.correct;
    const names = ok => [...new Set(list.filter(r => !!fixed(r.activity) === ok).map(r => titles()[r.activity - 1]).filter(Boolean))];
    const stages = names(true), helpedStages = names(false);
    const unitDone = !inReflect || checked.has(6);
    const r = result(), probe = mode() === 'probe';
    const goalItem = goalSet().items.find(x => x[0] === r.goal);
    const confItem = C.confidence.find(x => x[0] === answers.confidence);
    const judged = answers.selfMet !== undefined;
    const accurate = judged && (answers.selfMet === 'yes') === r.met;
    const compareCard = probe ? `<div class="srl-card"><p class="srl-title" data-read data-say>小測驗完成</p><p data-read data-say>${resultLine(r)}</p></div>`
      : `<div class="srl-card goal-vs"><p class="srl-title" data-read data-say>我的目標和我的結果</p>
      <p data-read data-say>我的目標：${esc(goalItem ? goalItem[1] : '做完就好')}${confItem ? `；開始時：${confItem[1]}` : ''}</p>
      ${r.goal === 'any' ? `<p data-read data-say>${resultLine(r)} 你做完了！</p>` : `${choice('selfMet', '你覺得，有沒有達到目標？', C.selfMet, true)}
      ${judged ? `<p class="result-line ${r.met ? 'met' : 'not-met'}" data-read data-say>${resultLine(r)} ${r.met ? '✅ 達到目標了！' : '❌ 這次還沒達到。'}${accurate ? '你自己判斷得很準！' : '我們一起看一下結果。'}</p>` : ''}
      ${judged && !r.met ? `${choice('cause', '想一想，可能是什麼原因？', C.causes)}${answers.cause ? `<p class="notice" data-read data-say>${C.causeTip[answers.cause]}</p>` : ''}` : ''}`}</div>`;
    const positive = r.watched ? (workedSet ? '你看完了一整題例題！' : `你看完${window.areaTutor?.stage?.() ? '小方' : '老師'}的示範了！`) : stages.length || helpedStages.length ? (stages.length ? `你在「${stages.join('」「')}」多練習了幾次，現在會了！` : '') + (helpedStages.length ? `「${helpedStages.join('」「')}」看過老師怎麼做了，下次自己試試看。` : '') : r.shown ? '你自己做的步驟，每一步都一次就答對！' : '這題每一步都一次就答對！';
    const hintWords = r.hints ? (r.goal === 'g0' ? `你用了 ${r.hints} 個提示。` : `你用了 ${r.hints} 個提示幫自己，很會找幫忙！`) : '你沒有用提示。';
    shell(unitDone ? '完成了！' : '最後一步：寫單位', `${inReflect && !unitDone ? task(6) : (P() ? `<div class="done-banner"><p data-read data-say>${esc(P().done(ctx()))}</p><p class="chant" data-read data-say>${esc(P().chant)}</p><p data-read data-say>${esc(P().transfer)}</p></div>`
        : `<div class="done-banner"><p data-read data-say>面積是 ${esc(answers.total)} 平方公分。</p><p class="chant" data-read data-say>${C.chant[type]}</p><p data-read data-say>${C.transfer[type]}</p></div>`)}
      ${unitDone ? `${compareCard}
      <p data-read data-say>${positive}${probe ? '' : hintWords}</p>
      ${choice('reason', '下面這些，哪些有幫助你？（可以選很多個）', P() ? [...P().reasons.filter(x => !(probe && x[0] === 'hint')), ...(mode() === 'demo' ? [['demo', '看老師示範']] : []), ...(P().reasons.some(x => x[0] === 'alone') ? [] : [['alone', '我自己想']])] : [...(has(1) ? [method === 'row' ? ['row', '一排一排加'] : ['operation', grid() ? '點格子' : '動手操作圖形']] : [['look', '看圖']]), ...(has(2) || has(3) ? [['length', grid() ? '數邊長' : '找底和高']] : []), ['formula', '選對算式'], ...(probe ? [] : [['hint', '看提示']]), ...(mode() === 'demo' ? [['demo', '看老師示範']] : []), ['alone', '我自己想']], false, true)}
      ${choice('nextMethod', '下一題，你想怎麼做？', methodOptions())}
      <label class="field"><span data-read>也可以寫給老師看（可以不寫）</span><textarea id="myReflection" maxlength="140">${esc(answers.myReflection ?? '')}</textarea></label>
      ${settings.voice ? `<div class="voice-box">${button('recordVoice', recorder ? '⏹ 停止錄音' : voices[cycle] ? '🎤 重新錄音' : '🎤 錄音說給老師聽')}<span id="voiceStatus" role="status">${voices[cycle] ? '已經錄好了，老師可以在「教師觀察」聽。' : ''}</span></div>` : ''}
      ${settings.ai && !probe ? `<details><summary>🤖 想多想一點？請 AI 問你一個問題</summary>${button('aiReflect', '請 AI 問我')}<p id="aiReflectText" class="notice" role="status"></p></details>` : ''}
      ${progressPanel(true)}` : ''}
      <p id="reflectFeedback" class="feedback" role="status"></p>
      <div class="lesson-controls">${button('back', '← 回去看')}${inReflect && !unitDone ? button('check', '✔ 檢查') : ''}${unitDone ? button('retry', '再做一次這題') + button('toMap', '🗺️ 回學習地圖', 'map-back') + button('new', '下一題 →', 'primary') : ''}</div>`);
    if (!unitDone) {
      bindActivity();
      $('check').onclick = () => { if (validatePage([6])) focus(); };
    } else {
      bindChoices(id => {
        if (id === 'selfMet') { delete answers.cause; log('自己判斷有沒有達到目標', { activity: 7, selfMet: answers.selfMet, goalMet: r.met }); rerenderKeep(); }
        if (id === 'cause') rerenderKeep();
      });
      if (!records.some(x => x.cycle === cycle && x.event === '完成畫面')) { log('完成畫面', { activity: 7 }); setTimeout(() => celebrate(true), 200); }
      $('myReflection').oninput = () => answers.myReflection = $('myReflection').value;
      if ($('aiReflect')) $('aiReflect').onclick = () => askAI('reflection', 6, $('aiReflectText'));
      if ($('recordVoice')) $('recordVoice').onclick = toggleRecord;
      // 第 25 版修正：按「回學習地圖」（或上面的地圖連結）也要先把這一題記成完成，地圖才會有星星、解鎖下一個
      let tutorWait = false, tutorThen = null, finishing = false;
      const finish = (next, toMap = false) => {
        const need = [!probe && r.goal !== 'any' && !judged && '有沒有達到目標', !probe && judged && !r.met && !answers.cause && '可能的原因', !answers.reason && '什麼幫助你', !answers.nextMethod && '下一題怎麼做'].filter(Boolean);
        if (need.length) { showStatus($('reflectFeedback'), '請選：' + need.join('、') + '。'); return false; }
        // 只完成一次：連按「下一題」「再做一次」「回學習地圖」不會多記一題，也不會略過小老師小方的題末對照
        if (finishing) return 'busy'; finishing = true;
        ['retry', 'new', 'toMap'].forEach(id => { if ($(id)) $(id).disabled = true; });
        if (recorder) toggleRecord();
        const badges = earned(r), secs = startedAt ? Math.round((Date.now() - startedAt) / 1000) : null;
        const askTeacher = records.filter(x => x.cycle === cycle && x.actId === type && x.event === '卡住時選擇' && x.askTeacher === 1).length;
        log('整題完成', { askTeacher, ...(next ? {} : { again: true }), ...(type === 'mixAP' ? { mixOrder: pProblem.order, mixIndex: pProblem.seq } : {}), activity: 7, maxHintLevel: Math.max(...hintLevel), hints: r.hints, errors, goal: r.goal, goalKind: settings.goalKind, goalMet: r.watched ? false : r.met, watched: !!r.watched, selfMet: answers.selfMet || '', confidence: answers.confidence || '', firstTry: r.firstTry, steps: r.steps, secs, badges, dimensions: dims(), firstActionSecs: firstAction, deadClicks });
        // 第 26 版第四階段：題末對照用的快照（小方的正確作品＝這一題每一步最後的答案；學生第一次的作答從紀錄找）
        if (window.areaTutor?.stage?.()) { const snap = titles().map((t, s) => { const first = records.find(x => x.cycle === cycle && x.actId === type && x.event === '步驟檢核' && x.activity === s + 1 && !(x.part === '選線' && x.correct)); return { step: s + 1, title: t, answer: first ? shownText[s] || '做完了' : '', wrong: !!first && !first.correct, first: first && !first.correct ? readable(first.choice || '') || '還沒做好' : '' }; }); snap.cycle = cycle; tutorWait = true; window.areaTutor.done(snap, () => { tutorWait = false; if (tutorThen) { const t = tutorThen; tutorThen = null; t(); } }); }
        carry = { cycle, reason: chosenText('reason'), method: answers.nextMethod, cause: !r.met ? answers.cause : '', badges, fadeMsg: adjustFade(!retryQ) };
        retryQ = !next;
        log('反思與下一輪調整', { activity: 7, choice: `目標：${probe ? '小測驗' : goalItem ? goalItem[1] : '做完就好'}；結果：${resultLine(r).replace('我的結果：', '')}；自己判斷：${answers.selfMet ? chosenText('selfMet') : '—'}；原因：${answers.cause ? chosenText('cause') : '—'}；幫助我的：${chosenText('reason')}；下一題：${chosenText('nextMethod')}${answers.myReflection ? '；有寫給老師的話' : ''}${voices[cycle] ? '；有錄音' : ''}`, judgment: answers.selfMet || '', reason: carry.reason, cause: answers.cause || '', studentWords: answers.myReflection || '', wroteWords: !!answers.myReflection, nextMethod: carry.method, nextAction: next ? '新題' : '重試' });
        if (next) index = (index + 1) % 3; else keepProblem = true;
        cycle++;
        if (guided() && next) stageIndex++;   // 第 40 版：分階段照題號走，重做同一題不往下一階段
        if (scheduled() && next) run.normal++;   // 第 40 版：「再做一次這題」還是同一題，不多算題數
        // 回學習地圖：小老師小方的題末對照做完才離開
        if (toMap) { const go = () => { location.href = mapUrl(); }; if (tutorWait) tutorThen = go; else go(); return; }
        const doneCount = records.filter(x => x.event === '整題完成').length;
        if (scheduled()) {
          const go = () => {
            if (next) advanceLesson(true); else { startQuestion(); focus(); }
            if (settings.rest && doneCount % settings.rest === 0 && phase !== 'summary') openRest('time');
          };
          if (tutorWait) {
            run.pending = next ? 'next' : 'retry'; saveDraft();
            tutorThen = () => { delete run.pending; go(); };
          } else go();
          return;
        }
        if (settings.lessonGoal && doneHere() === settings.lessonGoal) openRest('goal');
        else if (settings.rest && doneCount % settings.rest === 0) { openRest('time'); }
        startQuestion(); focus();
      };
      $('retry').onclick = () => finish(false); $('new').onclick = () => finish(true); $('toMap').onclick = () => finish(true, true);
      // 第 33 版：反思還沒選完時，上面的地圖連結和頁尾按鈕一樣先留在這頁提醒；再按一次才離開（這題不算完成）
      let mapAsked = false;
      document.querySelector('.map-link')?.addEventListener('click', e => { e.preventDefault(); if (finish(true, true) !== false) return;
        if (mapAsked) { location.href = mapUrl(); return; }
        mapAsked = true; const fb = $('reflectFeedback'); if (fb) { showStatus(fb, fb.innerText.trim() + '　選完才算完成這一題；不選也要離開，再按一次「學習地圖」。'); fb.scrollIntoView?.({ block: 'center' }); } });
    }
    $('back').onclick = () => { returnTo = 'reflect'; goPage(pages().length - 1); };
  }

  // ---------- 錄音（只存在這個分頁，不會上傳） ----------
  async function toggleRecord() {
    if (recorder) { recorder.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [], rec = new MediaRecorder(stream), c = cycle, t0 = Date.now();
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop()); recorder = null;
        voices[c] = { url: URL.createObjectURL(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })), secs: Math.round((Date.now() - t0) / 1000), shape: nameOf() };
        log('錄音反思', { activity: 7, secs: voices[c].secs }); if (phase === 'reflect') rerenderKeep();
      };
      recorder = rec; rec.start(); rerenderKeep();
      if ($('voiceStatus')) $('voiceStatus').textContent = '正在錄音……說完按「停止錄音」。';
    } catch { if ($('voiceStatus')) $('voiceStatus').textContent = '這台裝置不能錄音，可以用寫的或說給老師聽。'; }
  }

  // ---------- 休息一下 ----------
  function openRest(why) {
    const d = $('restDialog'); if (!d || d.open) return;
    if (paper && !paper.result) {
      const paused = paper, at = Date.now();
      d.addEventListener('close', () => { if (paper === paused) paper.start += Date.now() - at; }, { once: true });
    }
    log('休息', { why: why === 'goal' ? '完成這次的題數' : why === 'time' ? '教師設定的休息時間' : why === 'buddy' ? '小幫手提醒' : '學生自己按休息' });
    let left = 60; $('restLeft').textContent = left;
    clearInterval(openRest.timer);
    openRest.timer = setInterval(() => { left = Math.max(0, left - 1); $('restLeft').textContent = left; if (!left) clearInterval(openRest.timer); }, 1000);
    $('restWhy').textContent = why === 'goal' ? `這次的 ${settings.lessonGoal} 題都做完了！休息一下，等老師說下一步。` : why === 'time' ? '做了好幾題了，休息一下吧！' : '好，我們休息一下。';
    d.showModal();
  }

  // ---------- 朗讀 ----------
  function stopRead() {
    cancelAutoRead(); speechToken++;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    document.querySelectorAll('.reading').forEach(e => e.classList.remove('reading'));
    if ($('read')) $('read').textContent = '🔊 全部唸給我聽';
  }
  const plainText = el => clean(el);
  // 選比較自然的中文語音：優先台灣國語，再找名稱含 Natural／Online／Google 等較新的語音
  // 第 38 版：改用共用的語音工具（speech.js），所有朗讀用同一套語音與讀音修正
  function pickVoice() { try { return window.speech?.voice() || null; } catch { return null; } }
  const sayFix = t => window.speech?.fix ? window.speech.fix(t) : t;
  if ('speechSynthesis' in window && speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', () => {});

  // 第 23 版：裝置沒有中文語音時（常見於 Safari），提醒一次怎麼補，不然會用英文語音唸得很奇怪
  let voiceNoted = false;
  function noteVoice() {
    if (voiceNoted || pickVoice()) return;
    let all = []; try { all = speechSynthesis.getVoices() || []; } catch { /* 略過 */ }
    if (!all.length) return;   // 語音清單還沒載入，下次再判斷
    voiceNoted = true;
    const p = document.createElement('p'); p.className = 'voice-note'; p.setAttribute('role', 'status');
    p.textContent = '這台裝置沒有中文語音，朗讀可能不清楚。請老師改用 Chrome，或到系統設定的「朗讀內容／語音」下載中文（台灣）語音，例如「美佳」。';
    document.body.append(p); setTimeout(() => p.remove(), 9000);
  }
  function speakList(list) {
    if (!('speechSynthesis' in window)) { alert('這個瀏覽器不能朗讀，請老師幫忙。'); return; }
    noteVoice();
    stopRead(); const token = ++speechToken; let i = 0;
    if (list.length > 1) $('read').textContent = '⏹ 停止朗讀';
    const next = () => {
      if (token !== speechToken) return;
      if (i >= list.length) { stopRead(); return; }
      const el = list[i++], text = plainText(el);
      if (!text) return next();
      const u = new SpeechSynthesisUtterance(sayFix(text)); u.lang = 'zh-TW'; u.rate = settings.rate === 'slow' ? 0.7 : 0.9; const v = pickVoice(); if (v) u.voice = v;
      u.onstart = () => { el.classList.add('reading'); el.scrollIntoView({ block: 'nearest' }); };
      u.onend = () => { el.classList.remove('reading'); next(); };
      u.onerror = () => stopRead();
      speechSynthesis.speak(u);
    };
    next();
  }
  // 每一句旁邊放一個小喇叭，點了只唸這一句
  function addSayButtons(root) {
    root.querySelectorAll('[data-say]').forEach(el => {
      if (el.querySelector(':scope > .say')) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'say'; b.textContent = '🔊'; b.setAttribute('aria-label', '唸這一句');
      b.onclick = e => { e.preventDefault(); e.stopPropagation(); log('朗讀一句', { activity: step() }); speakList([el]); };
      el.append(b);
    });
  }
  const step = () => phase === 'solve' ? current()[0] + 1 : phase === 'reflect' ? 7 : 0;

  $('read').onclick = () => {
    if ('speechSynthesis' in window && speechSynthesis.speaking) { stopRead(); return; }
    const list = [...$('app').querySelectorAll('h1,[data-read],[data-choice],.hint-panel p:not(.hint-level)')]
      .filter(e => e.getClientRects().length && !e.closest('[hidden]') && !(e.matches('[data-read]') && e.closest('[data-choice]')));
    log('朗讀全部', { activity: step() }); speakList(list);
  };

  // ---------- 教師觀察 ----------
  function summary() {
    if (phase === 'summary') return '<p>這次的題目都做完了。</p>';
    if (phase === 'paper') return `<p>${paper.review ? '複習題' : '自己挑戰題'}：${paper.result ? '已送出' : '作答中'}</p>`;
    const list = records.filter(r => r.cycle === cycle);
    const rows = titles().map((t, i) => {
      const a = i + 1, checks = list.filter(r => r.activity === a && r.event === '步驟檢核');
      const enter = list.find(r => r.activity === a && r.event === '進入步驟');
      const later = list.filter(r => enter && r.time > enter.time && r.event === '進入步驟' && r.activity !== a)[0] || list.filter(r => r.activity === a).at(-1);
      const secs = enter && later ? Math.max(0, Math.round((new Date(later.time) - new Date(enter.time)) / 1000)) : null;
      const level = Math.max(0, ...list.filter(r => r.activity === a && r.hintLevel != null).map(r => r.hintLevel));
      return { t, wrong: checks.filter(r => !r.correct).length, level, ai: list.filter(r => r.activity === a && r.event === '請求AI提示').length, video: list.filter(r => r.activity === a && r.event === '看示範影片').length, secs, used: checks.length > 0 || !!enter };
    });
    return `<table class="stats"><thead><tr><th>步驟</th><th>答錯</th><th>最高提示</th><th>問 AI</th><th>看示範</th><th>約花秒數</th></tr></thead><tbody>${rows.map(r => `<tr class="${r.used ? '' : 'unused'}"><td>${r.t}</td><td>${r.wrong}</td><td>${r.level ? '第 ' + r.level + ' 層' : '—'}</td><td>${r.ai}</td><td>${r.video}</td><td>${r.secs ?? '—'}</td></tr>`).join('')}</tbody></table>
      <p class="subtle">第 ${cycle} 題 · 本題答錯 ${errors} 次 · 看過 ${hintLevel.reduce((x, y) => x + y, 0)} 個提示。數字只代表點擊紀錄，是否理解請以觀察為準。</p>`;
  }

  // 本次所有已完成題目的統計
  function allSummary() {
    const independent = records.filter(r => r.event === '獨立作答');
    const extra = independent.length ? '<h3>獨立作答</h3>' + independent.map(r => `<p>${esc(r.shape)} · ${r.review ? '複習題' : '自己挑戰題'}：${esc(r.prompt)} 作答 ${esc(r.answerNum)} ${unitNames[r.answerUnit]}，數字${r.numCorrect ? '對' : '錯'}、單位${r.unitCorrect ? '對' : '錯'}（${r.secs} 秒）</p>`).join('') : '';
    const done = records.filter(r => r.event === '整題完成');
    if (!done.length) return extra || '<h3>本次所有題目</h3><p class="subtle">還沒有完成的題目。</p>';
    const rows = done.map(d => {
      const list = records.filter(r => r.cycle === d.cycle && r.shape === d.shape);
      const start = list.find(r => r.event === '整題定標') || list[0];
      const secs = Math.max(0, Math.round((new Date(d.time) - new Date(start.time)) / 1000));
      const wrong = list.filter(r => r.event === '步驟檢核' && r.correct === false);
      const counts = Object.entries(wrong.reduce((m, r) => (m[r.activity] = (m[r.activity] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]);
      const top = counts.filter(c => counts.length && c[1] === counts[0][1]);
      const most = top.length === 1 ? top[0] : top.length > 1 ? ['multi', top[0][1], top.length] : null;
      const hintCount = list.filter(r => r.event === '自動提示' || r.event === '請求提示').length;
      const refl = records.find(r => r.cycle === d.cycle && r.event === '反思與下一輪調整');
      const modeName = { self: '自己做', together: '一起做', demo: '示範', probe: '小測驗' }[d.mode] || '';
      const met = d.goal === 'any' || d.mode === 'probe' ? '—' : d.goalMet ? '✅' : '❌';
      const judge = d.selfMet ? ((d.selfMet === 'yes') === !!d.goalMet ? '準' : '不準') : '—';
      return `<tr><td>${d.shape}</td><td>${d.cycle}</td><td>${modeName}</td><td>${wrong.length}</td><td>${!most ? '—' : most[0] === 'multi' ? `${most[2]} 個步驟各 ${most[1]} 次` : (list.find(r => r.activity === Number(most[0]) && r.stepTitle) || {}).stepTitle || (d.shapeKey === type ? titles()[most[0] - 1] : '第 ' + most[0] + ' 步')}</td><td>${d.hints ?? hintCount}</td><td>${Math.floor(secs / 60)} 分 ${secs % 60} 秒</td><td>${met}</td><td>${judge}</td><td>${refl ? esc(refl.reason) : ''}${refl && refl.cause ? '；原因：' + esc((C.causes.find(c => c[0] === refl.cause) || ['', ''])[1]) : ''}</td></tr>`;
    }).join('');
    return extra + `<h3>本次所有題目</h3><div class="table-wrap"><table class="stats"><thead><tr><th>圖形</th><th>題</th><th>階段</th><th>答錯</th><th>最常卡住</th><th>提示</th><th>時間</th><th>達標</th><th>自評</th><th>學生說什麼幫助他</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  // 依最近的表現，建議老師調整支持（只建議，不自動改）
  function fadingAdvice() {
    if (window.areaResearch?.adviceOff?.()) return '';   // 第 26 版：研究期間由研究管理關閉「支持增減建議」，避免影響老師的判斷
    const done = records.filter(r => r.event === '整題完成' && r.shapeKey === type && r.mode !== 'demo' && r.mode !== 'probe');
    if (done.length < 2) return '<p class="advice">📌 再完成幾題後，這裡會依表現建議要增加或減少支持。</p>';
    const rate = d => d.steps ? d.firstTry / d.steps : 0;
    const last3 = done.slice(-3), last2 = done.slice(-2);
    if (last3.length === 3 && last3.every(d => (d.hints ?? 9) <= 1 && rate(d) >= 0.8)) return '<p class="advice good">📌 建議減少支持：最近 3 題提示都 ≤ 1 個、八成以上的步驟一次答對。可以試試「減少提示」、「3 步精簡」，或把教學階段改成「自己做」，之後用「小測驗」看能不能維持。</p>';
    if (last2.every(d => (d.hints ?? 0) >= 5 || rate(d) < 0.5)) return '<p class="advice more">📌 建議增加支持：最近 2 題提示較多或一半以上的步驟要再試。可以改成「完整引導」、「一起做」或「老師示範」，或打開方格線、一直顯示長度。</p>';
    return '<p class="advice">📌 目前的支持程度看起來合適，繼續觀察。</p>';
  }

  // 每一題的答錯、提示（次）與時間（分）折線圖，可以標出研究階段
  function chart() {
    const done = records.filter(r => r.event === '整題完成');
    if (done.length < 2) return '';
    const W = 560, H = 200, L = 40, B = 34, T = 26, n = done.length;
    const x = i => L + (n === 1 ? 0 : i * (W - L - 16) / (n - 1));
    const panel = (title, series, unit) => {
      const max = Math.max(2, ...series.flatMap(s => s.v)), y = v => T + (H - T - B) * (1 - v / max);
      const ticks = [0, Math.round(max / 2), max];
      const phases = done.map((d, i) => i > 0 && d.studyPhase !== done[i - 1].studyPhase ? `<line x1="${(x(i) + x(i - 1)) / 2}" x2="${(x(i) + x(i - 1)) / 2}" y1="${T}" y2="${H - B}" class="phase-line"/><text x="${(x(i) + x(i - 1)) / 2 + 4}" y="14" class="phase-name">${esc(d.studyPhase || '未標')}</text>` : '').join('');
      const first = done[0].studyPhase ? `<text x="${L + 4}" y="14" class="phase-name">${esc(done[0].studyPhase)}</text>` : '';
      // 直接標示線名；兩條線終點太近時錯開，避免文字重疊
      const ends = series.map(s => y(s.v.at(-1)));
      for (let k = 1; k < ends.length; k++) if (Math.abs(ends[k] - ends[k - 1]) < 14) ends[k] = ends[k - 1] - 14;
      const lines = series.map((s, si) => `<polyline fill="none" stroke="${s.c}" stroke-width="2" points="${s.v.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>${s.v.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="5" fill="${s.c}" stroke="#fff" stroke-width="2"><title>第 ${i + 1} 題（${done[i].shape}）${s.name}：${v} ${unit}</title></circle>`).join('')}<text x="${x(n - 1) + 8}" y="${ends[si] + 4}" class="direct" fill="#172b4d">${s.name}</text>`).join('');
      return `<figure class="chart"><figcaption>${title}</figcaption><svg viewBox="0 0 ${W + 60} ${H}" role="img" aria-label="${title}">
        ${ticks.map(t => `<line x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end" class="tick">${t}</text>`).join('')}
        ${done.map((d, i) => `<text x="${x(i)}" y="${H - B + 18}" text-anchor="middle" class="tick">${i + 1}</text>`).join('')}
        <text x="${(L + W) / 2}" y="${H - 4}" text-anchor="middle" class="tick">第幾題</text>${phases}${first}${lines}</svg>
        ${series.length > 1 ? `<p class="legend">${series.map(s => `<span><i style="background:${s.c}"></i>${s.name}</span>`).join('')}</p>` : ''}</figure>`;
    };
    const secs = done.map(d => d.secs ?? 0);
    return `<h3>進步曲線</h3>${panel('答錯與提示（次）', [{ name: '答錯', c: '#eb6834', v: done.map(d => d.errors || 0) }, { name: '提示', c: '#2a78d6', v: done.map(d => d.hints || 0) }], '次')}${panel('作答時間（秒）', [{ name: '秒數', c: '#2a78d6', v: secs }], '秒')}
      <p class="subtle">滑鼠移到點上可看數字。直的虛線是研究階段改變的地方。詳細數字見上面的表格與 CSV。</p>`;
  }

  // 第 25 版：學生打的字若以 = + - @ 開頭，Excel 會當成公式；前面加 ' 讓它只是文字（純數字如 -3 不動）
  const csvCell = v => { const t = String(v ?? ''); return /^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t) ? "'" + t : t; };
  const CSV_HEAD = ['時間', '圖形', '第幾題', '步驟', '事件', '是否答對', '錯在哪裡', '提示層級', '學生的選擇或內容', '支持程度', '回應方式', '解題流程', '難度', '教學階段', '研究階段', '目標', '把握', '是否達標', '自己判斷', '本題提示數', '一次答對步數', '作答秒數', '得到的章', '單元', '活動編號', '課綱代碼', '第一次動作秒數', '無效點擊次數', '活動代碼', '題目', '作答數字', '作答單位', '數字答對', '單位答對', '複習題', '自動播放', '協助層級', '計算輔助', '使用計算輔助', '請老師次數', '重做同一題', '只看示範或例題'];
  const issueName = { judge: '面積或周長', unitFirst: '先判斷單位', target: '要找什麼', count: '數格子', relation: '操作後比較', base: '點底', first: '底／第一邊', line: '選高的線', second: '高／第二邊', formula: '選算式', ab: '算式數字', total: '計算', verify: '比一比', unit: '單位', none: '' };
  function exportData() {
    const flowName = { seven: '7 步', three: '3 步', custom: '自訂' };
    const local = t => { const d = new Date(t), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };
    const rows = records.map(r => [local(r.time), r.shape, r.cycle, r.activity ? (r.stepTitle || (r.shapeKey === type ? titles()[r.activity - 1] : '') || '第 ' + r.activity + ' 步') : '', r.event,
      r.correct === undefined ? '' : r.correct ? '是' : '否', issueName[r.issue] ?? r.issue ?? '', r.hintLevel ?? '',
      r.choice ?? r.message ?? r.evidence ?? r.studentWords ?? r.source ?? '', r.support === 'faded' ? '減少提示' : '完整引導', r.response, flowName[r.flow] || r.flow, { easy: '入門', standard: '一般', challenge: '挑戰', custom: '自訂' }[r.difficulty] || r.difficulty,
      { self: '自己做', together: '一起做', demo: '老師示範', probe: '小測驗' }[r.mode] || '', r.studyPhase || '',
      r.event === '整題完成' ? ({ g0: '0 個提示', g1: '1 個提示以內', g3: '3 個提示以內', all: '每步一次答對', most: '最多 1 步再試', any: '做完就好' }[r.goal] || '') : '',
      r.event === '整題完成' || r.event === '整題定標' ? ({ low: '不太有把握', mid: '有一點把握', high: '很有把握' }[r.confidence] || '') : '',
      r.goalMet === undefined ? '' : r.goalMet ? '是' : '否', r.selfMet ? (r.selfMet === 'yes' ? '有達到' : '還沒有') : '',
      r.event === '整題完成' ? r.hints ?? '' : '', r.firstTry ?? '', r.secs ?? '', (r.badges || []).map(b => C.badges[b][1]).join('、'),
      ...(() => { const a = ACT && ACT.info(r.actId || r.shapeKey); const u = a && ACT.UNITS.find(x => x.id === a.unit); return a ? [u ? u.title : '', a.no, a.code] : ['', '', '']; })(), r.firstActionSecs ?? '', r.deadClicks ?? '',
      r.actId || '', r.prompt ?? '', r.answerNum ?? '', r.answerUnit ?? '', ...[r.numCorrect, r.unitCorrect, r.review, r.auto].map(x => x === undefined ? '' : x ? '是' : '否'),
      r.ladder ?? '', r.event === '計算輔助' ? r.aid : '', r.aidUsed === undefined ? '' : r.aidUsed ? '是' : '否', r.event === '整題完成' ? r.askTeacher ?? '' : '', ...(r.event === '整題完成' ? [r.again, r.watched].map(x => x ? '是' : '否') : ['', ''])]);
    const csv = '﻿' + [CSV_HEAD, ...rows].map(row => row.map(v => '"' + csvCell(v).replaceAll('"', '""') + '"').join(',')).join('\r\n');
    const name = `area-record_${new Date().toISOString().slice(0, 10)}_${String(Date.now()).slice(-4)}.csv`;   // 英數檔名：中文檔名在部分瀏覽器會變成沒有副檔名的 download
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    $('exportResult').innerHTML = '已經下載 CSV 檔。如果沒有看到檔案（有些平板或試用版不能下載），可以全選複製下面的內容，貼到 Excel。<textarea id="csvText" readonly style="width:100%;min-height:160px;font-size:13px"></textarea>';
    $('csvText').value = csv.replace(/^\uFEFF/, ''); $('csvText').focus(); $('csvText').select();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }

  // ---------- 第 26 版：在學生頁調整這位學生的支持（研究紀錄存網站資料庫時） ----------
  const researchOn = () => !!window.areaResearch?.serverOn?.();
  let toolInit = {};   // 打開教師觀察時的設定，用來找出這次改了哪些
  const REASONS = [['lowAccuracy', '答對率偏低'], ['manyHints', '提示用得多'], ['accurateButHints', '答對率高，但還靠提示'], ['independent', '已能獨立完成'], ['engagement', '情緒或專注'], ['taskLoad', '題量或流程負荷'], ['other', '其他']];
  const DIR = { increase: '增加支持', decrease: '減少支持', advance: '進階', maintain: '維持', load: '任務負荷', other: '其他' };
  const SAVE_ERR = { one_step_only: '減少支持一次只能調一級（例如只關掉一種方法，或示範只晚一步）。', no_change: '設定沒有改變。若要維持，請按「維持原設定」。', offline: '連不上網站，設定沒有存。', research_off: '還沒選學生代號。', teacher_required: '用班級代碼登入的平板不能調整支持設定。請老師用教師代號登入這台平板，或到教師備課頁調整。', not_your_student: '這位學生不是您班上的學生。' };
  const classSettings = () => { const c = F.settings(L()); return Object.fromEntries(['support', 'mode', 'methods', 'video', 'tryFirst', 'lessonGoal', 'flow', ...Object.keys(F.aidLabels)].filter(k => c[k] !== undefined).map(k => [k, c[k]])); };
  function researchSupport() {
    if (!researchOn() || !type) return '';
    const m = settings.methods || ['mark', 'row', 'self'], on = v => m.includes(v) ? 'checked' : '';
    return `<fieldset class="research-support"><legend>這位學生（${esc(window.areaResearch.student())}）的支持</legend>
      ${P() ? '' : `<p class="subtle">可用的方法（越上面越具體）：</p><label><input type="checkbox" id="mMark" ${on('mark')}> 逐格點數</label><label><input type="checkbox" id="mRow" ${on('row')}> 一排一排累加</label><label><input type="checkbox" id="mSelf" ${on('self')}> 自己想</label>`}
      <label>示範影片出現的時機<select id="videoWhen"><option value="always">一開始就可以看（較早）</option><option value="hint">看完提示後才可以看</option><option value="off">不提供</option></select></label>
      <label><input type="checkbox" id="tryFirstBox" ${settings.tryFirst ? 'checked' : ''}> 先試一次再看下一層提示</label>
      <label>這次做幾題<select id="goalCount"><option value="0">不限</option><option value="2">2 題</option><option value="3">3 題</option><option value="5">5 題</option><option value="8">8 題</option><option value="10">10 題</option></select></label>
      ${P() ? '' : `<label>解題流程<select id="flowSel"><option value="seven">7 步完整</option><option value="three">3 步精簡</option></select></label>`}
      ${F.aidForm(settings)}
      <label>主要理由（改設定時必填）<select id="reason"><option value="">請選擇</option>${REASONS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label>補充（60 字內，勿寫姓名）<input id="reasonNote" maxlength="60"></label>
      <p class="subtle">減少支持一次只能調一級。手動朗讀鍵、注音、字級等閱讀輔助全程保留。</p></fieldset>`;
  }
  function researchFields() {
    const out = { ...F.readAids(), video: $('videoWhen').value, tryFirst: $('tryFirstBox').checked, lessonGoal: Number($('goalCount').value) };
    if (!P()) { out.methods = [['mMark', 'mark'], ['mRow', 'row'], ['mSelf', 'self']].filter(([id]) => $(id).checked).map(x => x[1]); if (!out.methods.length) out.methods = settings.methods || ['self']; out.flow = $('flowSel').value; }
    return out;
  }
  function researchDecisions() {
    if (!researchOn() || !type) return '';
    const ids = ACT.LIST.map(a => a.id).filter(id => !lessons.map?.assigned || lessons.map.assigned.includes(id)), i = ids.indexOf(type);
    const next = ids[i + 1], prev = ids[i - 1], name = id => ACT.info(id)?.title || id;
    return `<p class="subtle">沒有要改設定時，也請記下這次的決定：</p><div class="decisions">${button('decKeep', '維持原設定', '', 'data-decision="keep"')}${next ? button('decAdvance', '進階：' + name(next), '', `data-decision="advance" data-to="${next}"`) : ''}${prev ? button('decBack', '退回：' + name(prev), '', `data-decision="back" data-to="${prev}"`) : ''}</div><p id="decisionMsg" role="status"></p>`;
  }

  $('teacher').onclick = () => {
    const flowName = settings.flow === 'three' ? '3 步精簡' : settings.flow === 'seven' ? '7 步完整' : '教師自訂';
    const voiceTip = window.speech?.advice?.() || '';   // 第 39 版：朗讀聲音不好時，提醒老師怎麼改善（學生畫面不顯示）
    $('toolBody').innerHTML = `${voiceTip ? `<p class="notice voice-tip">🔊 ${esc(voiceTip)}</p>` : ''}<p><a href="teacher.html">前往教師備課：調整難度、流程與提示</a>　<a href="seven-guide.html" target="_blank" rel="noopener">📘 教師使用手冊</a></p><p>目前方案：${flowName}。</p>
      ${type ? fadingAdvice() : ''}
      <h3>本題摘要</h3>${type ? summary() : '<p>尚未開始。</p>'}${allSummary()}${chart()}
      ${Object.keys(voices).length ? `<h3>學生的錄音（只存在這個分頁）</h3>${Object.entries(voices).map(([c, v]) => `<p>第 ${c} 題（${v.shape}，${v.secs} 秒）<audio controls src="${v.url}"></audio></p>`).join('')}` : ''}
      <h3>本次支持</h3><label>教學階段<select id="mode"><option value="self">自己做</option><option value="together">一起做（自動出現一起想的問題與第 1 層提示）</option><option value="demo">老師示範（每一步可以按「看老師做」）</option><option value="probe">小測驗（沒有提示、隨機數字，評量能否維持）</option></select></label>
      <label>研究階段（寫進紀錄與曲線圖）<select id="studyPhase"><option value="">不標示</option><option>基線期</option><option>介入期</option><option>維持期</option><option>類化期</option></select></label>
      <label>提示程度<select id="support"><option value="full">完整引導（自動顯示第一個提示）</option><option value="faded">減少提示（需要時再看，可用乘法）</option></select></label>
      <label>回應方式<select id="response"><option>自行操作</option><option>口述、教師代輸入</option><option>指選、教師代輸入</option></select></label>${researchSupport()}${button('apply', '套用本次支持')}<p id="applyMsg" class="feedback" role="alert" hidden></p>${researchDecisions()}
      <h3>教師觀察</h3><label>觀察階段<select id="observe"><option>看題、選方法</option><option>動手算</option><option>檢查、回顧</option></select></label>
      <label>支持程度<select id="level"><option>未觀察／證據不足</option><option>自己完成</option><option>一般提醒後</option><option>具體提示後</option><option>示範協助</option></select></label>
      <label>學生對小方的反應<select id="buddyReact"><option value="">未觀察</option><option>接受幫忙</option><option>忽略</option><option>覺得煩</option><option>被嚇到</option><option>主動找小方</option></select></label>
      <label>實際行為（勿填姓名）<textarea id="evidence" maxlength="300"></textarea></label>${button('saveObservation', '記下觀察')}<p id="observed" role="status"></p>
      ${settings.ai ? `${button('aiSummary', '請 AI 整理本題紀錄')}<p id="aiSummaryText" class="notice" role="status">只使用點擊次數，不傳送教師筆記。</p>` : ''}
      <p>目前 ${records.length} 筆紀錄（含其他圖形）；換圖形、重新整理都會保留，關掉這個分頁才會清除，請在課後下載。</p>${button('clearRecords', '清除本分頁紀錄（換下一位學生時）')}<p id="clearMsg" role="status"></p>${button('export', '下載 CSV', 'primary')}<p id="exportResult" role="status"></p>`;
    $('support').value = settings.support; $('response').value = response; $('mode').value = settings.mode; $('studyPhase').value = studyPhase;
    if ($('videoWhen')) { $('videoWhen').value = settings.video || 'hint'; $('goalCount').value = String(settings.lessonGoal || 0); F.bindAidPlan({ paper: supportsPaper(type), bc: window.areaResearch?.phase() === 'BC' }); if ($('flowSel')) $('flowSel').value = settings.flow === 'three' ? 'three' : 'seven'; toolInit = researchFields(); }
    $('apply').onclick = async () => {
      const R = researchOn(), msg = t => { $('applyMsg').textContent = t; $('applyMsg').hidden = !t; };
      const next = { support: $('support').value, ...(type ? { mode: $('mode').value } : {}) };
      const prevMode = settings.mode;
      if (R && type) {
        // 第 26 版：存成這位學生的個別設定，記下改前改後、時間和主要理由；方向由網站依規則歸類
        const rf = researchFields(), changes = Object.fromEntries([...Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(settings[k] ?? (k === 'mode' ? 'self' : undefined))), ...Object.entries(rf).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(toolInit[k]))]);
        if (Object.keys(changes).length) {
          if (!$('reason').value) { msg('請選這次調整的主要理由。'); return; }
          const out = await window.areaResearch.saveSettings(type, { decision: 'change', changes, reason: $('reason').value, note: $('reasonNote').value.trim(), classSettings: classSettings() });
          if (out.error) { msg(SAVE_ERR[out.error] || '沒有存成功，請再試一次。'); return; }
          log('調整支持', { activity: step(), reason: $('reason').value, changes: out.changes.map(c => `${c.field}:${c.before}→${c.after}（${DIR[c.direction] || c.direction}）`).join('；') });
        }
        response = $('response').value; studyPhase = $('studyPhase').value; settings = ownSettings();
      } else {
        settings.support = next.support; response = $('response').value; studyPhase = $('studyPhase').value;
        if (type) L().settings = { ...L().settings, support: settings.support };
        if (type && next.mode !== prevMode) { settings.mode = next.mode; L().settings = { ...L().settings, mode: settings.mode }; }
      }
      if (type && settings.mode !== prevMode) { const toProbe = settings.mode === 'probe' || prevMode === 'probe'; if (toProbe || settings.fading) { if (toProbe) { run = freshRun(); doneBase = doneAll(); } if (settings.fading || separate()) cycle++; if (!R) log('調整支持', { activity: step() }); $('tools').close(); startQuestion(); return; } }
      if (settings.support === 'full' && answers.useProduct) { answers.useProduct = false; invalidate('useProduct'); }
      if (!R) log('調整支持', { activity: step() });
      $('tools').close(); render();
    };
    document.querySelectorAll('[data-decision]').forEach(b => b.onclick = async () => {
      const msg = t => { $('decisionMsg').textContent = t; };
      if (!$('reason').value) { msg('請先選主要理由。'); return; }
      const d = b.dataset.decision, to = b.dataset.to || undefined;
      const out = await window.areaResearch.saveSettings(type, { decision: d, to, reason: $('reason').value, note: $('reasonNote').value.trim() });
      if (out.error) { msg(SAVE_ERR[out.error] || '沒有存成功，請再試一次。'); return; }
      log('支持決策', { activity: step(), decision: d, to: to || '', reason: $('reason').value });
      msg(d === 'keep' ? '已記下：維持原設定。' : d === 'advance' ? '已記下：進入下一個活動。' : '已記下：退回前一個活動。');
    });
    $('saveObservation').onclick = () => { const evidence = $('evidence').value.trim(); if (!evidence && !$('buddyReact').value && $('level').selectedIndex === 0) { $('observed').textContent = '請先勾選支持程度、小方反應，或寫下實際行為。'; return; } log('教師觀察', { activity: step(), phase: $('observe').value, level: $('level').value, buddyReact: $('buddyReact').value, evidence }); $('observed').textContent = window.areaResearch?.active() ? '已記下，會自動上傳到試算表。' : '已記下，可以下載 CSV。'; };
    if ($('aiSummary')) $('aiSummary').onclick = () => askAI('teacher', 6, $('aiSummaryText'));
    $('export').onclick = exportData;
    $('clearRecords').onclick = () => { if ($('clearRecords').dataset.confirm !== '1') { $('clearRecords').dataset.confirm = '1'; $('clearRecords').textContent = '確定清除？再按一次'; return; } resetStudent(); $('clearMsg').textContent = '已清除。下一位學生可以開始了。'; };
    $('tools').showModal();
  };
  $('closeTools').onclick = () => $('tools').close();

  $('apiSettings').onclick = () => { $('personalKey').value = ''; $('keyProvider').value = sessionProvider; $('keyError').hidden = true; $('keyStatus').textContent = sessionApiKey ? '目前使用本分頁的個人金鑰。' : '目前使用網站金鑰。'; $('keyDialog').showModal(); };
  $('closeKey').onclick = () => $('keyDialog').close();
  $('keyDialog').addEventListener('close', () => { $('personalKey').value = ''; });
  $('saveKey').onclick = () => { const key = $('personalKey').value.trim(); if (!/^sk-[^\s]{20,400}$/.test(key)) { $('keyError').textContent = '請輸入完整 API key。'; $('keyError').hidden = false; return; } sessionApiKey = key; sessionProvider = $('keyProvider').value; $('keyDialog').close(); };
  $('clearKey').onclick = () => { sessionApiKey = ''; sessionProvider = 'openai'; $('keyDialog').close(); };

  // ---------- 第 30 版：現在該按的地方發光（只亮一個；其他按鈕照常可以按） ----------
  const ACTIVE = 'button, a, input, select, textarea, label, summary, [role="button"], [data-cell], [data-tile], [data-chip], [data-x], [data-link], [tabindex]';
  function hasAnswer(root) {
    if (!root) return false;
    return [...root.querySelectorAll('input, select, textarea')].some(e => e.type === 'checkbox' || e.type === 'radio' ? e.checked : String(e.value || '').trim() !== '')
      || !!root.querySelector('[aria-pressed="true"], .filled, .ac-mark, .ln-pt, .picked, .on');
  }
  function updateGlow() {
    if (practice) return;   // 操作練習自己決定哪裡發光
    document.querySelectorAll('.glow-next').forEach(e => e.classList.remove('glow-next'));
    if (!type || separate() || settings.guide === false || tourOn || mode() === 'demo') return;
    let el = null;
    if (phase === 'solve') {
      const n = $('next'), act = [...document.querySelectorAll('.activity')].find(a => !checked.has(Number(a.dataset.stage)));
      if (n && !n.classList.contains('locked')) el = n;
      else if (act) el = hasAnswer(act.querySelector('.answer')) || hasAnswer(act.querySelector('.figure')) ? $('check') : ['.answer .options', '.answer .equation', '.answer .field', '.answer input', '.answer select', '.figure'].map(q => act.querySelector(q)).find(Boolean);
    } else el = $('start') || $('check');
    if (el) el.classList.add('glow-next');
  }
  document.addEventListener('click', e => {
    if (!type || !e.target.closest || !e.target.closest('#app')) return;
    const hit = e.target.closest(ACTIVE);
    if (hit && firstAction === null) firstAction = Math.round((Date.now() - shownAt) / 100) / 10;
    if (!hit) { deadClicks++; if (practice) practice.dead++; }
    setTimeout(updateGlow, 0);
  }, true);
  document.addEventListener('input', () => { if (type && firstAction === null) firstAction = Math.round((Date.now() - shownAt) / 100) / 10; setTimeout(updateGlow, 0); }, true);

  // ---------- 第 29 版：第一次使用的導覽（小方帶著看四個地方；每位學生一次，可以從「我卡住了」再看） ----------
  const TOUR_KEY = 'udl-tour-v29';
  const tourWho = () => window.areaResearch?.student?.() || 'device';
  function tourSeen() { try { return (JSON.parse(localStorage.getItem(TOUR_KEY) || '[]') || []).includes(tourWho()); } catch { return true; } }
  function tourMark() { try { const a = JSON.parse(localStorage.getItem(TOUR_KEY) || '[]') || []; if (!a.includes(tourWho())) a.push(tourWho()); localStorage.setItem(TOUR_KEY, JSON.stringify(a.slice(-200))); } catch { /* 略過 */ } }
  let tourOn = false;
  function maybeTour() {
    if (tourOn || !type || settings.tour === false || ['demo', 'probe'].includes(mode())) return;
    if (document.querySelector('dialog[open]') || !document.querySelector('#check') || !document.querySelector('.stuck-btn') || tourSeen()) return;
    startTour(false);
  }
  function startTour(again) {
    const work = document.querySelector('.answer .options, .answer input, .answer .field, .answer [data-choice], .figure svg');
    const stops = [
      [document.querySelector('.task-grid') || document.querySelector('h1'), '先看這裡：題目和圖都在這一塊。'],
      [work, '在這裡作答：點一點、選一選，或填數字。'],
      [$('check'), '做好了，就按「檢查」。答對了才會到下一步。'],
      [document.querySelector('.stuck-btn'), '不會的時候，按「我卡住了」。我會幫你，也可以請老師來。']
    ].filter(x => x[0]);
    if (!stops.length) return;
    tourOn = true; let i = 0;
    const box = document.createElement('div'); box.className = 'tour-box'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'false'); box.setAttribute('aria-labelledby', 'tourText');
    const spot = document.createElement('div'); spot.className = 'tour-spot'; spot.setAttribute('aria-hidden', 'true');
    document.body.append(spot, box);
    // 聚光框蓋在最上層（不改被圈的元素本身，避免黏在底部的按鈕列被遮暗）
    const place = () => { const el = stops[i][0], r = el.getBoundingClientRect(), pad = 6; Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' }); };
    window.addEventListener('scroll', place, { passive: true }); window.addEventListener('resize', place);
    log('首次導覽', { activity: step(), choice: again ? '再看一次' : '開始' });
    const end = done => {
      box.remove(); spot.remove(); window.removeEventListener('scroll', place); window.removeEventListener('resize', place); tourOn = false; setTimeout(updateGlow, 0); tourMark(); document.removeEventListener('keydown', key);
      log('首次導覽', { activity: step(), choice: done ? '看完' : `略過（看到第 ${i + 1} 個）` });
      document.querySelector('h1')?.focus({ preventScroll: true });
    };
    const key = e => { if (e.key === 'Escape') end(false); };
    document.addEventListener('keydown', key);
    const show = () => {
      const [el, text] = stops[i]; el.scrollIntoView({ block: 'center' }); place();
      const last = i === stops.length - 1;
      box.innerHTML = `<div class="tour-face" aria-hidden="true">🤖</div><div><p class="tour-count">小方帶你看 ${i + 1}／${stops.length}</p><p id="tourText" data-read data-say>${esc(text)}</p><div class="tour-actions"><button type="button" class="primary" id="tourNext">${last ? '我知道了' : '下一個 →'}</button>${last ? '' : '<button type="button" id="tourSkip">跳過</button>'}</div></div>`;
      addSayButtons(box); if (window.zhuyin && reading().zhuyin) window.zhuyin.enable(box, true);
      $('tourNext').onclick = () => { if (last) end(true); else { i++; show(); } };
      if ($('tourSkip')) $('tourSkip').onclick = () => end(false);
      $('tourNext').focus({ preventScroll: true });
      if (settings.buddyVoice !== false && settings.sound !== false && window.speechSynthesis) { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(sayFix(text)); u.lang = 'zh-TW'; u.rate = settings.rate === 'slow' ? 0.7 : 0.9; const v = pickVoice(); if (v) u.voice = v; speechSynthesis.speak(u); } catch { /* 略過 */ } }
    };
    show();
  }
  // ---------- 閱讀輔助：注音、字級、高對比（學生自己切換的會蓋過老師的預設） ----------
  // 換下一位學生：清掉上一位的紀錄、題號、逐步留空進度和閱讀輔助，從第 1 題重新開始
  function resetStudent() {
    readKey = ''; cancelAutoRead(); window.areaTutor?.newStudent();
    run = freshRun(); stageIndex = 0; paper = null; phase = 'plan'; workedSet = null; practice = null;
    records = []; saveRecords(); doneBase = 0; cycle = 1; index = 0; startedAt = 0;   // 第 28 版：新學生還沒按「開始」，重新整理不算一題
    keepProblem = false; pProblem = null; voices = {}; fadeFull = false; retryQ = false; carry = null;
    try { sessionStorage.removeItem(RUN_KEY); sessionStorage.removeItem(FADE_KEY); sessionStorage.removeItem(AID_KEY); sessionStorage.removeItem(DRAFT_KEY); sessionStorage.removeItem(OWN_KEY); } catch { /* 略過 */ }
    applyReading();
    if (type) { settings = ownSettings(); if (scheduled()) advanceLesson(); else startQuestion(); } else render();
  }
  const AID_KEY = 'area-reading-v18';
  function aidPrefs() { try { return JSON.parse(sessionStorage.getItem(AID_KEY) || '{}') || {}; } catch { return {}; } }
  function reading() { const p = aidPrefs(); return { zhuyin: p.zhuyin ?? !!settings.zhuyin, textSize: p.textSize ?? settings.textSize ?? 'normal', contrast: p.contrast ?? !!settings.contrast }; }
  function applyReading() {
    const r = reading(), root = document.documentElement;
    root.dataset.size = r.textSize; root.classList.toggle('contrast', r.contrast); root.classList.toggle('zhuyin-on', r.zhuyin); applySimple();
    if ($('aidZhuyin')) { $('aidZhuyin').setAttribute('aria-pressed', String(r.zhuyin)); $('aidSize').textContent = { normal: '字：一般', large: '字：大', xlarge: '字：特大' }[r.textSize]; $('aidContrast').setAttribute('aria-pressed', String(r.contrast)); }
    if (window.zhuyin) window.zhuyin.enable($('app'), r.zhuyin);
    try { sessionStorage.setItem('area-reading-now', JSON.stringify(r)); } catch { /* 略過 */ }   // 第 32 版：給小測驗頁沿用
  }
  // 第 29 版：精簡畫面。只在解題活動裡用（學習地圖照舊）；老師勾的項目才顯示
  function applySimple() {
    const root = document.documentElement, on = !!type && settings.simple !== false;
    root.classList.toggle('simple', on);
    root.classList.toggle('area-simple', on && settings.autoRead && ACT.pkgOf(type)?.id === 'area');
    for (const k of F.SIMPLE_ITEMS) root.classList.toggle('show-' + k, !on || (settings.simpleShow || []).includes(k));
  }
  function setAid(k, v) { const p = aidPrefs(); p[k] = v; try { sessionStorage.setItem(AID_KEY, JSON.stringify(p)); } catch { /* 略過 */ } applyReading(); if (type) log('閱讀輔助', { activity: step(), aid: k, value: String(v) }); }
  if ($('aidZhuyin')) {
    $('aidZhuyin').onclick = () => setAid('zhuyin', !reading().zhuyin);
    $('aidSize').onclick = () => setAid('textSize', { normal: 'large', large: 'xlarge', xlarge: 'normal' }[reading().textSize]);
    $('aidContrast').onclick = () => setAid('contrast', !reading().contrast);
    $('restBtn').onclick = () => openRest('student');
    $('restDialog').addEventListener('close', readWhenReady);
    $('restDone').onclick = () => { clearInterval(openRest.timer); $('restDialog').close(); if (type) log('休息結束', { activity: step() }); };
  }

  // ---------- 第 46 版：我的學習紀錄（學生自己看；老師在「現場試用紀錄 › 更多」開關） ----------
  // 只放三樣：💡 用了幾個提示、✔ 一次就答對幾步、⭐ 有沒有達到自己的目標；只和同一個活動的上一次比，不跨活動比
  const RECORD_NOTE = '後面的活動比較難，用比較多提示是正常的。';
  const bulbs = h => h == null ? '' : h === 0 ? '不用提示' : h <= 5 ? '💡'.repeat(h) : `💡×${h}`;
  const recDay = t => { const m = /^\d{4}-(\d{2})-(\d{2})/.exec(t || ''); return m ? `${+m[1]}/${+m[2]}` : ''; };
  function recordCompare(list) {
    const b = list.at(-1), a = list.at(-2);
    if (a && b && a.hints != null && b.hints != null && b.hints < a.hints) return `比上次少用 ${a.hints - b.hints} 個提示！`;
    const rate = d => d && d.steps ? (d.firstTry || 0) / d.steps : null;
    if (a && b && rate(b) != null && rate(a) != null && rate(b) > rate(a)) return '這次一次就答對的步數變多了！';
    if (b && b.goalMet) return '這次達到了自己定的目標！';
    return '每一題都是練習。會用提示，也是會學習的方法。';
  }
  let recordTurn = 0;   // 讀取中關掉對話框（Esc 或「關閉」）：資料回來也不再打開
  async function openRecord(act) {
    let d = $('myRecordDlg');
    if (!d) { d = document.createElement('dialog'); d.id = 'myRecordDlg'; d.className = 'my-record'; d.setAttribute('aria-labelledby', 'myRecordTitle'); document.body.append(d); d.addEventListener('close', () => { recordTurn++; stopRead(); }); }
    const turn = ++recordTurn;
    const paint = html => {
      if (turn !== recordTurn) return false;
      d.innerHTML = html; addSayButtons(d);
      if (window.zhuyin && reading().zhuyin) (window.zhuyin.annotate || window.zhuyin.enable)(d, true);   // 對話框在 #app 外面，另外標注音
      if (!d.open) d.showModal(); return true;
    };
    const close = '<button type="button" class="primary" data-record-close>關閉</button>';
    paint(`<h2 id="myRecordTitle">📒 我的學習紀錄</h2><p role="status">正在讀取……</p><div class="record-actions">${close}</div>`); bindRecord(d);
    log('學習紀錄', { activity: step(), action: act ? '看活動' : '打開', kind: act || '總覽' });
    const data = await window.areaResearch?.fetchRecord?.();
    if (turn !== recordTurn) return;
    const note = `<p class="subtle" data-read data-say>${RECORD_NOTE}</p>`;
    if (!data || !data.on) { paint(`<h2 id="myRecordTitle">📒 我的學習紀錄</h2><p data-read data-say>${data ? '老師還沒有打開學習紀錄。' : '現在讀不到紀錄，請稍後再試。'}</p>${note}<div class="record-actions">${close}</div>`); bindRecord(d); return; }
    const acts = data.acts || {}, title = id => { const i = ACT?.info(id) || {}; return `${i.no ? i.no + ' ' : ''}${i.title || names[id] || id}`; };
    if (act && acts[act]?.length) {
      const list = acts[act];
      paint(`<h2 id="myRecordTitle">📒 ${esc(title(act))}</h2>
        <p class="subtle" data-read data-say>這是你最近 ${list.length} 次的紀錄，左邊是比較早的。</p>
        <ol class="record-cards">${list.map((r, i) => `<li${i === list.length - 1 ? ' class="latest"' : ''}><p class="record-when">${esc(recDay(r.time))}${r.sessionNo ? `　第 ${r.sessionNo} 節` : ''}${i === list.length - 1 ? '<br>最近一次' : ''}</p>
          <div class="record-lines" data-read data-say><p>${r.hints ? `<span aria-hidden="true">${bulbs(r.hints)}</span><br>用了 ${r.hints} 個提示` : '不用提示'}</p>
          ${r.steps ? `<p>✔ 一次就答對 ${r.firstTry ?? 0}／${r.steps} 步</p>` : ''}
          <p>${r.goalMet ? '⭐ 達到自己的目標' : '☆ 還在練習目標'}</p></div></li>`).join('')}</ol>
        <p class="record-msg" data-read data-say>${esc(recordCompare(list))}</p>
        ${list.length > 2 ? '<p class="subtle" data-read data-say>卡片可以左右滑動。</p>' : ''}${note}
        <div class="record-actions"><button type="button" data-my-record="">← 看全部活動</button>${close}</div>`);
      bindRecord(d); return;
    }
    const ids = Object.keys(acts).filter(id => acts[id].length);
    const groups = [];
    for (const id of ids) { const pk = ACT?.pkgOf?.(id), g = pk ? pk.title : ''; let x = groups.find(y => y.g === g); if (!x) groups.push(x = { g, ids: [] }); x.ids.push(id); }
    const all = ids.flatMap(id => acts[id]), goals = all.filter(r => r.goalMet).length, fewer = ids.filter(id => { const l = acts[id]; return l.length > 1 && l.at(-1).hints != null && l.at(-2).hints != null && l.at(-1).hints < l.at(-2).hints; }).length;
    const head = !ids.length ? '還沒有紀錄。做完一題，這裡就會出現。' : goals ? `最近你有 ${goals} 題達到自己的目標！` : fewer ? `有 ${fewer} 個活動比上次少用提示！` : '每一題都是練習。會用提示、會檢查，都是在進步。';
    paint(`<h2 id="myRecordTitle">📒 我的學習紀錄</h2><p class="record-msg" data-read data-say>${esc(head)}</p>
      ${groups.map(x => `${x.g ? `<h3 data-read>${esc(x.g)}</h3>` : ''}<ul class="record-list">${x.ids.map(id => { const l = acts[id], r = l.at(-1);
        return `<li><button type="button" data-my-record="${esc(id)}"><span class="record-act" data-read>${esc(title(id))}</span><span class="record-sum">做過 ${l.length} 次　最近：<span aria-hidden="true">${bulbs(r.hints)}</span>${r.steps ? `　✔ ${r.firstTry ?? 0}／${r.steps}` : ''}${r.goalMet ? '　⭐' : ''}</span></button></li>`; }).join('')}</ul>`).join('')}
      ${ids.length ? '<p class="subtle" data-read data-say>點一個活動，看最近 5 次。</p>' : ''}${note}
      <div class="record-actions">${close}</div>`);
    bindRecord(d);
  }
  function bindRecord(d) { d.querySelectorAll('[data-record-close]').forEach(b => b.onclick = () => d.close()); d.querySelector('[data-my-record], [data-record-close]')?.focus(); }
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-my-record]'); if (!b) return; e.preventDefault(); openRecord(b.dataset.myRecord || ''); });

  // ---------- 學習地圖（首頁） ----------
  function mapState() {
    const m = lessons.map || {}, avail = ACT ? ACT.available() : Object.keys(names).map(id => ({ id, title: names[id], unit: 'u3', no: '' }));
    const assigned = Array.isArray(m.assigned) ? m.assigned : avail.map(a => a.id);
    const done = id => records.filter(r => r.event === '整題完成' && (r.actId || r.shapeKey) === id).length;
    // 第 28 版：先測活動（例如折線圖單元 0）：有一題沒有答錯、沒有看提示、沒有看示範就算通過；照順序時，通過才打開後面的活動
    const passed = id => records.some(r => r.event === '整題完成' && (r.actId || r.shapeKey) === id && !r.errors && !r.hints && !r.watched);
    const ok = a => a.pretest ? passed(a.id) : done(a.id) > 0;
    const order = avail.filter(a => assigned.includes(a.id));
    const lockedSet = new Set();
    if (m.sequential) order.forEach((a, i) => { if (i > 0 && !order.slice(0, i).every(ok)) lockedSet.add(a.id); });
    return { m, avail, assigned, done, passed, lockedSet };
  }
  // 第 25 版：學生直接改網址也不能跳過還沒打開的活動，或老師沒指派的活動
  function blockedByMap(id) {
    if (isTeacher || !id) return false;
    const { avail, assigned, lockedSet } = mapState();
    if (!avail.some(a => a.id === id)) return false;   // 不在地圖上的舊活動不擋
    return lockedSet.has(id) || !assigned.includes(id);
  }
  function mapView() {
    const { m, avail, assigned, done, passed, lockedSet } = mapState();
    const units = (ACT ? ACT.UNITS : [{ id: 'u3', title: '圖形', icon: '' }]).map(u => {
      const acts = avail.filter(a => a.unit === u.id && (assigned.includes(a.id) || isTeacher));
      if (!acts.length) return '';
      return `<section class="map-unit"><h2 data-read><span aria-hidden="true">${u.icon}</span> ${esc(u.title)}</h2><div class="map-cards">${acts.map(a => {
        const n = done(a.id), locked = lockedSet.has(a.id), off = !assigned.includes(a.id);
        const status = off ? '老師還沒有指派' : locked ? '🔒 先完成前面的活動' : a.pretest ? (passed(a.id) ? '✅ 先測全對，可以往下' : n ? `完成 ${n} 題，再練到全對` : '先測：全對就可以往下') : n ? `完成 ${n} 題` : '還沒開始';
        return `<a class="map-card${locked ? ' locked' : ''}${off ? ' off' : ''}" ${locked ? 'aria-disabled="true" tabindex="-1"' : ''} href="seven.html?a=${a.id}${draftQ}" data-map="${a.id}">
          <span class="map-icon" aria-hidden="true">${a.icon || ''}</span><span class="map-no">${a.no}</span><span class="map-title" data-read>${esc(a.title)}</span>
          <span class="map-stars" aria-label="完成 ${n} 題">${'⭐'.repeat(Math.min(3, n))}${'☆'.repeat(Math.max(0, 3 - n))}</span><span class="map-status">${status}</span></a>`;
      }).join('')}</div></section>`;
    }).join('');
    const rec = window.areaResearch?.recordOn?.() ? '<p class="record-entry"><button type="button" class="primary-soft" data-my-record="">📒 我的學習紀錄</button></p>' : '';
    shell('學習地圖', `<p data-read data-say>${m.sequential ? '照順序一個一個完成，完成後下一個就會打開。' : '選一個活動開始。完成一題會得到一顆星。'}</p>${rec}${units}
      ${isTeacher ? '<p class="subtle">老師看得到全部活動；學生只看得到「教師備課」裡指派的活動。灰色是還沒指派的。</p>' : ''}`);
    document.querySelectorAll('.map-card.locked').forEach(a => a.onclick = e => { e.preventDefault(); });
  }

  // ---------- 第 22 版：學習小幫手（buddy.js）只透過這些函式讀狀態、做動作 ----------
  function attachBuddy() {
    // 第 26 版第四階段：小老師小方
    window.areaTutor?.attach({ mode, phase: () => type ? phase : 'map', steps: () => current().filter(s => !isWorked(s)), passed: s => checked.has(s), title: s => titles()[s] || '', titles: () => titles().slice(0, P() ? P().steps.length : 7), tutorAsk: s => (P() && P().steps[s]?.tutorAsk ? P().steps[s].tutorAsk(ctx()) : null), kind: () => pProblem?.kind || '', rightTexts, act: () => type || '', cycle: () => cycle, log, voice: pickVoice });
    window.areaBuddy?.attach({
      settings: () => separate() ? { ...settings, buddy: false, attention: false } : window.areaResearch && !window.areaResearch.cameraAllowed() ? { ...settings, attention: false } : settings, mode, step,
      phase: () => type ? phase : 'map',
      steps: () => current().filter(s => !isWorked(s)),
      passed: s => checked.has(s), hintLevel: s => hintLevel[s] || 0, stuckOpen: s => least() || stuckOpen === s,
      busy: () => hintPending !== false || videoOpen.size > 0,
      hint: s => { if (hintLevel[s] < 3) showHint(s, true); },
      stuck: s => { if (stuckOpen === s) return; stuckOpen = s; log('我卡住了', { activity: s + 1, by: '小幫手' }); rerenderKeep(); },
      rest: () => openRest('buddy'),
      log, voice: pickVoice
    });
  }

  // 第 26 版：還沒做完這一題就離開（關分頁、換頁、平板休眠），記下停在哪裡
  let leftLogged = '';
  addEventListener('pagehide', () => {
    if (!type || !startedAt) return;
    const key = type + '|' + cycle;
    if (leftLogged === key || records.some(r => r.cycle === cycle && r.actId === type && r.event === '整題完成')) return;
    leftLogged = key;
    log('中途離開', { activity: step(), where: phase === 'plan' ? '看題' : phase === 'reflect' ? '回顧' : '解題', secs: Math.round((Date.now() - startedAt) / 1000) });
    window.areaResearch?.flush?.(true);
  });

  async function init() {
    try {
      const session = await (await fetch('/api/session', { cache: 'no-store' })).json();
      if (!session.authenticated) { return; }
      $('teacher').hidden = !session.teacher;
      if (session.test || session.student) { sessionProvider = 'deepseek'; $('apiSettings').hidden = true; }
      const draft = session.teacher && new URLSearchParams(location.search).get('draft') === '1';
      const res = await fetch(draft ? '/api/teacher/lessons' : '/api/lessons', { cache: 'no-store' }), result = await res.json();
      if (!res.ok) throw new Error(result.error || 'load_failed');
      lessons = draft ? result.draft || result.published : result.config;
      if (ACT) { ACT.use(lessons.map?.pkg || (type && ACT.pkgOf(type)?.id)); document.title = document.title.replace('四種圖形面積', ACT.pkg.title); const brand = document.querySelector('header .brand'); if (brand) brand.textContent = (ACT.pkg.id === 'area' ? '▦ ' : '📦 ') + ACT.pkg.title; }   // 第 27 版：老師選用的教材包
      isTeacher = !!session.teacher;
      lessons.activities = lessons.activities || {};
      if (P() && !lessons.activities[type]) lessons.activities[type] = {};
      loadRecords(); doneBase = doneAll();
      stageIndex = records.filter(r => r.actId === type && r.event === '整題完成' && r.mode !== 'probe' && !r.again).length;
      if (type && blockedByMap(type)) { location.replace(mapUrl()); return; }
      if (P()) { settings = ownSettings(); if (!settings.ai) $('apiSettings').hidden = true; pProblem = makeActivityProblem(); }
      else if (type) { settings = ownSettings(); orders.lines = F.shuffle(['A', 'B', 'C']); if (!settings.ai) $('apiSettings').hidden = true; if (settings.mode === 'probe') probeDims = F.randomProblem(type, settings.difficulty === 'custom' ? 'standard' : settings.difficulty); }
      attachBuddy(); applyReading();
      window.areaResearch?.init(lessons.research, { records: () => records, settings: () => ({ ...settings, mode: mode() }), independent: () => phase === 'paper', activity: () => ({ id: type || '', name: type ? nameOf() : '' }), step, log, changed: () => render(), reset: resetStudent, refresh: () => { if (type) settings = ownSettings(); }, classCode: session.classCode || '', workspace: session.workspace || '', scope: (session.workspace || '') + '/' + (session.className || '') });
      if (type) {
        settings = ownSettings(); applyReading();
        resumed = extended() ? loadRun() : loadDraft();
        if (!resumed && scheduled() && paperCount() === settings.lessonGoal) return advanceLesson();
      }
      // 第 40 版：題末對照期間重整，前一題已記錄完成，不可再次提交反思。
      if (resumed && run.pending) {
        const again = run.pending === 'retry'; delete run.pending;
        if (!again) return advanceLesson(true);
        keepProblem = true; startQuestion(); return focus();
      }
      if (resumed && phase !== 'summary') log('重新整理後接著做', { activity: extended() ? step() : page + 1 });
      render();
    } catch (error) { shell('教材暫時無法載入', `<p>${esc(error.message)}</p><a href="/">返回入口</a>`); }
  }
  init();
})();
