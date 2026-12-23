'use strict';
// 第 26 版第四階段：小老師小方（第三年 BC 階段）。依認知學徒制分三個支持階段：
// - 示範（demo）：每節每個活動的第 1 題由小方示範，每一步「看小方做」之前先請學生點選小方下一步要做什麼；
//   第 2 題起換學生自己做，小方用陪做的方式陪著。升階段只看示範題點選的正確率（連續兩節，規則不變）。
// - 陪做（guided）：學生自己解題；每到新的一步，先點選「我正在做哪一步」，答對答錯時小方說一句話。
// - 撤除（faded）：只在學生停頓或答錯時出現。
// 每題做完：小方拿出自己的正確作品，請學生對照，指出哪幾步和自己第一次做的不一樣。
// 示範的步驟、正確作品、對錯都由網站程式決定；AI 只換說法（不能有數字），失敗就用固定語句。
// 雙軌（主持人 2026-12-23）：每位學生固定用一軌，由研究管理頁設定。固定語句版不呼叫 AI；AI 提示版由 AI 說。
// 兩軌的時機、次數、位置一樣，答錯時都依錯誤類型說話（tutor-hints.js），只差這句話是誰寫的。
// 小方取代第一年小幫手的停頓提醒；支持順序：小老師小方 → 網站三層提示 → 教師提示。
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STAGE_NAME = { demo: '示範', guided: '陪做', faded: '撤除' };
  const FIXED = { right: '對了，你做得很仔細。', wrong: '再看一次圖，慢慢想。', idle: '停一下了。想想看：我在找什麼？', predict: '想一想，下一步要做什麼。', compare: '看看我們兩個哪裡一樣。' };
  const guesses = new Map();   // 示範階段：這一題每一步學生猜小方要做什麼（題末對照用）
  const misses = new Map();   // 同一題、同一步、同一種錯誤答錯了幾次：第 1 次說「去看某處」，再錯說「做一個動作」
  let api = null, root = null, lastStep = null, asked = new Set(), predicted = new Set(), idle = 0, idleSaid = false, cycleKey = '';
  let pending = null;   // 還沒回答的選擇題 {key, text, buttons, pick}：其他的話不能把選項蓋掉，不然學生會卡住
  let voice = null, waiting = 0;   // 小方正在念的那一句；排隊等題目念完的計時

  // 答過、猜過的存在這個分頁：重新整理後接著做，不重問，示範的題末對照也不缺列
  const KEEP = 'tutor-progress-v40';
  try { const d = JSON.parse(sessionStorage.getItem(KEEP)); if ([d?.asked, d?.predicted, d?.guesses].every(Array.isArray)) { asked = new Set(d.asked); predicted = new Set(d.predicted); d.guesses.forEach(g => { if (Array.isArray(g) && Array.isArray(g[1])) guesses.set(g[0], g[1]); }); (Array.isArray(d.misses) ? d.misses : []).forEach(g => { if (Array.isArray(g) && g[1] > 0) misses.set(g[0], g[1]); }); } } catch { /* 沒有就從頭 */ }
  const keep = () => { try { sessionStorage.setItem(KEEP, JSON.stringify({ asked: [...asked], predicted: [...predicted], guesses: [...guesses], misses: [...misses] })); } catch { /* 空間不足時只留本頁 */ } };
  const research = () => window.areaResearch;
  const stage = () => { const r = research(); if (!r || !api || !r.active?.() || r.phase?.() !== 'BC') return ''; return r.tutorStage?.(api.act()) || ''; };
  // 示範階段裡，這一節的第 1 題由小方示範（mode 是 demo），第 2 題起學生自己做、小方陪著（紀錄的 tutorStage 仍是 demo，mode 是 self）
  const showing = () => stage() === 'demo' && api.mode() === 'demo', trying = () => stage() === 'demo' && !showing();
  const on = () => !!stage() && api.mode() !== 'probe' && !['paper', 'summary'].includes(api.phase());

  // ---------- 畫面 ----------
  function mount() {
    if (root) return;
    root = document.createElement('aside'); root.id = 'tutor'; root.className = 'tutor'; root.setAttribute('aria-label', '小老師小方');
    root.innerHTML = `<div class="tutor-bubble" id="tutorBubble" role="status" aria-live="polite" hidden></div><button type="button" class="tutor-face" id="tutorFace" aria-label="收起或打開小方的話" aria-expanded="false">🧑‍🏫</button><p class="tutor-stage" id="tutorStage"></p>`;
    document.body.append(root);
    // 點小方的頭像：收起或打開對話框（手機上對話框會蓋住上面的按鈕時，老師可以先收起來）
    root.querySelector('#tutorFace').onclick = () => { const box = root.querySelector('#tutorBubble'); if (!box.innerHTML) return; box.hidden = !box.hidden; root.querySelector('#tutorFace').setAttribute('aria-expanded', String(!box.hidden)); };
  }
  // 解題時放在題目上方的固定位置，不蓋住作答區；學習地圖等沒有題目的畫面才浮在右下角
  function place() {
    if (!root) return;
    const body = document.querySelector('#app .surface > .body'), inline = !!body && !!api.act();
    root.classList.toggle('inline', inline);
    if (!inline) { if (root.parentNode !== document.body) document.body.append(root); }
    else if (body.previousElementSibling !== root) body.before(root);
  }
  // 依目前的螢幕寬度、字級和注音，量出 25 個字要多高，先留好位置；更長的話在框內捲動，下面的答案不會移動
  function reserve() {
    if (!root?.classList.contains('inline')) return;
    const box = root.querySelector('#tutorBubble'), p = document.createElement('p');
    p.className = 'tutor-probe'; p.setAttribute('aria-hidden', 'true'); p.textContent = '再看一次圖慢慢想，我們一起找找看哪裡不一樣喔好嗎';
    box.after(p); p.style.width = Math.max(80, box.clientWidth - 28) + 'px';
    const measure = () => { const h = p.offsetHeight; if (h && root) root.style.setProperty('--tutor-line', h + 'px'); };
    measure(); setTimeout(() => { measure(); p.remove(); }, 60);   // 注音在下一輪才加上，再量一次
  }
  function unmount() { hush(); echo(''); pending = null; clearTimeout(say.timer); root?.remove(); root = null; }
  const playing = () => window.speechSynthesis?.speaking || !!document.querySelector('[data-auto-playing]');
  function hush() { clearTimeout(waiting); if (voice) { voice = null; try { speechSynthesis.cancel(); } catch { /* 略過 */ } } }
  // 題目或示範正在念時先等它念完；等超過 wait 就只顯示文字不出聲（例如誇獎的話，晚了就不對題）
  function talk(text, wait = 30000) {
    if (!('speechSynthesis' in window)) return;
    hush(); const from = Date.now();
    const go = () => {
      if (!root) return;
      if (playing()) { if (Date.now() - from < wait) waiting = setTimeout(go, 200); return; }
      try { const u = new SpeechSynthesisUtterance(window.speech ? window.speech.fix(text) : text); u.lang = 'zh-TW'; u.rate = 0.85; const v = api?.voice?.(); if (v) u.voice = v; voice = u; u.onend = u.onerror = () => { if (voice === u) voice = null; }; speechSynthesis.speak(u); } catch { /* 略過 */ }
    };
    waiting = setTimeout(go, 50);   // 換步時題目的朗讀在同一次重畫後面才開始，讓它先念
  }
  // buttons：[[文字, 值]]；pick(值) 在學生點選後呼叫。還有選擇題沒回答時，其他的話加在選項上面
  function say(text, { buttons = [], pick = null, ttl = 6000, wait } = {}) {
    if (!on()) return;
    mount(); place(); const box = root.querySelector('#tutorBubble');
    if (buttons.length) box.style.minHeight = '';
    if (buttons.length) pending = { key: cycleKey, text, buttons, pick };
    const ask = pending;
    reserve(); const extra = ask && ask.text !== text ? text : '';   // 補充的話放在選項下面預留的位置，選項不會移動
    box.innerHTML = `<p${ask ? '' : ' class="tutor-line"'}>${esc(ask ? ask.text : text)}</p>${ask ? `<div class="tutor-actions">${ask.buttons.map(([t], i) => `<button type="button" data-tutor="${i}">${esc(t)}</button>`).join('')}</div><p class="tutor-note">${esc(extra)}</p>` : ''}`;
    box.hidden = false; root.querySelector('#tutorFace').setAttribute('aria-expanded', 'true'); clearTimeout(say.timer);
    box.querySelectorAll('[data-tutor]').forEach(b => b.onclick = () => { const v = ask.buttons[Number(b.dataset.tutor)][1]; pending = null; box.style.minHeight = box.offsetHeight + 'px'; box.hidden = true; ask.pick && ask.pick(v); });   // 選完留住高度，下面的按鈕不會突然往上跑
    echo(ask ? extra : ttl ? text : '', ttl || 6000);
    if (!ask && ttl) say.timer = setTimeout(() => { box.hidden = true; }, ttl);
    talk(extra ? extra + ask.text : text, extra ? undefined : wait);
  }
  // 學生往下捲著作答時，題目上方的對話框會捲到畫面外：同一句話在畫面下方也顯示一次（不擋點按、不移動版面）
  function echo(text, ttl) {
    clearTimeout(echo.wait); clearTimeout(echo.timer); document.getElementById('tutorEcho')?.remove(); if (!text) return;
    const from = here();
    echo.wait = setTimeout(() => {
      const box = root?.querySelector('#tutorBubble'); if (!box || box.hidden || here() !== from) return;
      const r = box.getBoundingClientRect(), bar = document.querySelector('.research-bar')?.getBoundingClientRect(), top = bar && getComputedStyle(document.querySelector('.research-bar')).position === 'sticky' ? Math.max(0, bar.bottom) : 0;
      if (r.top >= top - 1 && r.bottom <= innerHeight) return;   // 看得到就不用
      const p = document.createElement('p'); p.id = 'tutorEcho'; p.className = 'tutor-echo'; p.setAttribute('aria-hidden', 'true'); p.innerHTML = `<span class="tutor-echo-face">🧑‍🏫</span><span>${esc(text)}</span>`;
      root.append(p); echo.timer = setTimeout(() => p.remove(), ttl);
    }, 400);   // 按「檢查」後畫面會捲到回饋的地方，捲完再看
  }
  const drop = () => { echo(''); pending = null; const box = root?.querySelector('#tutorBubble'); if (box) { box.hidden = true; box.style.minHeight = ''; } };
  // 等 AI 回話的時候，學生可能已經換步、換題或換人：不是同一個地方就不說，也不記
  let turn = 0, latest = 0;   // latest：同一步先答錯再答對時，只說最後那一次的回應
  const here = () => [turn, api.act(), api.cycle(), api.phase(), api.steps().join()].join('|');
  const track = () => (research()?.tutorTrack?.() === 'ai' ? 'ai' : 'fixed');   // 沒有設定時用固定語句版
  // 固定語句版直接說；AI 提示版請 AI 說（3 秒內沒回來就用同一格的固定語句）。每一句都記下來
  async function line(event, s, extra = {}) {
    const from = here(), no = ++latest, valid = extra.valid || (() => on() && here() === from && no === latest);
    const st = trying() ? 'guided' : stage(), body = { event, stage: st, act: api.act(), ...(s !== undefined && api.title(s) ? { stepTitle: cleanTitle(api.title(s)) || undefined } : {}), ...(extra.obs ? { obs: extra.obs } : {}), ...(extra.hint ? { hint: extra.hint, again: extra.again > 1, avoid: extra.avoid } : {}) };
    let text = extra.text || FIXED[event], source = 'fixed', promptVersion = '';
    if (track() === 'ai' && (event === 'wrong' || event === 'idle')) try {   // 答對、題末對照兩軌都用固定語句：只比答錯和停頓時的提示
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 3000);
      const res = await fetch('/api/tutor/line', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store' });
      clearTimeout(t); const out = await res.json();
      if (res.ok && out.text) { text = out.text; source = out.source; promptVersion = out.promptVersion || ''; }
    } catch { /* 用固定語句 */ }
    if (!valid()) return '';
    api.log('小方語句', { activity: s === undefined ? null : s + 1, kind: event, text, source, promptVersion, tutorTrack: track(), ...(extra.hint ? { tutorHint: extra.hint, attempt: extra.again, obs: extra.obs || 'other' } : {}) });
    return text;
  }
  // 步驟名稱只送中文字、英數（伺服器也會再檢查）
  const cleanTitle = t => [...String(t)].filter(c => { const n = c.charCodeAt(0); return (n >= 0x4e00 && n <= 0x9fff) || /[0-9A-Za-z ]/.test(c); }).join('').slice(0, 16) || undefined;
  const open = () => api.steps().find(s => !api.passed(s));
  const options = s => {   // 正確的一步加上兩個別的步驟，順序打亂
    const all = (api.titles ? api.titles() : []).map((t, x) => [t, x]).filter(([t]) => t), right = all.find(([, x]) => x === s), others = all.filter(([, x]) => x !== s).sort(() => Math.random() - 0.5).slice(0, 2);
    return right ? [right, ...others].sort(() => Math.random() - 0.5) : [];
  };

  // 問句要具體：先說要做什麼或做到哪裡，再問接下來做什麼，並說要按答案。沒有寫好的活動（其他教材包）用步驟名稱
  const info = () => (window.areaTutorLines || {})[api.act()];
  const action = s => info()?.steps[s]?.[0] || api.title(s);
  const question = (who, s, next) => (s === 0 ? `${info()?.goal || ''}${who}要先做什麼？` : `${who}${info()?.steps[s - 1]?.[1] || `做完「${api.title(s - 1)}」了`}。${next}`) + '按一個答案。';

  // 學生猜以前，先藏起會說出答案的地方：這一步的名稱、老師的想法、題目區和影片按鈕。圖形留著（主持人 2026-12-23）
  function conceal() {
    document.querySelectorAll('[data-demo]').forEach(b => {
      const s = Number(b.dataset.demo), wait = !predicted.has(cycleKey + s), sec = b.closest('.activity'), h2 = sec?.querySelector(':scope > h2'), h1 = document.querySelector('#app h1');
      const box = b.closest('.answer'); if (box) box.hidden = wait;
      if (h2) h2.hidden = wait;
      else if (h1 && wait) { h1.dataset.tutorHide = String(s); h1.textContent = '猜一猜：小方要做什麼？'; }
      else if (h1?.dataset.tutorHide === String(s)) { delete h1.dataset.tutorHide; h1.textContent = api.title(s); }
    });
  }

  // ---------- 示範：先點選小方下一步要做什麼，再看小方做 ----------
  function demoPredict() {
    document.querySelectorAll('[data-demo]').forEach(b => { b.textContent = '▶ 看小方做'; });
    conceal();
    const btn = [...document.querySelectorAll('[data-demo]')].find(b => !predicted.has(cycleKey + b.dataset.demo));
    if (pending && (!btn || pending.step !== Number(btn.dataset.demo) || pending.key !== cycleKey)) drop();   // 按了「上一步」：下一步的問題先收起來，回去時再問
    if (!btn) return;
    const s = Number(btn.dataset.demo), item = api.tutorAsk?.(s), opts = item ? item.options : options(s).map(([, x]) => [action(x), x]);   // item：每一步是獨立小題的活動，改猜小方選哪個答案
    if (opts.length < 2) { predicted.add(cycleKey + s); conceal(); return; }   // 沒有選項可猜：直接給看
    btn.disabled = true; const key = cycleKey + s;
    if (pending) return;   // 重畫時選擇題還在，不重念也不重排選項
    const name = v => (item ? item.options.find(([, x]) => x === v)?.[0] || '' : action(v)), right = item ? item.right : s;
    say(item ? item.ask + '按一個答案。' : question('小方', s, '接下來要做什麼？'), { buttons: opts, pick: v => {
      predicted.add(key); const b = document.querySelector(`[data-demo="${s}"]`); if (b) b.disabled = false; conceal();
      const ok = v === right, gk = api.act() + '|' + api.cycle();
      if (!guesses.has(gk)) guesses.set(gk, []); guesses.get(gk).push({ step: s + 1, guess: name(v), answer: name(right), ok, ...(item ? { item: true } : {}) }); keep();
      api.log('小方示範選擇', { activity: s + 1, correct: ok, choice: item ? name(v) : api.title(v), answer: item ? name(right) : api.title(s), ...(item ? { kind: '猜答案' } : {}) });
      say(`${ok ? '對！' : ''}小方要${item ? `選「${name(right)}」` : name(right)}。按「看小方做」。`, { ttl: 0 });   // 留著，直到學生按下按鈕
      if (b) b.addEventListener('click', () => { const box = root?.querySelector('#tutorBubble'); if (box && !pending) box.hidden = true; }, { once: true });
    } });
    if (pending) pending.step = s;
  }
  // ---------- 陪做：每到新的一步，點選「我正在做哪一步」 ----------
  function guidedAsk() {
    const s = open(); if (s === undefined || asked.has(cycleKey + s)) return;
    if (api.tutorAsk?.(s)) { asked.add(cycleKey + s); keep(); say('換你了。往下看題目，選一個答案。', { ttl: 6000 }); return; }   // 每一步是獨立小題：沒有「哪一步」可以問
    const opts = options(s).map(([, x]) => [action(x), x]); if (opts.length < 2) return;
    const key = cycleKey + s;
    say(question('你', s, '現在要做什麼？'), { buttons: opts, pick: v => {
      asked.add(key); keep(); const ok = v === s;   // 回答了才算問過；沒回答就按「上一步」，回來時會再問
      api.log('小方陪做選擇', { activity: s + 1, correct: ok, choice: api.title(v), answer: api.title(s) });
      say(`${ok ? '對！' : `現在要${action(s)}。`}往下看，自己做做看。`, { ttl: 6000 });
    } });
  }

  // ---------- 示範階段的題末對照：學生猜的下一步和小方實際做的 ----------
  function compareDemo(cycle, after) {
    const rows = guesses.get(api.act() + '|' + cycle) || [];
    if (!rows.length) return after();
    let d = document.getElementById('tutorCompare');
    if (!d) { d = document.createElement('dialog'); d.id = 'tutorCompare'; d.className = 'research-dialog tutor-compare'; document.body.append(d); }
    const right = rows.filter(r => r.ok).length, item = rows.some(r => r.item);
    d.innerHTML = `<h2 data-say>${item ? '小方選了什麼？' : '小方做了哪些步驟？'}</h2><p data-say>${item ? '看一看，你猜的和小方選的一不一樣。' : '看一看，你猜的下一步和小方做的一不一樣。'}</p>
      <table class="study-table"><thead><tr><th>${item ? '小題' : '步驟'}</th><th>${item ? '小方選的' : '小方做的'}</th><th>你猜的</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${r.step}</td><td>${esc(r.answer)}</td><td>${esc(r.guess)}</td><td>${r.ok ? '✓ 一樣' : '不一樣'}</td></tr>`).join('')}</tbody></table>
      <div class="actions"><button type="button" id="tutorCompareDone" class="primary">好了</button></div>`;
    d.oncancel = e => e.preventDefault();
    d.querySelector('#tutorCompareDone').onclick = () => {
      api.log('題末對照', { activity: 7, cycle, kind: 'demo', steps: rows.length, correct: right === rows.length, score: right });
      guesses.delete(api.act() + '|' + cycle); keep(); d.close(); after();
      say(right === rows.length ? '你每一步都猜對了！下一題換你試試看。' : '看完了。下一題換你試試看。', { ttl: 6000 });
    };
    d.showModal();
  }
  // ---------- 題末對照：小方的正確作品和學生第一次的作答 ----------
  function compare(snapshot, after) {
    const rows = snapshot.filter(r => r.answer), diff = r => r.wrong && r.first !== r.answer;
    if (!rows.length) return after();
    let d = document.getElementById('tutorCompare');
    if (!d) { d = document.createElement('dialog'); d.id = 'tutorCompare'; d.className = 'research-dialog tutor-compare'; document.body.append(d); }
    const marked = new Set();
    d.innerHTML = `<h2 data-say>小方的作品和你的作品</h2><p data-say>看一看，哪幾步和你第一次做的不一樣？點一下不一樣的那一步。</p>
      <table class="study-table"><thead><tr><th>步驟</th><th>小方的作品</th><th>你第一次的作答</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr><td>${esc(r.title)}</td><td>${esc(r.answer)}</td><td>${esc(r.wrong ? r.first : r.answer)}</td><td><button type="button" data-diff="${i}" aria-pressed="false">不一樣</button></td></tr>`).join('')}</tbody></table>
      <div class="actions"><button type="button" id="tutorCompareDone" class="primary">好了</button></div>`;
    d.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => { const i = Number(b.dataset.diff); if (marked.has(i)) marked.delete(i); else marked.add(i); b.setAttribute('aria-pressed', String(marked.has(i))); });
    d.oncancel = e => e.preventDefault();
    d.querySelector('#tutorCompareDone').onclick = () => {
      const truth = rows.map((r, i) => diff(r) ? i : -1).filter(i => i >= 0);
      const match = truth.length === marked.size && truth.every(i => marked.has(i));
      api.log('題末對照', { activity: 7, cycle: snapshot.cycle, different: truth.map(i => rows[i].step), studentMarked: [...marked].map(i => rows[i].step), correct: match, corrected: truth.length > 0 });
      d.close(); after();
      say(match ? (truth.length ? '你找到了！那幾步你已經改對了。' : '你找得很仔細，都一樣！') : '我們再看一次：有幾步你第一次寫的和我不一樣，後來你改對了。', { ttl: 6000 });
    };
    const mark = d.dataset.turn = String(++turn);
    d.showModal(); line('compare', undefined, { valid: () => d.open && d.dataset.turn === mark }).then(t => { const p = d.querySelector('p'); if (t && p) p.textContent = t + ' 點一下不一樣的那一步。'; });
  }

  // ---------- 停頓：小方先提醒，再過一陣子才請老師提示（教師提示由老師按研究工具列的按鈕記錄） ----------
  let reading = 0;
  function tick() {
    if (!on() || api.phase() !== 'solve' || open() === undefined || document.hidden || document.querySelector('dialog[open]')) return;
    // 題目、示範或小方還在念，不算停頓（瀏覽器偶爾會一直回報「還在念」，最多等 60 秒）
    if (playing() && ++reading <= 60) return;
    if (!playing()) reading = 0;
    idle++;
    const wait = research()?.teacherWait?.() || 10;
    if (idle >= wait && !idleSaid) { idleSaid = true; const s = open(); api.log('小方停頓提醒', { activity: s + 1, idle }); if (pending) say(pending.text); else line('idle', s).then(t => t && say(t, { ttl: 6000 })); }
    if (idle >= wait * 2) research()?.cueTeacher?.(true);
  }
  ['pointerdown', 'keydown', 'input', 'touchstart'].forEach(e => document.addEventListener(e, ev => { if (root && root.contains(ev.target)) return; idle = 0; idleSaid = false; research()?.cueTeacher?.(false); }, { passive: true, capture: true }));
  setInterval(tick, 1000);

  window.areaTutor = {
    // a：mode()、phase()、steps()、passed(s)、title(s)、act()、cycle()、log(e, x)、voice()
    attach(a) { api = a; },
    stage: () => (on() ? stage() : ''),
    newQuestion() {
      if (api) { const k = api.act() + '|' + api.cycle(); for (const l of [asked, predicted]) for (const x of [...l]) if (x.startsWith(k + '|')) l.delete(x); guesses.delete(k); for (const x of [...misses.keys()]) if (x.startsWith(k + '|')) misses.delete(x); if (stage()) keep(); }   // 這一題從頭開始，重新問
      idle = 0; idleSaid = false; lastStep = null; drop(); },
    // 換學生：上一位答過、猜過的都清掉，新的學生從頭問起
    newStudent() { turn++; asked = new Set(); predicted = new Set(); guesses.clear(); misses.clear(); try { sessionStorage.removeItem(KEEP); } catch { /* 略過 */ } lastStep = null; idle = 0; idleSaid = false; hush(); drop(); },
    update() {
      if (!api || !on()) { unmount(); return; }
      mount(); place(); reserve(); root.querySelector('#tutorStage').textContent = '小老師小方・' + (trying() ? '換你試' : STAGE_NAME[stage()]);
      cycleKey = api.act() + '|' + api.cycle() + '|';
      if (api.phase() !== 'solve') { if (pending) drop(); return; }
      if (showing()) demoPredict();
      else if (stage() === 'guided' || trying()) { const s = open(); if (s !== lastStep) { lastStep = s; if (pending) drop(); guidedAsk(); } }
    },
    right(s) { if (!on() || stage() === 'faded' || showing()) return; line('right', s).then(t => t && say(t, { ttl: 3500, wait: 2500 })); },
    // r：程式的檢核結果（code、obs）。avoid：這一步正確選項的文字，AI 的話不能說出來
    wrong(s, r = {}) { if (!on() || showing()) return;
      const H = window.areaTutorHints, hint = H.find(api.act(), s, r.obs, { code: r.code, hint: r.hint, kind: api.kind?.() }), k = [api.act(), api.cycle(), s, hint].join('|'), again = (misses.get(k) || 0) + 1;
      misses.set(k, again); keep();
      line('wrong', s, { obs: r.obs, hint, again, avoid: api.rightTexts?.(s) || [], text: H.text(hint, again > 1) }).then(t => t && say(t, { ttl: 5000, wait: 2500 })); },
    // after：題末對照做完（或這一題沒有可對照的）之後要做的事，例如回學習地圖
    done(snapshot, after = () => {}) { if (!on()) return after(); const c = snapshot.cycle ?? api.cycle(), demo = showing(); if (demo) research()?.demoDone?.(api.act());   // 先記下這一題是不是示範：馬上就會換到下一題
      setTimeout(() => (demo ? compareDemo(c, after) : compare(snapshot, after)), 300); }
  };
})();
