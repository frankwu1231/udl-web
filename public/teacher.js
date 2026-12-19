'use strict';
// 教師備課頁（第 22 版：學習小幫手、現場試用紀錄；第 19 版：學習地圖與指派；每個活動可個別設定）
(() => {
  const $ = id => document.getElementById(id);
  const F = window.learningFlow, C = window.lessonContent, A = window.areaActs;
  const SHAPES = ['rectangle', 'square', 'triangle', 'parallelogram'];
  const names = { rectangle: '長方形', square: '正方形', triangle: '三角形', parallelogram: '平行四邊形' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let config = null, activeShape = 'rectangle', testWorkspace = false, published = null;
  const VIDEO_MAX = 30 * 1000 * 1000;
  const videoSrc = async id => window.areaVideoSrc ? window.areaVideoSrc(id) : '/api/videos/' + id;
  const isP = id => !!(A && A.get(id));
  const titleOf = id => names[id] || (A.info(id) || {}).title || id;
  const sec = id => isP(id) ? (config.activities[id] = config.activities[id] || { settings: F.settings({}) }) : config[id];
  const stepTitles = id => isP(id) ? A.get(id).steps.map(s => s.title) : C.titles(id);

  const guide = `<details class="guide"><summary>📘 第一次上課：教師示範建議</summary><ol>
    <li>先在上方「學習地圖與指派」選課綱路徑，或自己勾選要指派的活動。可以設定「依序完成才解鎖」。</li>
    <li>帶學生完整做一題，邊做邊說：「先看題目 → 動手 → 檢查」。指出底部的「✔ 檢查」「下一步」與每一步的「💡 給我提示」。</li>
    <li>示範答錯一次：讓學生看到提示會一層一層變多（共 3 層），第 2 層會在圖上閃爍。</li>
    <li>建議順序（自我調整策略發展）：「老師示範」→「一起做」→「自己做」→「小測驗」。上課時可在學生頁的「教師觀察」切換。</li>
    <li>完整說明請看 <a href="seven-guide.html" target="_blank" rel="noopener">📘 教師使用手冊</a>。</li></ol></details>`;

  // ---------- 第 30 版：快速上課（三件事）與建議設定 ----------
  const SHARED_KEYS = ['simple', 'simpleShow', 'zhuyin', 'textSize', 'contrast', 'rate'];
  // 全部教材包的全部活動（共用設定和建議設定要套用到每一包，不只目前這一包）；還沒有設定的活動先建立
  const everySection = () => { const seen = new Set(SHAPES), out = SHAPES.map(k => config[k]);
    for (const p of Object.values(A.packages)) for (const a of p.activities) if (!seen.has(a.id) && isP(a.id) && A.get(a.id)) { seen.add(a.id); out.push(sec(a.id)); }
    return out; };
  const allSections = () => [...SHAPES.map(k => config[k]), ...A.available().filter(a => isP(a.id)).map(a => sec(a.id))];
  function currentProfile() { const ids = allSections().map(x => x.settings?.profile || ''); return ids.every(v => v && v === ids[0]) ? ids[0] : ''; }
  function changedCount(id) { return new Set(allSections().flatMap(x => F.profileDiff(x.settings || {}, id))).size; }
  function applyProfile(id) {
    collect(); const P = F.PROFILES[id];
    for (const k of SHAPES) { const st = config[k].settings; Object.assign(st, P.settings, { profile: id }); if (P.settings.difficulty) F.preset(k, P.settings.difficulty).forEach((v, i) => Object.assign(config[k].problems[i], v)); }
    for (const x of everySection().slice(SHAPES.length)) Object.assign(x.settings, P.settings, { profile: id });   // 第 31 版：每一個教材包都套用
    draw(); drawQuick(`✓ 已套用「${P.name}」到全部活動。記得按「發布給學生」。`);
  }
  function drawQuick(note = '') {
    const box = $('quickSection'), cur = currentProfile(), n = cur ? changedCount(cur) : 0;
    box.innerHTML = `<h2>🚀 快速上課 <a class="help" href="seven-guide.html#start" target="_blank" rel="noopener" title="看手冊：第一次上課">？</a></h2>
      <ol class="quick-steps"><li><b>選教材和路徑</b>：在下面的「學習地圖與指派」選一條路徑。</li>
      <li><b>套用建議設定</b>（按一下就套用到全部活動，之後還可以在進階設定微調）：
        <div class="profile-cards">${Object.entries(F.PROFILES).map(([k, p]) => `<button type="button" class="profile-card${cur === k ? ' on' : ''}" data-profile="${k}" aria-pressed="${cur === k}"><b>${esc(p.name)}</b><span>${esc(p.note)}</span></button>`).join('')}</div>
        <p class="subtle" role="status">${cur ? `目前：${esc(F.PROFILES[cur].name)}${n ? `（改過 ${n} 項）　<button type="button" id="profileReset">回到建議設定</button>` : '（沒有改過）'}` : '目前：自訂設定（還沒有套用建議設定，或各活動不一樣）'}</p></li>
      <li><b>發布，給學生班級代碼</b>：<button type="button" id="quickPublish" class="primary">發布給學生</button>　再到「班級代碼」建立代碼或 QR code。</li></ol>
      <p class="msg" role="status">${esc(note)}</p><p><button type="button" id="wizardOpen">❓ 第一次使用說明</button>　<a href="quick-start.html" target="_blank" rel="noopener">🖨 教師快速上手卡</a>　<a href="student-card.html" target="_blank" rel="noopener">🖨 學生畫面說明卡</a></p>`;
    box.querySelectorAll('[data-profile]').forEach(b => b.onclick = () => applyProfile(b.dataset.profile));
    if ($('profileReset')) $('profileReset').onclick = () => applyProfile(cur);
    $('quickPublish').onclick = async () => { if (await save('published')) drawQuick('✓ 已發布。學生重新開啟學生頁就會看到。'); };
    $('wizardOpen').onclick = () => wizard(true);
  }
  // 第一次登入的 3 步說明（每個帳號一次，可以再叫出來）
  const WIZ_KEY = 'udl-teacher-wizard-v30';
  function wizard(again) {
    try { if (!again && localStorage.getItem(WIZ_KEY)) return; localStorage.setItem(WIZ_KEY, '1'); } catch { if (!again) return; }
    const steps = [['mapSection', '第 1 步：選教材和路徑', '在「學習地圖與指派」選一條課綱路徑（或自己勾活動），學生的學習地圖就只會出現這些活動。'],
      ['quickSection', '第 2 步：套用建議設定', '依學生的需要按一個建議設定，會套用到全部活動。之後想微調，再打開「進階設定」。'],
      ['classSection', '第 3 步：發布、給班級代碼', '按「發布給學生」，再建立班級代碼，按「放大給學生掃」讓平板掃 QR code。']];
    let i = 0; const d = document.createElement('dialog'); d.className = 'wizard';
    const show = () => { const [id, t, b] = steps[i]; document.querySelectorAll('.wiz-hl').forEach(e => e.classList.remove('wiz-hl')); $(id)?.classList.add('wiz-hl'); $(id)?.scrollIntoView({ block: 'center' });
      d.innerHTML = `<p class="subtle">第一次使用說明 ${i + 1}／3</p><h2>${t}</h2><p>${b}</p><div class="actions"><button type="button" class="primary" id="wizNext">${i < 2 ? '下一步 →' : '開始備課'}</button>${i < 2 ? '<button type="button" id="wizSkip">略過</button>' : ''}</div>`;
      $('wizNext').onclick = () => { if (i < 2) { i++; show(); } else d.close(); }; if ($('wizSkip')) $('wizSkip').onclick = () => d.close(); $('wizNext').focus(); };
    d.onclose = () => { document.querySelectorAll('.wiz-hl').forEach(e => e.classList.remove('wiz-hl')); d.remove(); };
    document.body.append(d); show(); d.show();
  }
  // 每個設定區旁邊放「？」，直接連到手冊那一節
  const HELP = { 'sec-target': 'settings', 'sec-support': 'modes', 'sec-simple': 'lesson', 'sec-buddy': 'lesson', 'sec-aids': 'aids', 'sec-video': 'video', 'sec-hints': 'settings' };
  function addHelp() { for (const [id, a] of Object.entries(HELP)) { const h = $(id); if (h && !h.querySelector('.help')) h.insertAdjacentHTML('beforeend', ` <a class="help" href="seven-guide.html#${a}" target="_blank" rel="noopener" title="看手冊這一節">？</a>`); } }
  // 導覽列點到進階設定裡的區塊時，自動打開進階設定
  // 進階設定打開或摺起來，下次照樣（每台裝置各自記）
  const ADV_KEY = 'udl-teacher-advanced-v30';
  function rememberAdvanced() { const d = $('advanced'); if (!d) return; try { d.open = localStorage.getItem(ADV_KEY) === '1'; } catch { /* 略過 */ } d.addEventListener('toggle', () => { try { localStorage.setItem(ADV_KEY, d.open ? '1' : '0'); } catch { /* 略過 */ } }); }
  document.addEventListener('click', e => { const a = e.target.closest?.('.tnav a'); if (!a) return; const t = document.querySelector(a.getAttribute('href')); if (t && t.closest('#advanced')) $('advanced').open = true; });

  // ---------- 學習地圖與指派 ----------
  function drawMap() {
    const m = config.map, avail = A.available();
    $('mapSection').innerHTML = `<h2>🗺️ 學習地圖與指派</h2>
      ${Object.keys(A.packages).length > 1 ? `<div class="path-buttons" role="group" aria-label="教材">教材：${Object.values(A.packages).map(p => `<button type="button" data-pkg="${p.id}" aria-pressed="${A.pkg.id === p.id}">${esc(p.title)}</button>`).join('')}</div>` : ''}
      <p class="subtle">學生的學習地圖只會出現勾選的活動。可以先選一個課綱路徑，再依 IEP 增減（減量、分解）。</p>
      <div class="path-buttons">${Object.entries(A.PATHS).map(([k, p]) => `<button type="button" data-path="${k}" aria-pressed="${m.path === k}">${p.title}</button>`).join('')}</div>
      <label class="check"><input id="sequential" type="checkbox" ${m.sequential ? 'checked' : ''}>依序完成才解鎖（前一個活動完成一題，下一個才打開）</label>
      ${A.UNITS.map(u => { const acts = avail.filter(a => a.unit === u.id); if (!acts.length) return ''; return `<fieldset class="map-assign"><legend>${u.icon} ${esc(u.title)}　<span class="subtle">${u.code}</span></legend>
        ${acts.map(a => `<div class="assign-row"><label class="check"><input type="checkbox" data-assign="${a.id}" ${m.assigned.includes(a.id) ? 'checked' : ''}><b>${a.no}</b> ${esc(a.title)} <span class="code">${a.code}</span></label><button type="button" class="small" data-edit="${a.id}">⚙ 設定</button></div>`).join('')}</fieldset>`; }).join('')}
      <p id="mapCount" class="subtle"></p>`;
    const count = () => { $('mapCount').textContent = `已指派 ${config.map.assigned.length} 個活動。記得按「儲存草稿」或「發布給學生」。`; };
    count();
    document.querySelectorAll('[data-path]').forEach(b => b.onclick = () => {
      const ids = A.PATHS[b.dataset.path].ids; config.map.path = b.dataset.path;
      config.map.assigned = A.LIST.map(a => a.id).filter(id => ids.includes(id));
      drawMap(); $('status').textContent = `已套用「${A.PATHS[b.dataset.path].title}」，可以再自己增減。`;
    });
    // 換教材：學習地圖換成那個教材包的全部活動（之後再用課綱路徑或勾選增減）
    document.querySelectorAll('[data-pkg]').forEach(b => b.onclick = () => {
      if (b.dataset.pkg === A.pkg.id) return;
      // 每個教材包各自記住指派和路徑（map.others），切回來時還原
      collect(); const m = config.map, others = m.others = m.others || {};
      others[A.pkg.id] = { assigned: m.assigned, path: m.path || 'all' };
      A.use(b.dataset.pkg); const back = others[b.dataset.pkg]; delete others[b.dataset.pkg];
      m.pkg = b.dataset.pkg; m.path = back ? back.path : 'all'; m.assigned = back ? back.assigned : A.LIST.map(a => a.id);
      if (!Object.keys(others).length) delete m.others;
      for (const a of A.available()) if (isP(a.id)) sec(a.id);
      drawMap(); buildSelect(); if ($('shape').options.length) { $('shape').value = $('shape').options[0].value; draw(); } drawQuick();
      $('status').textContent = `已換成「${A.pkg.title}」，記得按「儲存草稿」或「發布給學生」。`;
    });
    $('sequential').onchange = () => { config.map.sequential = $('sequential').checked; count(); };
    document.querySelectorAll('[data-assign]').forEach(c => c.onchange = () => {
      const id = c.dataset.assign, set = new Set(config.map.assigned);
      if (c.checked) set.add(id); else set.delete(id);
      config.map.assigned = A.LIST.map(a => a.id).filter(x => set.has(x)); config.map.path = 'custom';
      document.querySelectorAll('[data-path]').forEach(b => b.setAttribute('aria-pressed', 'false')); count();
    });
    document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { collect(); $('shape').value = b.dataset.edit; draw(); $('sec-target').scrollIntoView({ behavior: 'smooth' }); });
  }

  // ---------- 第 22 版：現場試用紀錄（Google 試算表） ----------
  function drawResearch() {
    const r = config.research = config.research || { url: '', key: '', teachers: 4, students: 6 };
    $('researchSection').innerHTML = `<h2>📋 現場試用紀錄</h2>
      <p class="subtle">開啟後，學生頁一開始會請老師點選教師代號和學生號碼，再按「開始本節」，網站自動編這位學生的第幾節。紀錄只用代號，斷線時先存在學生的電腦，連上再補傳。</p>
      <label class="check"><input type="checkbox" id="researchServer" ${r.server ? 'checked' : ''}> 紀錄存進網站資料庫（研究用：節次、學生個別設定、設定變更的理由都需要這一項）</label>
      <h3>也上傳到 Google 試算表（可不填）</h3><p class="subtle">部署方法見 research 資料夾的「部署說明」。不填網址就只存網站資料庫。</p>
      <label>Apps Script 網頁應用程式網址<input id="researchUrl" type="url" placeholder="https://script.google.com/macros/s/……/exec" value="${esc(r.url)}"></label>
      <label>通行碼（和 Apps Script 裡設定的一樣，4～40 字）<input id="researchKey" maxlength="40" autocomplete="off" value="${esc(r.key)}"></label>
      <div class="field-grid"><label>教師人數<input id="researchTeachers" type="number" min="1" max="12" value="${r.teachers || 4}"></label><label>每位老師最多幾位學生<input id="researchStudents" type="number" min="1" max="20" value="${r.students || 6}"></label></div>
      <p class="subtle">要勾上面的「紀錄存進網站資料庫」，或填好試算表網址和通行碼，學生頁才會出現選代號畫面。用教師代號（T01～T12）或他的班級代碼登入時，學生頁只列這位老師自己的代號。</p>
      <button type="button" id="researchPing">測試連線</button><p id="researchPingMsg" class="subtle" role="status"></p>`;
    $('researchServer').onchange = () => { r.server = $('researchServer').checked; };
    const read = () => { r.url = $('researchUrl').value.trim(); r.key = $('researchKey').value.trim(); r.teachers = Math.max(1, Math.min(12, Number($('researchTeachers').value) || 4)); r.students = Math.max(1, Math.min(20, Number($('researchStudents').value) || 6)); };
    ['researchUrl', 'researchKey', 'researchTeachers', 'researchStudents'].forEach(id => $(id).oninput = read);
    $('researchPing').onclick = async () => {
      read(); const msg = $('researchPingMsg');
      if (!r.url) { msg.textContent = '請先貼上網址。'; return; }
      // 網址格式不對就不送，避免把通行碼送到錯的網站
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{10,200}\/exec$/.test(r.url)) { msg.textContent = '網址要是 https://script.google.com/macros/s/……/exec，請重新複製「網頁應用程式網址」。'; return; }
      msg.textContent = '連線中……';
      try { const out = await (await fetch(r.url, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: r.key, ping: true }) })).json(); msg.textContent = out.ok ? `✓ 連線成功：${out.spreadsheet || '試算表'}。記得按「發布給學生」。` : out.error === 'bad_key' ? '通行碼不對。' : '連線失敗：' + (out.error || ''); }
      catch { msg.textContent = '連不上。請確認網址、部署時「誰可以存取」選「所有人」。'; }
    };
  }

  // ---------- 第 26 版：研究紀錄（網站資料庫）：每位學生的節次、紀錄筆數、設定變更與理由 ----------
  const DIRECTION = { increase: '增加支持', decrease: '減少支持', advance: '進階', maintain: '維持', load: '任務負荷', other: '其他' };
  const REASON = { lowAccuracy: '答對率偏低', manyHints: '提示用得多', accurateButHints: '答對率高，但還靠提示', independent: '已能獨立完成', engagement: '情緒或專注', taskLoad: '題量或流程負荷', other: '其他' };
  const FIELD = { ...F.aidLabels, support: '提示程度', mode: '教學階段', methods: '可用方法', video: '示範影片時機', tryFirst: '先試一次', lessonGoal: '題數', flow: '解題流程', _decision: '決定' };
  const csvSafe = v => { const t = String(v ?? ''); return /^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t) ? "'" + t : t; };
  const toCsv = rows => '﻿' + rows.map(r => r.map(v => '"' + csvSafe(v).replaceAll('"', '""') + '"').join(',')).join('\r\n');
  function download(name, text, box) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 120000);
    if (box) { box.innerHTML = '若沒有自動下載，可全選複製下面的內容貼到 Excel：<textarea readonly class="csv-copy"></textarea>'; box.querySelector('textarea').value = text.replace(/^﻿/, ''); }
  }
  const actName = id => (A.info(id) ? `${A.info(id).no} ${A.info(id).title}` : id || '');
  const showValue = v => { try { const x = JSON.parse(v); return Array.isArray(x) ? x.join('、') : x === true ? '開' : x === false ? '關' : x === null ? '（班級設定）' : String(x); } catch { return v || ''; } };
  async function drawStudyData() {
    const box = $('studyDataSection');
    box.innerHTML = `<h2>📊 研究紀錄（網站資料庫）</h2><p class="subtle">「現場試用紀錄」勾選存進網站資料庫後，這裡會列出每位學生的節次和紀錄。只有代號，沒有姓名。</p><div id="studyData">讀取中……</div>`;
    let data;
    try { const res = await fetch('/api/teacher/research', { cache: 'no-store' }); data = await res.json(); if (!res.ok) throw new Error(data.error); }
    catch { $('studyData').textContent = '目前讀不到研究紀錄。'; return; }
    const obs = window.areaObs;
    let me = { summary: false }; try { me = await (await fetch('/api/study/me', { cache: 'no-store' })).json(); } catch { /* 沒有 AI 摘要 */ }
    $('studyData').innerHTML = !data.students.length && !data.changes.length ? '<p>還沒有紀錄。</p>' : `
      <table class="study-table"><thead><tr><th>學生代號</th><th>節次</th><th>紀錄筆數</th><th>最後紀錄</th><th></th></tr></thead><tbody>
      ${data.students.map(s => `<tr><td>${esc(s.student)}</td><td>${s.sessions}</td><td>${s.events}</td><td>${esc(s.last || '')}</td><td><button type="button" data-events="${esc(s.student)}">下載這位學生的紀錄 CSV</button>${me.summary && s.sessions ? ` <button type="button" data-summary="${esc(s.student)}" data-upto="${s.sessions}">🤖 AI 跨節摘要</button>` : ''}</td></tr>`).join('')}</tbody></table>
      <h3>設定變更與決定（最近 500 筆）</h3>
      <table class="study-table"><thead><tr><th>時間</th><th>學生</th><th>活動</th><th>節次</th><th>項目</th><th>改前 → 改後</th><th>方向</th><th>主要理由</th><th>補充</th></tr></thead><tbody>
      ${data.changes.map(c => `<tr><td>${esc(new Date(c.at).toLocaleString('zh-TW'))}</td><td>${esc(c.student)}</td><td>${esc(actName(c.act))}</td><td>${c.sessionNo ?? ''}</td><td>${esc(FIELD[c.field] || c.field)}</td><td>${c.field === '_decision' ? (c.after ? esc(actName(showValue(c.after))) : '') : `${esc(showValue(c.before))} → ${esc(showValue(c.after))}`}</td><td>${esc(DIRECTION[c.direction] || c.direction)}</td><td>${esc(REASON[c.reason] || c.reason)}</td><td>${esc(c.note)}</td></tr>`).join('')}</tbody></table>
      <button type="button" id="changesCsv">下載設定變更 CSV</button><div id="studyCsv"></div>`;
    // 第 26 版：AI 跨節摘要（只整理到目前最新一節，不提調整建議；基線期的老師看不到這個按鈕）
    const summaryBox = document.createElement('div'); summaryBox.id = 'studySummary'; $('studyData').prepend(summaryBox);
    document.querySelectorAll('[data-summary]').forEach(b => b.onclick = async () => {
      const student = b.dataset.summary, act = $('shape').value || 'rectangle';
      summaryBox.innerHTML = `<p class="ai-summary">AI 整理中（${esc(student)}・${esc(actName(act))}）……</p>`;
      try {
        const res = await fetch('/api/teacher/summary', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ student, act, upTo: Number(b.dataset.upto) }), cache: 'no-store' }), out = await res.json();
        if (!res.ok) throw new Error(out.error);
        summaryBox.innerHTML = `<div class="ai-summary"><b>${esc(student)}・${esc(actName(act))}（依據第 ${out.sessions.join('、')} 節）</b><p style="white-space:pre-line">${esc(out.text)}</p><p class="subtle">${out.source === 'ai' ? 'AI 只整理紀錄，不提調整建議；要不要調整由您判斷。' : 'AI 暫時無法使用，以上是網站整理的固定格式。'}</p></div>`;
      } catch (e) { summaryBox.innerHTML = `<p class="ai-summary">${e.message === 'no_records' ? '這位學生在「' + esc(actName(act)) + '」還沒有分節的紀錄（上方「要設定的活動」可以換活動）。' : 'AI 摘要暫時無法使用。'}</p>`; }
    });
    // 第 26 版：老師回查原始紀錄也記一筆（程序忠實度）
    const markViewed = student => fetch('/api/records', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rows: [{ rid: 'v' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8), sheet: '教師操作', time: new Date().toISOString().slice(0, 19).replace('T', ' '), student, event: '回查原始紀錄' }] }) }).catch(() => {});
    document.querySelectorAll('[data-events]').forEach(b => b.onclick = async () => {
      const student = b.dataset.events; markViewed(student);
      try {
        const res = await fetch('/api/teacher/research?student=' + encodeURIComponent(student), { cache: 'no-store' }), out = await res.json();
        if (!res.ok) throw new Error(out.error);
        const events = out.events, keys = [...new Set(events.flatMap(e => Object.keys(e)))];
        // 把 detail 裡的觀察代碼拿出來，附上看得懂的文字
        const head = [...keys, 'obsLabel', 'obsCandidate'];
        const rows = events.map(e => { let o = ''; try { o = JSON.parse(e.detail || '{}').obs || ''; } catch { /* 略過 */ } return [...keys.map(k => e[k]), o && obs ? obs.label(o) : '', o && obs ? obs.candidate(o) : '']; });
        download(`research_${student}_${new Date().toISOString().slice(0, 10)}.csv`, toCsv([head, ...rows]), $('studyCsv'));
      } catch { $('studyCsv').textContent = '下載失敗，請稍後再試。'; }
    });
    if ($('changesCsv')) $('changesCsv').onclick = () => download(`setting_changes_${new Date().toISOString().slice(0, 10)}.csv`, toCsv([['時間', '學生', '活動', '節次', '項目', '改前', '改後', '方向', '主要理由', '補充', '操作者'],
      ...data.changes.map(c => [new Date(c.at).toISOString(), c.student, c.act, c.sessionNo ?? '', FIELD[c.field] || c.field, showValue(c.before), showValue(c.after), DIRECTION[c.direction] || c.direction, REASON[c.reason] || c.reason, c.note, c.actor])]), $('studyCsv'));
  }

  // ---------- 第 24 版：班級代碼（學生不用密碼：輸入 6 個字或掃 QR code） ----------
  const classUrl = code => `${location.origin}/?class=${code}`;
  const qrSvg = (text, cell = 6) => { try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag(cell, 2); } catch { return ''; } };
  async function drawClasses() {
    const box = $('classSection');
    box.innerHTML = `<h2>🏫 班級代碼（學生不用密碼）</h2>
      <p class="subtle">建立代碼後，學生在入口頁輸入 6 個字，或用平板掃 QR code，就會直接進入學生頁，看到的是您發布的教材。學生不能進教師備課。代碼到期或按「停用」後就不能再用。</p>
      <div class="field-grid"><label>班級名稱（學生會看到）<input id="classLabel" maxlength="20" placeholder="例如：三年甲班"></label>
      <label>可以用多久<select id="classDays"><option value="1">1 天</option><option value="7" selected>7 天</option><option value="30">30 天</option></select></label></div>
      <button type="button" id="classCreate">建立班級代碼</button><p id="classMsg" class="subtle" role="status"></p><div id="classList" class="class-list"></div>`;
    const msg = $('classMsg');
    const list = async () => {
      try {
        const r = await fetch('/api/teacher/classes', { cache: 'no-store' }); const d = await r.json(); if (!r.ok) throw new Error(d.error);
        $('classList').innerHTML = d.classes.length ? d.classes.map(c => `<div class="class-card"><div class="class-qr" aria-hidden="true">${qrSvg(classUrl(c.code), 4)}</div><div><p class="class-name">${esc(c.label)}</p><p class="class-code" aria-label="代碼 ${c.code.split('').join(' ')}">${c.code}</p>
          <p class="subtle">到 ${new Date(c.expiresAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 為止</p>
          <div class="actions"><button type="button" data-class-show="${c.code}" data-label="${esc(c.label)}">放大給學生掃</button><button type="button" data-class-copy="${c.code}">複製連結</button><button type="button" data-class-off="${c.code}">停用</button></div></div></div>`).join('') : '<p class="subtle">還沒有班級代碼。</p>';
        document.querySelectorAll('[data-class-show]').forEach(b => b.onclick = () => showClass(b.dataset.classShow, b.dataset.label));
        document.querySelectorAll('[data-class-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(classUrl(b.dataset.classCopy)); msg.textContent = '已複製連結。'; } catch { msg.textContent = '請手動複製：' + classUrl(b.dataset.classCopy); } });
        document.querySelectorAll('[data-class-off]').forEach(b => b.onclick = async () => {
          if (!confirm(`停用代碼 ${b.dataset.classOff}？已經用這個代碼進入的學生也會被登出。`)) return;
          const r2 = await fetch('/api/teacher/classes/' + b.dataset.classOff, { method: 'DELETE', cache: 'no-store' }); msg.textContent = r2.ok ? '已停用。' : '停用失敗，請再試一次。'; list();
        });
      } catch { $('classList').innerHTML = '<p class="subtle">這個環境不能使用班級代碼（試用版或尚未設定資料庫）。</p>'; $('classCreate').disabled = true; }
    };
    $('classCreate').onclick = async () => {
      const label = $('classLabel').value.trim();
      if (!/^[\u4e00-\u9fff0-9A-Za-z \-（）()]{1,20}$/.test(label)) { msg.textContent = '班級名稱請用 1～20 個中文、英文或數字。'; return; }
      $('classCreate').disabled = true;
      try { const r = await fetch('/api/teacher/classes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label, days: Number($('classDays').value) }), cache: 'no-store' }); const d = await r.json();
        msg.textContent = r.ok ? `已建立：${d.class.code}` : d.error === 'too_many_classes' ? '同時最多 20 個代碼，請先停用不用的。' : '建立失敗，請再試一次。'; if (r.ok) $('classLabel').value = ''; }
      catch { msg.textContent = '建立失敗，請再試一次。'; }
      finally { $('classCreate').disabled = false; list(); }
    };
    await list();
  }
  function showClass(code, label) {
    const d = document.createElement('dialog'); d.className = 'class-big';
    d.innerHTML = `<p class="class-name">${esc(label)}</p><div class="class-qr-big">${qrSvg(classUrl(code), 10)}</div><p class="class-code">${code}</p><p>用平板掃 QR code，或在 ${esc(location.host)} 輸入代碼</p><button type="button" class="primary">關閉</button>`;
    document.body.append(d); d.querySelector('button').onclick = () => d.close(); d.onclose = () => d.remove(); d.showModal();
  }

  function buildSelect() {
    $('shape').innerHTML = A.UNITS.map(u => { const acts = A.available().filter(a => a.unit === u.id); return acts.length ? `<optgroup label="${esc(u.title)}">${acts.map(a => `<option value="${a.id}">${a.no} ${esc(a.title)}</option>`).join('')}</optgroup>` : ''; }).join('');
  }

  // ---------- 個別活動設定 ----------
  function draw() { drawFields(); addHelp(); }
  function drawFields() {
    const id = $('shape').value; activeShape = id;
    const plugin = isP(id), data = sec(id), s = F.settings(data), titles = stepTitles(id);
    const pl = plugin ? A.get(id) : null;
    $('preview').href = plugin ? `seven.html?a=${id}&draft=1` : `seven.html?shape=${id}&draft=1`;
    const hintDefault = (i, t) => plugin ? pl.steps[i].hints[t] : [null, C.tier2, C.tier3][t]?.[id]?.[i];
    const hintsHtml = titles.map((t, i) => `<div class="hint-card"><h3>${i + 1}. ${t}</h3>
        <label>第 1 層（短句）<textarea data-hint="${i}" maxlength="60">${esc(plugin ? ((data.hints || [])[i] || pl.steps[i].hints[0]) : data.hints[i])}</textarea></label><p class="count" data-count="${i}"></p>
        <label class="tier">第 2 層（配合圖上閃爍）<textarea data-hint2="${i}" maxlength="60">${esc((data.hints2 && data.hints2[i]) || hintDefault(i, 1))}</textarea></label>
        <label class="tier">第 3 層（示範做法）<textarea data-hint3="${i}" maxlength="60">${esc((data.hints3 && data.hints3[i]) || hintDefault(i, 2))}</textarea></label></div>`).join('');
    const info = A.info(id) || {};
    $('fields').innerHTML = `${guide}
      <p class="target-info"><b>${info.no || ''} ${esc(titleOf(id))}</b>　課綱：${info.code || ''}${plugin ? '' : '　（圖形解題，7 個步驟）'}</p>
      <h2 id="sec-problems">題目難度</h2>
      <label>難度<select id="difficulty"><option value="easy">入門${plugin ? '：數字小、圖形簡單' : '：數字小，三角形沒有外部高'}</option><option value="standard">一般${plugin ? '：數字中等' : '：數字中等，圖形有變化'}</option><option value="challenge">挑戰${plugin ? '：數字較大、圖形較複雜' : '：數字較大，三角形有外部高'}</option>${plugin ? '' : '<option value="custom">自訂：自己改下面的數字</option>'}</select></label>
      <p class="subtle">${plugin ? '這個活動的題目由系統依難度產生，每次不同。' : '選了就會換成該難度的三道題目（自訂除外）。'}</p>
      ${plugin ? '' : `<h2>解題流程（和難度分開設定）</h2>
      <label>流程<select id="flow"><option value="seven">7 步完整：每個活動一頁</option><option value="three">3 步精簡：看題選方法 → 列式計算 → 寫單位與回顧</option><option value="custom">自訂：選擇要保留的步驟</option></select></label>
      <p class="subtle" id="flowNote"></p>
      <fieldset id="customFlow"><legend>自訂：保留哪些步驟？（「列算式」「算一算」「寫單位」一定保留）</legend>
        ${F.OPTIONAL.map(n => `<label><input type="checkbox" data-keep="${n}" ${s.keep.includes(n) ? 'checked' : ''}>${titles[n]}</label>`).join('')}</fieldset>`}
      <details class="step-names"><summary>改步驟名稱（換成班上習慣的說法，留空就用原本的）</summary>
        ${titles.map((t, i) => `<label>第 ${i + 1} 步<input data-stepname="${i}" maxlength="12" placeholder="${esc(t)}" value="${esc((s.stepNames || {})[i] || '')}"></label>`).join('')}</details>

      <h2 id="sec-support">支持程度（和難度分開設定）</h2>
      <label>提示<select id="lessonSupport"><option value="full">完整引導：自動顯示第一個提示</option><option value="faded">減少提示：學生需要時再按${plugin ? '' : '；可用乘法代替點格子'}</option></select></label>
      ${plugin ? '' : `<p class="subtle">學生在規劃頁選「先自己算」時，不論提示程度，都可以用乘法代替點格子；選「先點格子」則照教師設定。</p>
      <label>圖上的長度<select id="labels"><option value="reveal">學生找到後才顯示（避免直接抄）</option><option value="always">一直顯示（降低難度）</option></select></label>
      <label class="check"><input id="grid" type="checkbox" ${s.grid ? 'checked' : ''}>圖上顯示 1 公分方格線（降低難度）</label>
      <label class="check"><input id="ai" type="checkbox" ${s.ai ? 'checked' : ''}>開放「問 AI」（看過 2 層提示後才出現）與 AI 反思問題</label>`}
      <label>朗讀速度<select id="rate"><option value="normal">一般</option><option value="slow">慢一點</option></select></label>
      <label class="check"><input id="reward" type="checkbox" ${s.reward ? 'checked' : ''}>答對時顯示星星動畫</label>
      <label class="check"><input id="sound" type="checkbox" ${s.sound ? 'checked' : ''}>答對時播放提示音</label>
      <label class="check"><input id="hintGate" type="checkbox" ${s.hintGate ? 'checked' : ''}>看提示後，要按「我看完了」才能繼續作答</label>
      <label class="check"><input id="tryFirst" type="checkbox" ${s.tryFirst !== false ? 'checked' : ''}>第 3 個提示（很接近答案）要先自己試一次才能看（自己做時）</label>

      ${id === 'squareMeter' ? `<label class="check"><input id="convert" type="checkbox" ${s.convert ? 'checked' : ''}>加入「1 平方公尺 = 10000 平方公分」換算步驟（預設關閉）</label>` : ''}
      <h2>教學階段</h2>
      <label>階段<select id="mode"><option value="demo">老師示範：每一步有老師的想法，可以按「看老師做」</option><option value="together">一起做：每一步出現一起想的問題，並自動顯示第 1 層提示</option><option value="self">自己做：照上面的支持程度</option><option value="probe">小測驗：沒有提示、${plugin ? '題目隨機' : '數字隨機'}，用來看學到的能不能維持</option></select></label>
      <label class="check"><input id="fading" type="checkbox" ${s.fading ? 'checked' : ''}>例題逐步留空（只在「自己做」「一起做」）：第 1 題全部是做好的例題，之後每題把最後幾步換學生做；答得順就多換一步，卡住兩次以上就退回一步</label>

      <h2>自我調整（目標、把握、回顧）</h2>
      <label>學生要設定的目標<select id="goalKind"><option value="hints">最多看幾個提示（0 個／1 個以內／3 個以內／不限）</option><option value="firstTry">幾步要一次就答對（每一步／最多 1 步再試／做完就好）</option></select></label>
      <label>目標和把握什麼時候問<select id="srlAsk"><option value="first">每個活動第一題問，之後沿用（建議）</option><option value="every3">每 3 題問一次</option><option value="always">每一題都問</option><option value="off">不問（只做題和回顧）</option></select></label>
      <label class="check"><input id="confidence" type="checkbox" ${s.confidence ? 'checked' : ''}>作答前問「有多少把握」（3 個表情）</label>
      <label class="check"><input id="selfAsk" type="checkbox" ${s.selfAsk ? 'checked' : ''}>解題時顯示「我的自問卡」（我在找什麼？我用什麼方法？我檢查了嗎？）</label>
      <label class="check"><input id="badges" type="checkbox" ${s.badges ? 'checked' : ''}>集章：達到目標、會用提示、自己檢查、說出想法、完成一題</label>
      <label class="check"><input id="voice" type="checkbox" ${s.voice ? 'checked' : ''}>回顧時可以錄音說給老師聽（錄音只存在該分頁，不會上傳）</label>
      <label>示範影片（分步示範：看一段 → 自己做一步）<select id="video"><option value="hint">老師示範模式，以及看到第 3 層提示時出現</option><option value="always">每一步都可以按「看示範影片」</option><option value="off">不使用</option></select></label>
      <label>這次做幾題<select id="lessonGoal">${F.LESSON_GOALS.map(n => `<option value="${n}">${n ? n + ' 題（畫面顯示「第幾／' + n + ' 題」，做完提醒休息）' : '不限'}</option>`).join('')}</select></label>
      <h3>面積自學設定</h3>
      ${F.aidForm(s)}
      <label>休息提醒<select id="rest"><option value="0">不提醒（學生仍可自己按「休息一下」）</option><option value="2">每做 2 題提醒休息 1 分鐘（重做也算）</option><option value="3">每做 3 題提醒休息 1 分鐘（重做也算）</option></select></label>

      <h2>可以選的方法</h2>
      <fieldset id="methods"><legend>學生在「你想先怎麼做？」可以選哪些（至少留一個）</legend>
        <label><input type="checkbox" data-method="mark" ${s.methods.includes('mark') ? 'checked' : ''}>${plugin ? '✋ 先動手做做看' : '一格一格點／動手操作圖形'}</label>
        ${plugin ? '' : `<label><input type="checkbox" data-method="row" ${s.methods.includes('row') ? 'checked' : ''}>一排一排加（只有長方形、正方形）</label>`}
        <label><input type="checkbox" data-method="self" ${s.methods.includes('self') ? 'checked' : ''}>${plugin ? '🧠 先自己想，需要時看提示' : '用乘法、先自己算'}</label></fieldset>
      <label class="check"><input id="handsOn" type="checkbox" ${s.handsOn ? 'checked' : ''}>開始前提醒「先用方格紙或剪紙做做看」</label>
      <p class="subtle"><a href="hands-on.html" target="_blank" rel="noopener">🖨 先看並列印實物操作卡 ↗</a>　<a href="hands-on.pdf" download="實物操作卡.pdf">⬇ 下載 PDF</a></p>

      <h2 id="sec-buddy">🤖 學習小幫手「小方」</h2>
      <p class="subtle">解題時，右下角有一個小機器人。學生很久沒有動，它會問「要不要我幫你？」，學生按「好」就打開第 1 層提示；再過一樣久，會幫學生打開「我卡住了」。學生一直在動、但同一步一直過不了時：同一個錯答案又試一次，會提醒「換一個想法」；10 秒內又答錯，會說「慢慢來，先看提示」；答錯 3 次打開「我卡住了」；在同一步待了 3 倍等待時間（例如 60 秒 × 3 = 3 分鐘），不論有沒有在動，都會問要不要幫忙。小測驗只鼓勵、不給提示。</p>
      <label class="check"><input id="buddy" type="checkbox" ${s.buddy ? 'checked' : ''}>使用學習小幫手</label>
      <label>學生同一步沒有動多久，小幫手才問要不要幫忙<select id="buddyWait"><option value="30">30 秒</option><option value="60">60 秒（建議）</option><option value="90">90 秒：給學生多一點思考時間</option></select></label>
      <label class="check"><input id="buddyVoice" type="checkbox" ${s.buddyVoice ? 'checked' : ''}>小幫手把話唸出來</label>
      <label class="check"><input id="attention" type="checkbox" ${s.attention ? 'checked' : ''}>📷 專心提醒：用鏡頭看學生的臉有沒有朝向螢幕，轉頭或離開太久就輕聲提醒</label>
      <label>轉頭或離開幾秒才提醒<select id="attentionSec"><option value="3">3 秒</option><option value="5">5 秒（建議）</option><option value="8">8 秒</option></select></label>
      <p class="subtle">鏡頭影像只在學生的電腦上判斷，不錄影、不存檔、不上傳；紀錄只有「提醒了幾次」。學生會先看到說明並按「好」才開鏡頭，隨時可以按「關掉」。低頭寫字不算分心。使用前請先取得家長同意。第一次使用時會從網路下載約 4 MB 的臉部模型。</p>

      <h2 id="sec-simple">🧹 精簡畫面與第一次導覽</h2>
      <p class="subtle">精簡畫面和下面的閱讀輔助（含朗讀鍵）會一起套用到全部活動，不用一個一個設定。</p>
      <p class="subtle">精簡畫面：學生解題時只看到題目、作答區、「檢查」和「😣 我卡住了」（提示、示範、休息、請老師都在「我卡住了」裡面）。學生熟悉以後，再一項一項打開。</p>
      <label class="check"><input id="simple" type="checkbox" ${s.simple !== false ? 'checked' : ''}>使用精簡畫面（建議第一次使用時開著）</label>
      <fieldset id="simpleShow"><legend>精簡畫面也要顯示</legend>${[['aids', '閱讀輔助列（注音、字的大小、高對比、休息）和「全部唸給我聽」'], ['say', '每一句旁邊的 🔊 朗讀鍵'], ['progress', '學習階段和解題步驟的進度點'], ['selfAsk', '我的自問卡和「問問自己」'], ['hint', '「💡 給我提示」按鈕（不打開時，提示放在「我卡住了」裡）']].map(([k, t]) => `<label><input type="checkbox" data-simple-show="${k}" ${(s.simpleShow || []).includes(k) ? 'checked' : ''}>${t}</label>`).join('')}</fieldset>
      <label class="check"><input id="practice" type="checkbox" ${s.practice !== false ? 'checked' : ''}>第一次上課先做 1 分鐘操作練習（點選、檢查、我卡住了、下一步，不碰數學；每位學生一次，可以跳過）</label>
      <label class="check"><input id="guide" type="checkbox" ${s.guide !== false ? 'checked' : ''}>現在該按的地方發光（作答區 → 檢查 → 下一步，一次只亮一個）</label>
      <label class="check"><input id="tour" type="checkbox" ${s.tour !== false ? 'checked' : ''}>第一次使用時，小方帶學生認識畫面（每位學生一次，大約 30 秒；學生可以在「我卡住了」裡再看一次）</label>

      <h2 id="sec-aids">閱讀輔助（預設值，學生上課時也可以自己切換）</h2>
      <label class="check"><input id="zhuyin" type="checkbox" ${s.zhuyin ? 'checked' : ''}>國字加注音</label>
      <label>字的大小<select id="textSize"><option value="normal">一般</option><option value="large">大</option><option value="xlarge">特大</option></select></label>
      <label class="check"><input id="contrast" type="checkbox" ${s.contrast ? 'checked' : ''}>高對比配色</label>
      ${window.speech?.advice?.() ? `<p class="notice voice-tip">🔊 ${esc(window.speech.advice())}（這是指您現在用的這台裝置；學生的平板要在那台上看。）</p>` : ''}
      <button id="applyAll">把以上設定（難度除外）套用到全部活動</button>

      ${plugin ? '' : `<h2>${names[id]}的三道題目</h2>
      ${data.problems.map((p, i) => `<section class="problem"><h3>題目 ${i + 1}</h3><div class="field-grid">
        <label>${id === 'rectangle' ? '長' : id === 'square' ? '邊長' : '底'}（公分）<input data-problem="${i}" data-key="a" type="number" min="2" max="10" step="1" value="${p.a}"></label>
        <label>${id === 'rectangle' ? '寬' : id === 'square' ? '另一邊（同邊長）' : '高'}（公分）<input data-problem="${i}" data-key="b" type="number" min="2" max="8" step="1" value="${p.b}"></label>
        <label>頂點左右位移（長方形、正方形固定 0）<input data-problem="${i}" data-key="offset" type="number" min="${id === 'parallelogram' ? 1 : -4}" max="4" step="1" value="${p.offset}" ${id === 'rectangle' || id === 'square' ? 'disabled' : ''}></label></div>
        <label>題目文字<input data-problem="${i}" data-key="prompt" maxlength="160" value="${esc(p.prompt)}"></label>
        <label>生活情境（學生看到圖示和一句「這是……的形狀」）<select data-problem="${i}" data-key="context">${Object.entries(C.contexts).map(([k, v]) => `<option value="${k}" ${(p.context || 'none') === k ? 'selected' : ''}>${v[0] ? v[0] + ' ' : ''}${v[1]}</option>`).join('')}</select></label></section>`).join('')}`}

      <h2 id="sec-video">示範影片（每一步）</h2>
      <p class="subtle">預設播放網站內建的<b>動畫示範</b>：用另一組數字示範，不會說出學生這一題的答案。若想用自己錄的影片，可以在那一步上傳，<b>上傳後就取代動畫</b>；刪除後改回動畫。建議用平板「螢幕錄影」錄自己操作網站並說明，每段 10–30 秒、用和題目不同的數字，檔案 30 MB 以內（MP4、MOV 或 WebM）。請勿錄到學生。</p>
      <div class="video-list">${titles.map((t, i) => `<div class="video-card" data-vcard="${i}"><h3>${i + 1}. ${t}</h3><p class="vstatus" id="vstatus${i}"></p>
        <div class="vbody" id="vbody${i}"></div>
        <div class="vactions"><button type="button" data-vpreview="${i}">▶ 預覽</button><label class="upload">⬆ 上傳影片取代動畫<input type="file" accept="video/mp4,video/quicktime,video/webm" data-vupload="${i}"></label><button type="button" data-vremove="${i}" hidden>🗑 刪除影片，改回動畫</button></div></div>`).join('')}</div>

      <h2 id="sec-hints">提示（每一步 3 層）</h2>
      <p class="subtle">學生每答錯一次或按一次「給我提示」，就多看一層。三層都可以修改，建議 15 字以內、一次只說一個動作、不說出數字答案。</p>
      <div class="hint-list">${hintsHtml}</div>
      <p class="subtle">口訣（完成畫面出現）：${esc(plugin ? pl.chant : C.chant[id])}</p>
      <button id="resetHints">恢復「${esc(titleOf(id))}」的預設提示</button>`;

    $('difficulty').value = plugin && s.difficulty === 'custom' ? 'standard' : s.difficulty; $('lessonSupport').value = s.support; $('rate').value = s.rate || 'normal';
    if (!plugin) { $('flow').value = s.flow; $('labels').value = s.labels; }
    $('video').value = s.video || 'hint'; drawVideos(id);
    $('buddyWait').value = String(s.buddyWait || 60); $('attentionSec').value = String(s.attentionSec || 5);
    $('mode').value = s.mode; $('goalKind').value = s.goalKind; $('rest').value = String(s.rest || 0); $('srlAsk').value = s.srlAsk || 'first'; $('lessonGoal').value = String(s.lessonGoal || 0); $('textSize').value = s.textSize || 'normal'; F.bindAidPlan({ paper: ['rectangle', 'square'].includes(id) || !!A.get(id)?.paper, teacherPage: true });
    document.querySelectorAll('[data-method]').forEach(e => e.onchange = () => { if (!document.querySelector('[data-method]:checked')) { e.checked = true; $('status').textContent = '至少要留一個方法。'; } });
    if (!plugin) {
      const flowNote = () => {
        const f = $('flow').value;
        $('customFlow').hidden = f !== 'custom';
        $('flowNote').textContent = f === 'three' ? '3 步：規劃頁先選「要找什麼」；第 2 頁選算式、填底和高、算面積（圖上直接顯示長度，不用點格子或操作）；第 3 頁寫單位並回顧。'
          : f === 'seven' ? '7 步：看題目 → 點格子／操作 → 找底 → 找高 → 列算式 → 算一算、比一比 → 寫單位。' : '只保留勾選的步驟。拿掉「找底」「找高」時，圖上會直接顯示長度。';
      };
      flowNote(); $('flow').onchange = flowNote;
      document.querySelectorAll('[data-problem][type=number]').forEach(e => e.oninput = () => { $('difficulty').value = 'custom'; });
    }
    $('difficulty').onchange = () => {
      collect(); const lv = $('difficulty').value;
      if (plugin) { $('status').textContent = '已改難度。記得儲存或發布。'; return; }
      if (lv === 'custom') { $('status').textContent = '自訂：請直接修改下方的數字。'; return; }
      F.preset(id, lv).forEach((v, i) => Object.assign(config[id].problems[i], v));
      config[id].settings.difficulty = lv;
      draw(); $('status').textContent = `已換成「${$('difficulty').selectedOptions[0].textContent.split('：')[0]}」的三道題目。記得儲存或發布。`;
    };
    const counts = () => document.querySelectorAll('[data-hint]').forEach(e => {
      const n = e.value.trim().length, c = document.querySelector(`[data-count="${e.dataset.hint}"]`);
      c.textContent = `${n} 字${n > 20 ? '：有點長，學生可能讀不完' : ''}`; c.classList.toggle('warn', n > 20);
    });
    document.querySelectorAll('[data-hint]').forEach(e => e.oninput = counts); counts();
    $('resetHints').onclick = () => { collect(); const d = sec(id); if (plugin) delete d.hints; else d.hints = C.tier1[id].slice(); delete d.hints2; delete d.hints3; draw(); $('status').textContent = '已恢復預設提示。記得儲存或發布。'; };
    $('applyAll').onclick = () => {
      collect(); const src = sec(id).settings;
      const copy = target => { const keepOwn = { difficulty: target.settings?.difficulty || 'standard', stepNames: target.settings?.stepNames || {} }; if (isP(id) && target.problems) Object.assign(keepOwn, { flow: target.settings.flow, keep: target.settings.keep, labels: target.settings.labels, grid: target.settings.grid, ai: target.settings.ai, methods: target.settings.methods }); target.settings = { ...src, ...keepOwn }; };
      SHAPES.forEach(k => copy(config[k])); A.available().filter(a => isP(a.id)).forEach(a => copy(sec(a.id)));
      $('status').textContent = '已把支持程度、教學階段、自我調整、學習小幫手、精簡畫面與閱讀輔助設定套用到全部活動（難度不變）。記得儲存或發布。';
    };
  }

  // ---------- 每一步的示範影片 ----------
  const fmtSize = n => (n / 1000 / 1000).toFixed(1) + ' MB';
  function drawVideos(id) {
    const vids = sec(id).videos || {}, n = stepTitles(id).length;
    for (let i = 0; i < n; i++) {
      const v = vids[i];
      $('vstatus' + i).textContent = v ? '目前：老師上傳的影片' : '目前：動畫示範';
      $('vstatus' + i).className = 'vstatus ' + (v ? 'own' : '');
      document.querySelector(`[data-vremove="${i}"]`).hidden = !v;
      $('vbody' + i).innerHTML = '';
    }
    document.querySelectorAll('[data-vpreview]').forEach(b => b.onclick = () => previewVideo(id, Number(b.dataset.vpreview)));
    document.querySelectorAll('[data-vupload]').forEach(inp => inp.onchange = () => uploadVideo(id, Number(inp.dataset.vupload), inp));
    document.querySelectorAll('[data-vremove]').forEach(b => b.onclick = () => removeVideo(id, Number(b.dataset.vremove)));
  }
  function previewVideo(id, i) {
    const body = $('vbody' + i), vid = (sec(id).videos || {})[i];
    if (vid) {
      body.innerHTML = '<video controls playsinline preload="metadata"></video>';
      const v = body.querySelector('video'); v.onerror = () => { body.innerHTML = '<p class="warn">這段影片不能播放，可能已被刪除或格式不支援。請重新上傳或改回動畫。</p>'; };
      videoSrc(vid).then(src => { v.src = src; v.play().catch(() => {}); });
      return;
    }
    if (isP(id)) { window.stepDemo.mount(body, { type: id, step: i, rate: $('rate').value, scenes: A.demoScenes(A.get(id), i, $('difficulty').value) }).play(); return; }
    const p = config[id].problems[0];
    window.stepDemo.mount(body, { type: id, step: i, method: 'mark', dims: [p.a, p.b, p.offset], rate: $('rate').value }).play();
  }
  async function uploadVideo(id, i, input) {
    const file = input.files[0]; input.value = ''; if (!file) return;
    const st = $('vstatus' + i);
    if (file.size > VIDEO_MAX) { st.textContent = `檔案 ${fmtSize(file.size)}，超過 30 MB。請剪短（10–30 秒）或降低畫質後再上傳。`; st.className = 'vstatus warn'; return; }
    st.textContent = `上傳中……（${fmtSize(file.size)}）`; st.className = 'vstatus';
    try {
      const res = await fetch('/api/teacher/videos', { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error({ unsupported_type: '只能上傳 MP4、MOV 或 WebM 影片', too_large: '檔案超過 30 MB', video_storage_unavailable: '網站的影片儲存空間暫時不能用' }[data.error] || data.error || '上傳失敗');
      collect(); const d = sec(id), old = (d.videos || {})[i];
      d.videos = { ...(d.videos || {}), [i]: data.id };
      drawVideos(id);
      $('vstatus' + i).textContent = `已上傳（${fmtSize(data.size)}），取代了動畫。記得按「儲存草稿」或「發布給學生」。`; $('vstatus' + i).className = 'vstatus own';
      if (old) cleanup(old);
    } catch (error) { st.textContent = '上傳失敗：' + error.message; st.className = 'vstatus warn'; }
  }
  function removeVideo(id, i) {
    collect(); const d = sec(id), old = (d.videos || {})[i]; if (!old) return;
    delete d.videos[i]; if (!Object.keys(d.videos).length) delete d.videos;
    drawVideos(id); $('vstatus' + i).textContent = '已改回動畫示範。記得儲存或發布。';
    cleanup(old);
  }
  // 沒有任何草稿或已發布的教材在用的影片，才從伺服器刪掉
  const pending = new Set();
  const sectionsOf = c => c ? [...SHAPES.map(k => c[k]), ...Object.values(c.activities || {})].filter(Boolean) : [];
  function cleanup(vid) {
    if (vid) pending.add(vid);
    for (const v of [...pending]) {
      const used = [config, published].some(c => sectionsOf(c).some(sec => Object.values(sec.videos || {}).includes(v)));
      if (!used) { pending.delete(v); fetch('/api/teacher/videos/' + v, { method: 'DELETE' }).catch(() => {}); }
    }
  }

  function collect() {
    const id = activeShape, plugin = isP(id), d = sec(id), pl = plugin ? A.get(id) : null;
    if (!plugin) {
      for (const e of document.querySelectorAll('[data-problem]')) {
        const p = d.problems[Number(e.dataset.problem)];
        if (e.dataset.key === 'context') { if (e.value === 'none') delete p.context; else p.context = e.value; continue; }
        p[e.dataset.key] = e.dataset.key === 'prompt' ? e.value.trim() : Number(e.value);
      }
      for (const e of document.querySelectorAll('[data-hint]')) d.hints[Number(e.dataset.hint)] = e.value.trim();
      d.hintVersion = 3;
    }
    const base = t => plugin ? pl.steps.map(st => st.hints[t]) : [C.tier1, C.tier2, C.tier3][t][id];
    const tier = (attr, t) => { const list = [...document.querySelectorAll(`[${attr}]`)].sort((a, b) => a.getAttribute(attr) - b.getAttribute(attr)).map(e => e.value.trim()); const b = base(t); return list.some((v, i) => v !== b[i]) ? list.map((v, i) => v || b[i]) : undefined; };
    if (plugin) { const h1 = tier('data-hint', 0); if (h1) d.hints = h1; else delete d.hints; }
    const h2 = tier('data-hint2', 1), h3 = tier('data-hint3', 2);
    if (h2) d.hints2 = h2; else delete d.hints2;
    if (h3) d.hints3 = h3; else delete d.hints3;
    const old = F.settings(d), val = (k, f) => $(k) ? f($(k)) : old[k];
    d.settings = {
      ...old, ...F.readAids(),
      flow: val('flow', e => e.value), keep: $('customFlow') ? [...document.querySelectorAll('[data-keep]:checked')].map(e => Number(e.dataset.keep)) : old.keep,
      support: $('lessonSupport').value, labels: val('labels', e => e.value), grid: val('grid', e => e.checked), rate: $('rate').value, ai: val('ai', e => e.checked), reward: $('reward').checked, sound: $('sound').checked,
      hintGate: $('hintGate').checked, tryFirst: $('tryFirst').checked, difficulty: $('difficulty').value,
      mode: $('mode').value, goalKind: $('goalKind').value, confidence: $('confidence').checked, selfAsk: $('selfAsk').checked, badges: $('badges').checked,
      voice: $('voice').checked, rest: Number($('rest').value), srlAsk: $('srlAsk').value, lessonGoal: Number($('lessonGoal').value),
      stepNames: Object.fromEntries([...document.querySelectorAll('[data-stepname]')].map(e => [e.dataset.stepname, e.value.replace(/[<>&"'`]/g, '').trim()]).filter(x => x[1])), video: $('video').value, handsOn: $('handsOn').checked, fading: val('fading', e => e.checked),
      methods: (() => { const m = [...document.querySelectorAll('[data-method]:checked')].map(e => e.dataset.method); return plugin && old.methods.includes('row') ? [...m, 'row'] : m; })(),
      zhuyin: $('zhuyin').checked, textSize: $('textSize').value, contrast: $('contrast').checked, convert: val('convert', e => e.checked),
      buddy: $('buddy').checked, buddyWait: Number($('buddyWait').value), buddyVoice: $('buddyVoice').checked, attention: $('attention').checked, attentionSec: Number($('attentionSec').value),
      simple: $('simple').checked, simpleShow: [...document.querySelectorAll('[data-simple-show]:checked')].map(e => e.dataset.simpleShow), tour: $('tour').checked, guide: $('guide').checked, practice: $('practice').checked
    };
    if (!d.settings.methods.length) d.settings.methods = ['mark', 'row', 'self'];
    // 第 31 版：朗讀鍵、精簡畫面、閱讀輔助是學生整節課的設定，在任何一個活動改了就套用到全部活動
    // （現場回報：老師只在第一個活動打開朗讀，其他活動都沒有朗讀）
    // 只有老師真的改了這幾項才套用；切換活動或教材包時畫面上顯示的舊值不算改（Codex 測試：切包後發布會蓋掉別包的設定）
    const now = F.settings(d), changed = SHARED_KEYS.some(k => JSON.stringify(now[k]) !== JSON.stringify(old[k]));
    if (changed) { const shared = Object.fromEntries(SHARED_KEYS.map(k => [k, Array.isArray(now[k]) ? now[k].slice() : now[k]]));
      for (const x of everySection()) if (x && x !== d) x.settings = { ...F.settings(x), ...shared, simpleShow: shared.simpleShow.slice() }; }
    return config;
  }

  function valid() {
    for (const shape of SHAPES) {
      const section = config[shape];
      for (const p of section.problems) {
        if (!Number.isInteger(p.a) || p.a < 2 || p.a > 10 || !Number.isInteger(p.b) || p.b < 2 || p.b > 8 || !Number.isInteger(p.offset) || Math.abs(p.offset) > 4 || p.prompt.length < 3) return `${names[shape]}的題目數字或文字不完整。`;
        if (shape === 'square' && (p.a !== p.b || p.offset !== 0)) return '正方形兩邊必須一樣長。';
        if (shape === 'rectangle' && p.offset !== 0) return '長方形的位移必須是 0。';
        if (shape === 'parallelogram' && (p.offset < 1 || p.offset >= p.a)) return '平行四邊形的位移要大於 0、小於底（等於 0 會變成長方形）。';
      }
      if (section.hints.some(h => h.length < 3)) return `${names[shape]}的第 1 層提示都要填寫。`;
    }
    if (!config.map.assigned.length) return '請至少指派一個活動。';
    const r = config.research;
    if (r && r.url && !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{10,200}\/exec$/.test(r.url)) return '現場試用紀錄的網址要是 Apps Script 網頁應用程式的網址（https://script.google.com/macros/s/……/exec）。';
    if (r && r.url && (r.key.length < 4 || r.key.length > 40)) return '現場試用紀錄的通行碼要 4～40 個字。';
    return '';
  }

  async function save(kind) {
    collect(); const issue = valid();
    if (issue) { $('status').textContent = issue; return false; }
    $('status').textContent = kind === 'draft' ? '正在儲存草稿……' : '正在發布……';
    try {
      const res = await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, config }), cache: 'no-store' });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'save_failed');
      if (kind === 'published') { published = JSON.parse(JSON.stringify(config));
        // 第 31 版：發布時草稿也一起更新，下次打開教師頁才不會載入舊草稿、把發布的設定（例如朗讀）蓋回去
        try { await fetch('/api/teacher/lessons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'draft', config }), cache: 'no-store' }); } catch { /* 略過 */ } }
      cleanup();
      $('status').textContent = kind === 'draft' ? (testWorkspace ? '測試草稿已儲存。' : '草稿已儲存。') : (testWorkspace ? '已發布至測試工作區，不影響正式教材。' : '已發布。請重新開啟學生頁面查看（試用版只存在這個瀏覽器）。');
      return true;
    } catch (error) { $('status').textContent = `儲存失敗：${error.message}`; return false; }
  }

  async function init() {
    try {
      const session = await (await fetch('/api/session', { cache: 'no-store' })).json();
      if (!session.authenticated) { location.href = 'seven.html'; return; }
      if (!session.teacher) { $('status').textContent = '此頁僅供網站擁有者使用。'; return; }
      const res = await fetch('/api/teacher/lessons', { cache: 'no-store' }); const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'load_failed');
      config = data.draft || data.published; testWorkspace = !!data.testWorkspace; published = data.published;
      if (config && config.map) A.use(config.map.pkg);
      for (const k of SHAPES) config[k].settings = F.settings(config[k]);
      config.activities = config.activities || {};
      config.map = config.map || { assigned: A.LIST.map(a => a.id), sequential: false, path: 'all' };
      for (const a of A.available()) if (isP(a.id)) sec(a.id).settings = F.settings(sec(a.id));
      $('editor').hidden = false;
      $('status').textContent = testWorkspace ? `測試工作區${/^T\d\d$/.test(data.workspace) ? `（教師代號 ${data.workspace}，只有您的學生看得到）` : ''}：可編修與發布，正式教材不受影響。` : data.draft ? '已載入草稿，可繼續編修。' : '已載入目前發布版本。';
      buildSelect(); $('shape').value = [...$('shape').options].some(o => o.value === 'rectangle') ? 'rectangle' : $('shape').options[0]?.value || '';
      // 第 26 版：研究人員到「研究管理」，參與教師到「情境探試」
      const nav = document.querySelector('header > div');
      if (nav) nav.insertAdjacentHTML('afterbegin', session.test ? '<a href="scenario.html">🧪 情境探試</a>　' : '<a href="study.html">🔬 研究管理</a>　');
      drawMap(); drawClasses(); drawResearch(); drawStudyData(); draw(); drawQuick(); rememberAdvanced(); wizard(false);
      // 第 30 版：研究功能只給研究參與教師（主持人指派了研究階段）與主持人看
      if (session.test) { let inStudy = false; try { const me = await (await fetch('/api/study/me', { cache: 'no-store' })).json(); inStudy = !!me.phase; } catch { /* 略過 */ }
        // 第 39 版：「現場試用紀錄」（教師人數、學生人數、試算表）一般試用老師也要能改，只藏研究資料與情境探試
        if (!inStudy) { $('studyDataSection').hidden = true; document.querySelectorAll('a[href="scenario.html"], .tnav a[href="#studyDataSection"]').forEach(a => a.hidden = true); } }
      $('shape').onchange = () => { collect(); draw(); drawQuick(); };
      // 第 30 版複測：在進階設定改了任何一項，上面的「改過 N 項／回到建議設定」馬上更新（不重畫設定區，焦點不跑掉）
      $('fields').addEventListener('change', () => { collect(); drawQuick(); });
      $('saveDraft').onclick = () => save('draft'); $('publish').onclick = () => save('published');
      $('preview').onclick = async e => { e.preventDefault(); if (await save('draft')) location.href = $('preview').href; };   // 試用版：在同一個畫面預覽
    } catch (error) { $('status').textContent = `無法載入教材：${error.message}`; }
  }
  init();
})();
