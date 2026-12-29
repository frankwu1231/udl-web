'use strict';
// 現場試用紀錄（第 22 版）：把學生頁的紀錄加上教師代號、學生代號，自動上傳到老師的 Google 試算表（Apps Script）。
// - 上課前老師點號碼選代號（T01、T01-S03），不打姓名；姓名清單只存在這台電腦，用來擋下誤填的姓名。
// - 紀錄先放進這台電腦的上傳佇列，每做完一題、每 30 秒、離開頁面時上傳；斷線就留著，連上再補傳。
// - 老師的即時按鈕、學生每題的心情、換學生前的 3 題、每節課的教師短表，都寫進同一份試算表。
// 學生頁（seven.js）用 areaResearch.init() 交出教材設定與 log()；每筆 log() 都會經過 areaResearch.record()。
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VERSION = 'v40';
  const WHO_KEY = 'area-research-who-v22', QUEUE_KEY = 'area-research-queue-v22', NAMES_KEY = 'area-research-names-v22', SENT_KEY = 'area-research-sent-v22', LAST_KEY = 'area-research-last-v22';
  const MAX_ROWS = 40;            // 一次最多傳幾筆
  const MAX_BYTES = 30000;        // 一次最多傳多少位元組（離頁時的 keepalive 上限是 64 KB）
  const FLUSH_EVERY = 30000;
  const QUICK = [['help', '🙋 老師幫忙了'], ['wrongBuddy', '❌ 小方這次不準'], ['distracted', '😶 分心'], ['engaged', '🙂 很投入'], ['tech', '⚠️ 技術問題'], ['undetermined', '❓ 這題無法判定']];
  const SESSIONS_KEY = 'area-research-sessions-v26';
  const TEACHER_PROMPTS = [['verbal', '🗣 口語'], ['gesture', '👉 手勢'], ['model', '🧑‍🏫 示範'], ['handsOn', '🧱 實物操作'], ['takeover', '🙋 教師接手']];   // 沒有網站資料庫時，在這台電腦數節次
  const MOODS = [['great', '😀', '很好'], ['ok', '🙂', '還好'], ['meh', '😐', '普通'], ['sad', '🙁', '不好']];
  const END_QS = [
    ['fun', '今天的數學好玩嗎？', [['yes', '😀 好玩'], ['soso', '😐 還好'], ['no', '🙁 不好玩']]],
    ['buddyHelp', '小方有幫到你嗎？', [['yes', '😀 有'], ['soso', '😐 一點點'], ['no', '🙁 沒有']]],
    ['camFeel', '小方提醒你看螢幕，你覺得怎麼樣？', [['fine', '😀 還好'], ['bit', '😐 有一點煩'], ['annoyed', '🙁 很煩'], ['none', '沒有遇到']]]
  ];
  const TEACHER_QS = [
    ['engage', '學生今天投入的程度', [['5', '5 很投入'], ['4', '4'], ['3', '3'], ['2', '2'], ['1', '1 不投入']]],
    ['timing', '小方提醒的時機', [['early', '太早'], ['right', '剛好'], ['late', '太晚'], ['none', '沒有出現']]],
    ['buddyUseful', '小方的提醒對學生有幫助', [['5', '5 很有幫助'], ['4', '4'], ['3', '3'], ['2', '2'], ['1', '1 沒有幫助']]],
    ['camAccurate', '鏡頭專心提醒準不準', [['good', '很準'], ['some', '有時誤判'], ['often', '常常誤判'], ['off', '沒有使用']]],
    ['assists', '我今天需要介入幾次', [['0', '0 次'], ['1-2', '1～2 次'], ['3-5', '3～5 次'], ['6+', '6 次以上']]]
  ];

  // 第 37 版：試用後的學生問卷（第一年 ADDIE 實作與評估）。老師在試用最後一節按「🗳️ 學生問卷」開啟，
  // 一題一頁、可朗讀、跟著學生頁的注音；學生自己點，必要時老師協助。題目依手冊第 16 節 UDL 檢核、第 17 節 SRL 循環分組。
  const SURVEY_ANS = [['yes', '😀', '是'], ['bit', '😐', '有一點'], ['no', '🙁', '不是'], ['na', '🤷', '沒用過']];
  const SURVEY_AGAIN = [['yes', '😀', '想'], ['bit', '😐', '還好'], ['no', '🙁', '不想']];
  const SURVEY = [
    ['q01', '畫面上的字，你看得清楚嗎？'], ['q02', '「唸給我聽」有幫你聽懂題目嗎？'], ['q03', '注音有幫你讀題目嗎？'],
    ['q04', '你知道每一步要做什麼嗎？'], ['q05', '題目上的圖，你看得懂嗎？'],
    ['q06', '按、點、拖拉，容易做嗎？'], ['q07', '「給我提示」有幫你做下去嗎？'], ['q08', '看示範影片後，你會自己做嗎？'],
    ['q09', '答錯的時候，你知道要改哪裡嗎？'], ['q10', '卡住的時候，你會按「我卡住了」嗎？'], ['q11', '小方讓你想繼續做嗎？'],
    ['q12', '你知道「我的目標」是什麼意思嗎？'], ['q13', '做完後，你看得出自己有沒有做到嗎？'], ['q14', '蓋章和星星，你喜歡嗎？']
  ];
  const doneActs = new Map();   // 這位學生這次做過的活動（換學生時清掉）
  let cfg = null, api = null, who = null, scopeKey = '', sending = false, lastActivity = '', classCode = '', ownTeacher = '';
  const load = (store, key, fallback) => { try { const v = JSON.parse(store.getItem(key) || 'null'); return v ?? fallback; } catch { return fallback; } };
  const keep = (store, key, value) => { try { store.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  // 每個試算表網址有自己的佇列：換了網址，舊的離線紀錄不會送到新的試算表
  // 第 26 版：另有一個佇列送到網站資料庫（/api/records）；兩邊各自上傳、各自補傳
  const sheetOn = () => !!(cfg && cfg.url && cfg.key), serverOn = () => !!(cfg && cfg.server);
  const qKey = target => target === 'server' ? QUEUE_KEY + ':server' : QUEUE_KEY + ':' + (cfg ? cfg.url.split('/s/')[1] || cfg.url : '');
  const mem = { sheet: null, server: null };
  const queueOf = target => mem[target] || load(localStorage, qKey(target), []);
  const queue = () => [...(sheetOn() ? queueOf('sheet') : []), ...(serverOn() ? queueOf('server') : [])];
  const setQueueOf = (target, q) => {
    if (keep(localStorage, qKey(target), q)) { mem[target] = null; paintCount(); return; }   // 又存得進去了，就回到這台電腦的佇列
    // 這台電腦存不了（無痕模式、空間滿）：先留在這一頁，提醒老師不要關掉
    if (!mem.sheet && !mem.server) toast('這台電腦存不了紀錄，請先不要關掉這一頁，等上傳完成。');
    mem[target] = q; paintCount();
  };
  const setQueue = q => { if (sheetOn()) setQueueOf('sheet', q); };
  const rid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const pad = n => String(n).padStart(2, '0');
  const local = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const on = () => !!cfg && !!who && !who.off;

  // ---------- 擋下姓名：姓名清單只存在這台電腦 ----------
  const names = () => load(localStorage, NAMES_KEY, []).filter(n => typeof n === 'string' && n.trim().length >= 2);
  function scrub(value, hits) {
    if (typeof value === 'string') { let v = value; for (const n of names()) if (v.includes(n)) { v = v.split(n).join('○○'); hits.push(n); } return v; }
    if (Array.isArray(value)) return value.map(x => scrub(x, hits));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, hits)]));
    return value;
  }

  // ---------- 上傳佇列 ----------
  function enqueue(sheet, data) {
    if (!on()) return;
    const hits = [], row = scrub({ rid: rid(), sheet, time: local(Date.now()), version: VERSION, sessionId: who.sessionId, teacher: who.teacher, student: who.student, sessionNo: who.sessionNo ?? '', classCode: classCode || '', phase: who.phase || '', ...data }, hits);
    if (hits.length) toast('紀錄裡有學生姓名，已改成「○○」再上傳。請只寫代號。');
    push(row);
  }
  function push(row) {
    if (sheetOn()) setQueueOf('sheet', queueOf('sheet').concat(row));
    if (serverOn()) setQueueOf('server', queueOf('server').concat(row));
  }
  // 依位元組切批：最多 MAX_ROWS 筆、MAX_BYTES 位元組
  const bytes = x => new TextEncoder().encode(JSON.stringify(x)).length;
  function nextBatch(q) {
    const batch = []; let size = bytes({ key: cfg.key || '', rows: [] });
    for (const r of q) { const b = bytes(r) + 1; if (batch.length && (batch.length >= MAX_ROWS || size + b > MAX_BYTES)) break; batch.push(r); size += b; }
    return batch;
  }
  async function send(target, batch, keepalive) {
    const server = target === 'server';
    const res = server
      ? await fetch('/api/records', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rows: batch }), keepalive, cache: 'no-store' })
      : await fetch(cfg.url, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: cfg.key, rows: batch }), keepalive, cache: 'no-store', redirect: 'follow' });
    const out = await res.json();
    if (!out || !out.ok) throw new Error((server ? 'server:' : '') + (out && out.error || 'upload_failed'));
    const done = new Set(out.saved || batch.map(r => r.rid));
    setQueueOf(target, queueOf(target).filter(r => !done.has(r.rid)));
    if (!server) keep(sessionStorage, SENT_KEY, (load(sessionStorage, SENT_KEY, 0) || 0) + done.size);
  }
  // 離頁時（keepalive）只送一批；平常一批一批送到佇列空為止
  async function upload(keepalive) {
    let problem = '';
    for (const target of ['sheet', 'server']) {
      if (target === 'sheet' ? !sheetOn() : !serverOn()) continue;
      try {
        for (let i = 0; i < 50; i++) {
          const q = queueOf(target); if (!q.length) break;
          await send(target, nextBatch(q), keepalive);
          if (keepalive) break;
        }
      } catch (e) {
        problem = problem || (e && e.message === 'bad_key' ? '通行碼不對，請老師到教師備課檢查' : e && String(e.message).startsWith('server:') ? '網站資料庫上傳失敗，稍後自動再試' : '上傳失敗，稍後自動再試');
      }
    }
    paintCount(problem || undefined);
  }
  // 第 46 版：正在上傳時，等這一次傳完再回來（學習紀錄要先確定剛做完的題目上傳了沒）
  let flushing = null;
  async function flush(keepalive = false) {
    if (sending) return flushing;
    flushing = flushOnce(keepalive); return flushing;
  }
  async function flushOnce(keepalive) {
    if (!cfg || sending || !queue().length) return;
    if (!navigator.onLine) { paintCount('離線，連上網路後會補傳'); return; }
    sending = true;
    try {
      // 同時開好幾個分頁時，一次只讓一個分頁上傳
      if (navigator.locks && !keepalive) await navigator.locks.request('area-research-upload', { ifAvailable: true }, lock => lock ? upload(false) : paintCount());
      else await upload(keepalive);
    } finally { sending = false; }
  }
  setInterval(() => flush(), FLUSH_EVERY);
  addEventListener('online', () => flush());
  addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(true); });

  // ---------- 技術問題：自動記下（同一則訊息只記一次，一次最多 20 則） ----------
  const techSeen = new Set();
  function tech(kind, message) {
    const k = kind + message; if (techSeen.has(k) || techSeen.size >= 20) return; techSeen.add(k);
    enqueue('技術問題', { kind, message: String(message).slice(0, 300), page: location.pathname + location.search, browser: navigator.userAgent.slice(0, 200), online: navigator.onLine });
    // 第 26 版：也記一筆「技術中斷」到操作紀錄，分析時和「答錯」「沒作答」分開
    if (api && on() && api.activity().id) try { api.log('技術中斷', { activity: api.step(), outcome: 'tech', kind }); } catch { /* 略過 */ }
  }
  addEventListener('error', e => tech('頁面錯誤', e.message || 'error'));
  addEventListener('unhandledrejection', e => tech('頁面錯誤', (e.reason && e.reason.message) || String(e.reason)));
  addEventListener('offline', () => tech('網路', '斷線'));

  // ---------- 每一筆學生頁紀錄 ----------
  // 第 22 版小方、專心提醒、SRL、提示等都在 seven.js 的 log() 裡，這裡統一轉成試算表的列
  function record(r) {
    if (!on()) return;
    r.teacherId = who.teacher; r.studentId = who.student; r.sessionId = who.sessionId;
    if ((r.actId || r.shapeKey) && r.shape && !doneActs.has(r.actId || r.shapeKey)) doneActs.set(r.actId || r.shapeKey, r.shape);   // 第 37 版：學生問卷第 15 題用
    if (who.phase) r.studyPhase = who.phase;   // 第 26 版第四階段：研究階段以研究管理設定的為準
    const base = { activity: r.shape || '', actId: r.actId || '', cycle: r.cycle ?? '', step: r.activity ?? '', stepTitle: r.stepTitle || '', event: r.event, mode: r.mode || '', studyPhase: r.studyPhase || '' };
    if (r.event === '教師觀察' || r.event === '教師即時紀錄') enqueue('教師觀察', { ...base, kind: r.event, tag: r.tagText || '', phase: r.phase || '', level: r.level || '', buddyReact: r.buddyReact || '', note: r.evidence || r.note || '' });
    // 學生問卷：放在「學生回饋」表，類型「試用後問卷」；答案收成一欄（舊版 Apps Script 會放進「其他」欄，新版另整理成「學生問卷」表）
    if (r.event === '學生問卷') enqueue('學生回饋', { ...base, kind: '試用後問卷', answers: r.answers || '', favorite: r.favorite || '', hardest: r.hardest || '', again: r.again || '', assist: r.assist || '', note: r.note || '' });
    if (r.event === '學生心情' || r.event === '學生回饋') enqueue('學生回饋', { ...base, kind: r.event, mood: r.moodText || '', fun: r.funText || '', buddyHelp: r.buddyHelpText || '', camFeel: r.camFeelText || '' });
    if (r.event === '小幫手' && r.action === '鏡頭打不開') tech('鏡頭', r.error || '鏡頭打不開');
    // 學生自己寫的話（studentWords）只留在這台電腦給老師看，不上傳
    const { time, shape, shapeKey, actId, cycle, activity, stepTitle, event, mode, studyPhase, teacherId, studentId, sessionId, studentWords, ...rest } = r;
    // 第 40 版：獨立作答只傳教材產生的題目、數值與單位代碼，不帶輸入原文或反思。
    if (event === '獨立作答') {
      const { prompt, answerNum, answerUnit, numCorrect, unitCorrect, secs, review } = r;
      enqueue('操作紀錄', { ...base, detail: JSON.stringify({ prompt, answerNum, answerUnit, numCorrect, unitCorrect, secs, review, ...(r.aidUsed ? { aidUsed: true } : {}) }) });
      flush(); return;
    }
    enqueue('操作紀錄', { ...base, correct: r.correct === undefined ? '' : r.correct ? '是' : '否', hintLevel: r.hintLevel ?? '', action: r.action || '', detail: JSON.stringify(rest).slice(0, 1500) });
    if (r.event === '整題完成') { summary(r); const ctx = { cycle: r.cycle, shape: r.shape, shapeKey: r.shapeKey, actId: r.actId, mode: r.mode, sessionId: who.sessionId }; setTimeout(() => askMood(ctx), 600); flush(); }
  }
  // 每題摘要：這一題裡小方、專心提醒、老師幫忙各幾次
  function summary(r) {
    const all = api.records().filter(x => x.cycle === r.cycle && (x.actId || x.shapeKey) === (r.actId || r.shapeKey) && x.sessionId === who.sessionId);
    const count = (ev, actions) => all.filter(x => x.event === ev && (!actions || actions.includes(x.action || x.tag))).length;
    enqueue('每題摘要', { activity: r.shape || '', actId: r.actId || '', cycle: r.cycle, mode: r.mode || '', studyPhase: r.studyPhase || '', secs: r.secs ?? '', errors: r.errors ?? '', hints: r.hints ?? '', firstTry: r.firstTry ?? '', steps: r.steps ?? '', firstActionSecs: r.firstActionSecs ?? '', deadClicks: r.deadClicks ?? '',
      goal: r.goal || '', goalMet: r.goalMet === undefined ? '' : r.goalMet ? '是' : '否', selfMet: r.selfMet || '', confidence: r.confidence || '', badges: (r.badges || []).join('、'),
      buddyOffers: count('小幫手', ['主動問要不要幫忙', '同一步做很久']), buddyAccepted: count('小幫手', ['接受提示', '小幫手：接受']), buddyStuck: count('小幫手', ['主動打開我卡住了', '連續答錯，打開我卡住了']),
      attentionReminds: count('小幫手', ['專心提醒']), teacherHelp: count('教師即時紀錄', ['help']), buddyWrong: count('教師即時紀錄', ['wrongBuddy']), stuckPressed: count('我卡住了'), askTeacher: r.askTeacher ?? 0, again: r.again ? '是' : '否', watched: r.watched ? '是' : '否' });
  }
  // 老師這次的設定：每個活動每次上課記一筆，設定改了再記
  function settingsRow() {
    const s = api.settings(), act = api.activity();
    if (!act.id) return;
    const pick = ['mode', 'support', 'flow', 'difficulty', 'buddy', 'buddyWait', 'buddyVoice', 'attention', 'attentionSec', 'zhuyin', 'textSize', 'contrast', 'video', 'ai', 'fading', 'selfAsk', 'rest', 'simple', 'simpleShow', 'tour', 'guide', 'practice', 'lessonGoal', 'judgeFirst', 'demoFirst', 'modeLadder', 'autoRead', 'leastPrompt', 'paperLast', 'mixReview', 'calcAid'];
    const snap = Object.fromEntries(pick.map(k => [k, s[k]])), key = act.id + JSON.stringify(snap);
    if (key === lastActivity) return; lastActivity = key;
    enqueue('教師設定', { activity: act.name, actId: act.id, ...Object.fromEntries(pick.map(k => [k, typeof snap[k] === 'boolean' ? (snap[k] ? '開' : '關') : snap[k] ?? ''])), cameraConsent: who.camera ? '是' : '否' });
  }

  // ---------- 畫面 ----------
  function toast(text) {
    let t = $('researchToast'); if (!t) { t = document.createElement('p'); t.id = 'researchToast'; t.className = 'research-toast'; t.setAttribute('role', 'status'); }
    (document.querySelector('dialog[open]') || document.body).append(t);   // 有視窗開著時放進視窗裡，才不會被蓋住
    t.textContent = text; t.hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
  }
  function paintCount(note) {
    const el = $('researchCount'); if (!el) return;
    const n = queue().length;
    el.textContent = note || (n ? `還有 ${n} 筆沒上傳` : '✓ 都上傳了');
    el.classList.toggle('warn', !!note || n > 20);
  }
  // 第 30 版：上課中只留常用的（老師幫忙了、換學生、這節課結束），其他收進「更多」
  const MORE_KEY = 'research-more-v30';
  const moreOpen = () => { try { return sessionStorage.getItem(MORE_KEY) === '1'; } catch { return false; } };
  function bar() {
    let el = $('researchBar');
    if (!on()) { el?.remove(); return; }
    if (!el) { el = document.createElement('section'); el.id = 'researchBar'; el.className = 'research-bar'; el.setAttribute('aria-label', '現場試用紀錄（老師用）'); (document.querySelector('nav.aids') || document.body.firstChild).after(el); }
    el.innerHTML = `<p class="who"><b>📋 ${esc(who.student)}</b>${who.sessionNo ? `<span class="session-no">第 ${who.sessionNo} 節</span>` : ''}<span>${esc(who.device)}・${esc(who.group)}${who.camera ? '・📷 可用鏡頭' : ''}</span></p>
      <div class="quick">${QUICK.filter(([k]) => k === 'help').map(([k, t]) => `<button type="button" data-quick="${k}">${t}</button>`).join('')}</div>
      ${['B', 'BC'].includes(who.phase) ? `<div class="teacher-prompts"><span id="researchCue" class="cue" hidden>⏱ 學生停了一陣子</span><span>教師提示：</span>${TEACHER_PROMPTS.map(([k, t]) => `<button type="button" data-tp="${k}">${t}</button>`).join('')}</div>` : ''}
      <div class="ops"><button type="button" id="researchSurveyOpen">🗳️ 學生問卷</button><button type="button" id="researchNext">換學生</button><button type="button" id="researchClass">📝 這節課結束</button></div>
      <details class="more" id="researchMore"${moreOpen() ? ' open' : ''}><summary>更多（其他紀錄、小測驗、本節作廢、上傳）</summary><div class="quick">${QUICK.filter(([k]) => k !== 'help').map(([k, t]) => `<button type="button" data-quick="${k}">${t}</button>`).join('')}</div>
      <div class="ops"><span id="researchCount" class="count"></span>${serverOn() ? '<button type="button" id="researchProbe">🧪 小測驗</button>' : ''}${serverOn() && who.sessionNo ? '<button type="button" id="researchInvalid">🚫 本節作廢</button>' : ''}${serverOn() && who.recordOn !== undefined ? `<button type="button" id="researchRecord" aria-pressed="${!!who.recordOn}">📒 學生看學習紀錄：${who.recordOn ? '開' : '關'}</button>` : ''}<button type="button" id="researchFlush">立即上傳</button></div></details>`;
    $('researchMore').addEventListener('toggle', () => { try { sessionStorage.setItem(MORE_KEY, $('researchMore').open ? '1' : '0'); } catch { /* 略過 */ } });
    el.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => {
      const k = b.dataset.quick, t = QUICK.find(x => x[0] === k)[1];
      api.log('教師即時紀錄', { activity: api.step(), tag: k, tagText: t.replace(/^\S+\s/, '') });
      if (k === 'undetermined') api.log('無法判定', { activity: api.step(), outcome: 'undetermined', by: '老師' });   // 第 26 版：例如學生亂按、老師接手
      toast('已記下：' + t);
    });
    $('researchFlush').onclick = () => { paintCount('上傳中……'); flush(); };
    // 第 26 版第四階段：教師提示（層級）、實物操作、教師接手的快速紀錄
    el.querySelectorAll('[data-tp]').forEach(b => b.onclick = () => {
      const k = b.dataset.tp, t = TEACHER_PROMPTS.find(x => x[0] === k)[1];
      if (k === 'handsOn') api.log('實物操作', { activity: api.step(), by: '老師' });
      else if (k === 'takeover') api.log('教師接手', { activity: api.step() });
      else api.log('教師提示', { activity: api.step(), level: k, levelText: t.replace(/^\S+\s/, '') });
      cueTeacher(false); toast('已記下：' + t);
    });
    // 第 26 版：每節開始時的探試（另一頁，沒有提示與小方；做完回到這裡）
    if ($('researchProbe')) $('researchProbe').onclick = async () => { await flush(); location.href = 'probe.html'; };
    if ($('researchInvalid')) $('researchInvalid').onclick = () => invalidSession();
    if ($('researchRecord')) $('researchRecord').onclick = () => recordSwitch(!who.recordOn);
    $('researchSurveyOpen').onclick = () => survey();
    $('researchNext').onclick = () => endStudent();
    $('researchClass').onclick = () => classEnd();
    paintCount();
  }
  function dialog(id, html) {
    let d = $(id); if (!d) { d = document.createElement('dialog'); d.id = id; d.className = 'research-dialog'; document.body.append(d); }
    delete d.dataset.busy; d.innerHTML = html; if (!d.open) d.showModal(); return d;
  }
  const pickRow = (name, items, cur) => `<div class="pick" role="radiogroup" data-pick="${name}">${items.map(([v, t]) => `<button type="button" role="radio" data-v="${esc(v)}" aria-checked="${cur === v}">${esc(t)}</button>`).join('')}</div>`;
  function bindPicks(d, state) {
    d.querySelectorAll('[data-pick]').forEach(g => g.querySelectorAll('[data-v]').forEach(b => b.onclick = () => {
      if (d.dataset.busy) return;   // 第 46 版：開始本節處理中不能改選項
      state[g.dataset.pick] = b.dataset.v; g.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
    }));
  }

  // 第 29 版：本節作廢（設備當機、學生身體不適等）。原始紀錄保留，但不算進應有方向、支持階段和跨節摘要；不能復原
  const INVALID_REASONS = [['device', '設備或網路問題'], ['unwell', '學生身體不適或情緒'], ['interrupted', '課程中斷'], ['other', '其他']];
  function invalidSession() {
    const st = {}, no = who.sessionNo;
    const d = dialog('researchInvalidDlg', `<h2>🚫 本節作廢（${esc(who.student)} 第 ${no} 節）</h2>
      <p>作廢後，這一節的紀錄照樣保留，但不算進應有方向、支持階段和跨節摘要。作廢以後不能復原。</p>
      <h3>原因</h3>${pickRow('reason', INVALID_REASONS, '')}
      <label for="researchInvalidNote">補充（60 字以內，請勿寫學生姓名）</label><input id="researchInvalidNote" maxlength="60">
      <p id="researchInvalidMsg" class="msg" role="status"></p>
      <div class="actions"><button type="button" id="researchInvalidSave" class="primary">確定作廢</button><button type="button" id="researchInvalidBack">取消</button></div>`);
    bindPicks(d, st);
    $('researchInvalidBack').onclick = () => d.close();
    $('researchInvalidSave').onclick = async () => {
      const msg = $('researchInvalidMsg'), note = $('researchInvalidNote').value.replace(/[<>]/g, '').trim();
      if (!st.reason) { msg.textContent = '請先選原因。'; return; }
      let res; try { res = await fetch('/api/sessions/invalidate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ student: who.student, no, reason: st.reason, note }), cache: 'no-store' }); } catch { res = null; }
      const err = res && !res.ok ? (await res.json().catch(() => ({}))).error : '';
      if (!res) { msg.textContent = '連不上網站，請稍後再試。'; return; }
      if (err === 'teacher_required') { msg.textContent = '用班級代碼登入的平板不能作廢，請用教師代號登入，或到教師備課頁處理。'; return; }
      if (err === 'already_invalid') { msg.textContent = '這一節已經作廢過了。'; return; }
      if (!res.ok) { msg.textContent = '沒有作廢成功，請稍後再試。'; return; }
      who.invalid = [...new Set([...(who.invalid || []), no])]; keep(sessionStorage, WHO_KEY, who);   // 第 46 版：學習紀錄不算這一節
      api.log('本節作廢', { reason: st.reason, note: INVALID_REASONS.find(x => x[0] === st.reason)[1], by: '老師' });
      d.close(); toast(`已把第 ${no} 節作廢。`);
    };
  }

  // ---------- 第 46 版：學生自己的學習紀錄（學習地圖「📒 我的學習紀錄」） ----------
  // 開關依學生代號存在網站資料庫：沒設定過時，有研究階段或做過探試的學生預設關閉，其他預設打開。
  // 第 46 版：開始本節時讀的幾個請求都有逾時，伺服器一直不回應時畫面不會卡住（逾時就和連不上一樣：設定用預設值；節次一定要伺服器給，拿不到就請老師重按）
  // 計時包含讀完回應內容；逾時丟出 AbortError；內容壞掉也丟錯，交給各請求原本的錯誤處理
  const timed = async (url, opts = {}, ms = 6000) => {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try { const res = await fetch(url, { cache: 'no-store', ...opts, signal: ctl.signal }), out = await res.json(); return { ok: res.ok, status: res.status, json: async () => out }; } finally { clearTimeout(t); }
  };
  async function loadRecord(student) {
    if (!serverOn()) return null;
    try { const res = await timed('/api/my-record?student=' + encodeURIComponent(student)); const out = await res.json(); return res.ok ? out : null; } catch { return null; }
  }
  // w：發出請求時的那一位；回來時已經換人就不改（上一位晚到的回應不能動到下一位）
  function keepRecordState(out, w = who) {
    if (!who || who.off || w !== who) return;
    // 讀不到（例如重新登入後綁定失效、離線）：先把學生頁的入口藏起來，免得按了打不開
    if (!out) { if (who.recordOn === undefined) return; const was = who.recordOn; delete who.recordOn; keep(sessionStorage, WHO_KEY, who); bar(); if (was) api.changed(); return; }
    const was = who.recordOn; who.recordOn = !!out.on; who.recordStudy = !!out.study; keep(sessionStorage, WHO_KEY, who);
    if (was !== who.recordOn) bar();
    if (!!was !== who.recordOn) api.changed();   // 學生畫面只在開關真的變了才重畫
  }
  // 學生打開紀錄時：先把還沒上傳的傳上去，再讀；還在佇列裡的每題摘要也併進來（剛做完的那一題不會漏掉）
  async function fetchRecord() {
    if (!on() || !serverOn() || !who.recordOn) return null;
    await flush();
    const w = who, out = await loadRecord(w.student); if (w !== who) return null;
    if (!out) { keepRecordState(null, w); return null; }
    keepRecordState(out, w); if (!out.on) return out;
    const acts = out.acts || {}, num = v => v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v));
    const seen = new Set(Object.values(acts).flat().map(r => r.id)), voided = new Set([...(who.invalid || []), ...(out.invalid || [])]);
    for (const r of queueOf('server')) {
      // 已經在伺服器的（同一個 rid）、作廢節次的、示範與探試都不併進來
      if (r.sheet !== '每題摘要' || r.student !== who.student || !r.actId || r.mode === 'demo' || r.mode === 'probe' || seen.has(r.rid) || voided.has(r.sessionNo)) continue;
      seen.add(r.rid);
      (acts[r.actId] = acts[r.actId] || []).push({ id: r.rid, time: String(r.time || '').slice(0, 19), sessionNo: r.sessionNo || null, hints: num(r.hints), firstTry: num(r.firstTry), steps: num(r.steps), goalMet: r.goalMet === '是' && r.watched !== '是' });
    }
    for (const k of Object.keys(acts)) acts[k] = acts[k].map((r, i) => [r, i]).sort(([a, i], [b, j]) => a.time < b.time ? -1 : a.time > b.time ? 1 : i - j).map(([r]) => r).slice(-5);   // 用到秒的時間排序；同一秒照原本順序
    const { invalid, ...rest } = out; return { ...rest, acts };
  }
  // 解除綁定：最多送 3 次，每次最多等 3 秒（逾時就中止那次請求）；下一位「開始本節」前先等它結束，避免晚回來的解除清掉下一位的綁定。
  // 3 次都失敗也沒關係：下一位開始本節時，伺服器會發新的綁定蓋掉舊的。
  let unbinding = null;
  function unbindRecord() {
    const once = async () => {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 3000);
      try { const res = await fetch('/api/my-record/unbind', { method: 'POST', cache: 'no-store', signal: ctl.signal }); return res.ok; } catch { return false; } finally { clearTimeout(t); }
    };
    unbinding = (async () => { for (let i = 0; i < 3; i++) { if (await once()) return true; await new Promise(r => setTimeout(r, 800)); } toast('沒有解除上一位學生的學習紀錄連結；下一位開始本節時會自動換掉。'); return false; })().finally(() => { unbinding = null; });
    return unbinding;
  }
  async function recordSwitch(turnOn, confirmed = false) {
    if (turnOn && who.recordStudy && !confirmed) {
      const d = dialog('researchRecordDlg', `<h2>📒 打開「${esc(who.student)}」的學習紀錄？</h2>
        <p>這位學生有研究階段${who.phase ? `（目前：${esc(who.phase)}）` : ''}或做過探試。讓學生看到自己的進步是一種新的回饋，實驗進行中打開可能影響結果。維持期結束後再打開比較安全。</p>
        <p class="msg" id="researchRecordMsg" role="status"></p>
        <div class="actions"><button type="button" id="researchRecordYes">確定打開（會記進設定變更）</button><button type="button" id="researchRecordNo" class="primary">先不要</button></div>`);
      $('researchRecordNo').onclick = () => d.close();
      $('researchRecordYes').onclick = async () => { const err = await recordSwitch(true, true); if (err) $('researchRecordMsg').textContent = err; else d.close(); };
      return '';
    }
    let res; try { res = await fetch('/api/my-record', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ student: who.student, on: turnOn, sessionNo: who.sessionNo ?? null, ...(confirmed ? { confirm: true } : {}) }), cache: 'no-store' }); } catch { res = null; }
    const err = res && !res.ok ? (await res.json().catch(() => ({}))).error : '';
    if (err === 'in_study' && !confirmed) { who.recordStudy = true; keep(sessionStorage, WHO_KEY, who); return recordSwitch(true); }   // 這節開始後才設了研究階段：改成先確認
    const text = !res ? '連不上網站，請稍後再試。' : err === 'teacher_required' ? '用班級代碼登入的平板不能改，請用教師代號登入，或請主持人在研究管理頁設定。' : err === 'in_study' ? '這位學生在研究中，要先確認才能打開。' : !res.ok ? '沒有存成功，請稍後再試。' : '';
    if (text) { toast(text); return text; }
    who.recordOn = turnOn; keep(sessionStorage, WHO_KEY, who);
    api.log('學習紀錄開關', { kind: turnOn ? '開' : '關', by: '老師' });
    toast(turnOn ? '學生現在可以在學習地圖看自己的學習紀錄。' : '已關閉學生的學習紀錄。');
    bar(); api.changed(); return '';
  }

  // ---------- 第 26 版：節次與學生個別設定（存在網站資料庫） ----------
  // 伺服器給的正式節次也記在這台電腦（只用試算表、沒有網站資料庫時，本機節次從它往後編）
  function syncLocalNo(student, no) { const all = load(localStorage, SESSIONS_KEY, {}) || {}, k = scopeKey + '|' + student; if ((all[k] || 0) < no) { all[k] = no; keep(localStorage, SESSIONS_KEY, all); } }
  async function startSession(student, device) {
    if (unbinding) await unbinding;
    if (serverOn()) {
      // 用網站資料庫時，一定要拿到伺服器的正式節次才開始：逾時、連不上、回應不對都請老師再按一次（最多多一個空節次），
      // 不改用這台電腦的節次，免得和之後的正式節次重號（兩堂課被算成同一節）
      try { const res = await timed('/api/sessions/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ student, device }) }, 8000); const out = await res.json(); if (res.ok && Number.isInteger(out.no) && out.no > 0) { syncLocalNo(student, out.no); return out.no; } if (res.status === 403) return null; return 'retry'; } catch (e) { return e?.name === 'AbortError' ? 'slow' : 'retry'; }
    }
    const all = load(localStorage, SESSIONS_KEY, {}) || {}, k = scopeKey + '|' + student;
    all[k] = (all[k] || 0) + 1; keep(localStorage, SESSIONS_KEY, all);
    return all[k];
  }
  async function loadOverrides(student) {
    if (!serverOn()) return {};
    try { const res = await timed('/api/student-settings?student=' + encodeURIComponent(student)); const out = await res.json(); return res.ok && out.overrides && typeof out.overrides === 'object' ? out.overrides : {}; } catch { return {}; }
  }
  // 老師調整這位學生的支持：要選主要理由；方向（增加／減少／進階／維持／任務負荷）由網站依規則歸類
  async function saveSettings(act, body) {
    if (!on() || !serverOn()) return { error: 'research_off' };
    try {
      const res = await fetch('/api/student-settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ student: who.student, act, sessionNo: who.sessionNo ?? null, ...body }), cache: 'no-store' });
      const out = await res.json();
      if (!res.ok) return { error: out.error || 'save_failed' };
      if (out.settings) { who.overrides = { ...(who.overrides || {}), [act]: out.settings }; keep(sessionStorage, WHO_KEY, who); }
      return out;
    } catch { return { error: 'offline' }; }
  }

  // ---------- 第 26 版第四階段：研究階段與小老師小方的支持階段 ----------
  async function loadPhase(student) {
    if (!serverOn()) return { phase: '' };
    try { const res = await timed('/api/study/phase?student=' + encodeURIComponent(student)); const out = await res.json(); return res.ok ? out : { phase: '' }; } catch { return { phase: '' }; }
  }
  const tutorLoading = new Set();
  async function ensureTutor(act) {
    if (!on() || who.phase !== 'BC' || !act || (who.tutor && who.tutor[act]) || tutorLoading.has(act) || !who.sessionNo) return;
    tutorLoading.add(act);
    try {
      const res = await fetch(`/api/tutor/stage?student=${encodeURIComponent(who.student)}&act=${encodeURIComponent(act)}&sessionNo=${who.sessionNo}`, { cache: 'no-store' }), out = await res.json();
      if (!res.ok || !on()) return;
      who.tutor = { ...(who.tutor || {}), [act]: out.stage }; keep(sessionStorage, WHO_KEY, who);
      if (out.nextActivity) { api.log('支持階段提示', { activity: api.step(), kind: '進入下一個活動' }); toast('撤除階段已連續達標：可以進入下一個核心活動（老師決定）。'); }
      if (out.handsOn) { api.log('支持階段提示', { activity: api.step(), kind: '加入實物操作' }); toast('示範階段連續多節低於標準：請依固定程序加入實物操作，並按「🧱 實物操作」記錄。'); }
      api.refresh?.(); api.changed();
    } catch { /* 下次再試 */ } finally { tutorLoading.delete(act); }
  }
  // B、BC：關閉「問 AI」與 AI 反思；BC：小老師小方取代小幫手，示範階段用老師示範模式
  function phasePatch(act) {
    if (!on() || !['B', 'BC'].includes(who.phase)) return null;
    const patch = { ai: false };
    if (who.phase === 'BC') { patch.buddy = false; if (who.tutor && who.tutor[act] === 'demo') patch.mode = who.tutorDemo?.[act] ? 'self' : 'demo'; }   // 示範階段：每節每個活動先由小方示範 1 題，之後學生自己做（主持人 2026-12-23）
    return patch;
  }
  // 這一節這個活動已經看小方示範過一題：下一題起學生自己做。存在 who 裡，重新整理後不必再看一次；「開始本節」重新算
  function demoDone(act) { if (!on() || !act) return; who.tutorDemo = { ...(who.tutorDemo || {}), [act]: true }; keep(sessionStorage, WHO_KEY, who); }
  function cueTeacher(show) { const c = $('researchCue'); if (c) c.hidden = !show; }
  // A 基線期、維持期：網站只做探試
  function phaseGate() {
    if (!on() || !['A', 'maintain'].includes(who.phase)) return;
    const d = dialog('researchPhaseOnly', `<h2>這個階段只做小測驗</h2><p>${esc(who.student)} 目前在「${who.phase === 'A' ? 'A 基線期' : '維持期'}」，網站只做探試，不進行教學。</p>
      <div class="actions"><button type="button" id="researchGoProbe" class="primary">開始小測驗</button><button type="button" id="researchGateNext">換學生</button><button type="button" id="researchGateEnd">這節課結束</button></div>`);
    d.oncancel = e => e.preventDefault();
    $('researchGoProbe').onclick = async () => { await flush(); location.href = 'probe.html'; };
    $('researchGateNext').onclick = () => { d.close(); endStudent(); };
    $('researchGateEnd').onclick = () => { d.close(); classEnd(); };
  }

  // 上課前：老師點號碼選代號（不用打字），也可以選「老師自己試用」不記錄
  function chooseWho() {
    const t = Math.max(1, Math.min(12, cfg.teachers || 4)), n = Math.max(1, Math.min(20, cfg.students || 6));
    const last = load(sessionStorage, LAST_KEY, {}) || {};   // 記住上一位的教師代號、裝置、上課形式；鏡頭同意每位學生都要重選
    const st = { teacher: ownTeacher || last.teacher || '', num: '', device: last.device || '平板', group: last.group || '一對一', camera: '' };
    const d = dialog('researchWho', `<h2>📋 現場試用：請老師選代號</h2>
      <p class="subtle">只用代號，不寫姓名。代號和姓名的對照請老師自己保存。</p>
      <h3>教師代號</h3>${pickRow('teacher', ownTeacher ? [[ownTeacher, ownTeacher]] : Array.from({ length: t }, (_, i) => { const c = 'T' + pad(i + 1); return [c, c]; }), st.teacher)}
      <h3>學生號碼</h3>${pickRow('num', Array.from({ length: n }, (_, i) => [pad(i + 1), String(i + 1)]), '')}
      <h3>使用的裝置</h3>${pickRow('device', [['平板', '平板'], ['電腦', '電腦'], ['手機', '手機']], st.device)}
      <h3>上課形式</h3>${pickRow('group', [['一對一', '一對一'], ['小組', '小組'], ['全班', '全班']], st.group)}
      <h3>家長同意使用鏡頭嗎？</h3>${pickRow('camera', [['yes', '同意'], ['no', '不同意或不確定']], '')}
      <details class="names"${names().length ? '' : ' open'}><summary>擋下誤填的姓名（只存在這台電腦，不會上傳）</summary><label for="researchNames">一行一個姓名或暱稱：</label><textarea id="researchNames" rows="4">${esc(names().join('\n'))}</textarea></details>
      <p id="researchWhyNot" class="feedback" role="alert" hidden></p>
      <div class="actions"><button type="button" id="researchStart" class="primary">開始本節</button><button type="button" id="researchSkip">老師自己試用（不記錄）</button></div>`);
    bindPicks(d, st);
    const saveNames = () => keep(localStorage, NAMES_KEY, $('researchNames').value.split(/\r?\n/).map(x => x.trim()).filter(Boolean));
    d.oncancel = e => e.preventDefault();   // 一定要選一個，避免沒有代號的紀錄
    $('researchStart').onclick = async () => {
      const miss = [['teacher', '教師代號'], ['num', '學生號碼'], ['camera', '鏡頭同意']].filter(([k]) => !st[k]).map(x => x[1]);
      if (miss.length) { $('researchWhyNot').textContent = '請選：' + miss.join('、'); $('researchWhyNot').hidden = false; return; }
      saveNames();
      const student = `${st.teacher}-S${st.num}`, now = new Date();
      who = { teacher: st.teacher, student, device: st.device, group: st.group, camera: st.camera === 'yes', sessionId: `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${student}-${Math.random().toString(36).slice(2, 6)}`, startedAt: Date.now(), scope: scopeKey };
      // 開始的這段時間鎖住兩個按鈕；每次等完都確認還是這一位（避免中途切換造成狀態互相蓋掉）
      const mine = who, still = () => who === mine;
      const lock = busy => { if (busy) d.dataset.busy = '1'; else delete d.dataset.busy; d.querySelectorAll('#researchStart, #researchSkip, [data-pick] [data-v]').forEach(b => { b.disabled = busy; }); };
      lock(true);
      try {
      who.sessionNo = await startSession(student, st.device);   // 第 26 版：「開始本節」，這位學生的第幾節
      if (!still()) return;
      if (who.sessionNo === 'slow' || who.sessionNo === 'retry') { const why = who.sessionNo === 'slow' ? '網路太慢' : '連不上網站'; who = null; lock(false); $('researchWhyNot').textContent = `${why}，這一節還沒開始。請等網路好了再按一次「開始本節」（先用「老師自己試用」不會記錄）。`; $('researchWhyNot').hidden = false; return; }
      if (who.sessionNo === null) { who = null; lock(false); $('researchWhyNot').textContent = '這個代號不是這個班級的學生，請選這位老師的代號。'; $('researchWhyNot').hidden = false; return; }
      const ov = await loadOverrides(student); if (!still()) return; who.overrides = ov;
      const rec = await loadRecord(student); if (!still()) return; who.recordOn = !!rec?.on; who.recordStudy = !!rec?.study; if (!rec) delete who.recordOn;
      const ph = await loadPhase(student); if (!still()) return; who.phase = ph.phase || ''; who.tutorTrack = ph.tutorTrack || ''; who.teacherWait = ph.teacherWait || 10; who.adviceOff = ph.showAdvice === 0; who.tutor = {}; who.tutorDemo = {};
      keep(sessionStorage, WHO_KEY, who); keep(sessionStorage, LAST_KEY, { teacher: who.teacher, device: who.device, group: who.group });
      enqueue('場次', { kind: '開始', device: who.device, group: who.group, cameraConsent: who.camera ? '是' : '否', hasCamera: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), browser: navigator.userAgent.slice(0, 200), screen: `${screen.width}x${screen.height}` });
      lock(false); d.close(); lastActivity = ''; window.areaBuddy?.newStudent(); bar(); api.reset?.(); api.refresh?.(); settingsRow(); api.changed(); flush();
      phaseGate(); ensureTutor(api.activity().id);
      } catch (e) {   // 沒預料到的錯誤：放開按鈕讓老師重來
        if (still()) { who = null; lock(false); $('researchWhyNot').textContent = '沒有開始成功，請再按一次「開始本節」。'; $('researchWhyNot').hidden = false; }
        console.warn(e);
      }
    };
    $('researchSkip').onclick = () => { saveNames(); who = { off: true, scope: scopeKey }; keep(sessionStorage, WHO_KEY, who); d.close(); window.areaBuddy?.newStudent(); bar(); api.changed(); };
  }

  // 每做完一題：學生選一個表情（可以跳過）
  // ctx：完成那一題的題號與活動（心情晚一點才問，那時題號已經換了）；有其他視窗開著就等一下再問，最多等 30 秒
  function askMood(ctx, tries = 0) {
    if (!on() || who.sessionId !== ctx.sessionId) return;
    if (api.independent?.() || document.querySelector('dialog[open]')) { if (tries < 20) setTimeout(() => askMood(ctx, tries + 1), 1500); return; }
    const d = dialog('researchMood', `<h2 data-say>這一題，你覺得怎麼樣？</h2><div class="moods">${MOODS.map(([v, e, t]) => `<button type="button" data-mood="${v}"><span aria-hidden="true">${e}</span>${t}</button>`).join('')}</div><button type="button" id="researchMoodSkip" class="skip">跳過</button>`);
    d.querySelectorAll('[data-mood]').forEach(b => b.onclick = () => { const m = MOODS.find(x => x[0] === b.dataset.mood); api.log('學生心情', { activity: 7, cycle: ctx.cycle, shape: ctx.shape, shapeKey: ctx.shapeKey, actId: ctx.actId, mode: ctx.mode, mood: m[0], moodText: m[1] + ' ' + m[2] }); d.close(); toast('謝謝你！'); });
    $('researchMoodSkip').onclick = () => d.close();
  }
  // ---------- 第 37 版：試用後的學生問卷 ----------
  // 朗讀：zh-TW 語音，唸題目和選項；學生頁開了注音，問卷也加注音
  function sayText(text) {
    try { if (!('speechSynthesis' in window)) return; speechSynthesis.cancel(); const sp = window.speech; const u = new SpeechSynthesisUtterance(sp ? sp.fix(text) : text); u.lang = 'zh-TW'; u.rate = 0.85; const v = sp?.voice(); if (v) u.voice = v; speechSynthesis.speak(u); } catch { /* 略過 */ }
  }
  // 這位學生這次做過的活動（第 15 題用）：從學生頁紀錄裡完成或做過的題目找
  function doneActivities() {
    const seen = new Map(doneActs);
    for (const r of api.records()) { const id = r.actId || r.shapeKey; if (id && r.shape && !seen.has(id)) seen.set(id, r.shape); }
    const cur = api.activity(); if (cur.id && !seen.has(cur.id)) seen.set(cur.id, cur.name || cur.id);
    return [...seen].slice(0, 8);
  }
  function survey() {
    if (!on()) return;
    window.areaBuddy?.pauseCamera?.();
    const acts = doneActivities(), st = { i: 0, a: {} };
    const pages = [...SURVEY.map(([k, q]) => ({ k, q, items: SURVEY_ANS })),
      ...(acts.length > 1 ? [{ k: 'favorite', q: '這些活動，你最喜歡哪一個？', items: acts.map(([id, n]) => [id, '🧩', n]) }, { k: 'hardest', q: '這些活動，哪一個最難？', items: acts.map(([id, n]) => [id, '🧩', n]) }] : []),
      { k: 'again', q: '你還想用這個網站學數學嗎？', items: SURVEY_AGAIN }];
    const total = pages.length;
    const zhuyinOn = () => document.documentElement.classList.contains('zhuyin-on');
    const finish = () => {
      const d = dialog('researchSurvey', `<h2 data-survey-say>問完了，謝謝你！</h2><p class="subtle">以下由老師填寫（請勿寫學生姓名）</p>
        <h3>作答時老師的協助</h3>${pickRow('assist', [['none', '學生自己點'], ['read', '老師唸題'], ['point', '學生用指的，老師代點'], ['explain', '老師另外解釋題意']], st.a.assist || '')}
        <label for="researchSurveyNote">學生說的原因或補充（例如：為什麼最難、哪裡不喜歡）</label><textarea id="researchSurveyNote" rows="3" maxlength="500"></textarea>
        <div class="actions"><button type="button" id="researchSurveySave" class="primary">送出</button><button type="button" id="researchSurveyBack">回上一題</button><button type="button" id="researchSurveyQuit">不送出，關掉</button></div>`);
      d.oncancel = e => e.preventDefault();
      const pick = {}; bindPicks(d, pick);
      $('researchSurveyBack').onclick = () => { st.i = total - 1; show(); };
      $('researchSurveyQuit').onclick = () => { d.close(); api.changed(); };
      $('researchSurveySave').onclick = () => {
        const label = (k, v) => { const p = pages.find(x => x.k === k); const it = p && p.items.find(x => x[0] === v); return it ? it[2] : ''; };
        const answers = SURVEY.map(([k], n) => `${n + 1}=${st.a[k] ? label(k, st.a[k]) : '略'}`).join(';');
        api.log('學生問卷', { activity: api.step(), answers, favorite: st.a.favorite ? label('favorite', st.a.favorite) : '', hardest: st.a.hardest ? label('hardest', st.a.hardest) : '', again: st.a.again ? label('again', st.a.again) : '',
          assist: { none: '學生自己點', read: '老師唸題', point: '學生用指的，老師代點', explain: '老師另外解釋題意' }[pick.assist] || '', note: $('researchSurveyNote').value.trim() });
        flush(); d.close(); toast('問卷已送出，謝謝！'); api.changed();
      };
    };
    const show = () => {
      if (st.i >= total) { finish(); return; }
      const p = pages[st.i];
      const d = dialog('researchSurvey', `<p class="survey-progress">第 ${st.i + 1}／${total} 題</p>
        <h2 class="survey-q"><span data-survey-say>${esc(p.q)}</span> <button type="button" class="say" id="researchSurveySay" aria-label="唸題目">🔊</button></h2>
        <div class="moods survey-ans${p.items.length === 3 ? ' three' : ''}">${p.items.map(([v, e, t]) => `<button type="button" data-ans="${esc(v)}" aria-pressed="${st.a[p.k] === v}"><span aria-hidden="true">${e}</span>${esc(t)}</button>`).join('')}</div>
        <div class="actions">${st.i ? '<button type="button" id="researchSurveyPrev">⬅ 上一題</button>' : ''}<button type="button" id="researchSurveySkip">跳過這題</button><button type="button" id="researchSurveyQuit">老師：先關掉</button></div>`);
      d.oncancel = e => e.preventDefault();
      if (window.zhuyin) window.zhuyin.enable(d, zhuyinOn());
      const read = () => sayText(p.q + '。' + p.items.map(x => x[2]).join('、'));
      $('researchSurveySay').onclick = read; read();
      d.querySelectorAll('[data-ans]').forEach(b => b.onclick = () => {
        st.a[p.k] = b.dataset.ans; d.querySelectorAll('[data-ans]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        setTimeout(() => { if (pages[st.i] === p) { st.i++; show(); } }, 350);
      });
      $('researchSurveySkip').onclick = () => { delete st.a[p.k]; st.i++; show(); };
      if (st.i) $('researchSurveyPrev').onclick = () => { st.i--; show(); };
      $('researchSurveyQuit').onclick = () => { try { speechSynthesis.cancel(); } catch { /* 略過 */ } d.close(); api.changed(); };
    };
    show();
  }
  // 結束這位學生的場次：先關鏡頭、清掉同意，再做下一件事
  function closeStudent() {
    if (!on()) return;
    enqueue('場次', { kind: '結束', minutes: Math.round((Date.now() - who.startedAt) / 60000) }); flush();
    who = null; doneActs.clear(); try { sessionStorage.removeItem(WHO_KEY); } catch { /* 略過 */ }
    if (serverOn()) unbindRecord();   // 第 46 版：這位學生結束了，解除平板和他的學習紀錄綁定（下一位開始本節前會等它完成）
    window.areaBuddy?.newStudent(); bar(); api.changed();
  }
  // 換學生前：學生回答 3 題（可以跳過），上傳後讓老師選下一位；then：之後要做的事（預設是選下一位）
  function endStudent(then = chooseWho, last = false) {
    const st = {};
    const qs = END_QS.filter(([k]) => k !== 'camFeel' || who.camera);
    window.areaBuddy?.pauseCamera?.();   // 問問題時就先關鏡頭；按「回去」會再打開，換人時才清掉同意
    const go = last ? '' : '，換下一位';
    const d = dialog('researchEnd', `<h2>做完了！回答 ${qs.length} 個問題</h2>${qs.map(([k, q, items]) => `<h3 data-say>${q}</h3>${pickRow(k, items, '')}`).join('')}
      <div class="actions"><button type="button" id="researchEndSave" class="primary">送出${go}</button><button type="button" id="researchEndSkip">跳過問題${go}</button><button type="button" id="researchEndBack">還沒做完，回去</button></div>`);
    d.oncancel = e => e.preventDefault();   // 不讓 Esc 關掉，場次才不會停在一半
    bindPicks(d, st);
    const next = () => { d.close(); closeStudent(); then(); };
    $('researchEndSave').onclick = () => {
      const text = k => { const q = END_QS.find(x => x[0] === k); return st[k] ? q[2].find(x => x[0] === st[k])[1] : ''; };
      if (Object.keys(st).length) api.log('學生回饋', { activity: api.step(), fun: st.fun || '', funText: text('fun'), buddyHelp: st.buddyHelp || '', buddyHelpText: text('buddyHelp'), camFeel: st.camFeel || '', camFeelText: text('camFeel') });
      next();
    };
    $('researchEndSkip').onclick = next;
    $('researchEndBack').onclick = () => { d.close(); api.changed(); };
  }
  // 每節課結束：最後一位學生先回答問題、結束場次，再請老師填短表
  function classEnd() { const teacher = who.teacher; endStudent(() => teacherForm(teacher), true); }
  function teacherForm(teacher) {
    const st = {};
    const d = dialog('researchTeacher', `<h2>📝 這節課的教師回饋（${esc(teacher)}）</h2>${TEACHER_QS.map(([k, q, items]) => `<h3>${q}</h3>${pickRow(k, items, '')}`).join('')}
      <label for="researchFix">今天最需要改的地方（請勿寫學生姓名）</label><textarea id="researchFix" rows="3" maxlength="500"></textarea>
      <div class="actions"><button type="button" id="researchTeacherSave" class="primary">送出</button><button type="button" id="researchTeacherBack">不填，結束</button></div>`);
    d.oncancel = e => e.preventDefault();
    bindPicks(d, st);
    $('researchTeacherSave').onclick = () => {
      const text = k => { const q = TEACHER_QS.find(x => x[0] === k); return st[k] ? q[2].find(x => x[0] === st[k])[1] : ''; };
      // 這時學生的場次已經結束，教師回饋只帶教師代號
      const hits = [], row = scrub({ rid: rid(), sheet: '教師回饋', time: local(Date.now()), version: VERSION, sessionId: '', teacher, student: '', ...Object.fromEntries(TEACHER_QS.map(([k]) => [k, text(k)])), fix: $('researchFix').value.trim() }, hits);
      if (hits.length) toast('紀錄裡有學生姓名，已改成「○○」再上傳。請只寫代號。');
      push(row); flush(); d.close(); classDone();
    };
    $('researchTeacherBack').onclick = () => { d.close(); classDone(); };
  }
  // 下課：顯示上傳狀態，等老師按「下一節課」才選代號
  function classDone() {
    const d = dialog('researchDone', `<h2>這節課結束了，謝謝老師！</h2><p id="researchDoneCount" class="count"></p><p class="subtle">看到「✓ 都上傳了」再關掉這一頁。</p>
      <div class="actions"><button type="button" id="researchDoneUpload">立即上傳</button><button type="button" id="researchDoneNext" class="primary">下一節課：選代號</button></div>`);
    d.oncancel = e => e.preventDefault();
    const paint = () => { const n = queue().length; const el = $('researchDoneCount'); if (el) el.textContent = n ? `還有 ${n} 筆沒上傳` : '✓ 都上傳了'; };
    paint(); const timer = setInterval(paint, 1000);
    $('researchDoneUpload').onclick = () => flush().then(paint);
    $('researchDoneNext').onclick = () => { clearInterval(timer); d.close(); chooseWho(); };
  }

  window.areaResearch = {
    // a：records()、settings()、activity()、step()、log(e, x)、changed()（代號或鏡頭同意改了，請學生頁重畫）、reset()（換學生，清掉上一位的進度）
    init(config, a) {
      api = a; classCode = a.classCode || ''; ownTeacher = /^T(0[1-9]|1[0-2])$/.test(a.workspace || '') ? a.workspace : '';   // 用教師代號或他的班級代碼登入：只能選這位老師
      if (!config || !((config.url && config.key) || config.server)) return;
      cfg = config; who = load(sessionStorage, WHO_KEY, null);
      // 第 25 版：代號只在同一個班級、同一個試用表單用；換班級或換表單就重選（不沿用上一班的代號與鏡頭同意）
      const scope = (cfg.url || 'server') + '|' + (a.scope || '');
      if (who && who.scope !== scope) { who = null; try { sessionStorage.removeItem(WHO_KEY); } catch { /* 略過 */ } }
      scopeKey = scope;
      if (!who) chooseWho(); else { bar(); settingsRow(); phaseGate(); ensureTutor(a.activity().id); if (serverOn()) { const w = who; loadOverrides(w.student).then(o => { if (who === w && !who.off) { who.overrides = o; keep(sessionStorage, WHO_KEY, who); api.refresh?.(); api.changed(); } }); if (!w.off) loadRecord(w.student).then(out => keepRecordState(out, w)); } }
      flush();
    },
    record,
    page() { if (on()) { settingsRow(); ensureTutor(api.activity().id); } },
    cameraAllowed: () => !cfg || !!(who && (who.off || who.camera)),   // 試用時：選好代號、家長同意才開鏡頭
    active: on,
    // 第 26 版：學生個別設定、節次、存到網站資料庫
    serverOn: () => on() && serverOn(),
    overrides: act => (on() && who.overrides && who.overrides[act]) || null,
    sessionNo: () => (on() ? who.sessionNo ?? null : null),
    student: () => (on() ? who.student : ''),
    saveSettings,
    // 第 46 版：學生自己的學習紀錄
    recordOn: () => !!(on() && serverOn() && who.recordOn), fetchRecord,
    // 第 26 版第四階段
    phase: () => (on() ? who.phase || '' : ''), teacherWait: () => (on() ? who.teacherWait || 10 : 10),
    tutorStage: act => (on() && who.tutor ? who.tutor[act] || '' : ''), phasePatch, demoDone, tutorTrack: () => (on() ? who.tutorTrack || '' : ''), cueTeacher, adviceOff: () => on() && !!who.adviceOff,
    // 測試與教師說明用
    flush, pending: () => queue().length, VERSION, survey
  };
})();
