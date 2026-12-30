'use strict';
// 第 26 版第二階段：研究管理（主持人帳號）。
// 研究階段切換、應有方向判準、情境組匯入與指派、真實學生的應有方向、AI 輸出核對、研究匯出。
(() => {
  const $ = id => document.getElementById(id);
  const S = window.areaStudy, esc = S.esc;
  const TEACHERS = Array.from({ length: 12 }, (_, i) => 'T' + String(i + 1).padStart(2, '0'));
  const today = () => new Date().toISOString().slice(0, 10);
  const time = ms => ms ? new Date(ms).toLocaleString('zh-TW') : '';
  const RULE_TEXT = { lowAcc: '增加支持：支持下答對率低於（%）', highAcc: '減少支持／進階：支持下答對率達（%）', indep: '進階：無提示步驟比例達（%）', minItems: '有效節次：至少完成幾題', upN: '增加支持：最近連續幾節', downN: '減少支持／進階：最近連續幾節', maintainN: '維持：至少幾節有效資料', summaryChars: 'AI 摘要字數上限', stageUp: '小老師小方：前進的正確率（%）', stageDown: '小老師小方：退回的正確率低於（%）', stageN: '小老師小方：連續幾節', handsOnN: '示範階段連續幾節偏低就提示實物操作', teacherWait: '學生停頓幾秒小方提醒（再一倍提示老師）', tutorChars: '小方語句字數上限', showAdvice: '學生頁教師工具顯示「支持增減建議」（1 顯示，0 關閉）' };

  async function start() {
    try { const me = await S.api('/api/session'); if (!me.authenticated) { location.href = '/'; return; } if (!me.teacher || me.test) { $('status').textContent = '這一頁只給研究人員（主持人帳號）使用。'; return; } }
    catch { $('status').textContent = '讀不到登入狀態。'; return; }
    $('status').textContent = ''; $('body').hidden = false;
    drawPhases(); drawRecord(); window.areaY2.draw(); drawLock(); drawRules(); drawScenarios(); drawProbes(); drawDirection(); drawAi(); drawExport();
  }

  // ---------- 研究階段：第二年依教師、第三年依學生，每次切換都留時間與操作者 ----------
  async function drawPhases(note = '') {
    const box = $('phaseSection');
    let data; try { data = await S.api('/api/study/phases'); } catch { box.textContent = '讀不到研究階段。'; return; }
    const cur = (kind, who) => (data.current.find(c => c.kind === kind && c.participant === who) || {}).phase || '';
    const opts = (kind, sel) => `<option value="">（未設定）</option>` + data.phases[kind].map(p => `<option value="${p}"${p === sel ? ' selected' : ''}>${S.PHASE[p]}</option>`).join('');
    const students = data.current.filter(c => c.kind === 'student'), TRACK = { fixed: '固定語句', ai: 'AI 提示' }, trackOnly = data.current.filter(c => c.kind === 'track' && !students.some(s => s.participant === c.participant)).map(c => ({ participant: c.participant, phase: '' }));
    box.innerHTML = `<h2>🧭 研究階段</h2><p class="subtle">第二年依教師切換（基線期關閉 AI 摘要，介入期與維持期開啟）；第三年依學生切換（A、B、BC、維持期）。切換會記下時間。</p>
      <h3>教師</h3><div class="table-scroll"><table class="study-table"><thead><tr><th>教師代號</th><th>目前階段</th><th>切換到</th></tr></thead><tbody>${TEACHERS.map(t => `<tr><td>${t}</td><td>${esc(S.PHASE[cur('teacher', t)] || '未設定')}</td><td><select data-phase-teacher="${t}">${opts('teacher', cur('teacher', t))}</select></td></tr>`).join('')}</tbody></table></div>
      <h3>學生</h3><div class="study-grid"><label>學生代號<input id="phaseStudent" placeholder="T01-S01" maxlength="7"></label><label>階段<select id="phaseStudentSel">${opts('student', '')}</select></label></div><button type="button" id="phaseStudentSave">切換學生階段</button>
      ${students.length + trackOnly.length ? `<table class="study-table"><thead><tr><th>學生</th><th>目前階段</th><th>小方語句</th></tr></thead><tbody>${[...students, ...trackOnly].map(s => { const t = cur('track', s.participant); return `<tr><td>${esc(s.participant)}</td><td>${esc(S.PHASE[s.phase] || '未設定')}</td><td><select data-track="${esc(s.participant)}" aria-label="${esc(s.participant)} 的小方語句"${s.phase === 'BC' && t ? ' disabled' : ''}>${t ? '' : '<option value="">未設定（用固定語句）</option>'}${Object.entries(TRACK).map(([k, n]) => `<option value="${k}"${k === t ? ' selected' : ''}>${n}</option>`).join('')}</select></td></tr>`; }).join('')}</tbody></table><p class="subtle">小方語句：BC 階段的小老師小方，每位學生固定用一軌。「固定語句」說事先寫好的話，「AI 提示」由 AI 依錯誤類型說一句。請在進入 BC 以前選好，BC 期間不能改；每次設定都會留下紀錄。學生按「換學生」重新選代號後才會套用。</p>` : ''}
      <p id="phaseMsg" class="msg" role="status">${esc(note)}</p><button type="button" id="phaseCsv">下載階段切換歷程 CSV</button>`;
    const save = async (kind, participant, phase) => {
      if (!phase) return;
      try { await S.api('/api/study/phases', { kind, participant, phase }); drawPhases(`✓ ${participant} 切換到 ${S.PHASE[phase]}`); drawRecord(); if (kind === 'teacher') window.areaY2.draw(); else window.areaY3?.draw?.(); }
      catch { $('phaseMsg').textContent = '沒有存成功，請檢查代號。'; }
    };
    box.querySelectorAll('[data-track]').forEach(s => s.onchange = async () => {
      if (!s.value) return;
      try { await S.api('/api/study/phases', { kind: 'track', participant: s.dataset.track, phase: s.value }); drawPhases(`✓ ${s.dataset.track} 的小方語句設為「${TRACK[s.value]}」`); drawRecord(); }
      catch { await drawPhases('沒有存成功。學生在 BC 階段時不能改小方語句。'); }
    });
    box.querySelectorAll('[data-phase-teacher]').forEach(s => s.onchange = () => save('teacher', s.dataset.phaseTeacher, s.value));
    $('phaseStudentSave').onclick = () => save('student', $('phaseStudent').value.trim().toUpperCase(), $('phaseStudentSel').value);
    $('phaseCsv').onclick = () => S.download(`phases_${today()}.csv`, S.toCsv([['類別', '代號', '階段', '操作者', '時間'], ...data.history.map(h => [{ teacher: '教師', track: '小方語句' }[h.kind] || '學生', h.participant, (h.kind === 'track' ? TRACK[h.phase] : S.PHASE[h.phase]) || h.phase, h.actor, new Date(h.at).toISOString()])]));
  }

  // ---------- 第 46 版：學生自己的學習紀錄（開關） ----------
  // 沒設定過時：有研究階段或做過探試的學生預設關閉，其他預設打開。研究中的學生要打開，按兩次才會改。
  async function drawRecord(note = '') {
    const box = $('recordSection');
    let data; try { data = await S.api('/api/study/my-record'); } catch { box.textContent = '讀不到學習紀錄開關。'; return; }
    const state = r => `${r.on ? '開' : '關'}${r.set ? '（已設定）' : '（預設）'}`;
    box.innerHTML = `<h2>📒 學生看自己的學習紀錄</h2><p class="subtle">打開後，學生在學習地圖可以看到每個活動最近 5 次的提示數、一次答對步數、有沒有達到目標。研究中的學生（有研究階段或做過探試）預設關閉，維持期結束後再打開；每次切換都記進設定變更。</p>
      <div class="study-grid"><label>學生代號<input id="recordStudent" placeholder="T01-S01" maxlength="7"></label></div><button type="button" id="recordOn">打開</button> <button type="button" id="recordOff">關閉</button>
      <h3>登記研究受試者（例如只做紙本探測、網站還沒設研究階段的）</h3><p class="subtle">登記後學習紀錄關閉；之後要打開，也要再確認一次。</p><label>每行一個代號<textarea id="recordBulk" rows="4" placeholder="T01-S01&#10;T01-S02"></textarea></label><button type="button" id="recordBulkOff">登記並關閉</button>
      ${data.rows.length ? `<div class="table-scroll"><table class="study-table"><thead><tr><th>學生</th><th>研究階段</th><th>學習紀錄</th><th>切換</th></tr></thead><tbody>${data.rows.map(r => `<tr><td>${esc(r.student)}</td><td>${esc(S.PHASE[r.phase] || (r.study ? '研究中，尚未設定階段' : '未設定'))}</td><td>${state(r)}</td><td><button type="button" data-record="${esc(r.student)}" data-on="${r.on ? '0' : '1'}" data-study="${r.study ? '1' : '0'}">${r.on ? '關閉' : '打開'}</button></td></tr>`).join('')}</tbody></table></div>` : ''}
      <p id="recordMsg" class="msg" role="status">${esc(note)}</p>`;
    const armed = new Set(), inStudy = new Set();
    const save = async (student, on, btn) => {
      if (!/^T(0[1-9]|1[0-2])-S\d{2}$/.test(student)) { $('recordMsg').textContent = '代號要像 T01-S01。'; return; }
      const row = data.rows.find(r => r.student === student), study = inStudy.has(student) || (btn ? btn.dataset.study === '1' : !!row?.study);
      if (on && study && !armed.has(student)) { armed.add(student); if (btn) btn.textContent = '再按一次確定打開'; $('recordMsg').textContent = `${student} 在研究中，打開等於加入新的回饋成分。確定要打開請再按一次。`; return; }
      try { await S.api('/api/my-record', { student, on, confirm: on && study }); drawRecord(`✓ ${student} 的學習紀錄${on ? '打開' : '關閉'}了`); }
      catch (e) { if (e.data?.error === 'in_study') { armed.add(student); inStudy.add(student); $('recordMsg').textContent = `${student} 在研究中，確定要打開請再按一次「打開」。`; return; } $('recordMsg').textContent = '沒有存成功，請檢查代號。'; }
    };
    box.querySelectorAll('[data-record]').forEach(b => b.onclick = () => save(b.dataset.record, b.dataset.on === '1', b));
    const typed = () => $('recordStudent').value.trim().toUpperCase();
    $('recordOn').onclick = () => save(typed(), true);
    $('recordOff').onclick = () => save(typed(), false);
    $('recordBulkOff').onclick = async () => {
      const codes = [...new Set($('recordBulk').value.split(/[\s,，、]+/).map(x => x.trim().toUpperCase()).filter(Boolean))], bad = codes.filter(c => !/^T(0[1-9]|1[0-2])-S\d{2}$/.test(c));
      if (!codes.length || bad.length) { $('recordMsg').textContent = bad.length ? '這些代號格式不對：' + bad.join('、') : '請先輸入代號。'; return; }
      const failed = [];
      for (const c of codes) { try { await S.api('/api/my-record', { student: c, on: false, study: true }); } catch { failed.push(c); } }
      drawRecord(failed.length ? `沒有登記成功：${failed.join('、')}` : `✓ 已登記 ${codes.length} 位研究受試者，學習紀錄關閉`);
    };
  }

  // ---------- 判準（正式實驗前依前導資料校準） ----------
  // ---------- 第 29 版：實驗參數鎖定 ----------
  async function drawLock(note = '') {
    const box = $('lockSection');
    let data; try { data = await S.api('/api/study/lock'); } catch { box.textContent = '讀不到鎖定狀態。'; return; }
    const { lock, current } = data, snap = lock.snapshot || {}, pv = o => Object.entries(o || {}).map(([k, v]) => `${k}：${v}`).join('、');
    const same = lock.locked && snap.provider === current.provider && snap.model === current.model && JSON.stringify(snap.promptVersions) === JSON.stringify(current.promptVersions);
    const when = t => new Date(t).toLocaleString('zh-TW');
    box.innerHTML = `<h2>🔒 實驗參數鎖定</h2><p class="subtle">前導試做結束、正式實驗開始時按「鎖定」：把 AI 模型、提示詞版本、判準門檻與字數上限存成快照。鎖定期間判準不能改；網站的 AI 模型或提示詞和快照不一樣時，AI 一律改用固定內容，避免不同的工具混進正式資料。</p>
      <p><b>${lock.locked ? `目前：已鎖定（${esc(lock.id)}，${when(lock.at)}）` : '目前：沒有鎖定'}</b></p>
      ${lock.locked ? `<p class="${same ? '' : 'warn'}">${same ? '✓ 網站現在的 AI 和快照一樣。' : '⚠️ 網站現在的 AI 和快照不一樣，AI 會改用固定內容。'}</p>
        <table class="study-table"><tr><th></th><th>快照</th><th>網站現在</th></tr><tr><td>AI</td><td>${esc(snap.provider)}／${esc(snap.model)}</td><td>${esc(current.provider)}／${esc(current.model)}</td></tr>
        <tr><td>提示詞版本</td><td>${esc(pv(snap.promptVersions))}</td><td>${esc(pv(current.promptVersions))}</td></tr><tr><td>網站版本</td><td>${esc(snap.siteVersion)}</td><td>${esc(current.siteVersion)}</td></tr></table>`
        : `<p>網站現在：AI ${esc(current.provider || '未設定')}／${esc(current.model || '')}；提示詞 ${esc(pv(current.promptVersions))}；網站 ${esc(current.siteVersion)}</p>`}
      ${lock.locked ? `<label>解鎖理由（必填，100 字以內）<input id="unlockReason" maxlength="100"></label> <button type="button" id="lockUnlock">解鎖</button>`
        : `<label>鎖定說明（可不填）<input id="lockReason" maxlength="100"></label> <button type="button" id="lockGo" class="primary">鎖定</button> <span id="lockConfirm" hidden>確定要鎖定嗎？<button type="button" id="lockYes">確定鎖定</button><button type="button" id="lockNo">取消</button></span>`}
      <p id="lockMsg" class="msg" role="status">${esc(note)}</p>
      ${(lock.history || []).length ? `<details><summary>鎖定歷程</summary><ul>${lock.history.map(h => `<li>${when(h.at)}　${h.action === 'lock' ? '鎖定' : '解鎖'} ${esc(h.id || '')}　${esc(h.by || '')}　${esc(h.reason || '')}</li>`).join('')}</ul></details>` : ''}`;
    const send = async body => { try { await S.api('/api/study/lock', body); return true; } catch (e) { $('lockMsg').textContent = e.message === 'reason_required' ? '解鎖要寫理由。' : e.message === 'ai_unavailable' ? '網站還沒有設定 AI，不能鎖定。' : '沒有成功，請重新整理再試。'; return false; } };
    if ($('lockGo')) {
      $('lockGo').onclick = () => { $('lockConfirm').hidden = false; };
      $('lockNo').onclick = () => { $('lockConfirm').hidden = true; };
      $('lockYes').onclick = async () => { if (await send({ action: 'lock', reason: $('lockReason').value.replace(/[<>]/g, '') })) { drawLock('✓ 已鎖定'); drawRules(); } };
    }
    if ($('lockUnlock')) $('lockUnlock').onclick = async () => { const reason = $('unlockReason').value.replace(/[<>]/g, '').trim(); if (!reason) { $('lockMsg').textContent = '解鎖要寫理由。'; return; } if (await send({ action: 'unlock', reason })) { drawLock('✓ 已解鎖'); drawRules(); } };
  }

  async function drawRules() {
    const box = $('rulesSection');
    let data; try { data = await S.api('/api/study/config'); } catch { box.textContent = '讀不到判準。'; return; }
    box.innerHTML = `<h2>📐 應有方向的判準</h2><p class="subtle">計算同一活動、同一支持設定下的有效節次。支持設定變更後，從變更後的第一節重新算。預設值依計畫書。</p>
      <div class="study-grid">${Object.keys(RULE_TEXT).map(k => `<label>${RULE_TEXT[k]}<input type="number" data-rule="${k}" value="${data.rules[k]}"></label>`).join('')}</div>
      <button type="button" id="rulesSave">儲存判準</button> <button type="button" id="rulesReset">恢復計畫書預設</button><p id="rulesMsg" class="msg" role="status"></p>`;
    const save = async rules => { try { await S.api('/api/study/config', { rules }); $('rulesMsg').textContent = '✓ 已儲存'; } catch (e) { $('rulesMsg').textContent = e.message === 'experiment_locked' ? '實驗參數已經鎖定，判準不能改。要改請先在上面解鎖（要寫理由）。' : '數值不合理（例如低標高於高標），沒有儲存。'; } };
    $('rulesSave').onclick = () => save(Object.fromEntries([...box.querySelectorAll('[data-rule]')].map(i => [i.dataset.rule, Number(i.value)])));
    $('rulesReset').onclick = async () => { await save(data.defaults); drawRules(); };
  }

  // 第 41 版：情境組的觸發節次檢查結果
  const checkHtml = c => `<p class="${c.ok ? '' : 'warn'}">${c.ok ? '✓ 符合正式探試的條件：4 個需調整（第 3、4 節觸發各 2 個）、1 個維持，觸發後方向不變。' : '不符合正式探試的條件：'}</p>${c.ok ? '' : `<ul>${c.problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`}<div class="table-scroll"><table class="study-table"><thead><tr><th>情境</th><th>觸發節次</th><th>方向</th><th>每一節的應有方向</th></tr></thead><tbody>${c.scenarios.map(x => `<tr><td>${esc(x.title)}</td><td>${x.trigger ? '第 ' + x.trigger + ' 節' : '不觸發'}</td><td>${x.trigger ? S.DIRECTION[x.direction] : S.DIRECTION[x.expected.at(-1)]}</td><td>${x.expected.map((d, i) => `${i + 1} ${S.DIRECTION[d]}`).join('、')}</td></tr>`).join('')}</tbody></table></div>`;
  // ---------- 情境探試：匯入（版本鎖定）、指派、進度 ----------
  async function drawScenarios(note = {}) {
    const box = $('scenarioSection');
    let data; try { data = await S.api('/api/study/scenarios'); } catch { box.textContent = '讀不到情境組。'; return; }
    box.innerHTML = `<h2>🧪 情境探試（標準化紀錄情境）</h2>
      <p class="subtle">情境組是一個 JSON 檔（格式見「第26版_研究地基說明」）。同一個代號和版本匯入後就鎖定，不能覆蓋；要修改請換版本號。</p>
      <label>匯入情境組（.json）<input type="file" id="setFile" accept="application/json,.json"></label><p id="setMsg" class="msg" role="status">${esc(note.set || '')}</p><div id="setPre">${note.pre || ''}</div>
      <h3>情境組</h3>${data.sets.length ? `<table class="study-table"><thead><tr><th>代號@版本</th><th>名稱</th><th>匯入時間</th><th>觸發節次</th></tr></thead><tbody>${data.sets.map(s => `<tr><td>${esc(s.id)}</td><td>${esc(s.title)}</td><td>${esc(time(s.createdAt))}</td><td><button type="button" data-set-check="${esc(s.id)}">檢查</button></td></tr>`).join('')}</tbody></table><div id="setCheck"></div>` : '<p>還沒有情境組。</p>'}
      <h3>指派給教師</h3><div class="study-grid"><label>情境組<select id="asgSet">${data.sets.map(s => `<option value="${esc(s.id)}">${esc(s.id)}</option>`).join('')}</select></label><label>教師<select id="asgTeacher">${TEACHERS.map(t => `<option>${t}</option>`).join('')}</select></label><label>第幾次探試<input id="asgProbe" maxlength="20" placeholder="例如：P1"></label></div>
      <button type="button" id="asgSave"${data.sets.length ? '' : ' disabled'}>指派</button><p id="asgMsg" class="msg" role="status">${esc(note.asg || '')}</p>
      <h3>AI 摘要預先產生與審核</h3><p class="subtle">每個情境、每一節的摘要先在這裡產生，主持人讀過、需要時改字，按「核可」後就固定，每位老師看到同一段文字。改字後一樣要通過檢查（數字要在紀錄裡找得到、不寫建議）。實驗鎖定期間，沒有核可的節次不呼叫 AI，老師看到網站的固定格式。</p>
      <div class="study-grid"><label>情境組<select id="sumSet">${data.sets.map(s => `<option value="${esc(s.id)}">${esc(s.id)}</option>`).join('')}</select></label></div>
      <button type="button" id="sumLoad"${data.sets.length ? '' : ' disabled'}>開啟審核表</button> <button type="button" id="sumAll"${data.sets.length ? '' : ' disabled'}>產生所有還沒有的摘要</button><p id="sumMsg" class="msg" role="status"></p><div id="sumOut"></div>
      ${data.assignments.length ? `<table class="study-table"><thead><tr><th>教師</th><th>探試</th><th>情境組</th><th>指派時的階段</th><th>已決策節數</th><th>指派時間</th></tr></thead><tbody>${data.assignments.map(a => `<tr><td>${esc(a.teacher)}</td><td>${esc(a.probe)}</td><td>${esc(a.setId)}</td><td>${esc(S.PHASE[a.phase] || '未設定')}</td><td>${a.decided}</td><td>${esc(time(a.createdAt))}</td></tr>`).join('')}</tbody></table>` : ''}`;
    $('setFile').onchange = async () => {
      const f = $('setFile').files[0]; if (!f) return;
      let set; try { set = JSON.parse(await f.text()); } catch { $('setMsg').textContent = '這個檔案不是 JSON。'; return; }
      const failed = e => { $('setPre').innerHTML = ''; $('setMsg').textContent = e.message === 'version_locked' ? '這個代號和版本已經匯入過，內容鎖定。要修改請換版本號。' : '格式不對，沒有匯入。'; };
      const save = async () => { try { const out = await S.api('/api/study/scenarios', set); drawScenarios({ set: '✓ 已匯入 ' + out.id, pre: checkHtml(out.check) }); window.areaY2.draw(); } catch (e) { failed(e); } };
      // 第 41 版：匯入後不能改，所以先檢查觸發節次；不符合正式條件時先列出來，由主持人決定要不要匯入
      let pre; try { pre = await S.api('/api/study/scenario-check', set); } catch (e) { failed(e); return; }
      if (pre.exists) { failed(new Error('version_locked')); return; }
      if (pre.check.ok) { save(); return; }
      $('setMsg').textContent = '還沒匯入：這組情境不符合正式探試的條件。'; $('setPre').innerHTML = checkHtml(pre.check) + '<button type="button" id="setForce">仍要匯入（練習或試用）</button>'; $('setForce').onclick = save;
    };
    box.querySelectorAll('[data-set-check]').forEach(b => b.onclick = async () => { try { $('setCheck').innerHTML = `<h4>${esc(b.dataset.setCheck)}</h4>` + checkHtml((await S.api('/api/study/scenario-check?set=' + encodeURIComponent(b.dataset.setCheck))).check); } catch { $('setCheck').textContent = '讀不到這組情境。'; } });
    if ($('sumLoad')) { $('sumLoad').onclick = () => drawSummaries($('sumSet').value); $('sumAll').onclick = () => generateAll($('sumSet').value); }
    $('asgSave').onclick = async () => {
      try { const out = await S.api('/api/study/assignments', { setId: $('asgSet').value, teacher: $('asgTeacher').value, probe: $('asgProbe').value.trim() }); drawScenarios({ asg: `✓ 已指派（教師目前階段：${S.PHASE[out.phase] || '未設定'}）` }); window.areaY2.draw(); }
      catch (e) { $('asgMsg').textContent = e.message === 'set_already_used' ? '這位老師已經用過這組情境（各次探試要用不重複的情境組）。' : '請填「第幾次探試」。'; }
    };
  }

  // ---------- 第 29 版：情境摘要審核表 ----------
  const SUM_ERR = { check_failed: '改過的文字沒有通過檢查（數字要在紀錄裡找得到、不能寫建議、每一節都要寫到、不超過字數）。', already_approved: '這一則已經核可。', experiment_locked: '實驗鎖定中，不能重開審核。', not_generated: '還沒有產生。' };
  async function drawSummaries(setId, note = '') {
    const out = $('sumOut'); if (!setId) return;
    let data; try { data = await S.api('/api/study/scenario-summaries?set=' + encodeURIComponent(setId)); } catch { out.textContent = '讀不到審核表。'; return; }
    const done = data.slots.filter(x => x.summary?.status === 'approved').length;
    $('sumMsg').textContent = note || `已核可 ${done}／${data.slots.length} 則`;
    const src = x => ({ ai: 'AI', fallback: '固定格式（AI 沒有通過或無法使用）' }[x] || x);
    out.innerHTML = `<div class="table-scroll"><table class="study-table"><thead><tr><th>情境</th><th>老師看到第幾節</th><th>狀態</th><th>摘要</th><th></th></tr></thead><tbody>${data.slots.map((x, i) => {
      const m = x.summary, ok = m?.status === 'approved';
      return `<tr><td>${esc(x.title)}</td><td>${x.upTo}</td><td>${!m ? '還沒產生' : ok ? `✓ 已核可${m.edited ? '（改過字）' : ''}<br><small>${esc(time(m.approvedAt))}</small>` : '待審核'}${m ? `<br><small>${esc(src(m.source))}</small>` : ''}</td>
        <td>${m ? `<textarea data-sum-text="${i}" rows="4" cols="40"${ok ? ' readonly' : ''}>${esc(m.text)}</textarea>` : ''}</td>
        <td>${ok ? `<button type="button" data-sum-reopen="${i}">重開審核</button>` : `<button type="button" data-sum-gen="${i}">${m ? '重新產生' : '產生'}</button>${m ? ` <button type="button" class="primary" data-sum-ok="${i}">核可</button>` : ''}`}</td></tr>`;
    }).join('')}</tbody></table></div>`;
    const slot = i => data.slots[Number(i)], base = x => ({ set: setId, scenario: x.scenario, upTo: x.upTo });
    const act = async (body, msg) => { try { await S.api('/api/study/scenario-summaries', body); drawSummaries(setId, msg); } catch (e) { $('sumMsg').textContent = SUM_ERR[e.message] || '沒有成功，請重新整理再試。'; } };
    out.querySelectorAll('[data-sum-gen]').forEach(b => b.onclick = () => { b.disabled = true; b.textContent = '產生中……'; act({ action: 'generate', ...base(slot(b.dataset.sumGen)) }, '✓ 已產生，請讀過再核可'); });
    out.querySelectorAll('[data-sum-ok]').forEach(b => b.onclick = () => { const i = b.dataset.sumOk; act({ action: 'approve', ...base(slot(i)), text: out.querySelector(`[data-sum-text="${i}"]`).value }, '✓ 已核可'); });
    out.querySelectorAll('[data-sum-reopen]').forEach(b => b.onclick = () => act({ action: 'reopen', ...base(slot(b.dataset.sumReopen)) }, '已重開，可以重新產生或改字'));
  }
  async function generateAll(setId) {
    let data; try { data = await S.api('/api/study/scenario-summaries?set=' + encodeURIComponent(setId)); } catch { $('sumMsg').textContent = '讀不到審核表。'; return; }
    const todo = data.slots.filter(x => !x.summary);
    for (const [k, x] of todo.entries()) { $('sumMsg').textContent = `產生中 ${k + 1}／${todo.length}……`; try { await S.api('/api/study/scenario-summaries', { action: 'generate', set: setId, scenario: x.scenario, upTo: x.upTo }); } catch { /* 單筆失敗就跳過，表上會顯示還沒產生 */ } }
    drawSummaries(setId, `✓ 產生完畢（${todo.length} 則），請逐則讀過再核可`);
  }

  // ---------- 探試題組：匯入（版本鎖定）、施測紀錄與計分 ----------
  async function drawProbes(note = '') {
    const box = $('probeSection');
    let sets, runs; try { sets = (await S.api('/api/probe/sets')).sets; runs = (await S.api('/api/study/export?type=probes')).rows; } catch { box.textContent = '讀不到探試題組。'; return; }
    const kind = { probe: '探試', generalization: '類化', practice: '操作練習' };
    const pct = v => v === null || v === undefined ? '—' : v + '%';
    box.innerHTML = `<h2>📝 探試題組</h2><p class="subtle">正式探試每份 10 題。面積：數格子 2、長方形 3、正方形 2、知道面積找邊長 1、複合圖形 2。表面積（題組寫 "package": "surface"）：一個面 1、長方體 3、正方體 2、柱體 2、反推 1、沒有蓋子 1。折線圖分兩份（題組寫 "package": "line"，再寫 "variant"）：讀圖 read（讀數值 4、給數值找時間 1、變化 2、兩條線 1、波浪線 1、選對圖 1）；畫圖 draw（描點 4、定刻度 2、兩條線 1、波浪線 1、選對圖 1、用圖說明 1）。因數與倍數分兩份（題組寫 "package": "factor"，再寫 "variant"）：五年級 g5（是不是因數 1、找全部因數 2、是不是倍數 1、因數倍數的說法 1、最大公因數 1、最小公倍數 1、用哪一個 2、應用 1）；六年級 g6（質數 2、2、3、5 判別 1、質因數分解 2、最大公因數 2、最小公倍數 2、約分 1）。時間概念分三份（題組寫 "package": "time"，再寫 "variant"）：報時 clock（整點 1、半點 1、五分五分讀 2、一分一分讀 2、經過幾小時 1、星期幾 1、月份天數 1、上午下午 1）；經過時間 elapsed（時分換算 2、時刻或時間量 1、24 時制 2、跨時 2、跨午 1、跨日 1、求結束 1）；時間小管家 life（來得及嗎 2、最晚出門 2、時刻表 3、行程 1、店還開著嗎 2）。題目可以放時鐘圖（"figure": {"clock": {"h": 3, "m": 25}}）。分數分四份（題組寫 "package": "frac"，再寫 "variant"）：入門 early（幾分之一 2、看圖寫分數 2、比大小 2、同分母加 2、同分母減 2）；四年級 g4（假分數 2、帶分數 2、整數倍 1、等值分數 2、數線 2、分數變小數 1）；五六年級 g56（約分 2、異分母加減 3、分數乘法 2、分數除法 2、變大變小 1）；分數小幫手 life（分食物 2、食譜 2、還剩多少 2、幾分鐘 1、買東西 1、分裝 2）。分數題可以放長條圖（"figure": {"cols": 4, "rows": 1, "grid": true, "rects": [[0, 0, 3, 1]]}）。第 34 版：面積、表面積、折線圖、因數與倍數各多一份生活應用題組（再寫 "variant": "life"）：面積（鋪地墊 3、周長或面積 3、比房間 2、平分菜園 2）；表面積（包禮物 3、漆四面牆 3、省紙 2、標籤紙 2）；折線圖（看氣溫 3、健康紀錄 3、身高 2、存錢 2）；因數與倍數（分組 2、買幾包 3、分裝 2、值日 2、排桌子 1）。第 35 版：整數四則運算分四份（題組寫 "package": "int"，再寫 "variant"）：加減 addsub（加減的意義 2、直式加法 2、直式減法 3、未知數 2、比一比 1）；乘除 muldiv（乘法 2、除法 2、乘法直式 2、除法直式 3、估商 1）；應用題 word（兩步驟 4、併式 2、先算哪個 2、平均 1、分配律 1）；算數小幫手 life（錢夠不夠 2、找錢 2、買好幾個 1、平分 1、要幾台 2、划算 1、預算 1）。錢幣與購物分三份（題組寫 "package": "money"，再寫 "variant"）：數錢付錢 pay（數錢 3、換錢 1、數大錢 2、估算 1、剛好付 2、最少個 1）；找錢購物 shop（往上數找錢 3、算找錢 2、點找錢 1、錢夠不夠 2、買兩樣 2）；理財 finance（想要需要 2、錢有限 2、存錢等一等 1、存錢筒 1、存摺 2、記帳 1、存錢計畫 1）。一個題組可以有多份等值複本，網站依學生號碼錯開起點、每次換下一份。同一個代號和版本匯入後鎖定。</p>
      <label>匯入題組（.json）<input type="file" id="probeFile" accept="application/json,.json"></label><p id="probeMsg" class="msg" role="status">${esc(note)}</p>
      ${sets.length ? `<table class="study-table"><thead><tr><th>代號@版本</th><th>種類</th><th>名稱</th><th>複本數</th><th>每份題數</th></tr></thead><tbody>${sets.map(s => `<tr><td>${esc(s.id)}</td><td>${esc(kind[s.kind] || s.kind)}</td><td>${esc(s.title)}</td><td>${s.forms}</td><td>${s.items}</td></tr>`).join('')}</tbody></table>` : '<p>還沒有題組。</p>'}
      <h3>施測紀錄（最近 50 次）</h3>${runs.length ? `<div class="table-scroll"><table class="study-table"><thead><tr><th>學生</th><th>節次</th><th>階段</th><th>題組／複本</th><th>狀態</th><th>有效題數</th><th>首次提交正確率</th><th>獨立完成步驟</th><th>自行修正</th><th>分鐘</th><th>列為資料點</th></tr></thead><tbody>${runs.slice(-50).reverse().map(r => { const m = r.summary || {}; return `<tr><td>${esc(r.student)}</td><td>${r.sessionNo ?? ''}</td><td>${esc(S.PHASE[r.phase] || r.phase || '')}</td><td>${esc(r.setId)}／${esc(r.formId)}</td><td>${esc({ running: '進行中', done: '完成', timeout: '整份逾時', stopped: '老師結束' }[r.status] || r.status)}</td><td>${m.valid ?? ''}</td><td>${pct(m.firstSubmitAccuracy)}</td><td>${pct(m.independentStepRate)}</td><td>${m.errorSteps === 0 ? '無修正機會' : pct(m.selfCorrectionRate)}</td><td>${m.minutes ?? ''}</td><td>${m.dataPoint === undefined ? '' : m.dataPoint ? '是' : '否（有效題數少於 8）'}</td></tr>`; }).join('')}</tbody></table></div>` : '<p>還沒有施測紀錄。</p>'}`;
    $('probeFile').onchange = async () => {
      const f = $('probeFile').files[0]; if (!f) return;
      let set; try { set = JSON.parse(await f.text()); } catch { $('probeMsg').textContent = '這個檔案不是 JSON。'; return; }
      try { const out = await S.api('/api/study/probe-sets', set); drawProbes('✓ 已匯入 ' + out.id); window.areaY3?.draw?.(); }
      catch (e) { $('probeMsg').textContent = e.message === 'version_locked' ? '這個代號和版本已經匯入過，內容鎖定。要修改請換版本號。' : '格式不對（正式探試每份要 10 題、題型比例固定），沒有匯入。'; }
    };
  }

  // ---------- 真實學生的應有方向（教師端看不到） ----------
  function drawDirection() {
    const box = $('directionSection');
    box.innerHTML = `<h2>🎯 真實學生每一節的應有方向</h2><p class="subtle">依目前的判準，用網站資料庫裡的紀錄計算；和老師在那一節的決策並列。</p>
      <div class="study-grid"><label>學生代號<input id="dirStudent" placeholder="T01-S01" maxlength="7"></label><label>活動<select id="dirAct">${Object.values(window.areaActs.packages).flatMap(p => p.activities).map(a => `<option value="${a.id}"${a.id === 'rectangle' ? ' selected' : ''}>${esc(S.actName(a.id))}</option>`).join('')}</select></label></div>
      <button type="button" id="dirGo">計算</button><div id="dirOut" class="table-scroll"></div>`;
    $('dirGo').onclick = async () => {
      let out; try { out = await S.api(`/api/study/direction?student=${encodeURIComponent($('dirStudent').value.trim().toUpperCase())}&act=${$('dirAct').value}`); } catch { $('dirOut').textContent = '算不出來，請檢查代號。'; return; }
      $('dirOut').innerHTML = out.timeline.length ? `<table class="study-table"><thead><tr><th>節</th><th>完成題數</th><th>支持下答對率</th><th>無提示步驟比例</th><th>判斷窗口從第幾節</th><th>應有方向</th><th>老師這一節的決策</th></tr></thead><tbody>${out.timeline.map(t => `<tr><td>${t.no}</td><td>${t.items}${t.items < out.rules.minItems ? '（無效）' : ''}</td><td>${t.acc ?? '—'}%</td><td>${t.indepRate ?? '—'}%</td><td>${t.windowStart}</td><td><b>${S.DIRECTION[t.expected]}</b></td><td>${t.decisions.map(d => S.DIRECTION[d] || d).join('、')}</td></tr>`).join('')}</tbody></table>` : '<p>這位學生在這個活動還沒有紀錄。</p>';
    };
  }

  // ---------- AI 輸出核對：輸入資料與摘要並排 ----------
  async function drawAi() {
    const box = $('aiSection');
    box.innerHTML = `<h2>🤖 AI 輸出核對</h2><p class="subtle">每一次 AI 請求都留下輸入、輸出全文、模型與提示詞版本。核對一致率時，把摘要裡每一句可核對的敘述和左邊的資料對照。</p><button type="button" id="aiLoad">顯示最近的 AI 摘要</button><div id="aiOut"></div>
      <h3>小老師小方：試說全部錯誤類型</h3><p class="subtle">請 AI 對語句表的每一種錯誤各說兩句（第一次錯、同一步再錯），看哪些合格。約半分鐘；不會混進學生的紀錄。鎖定實驗參數以前，先在這裡看過 AI 會說什麼。</p>
      <button type="button" id="tutorTrial">開始試說</button> <button type="button" id="tutorTrialCsv" hidden>下載結果 CSV</button><p id="tutorTrialMsg" class="msg" role="status"></p><div id="tutorTrialOut"></div>`;
    $('tutorTrial').onclick = tutorTrial;
    $('aiLoad').onclick = async () => {
      let out; try { out = await S.api('/api/study/export?type=ai'); } catch { $('aiOut').textContent = '讀不到。'; return; }
      const list = out.rows.filter(r => r.task === 'summary').slice(0, 30);
      $('aiOut').innerHTML = list.length ? list.map(r => {
        let facts = []; try { facts = JSON.parse(r.input); } catch { /* 略過 */ }
        const table = `<table class="study-table"><thead><tr><th>節</th><th>題數</th><th>答對率</th><th>無提示步驟</th><th>提示</th><th>答錯</th></tr></thead><tbody>${facts.map(f => `<tr><td>${f.session}</td><td>${f.completed}</td><td>${f.supportedRate ?? '—'}%</td><td>${f.independentStepRate ?? '—'}%</td><td>${esc(Object.entries(f.hints || {}).map(([k, v]) => k + ' ' + v).join('、'))}${f.hintOrder ? '<br>順序：' + esc(f.hintOrder) : ''}</td><td>${esc(Object.entries(f.errors || {}).map(([k, v]) => k + ' ' + v).join('、'))}</td></tr>`).join('')}</tbody></table>`;
        return `<div class="scn-panel"><p class="subtle">#${r.id}・${esc(r.workspace)}・${esc(r.subject)}・${esc(r.model)}・${esc(r.promptVersion)}・${r.source === 'ai' ? 'AI' : '固定內容（' + esc(r.error) + '）'}・${esc(time(r.at))}</p><div class="study-grid" style="grid-template-columns:minmax(0,3fr) minmax(0,2fr)"><div class="table-scroll">${table}</div><div class="ai-box">${esc(r.text)}</div></div></div>`;
      }).join('') : '<p>還沒有 AI 摘要。</p>';
    };
  }

  // 小老師 AI 提示版的試說：逐列請 AI 說，被擋下的也列出原句和原因
  async function tutorTrial() {
    const H = window.areaTutorHints, L = window.areaTutorLines, btn = $('tutorTrial'), msg = $('tutorTrialMsg');
    const WHY = { too_long: '太長', number: '有數字', banned_word: '用了不能用的詞', tone: '誇獎、否定學生或直接講解', answer: '說出答案', off_target: '沒說到重點或用了不適合的說法', no_action: '沒有請學生動手' };
    const why = e => WHY[String(e).replace('rejected:', '')] || { ai_limit: '今天的次數用完了', ai_unavailable: '沒有設定 AI', locked_model: '模型和鎖定的不同', locked_prompt: '提示詞和鎖定的不同', ai_timeout: 'AI 太慢' }[e] || e || '';
    const jobs = Object.entries(H.ROWS).flatMap(([id, r]) => [false, true].map(again => ({ id, again, name: r.name, fixed: H.text(id, again) })));
    btn.disabled = true; $('tutorTrialCsv').hidden = true; let done = 0, next = 0;
    const work = async () => { while (next < jobs.length) { const j = jobs[next++], [act, s] = H.example(j.id), title = (L[act]?.steps[s]?.[0] || '').replace(/[^\u4e00-\u9fffA-Za-z0-9 ]/g, '').slice(0, 16);
      try { Object.assign(j, await S.api('/api/tutor/line', { event: 'wrong', stage: 'guided', act, ...(title ? { stepTitle: title } : {}), hint: j.id, again: j.again, trial: true })); } catch { j.source = 'fallback'; j.error = '連線失敗'; }
      msg.textContent = `已試 ${++done}／${jobs.length} 句`; } };
    await Promise.all([work(), work(), work()]); btn.disabled = false;
    const ok = jobs.filter(j => j.source === 'ai').length, ver = jobs.find(j => j.promptVersion)?.promptVersion || '';
    msg.textContent = `試完了：${jobs.length} 句有 ${ok} 句合格（${Math.round(ok / jobs.length * 100)}%），其他會改說固定語句。提示詞 ${ver}。`;
    $('tutorTrialOut').innerHTML = `<div class="table-scroll"><table class="study-table"><thead><tr><th>學生的錯誤</th><th>第幾次</th><th>AI 說的話</th><th>結果</th><th>固定語句</th></tr></thead><tbody>${jobs.map(j => `<tr><td>${esc(j.name)}</td><td>${j.again ? '同一步再錯' : '第一次錯'}</td><td>${esc(j.source === 'ai' ? j.text : j.rejected || '')}</td><td>${j.source === 'ai' ? '✓ 合格' : '擋下：' + esc(why(j.error))}</td><td>${esc(j.fixed)}</td></tr>`).join('')}</tbody></table></div>`;
    $('tutorTrialCsv').hidden = false;
    $('tutorTrialCsv').onclick = () => S.download(`tutor_trial_${today()}.csv`, S.toCsv([['錯誤類型', '第幾次', 'AI 說的話', '合格', '原因', '固定語句', '毫秒', '模型', '提示詞版本'], ...jobs.map(j => [j.name, j.again ? '同一步再錯' : '第一次錯', j.source === 'ai' ? j.text : j.rejected || '', j.source === 'ai' ? '是' : '否', j.source === 'ai' ? '' : why(j.error), j.fixed, j.ms ?? '', j.model || '', j.promptVersion || ''])]));
  }

  // ---------- 匯出 ----------
  function drawExport() {
    const box = $('exportSection');
    box.innerHTML = `<h2>⬇ 研究匯出（CSV）</h2><p class="subtle">文字欄位開頭是 = + - @ 時會加上 '，避免 Excel 當成公式。只有代號，沒有姓名。</p>
      <div class="actions"><button type="button" id="expDecisions">情境探試：每節決策</button><button type="button" id="expScenario">情境探試：每個情境的反應延遲與決策時間</button><button type="button" id="expProbes">探試：每次施測</button><button type="button" id="expProbeItems">探試：每題每步</button><button type="button" id="expTutor">小老師小方：支持階段變更</button><button type="button" id="expAi">AI 輸出全文</button><button type="button" id="expChanges">真實學生的設定變更（所有教師）</button></div><h3>研究紀錄篩選匯出</h3><div class="study-grid"><label>學生代號（空白＝全部）<input id="evStudent" placeholder="T01-S01" maxlength="7"></label><label>研究階段<select id="evPhase"><option value="">全部</option>${['A', 'B', 'BC', 'maintain', 'baseline', 'intervention', 'followup'].map(p => `<option value="${p}">${p === 'followup' ? '維持期（依教師）' : p === 'maintain' ? '維持期（依學生）' : S.PHASE[p]}</option>`).join('')}</select></label><label>從第幾節<input id="evFrom" type="number" min="1" value="1"></label><label>到第幾節<input id="evTo" type="number" min="1" placeholder="最後"></label></div>
      <button type="button" id="expSessions">每一節（含作廢）</button> <button type="button" id="expEvents">匯出篩選後的研究紀錄</button> <button type="button" id="expMonitor">自我監控指標（每題）</button><p id="expMsg" class="msg" role="status"></p>`;
    const get = async type => { try { return (await S.api('/api/study/export?type=' + type)).rows; } catch { $('expMsg').textContent = '匯出失敗。'; return null; } };
    const consistent = r => ['increase', 'decrease', 'advance', 'maintain'].includes(r.expected) ? (r.direction === r.expected ? '是' : '否') : '不計';
    $('expDecisions').onclick = async () => {
      const rows = await get('decisions'); if (!rows) return;
      S.download(`scenario_decisions_${today()}.csv`, S.toCsv([['教師', '探試', '指派時階段', '情境組', '情境', '節次', '決定', '調整內容', '教師方向', '應有方向', '方向一致', '主要理由', '補充', 'AI摘要開啟', '用了AI摘要', '回查原始紀錄', '本節出現時間', '儲存時間', '總經過毫秒', '主動操作毫秒', '等AI毫秒'],
        ...rows.map(r => [r.teacher, r.probe, S.PHASE[r.phase] || r.phase, r.setId, r.scenario, r.sessionNo, r.decision, r.changes, S.DIRECTION[r.direction] || r.direction, S.DIRECTION[r.expected] || r.expected, consistent(r), S.REASON[r.reason] || r.reason, r.note, r.aiOn ? '是' : '否', r.aiUsed ? '是' : '否', r.rawViewed ? '是' : '否', new Date(r.shownAt).toISOString(), new Date(r.savedAt).toISOString(), r.totalMs, r.activeMs, r.aiWaitMs])]));
    };
    // 每個情境：需調整節次的方向一致率（計畫書的「規則一致回應率」只看觸發節次，在第二年計分總表）、反應延遲（觸發節次到第一次方向一致的節數）、決策時間（首次呈現到最後一次儲存）
    $('expScenario').onclick = async () => {
      const rows = await get('decisions'); if (!rows) return;
      const groups = new Map(); for (const r of rows) { const k = r.assignment + '|' + r.scenario; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      const out = [...groups.values()].map(list => {
        const a = list[0], need = list.filter(r => ['increase', 'decrease', 'advance'].includes(r.expected)), hit = need.filter(r => r.direction === r.expected);
        const trigger = need[0], first = trigger && list.find(r => r.sessionNo >= trigger.sessionNo && r.direction === r.expected && ['increase', 'decrease', 'advance'].includes(r.expected));
        const keepRows = list.filter(r => r.expected === 'maintain');
        return [a.teacher, a.probe, S.PHASE[a.phase] || a.phase, a.setId, a.scenario, list.length, need.length, hit.length, need.length ? Math.round(hit.length / need.length * 100) : '', keepRows.length, keepRows.filter(r => r.direction === 'maintain').length,
          trigger ? trigger.sessionNo : '', trigger ? S.DIRECTION[trigger.expected] : '', first ? first.sessionNo : '', trigger ? (first ? first.sessionNo - trigger.sessionNo : '未調整') : '',
          Math.max(...list.map(r => r.savedAt)) - Math.min(...list.map(r => r.shownAt)), list.reduce((n, r) => n + r.activeMs, 0), list.reduce((n, r) => n + r.aiWaitMs, 0), list.filter(r => r.aiUsed).length, list.filter(r => r.rawViewed).length];
      });
      S.download(`scenario_summary_${today()}.csv`, S.toCsv([['教師', '探試', '指派時階段', '情境組', '情境', '已決策節數', '需調整的節數', '方向一致節數', '需調整節次的方向一致率(%)', '應維持的節數', '其中維持', '觸發節次', '觸發方向', '第一次方向一致的節次', '反應延遲(節)', '決策總經過毫秒', '主動操作毫秒', '等AI毫秒', '用AI摘要的節數', '回查原始紀錄的節數'], ...out]));
    };
    const pct = v => v ?? '';
    $('expProbes').onclick = async () => {
      const rows = await get('probes'); if (!rows) return;
      S.download(`probe_runs_${today()}.csv`, S.toCsv([['工作區', '學生', '節次', '階段', '題組', '複本', '狀態', '開始', '結束', '分鐘', '題數', '有效題數', '答對題數', '首次提交正確率(%)', '可評分步驟', '獨立完成步驟', '獨立完成步驟比例(%)', '曾出現錯誤的步驟', '自行修正步驟', '自行修正比例(%)', '疑似快速猜測步驟', '逾時題數', '沒作答題數', '技術缺測題數', '列為資料點'],
        ...rows.map(r => { const m = r.summary || {}; return [r.workspace, r.student, r.sessionNo ?? '', S.PHASE[r.phase] || r.phase, r.setId, r.formId, r.status, new Date(r.startedAt).toISOString(), r.endedAt ? new Date(r.endedAt).toISOString() : '', m.minutes ?? '', m.items ?? '', m.valid ?? '', m.correct ?? '', pct(m.firstSubmitAccuracy), m.scorableSteps ?? '', m.independentSteps ?? '', pct(m.independentStepRate), m.errorSteps ?? '', m.selfCorrected ?? '', m.errorSteps === 0 ? '無修正機會' : pct(m.selfCorrectionRate), m.rapidGuessSteps ?? '', m.timedOut ?? '', m.unanswered ?? '', m.tech ?? '', m.dataPoint === undefined ? '' : m.dataPoint ? '是' : '否']; })]));
    };
    $('expProbeItems').onclick = async () => {
      const rows = await get('probeItems'); if (!rows) return;
      const yn = v => v === null || v === undefined ? '' : v ? '是' : '否';
      S.download(`probe_items_${today()}.csv`, S.toCsv([['學生', '節次', '階段', '題組', '複本', '第幾題', '題目', '題型', '答對（答案與單位）', '答案對', '單位對', '取量對', '列式對', '逾時', '技術缺測', '秒數', '步驟', '步驟角色', '有作答', '第一次就對', '最後對', '曾出現錯誤', '自行修正', '最後的答案', '第一次確定秒數', '疑似快速猜測'],
        ...rows.flatMap(r => r.result.steps.map(s => [r.student, r.sessionNo ?? '', S.PHASE[r.phase] || r.phase, r.setId, r.formId, r.idx + 1, r.itemId, r.result.type, yn(r.result.correct), yn(r.result.answerCorrect), yn(r.result.unitCorrect), yn(r.result.measureCorrect), yn(r.result.formulaCorrect), yn(r.result.timedOut), yn(r.result.tech), r.result.secs ?? '', s.key, s.role, yn(s.answered), yn(s.firstCorrect), yn(s.finalCorrect), yn(s.hadError), yn(s.selfCorrected), s.final ?? '', s.firstSecs ?? '', yn(s.rapidGuess)]))]));
    };
    const STAGE = { demo: '示範', guided: '陪做', faded: '撤除' }, WHY = { up: '連續達標，前進', down: '連續偏低，退回', nextActivity: '撤除階段達標，可進入下一個活動', handsOn: '示範階段持續偏低，加入實物操作' };
    $('expTutor').onclick = async () => {
      const rows = await get('tutor'); if (!rows) return;
      S.download(`tutor_stages_${today()}.csv`, S.toCsv([['工作區', '學生', '活動', '節次', '原階段', '新階段', '原因', '各節正確率', '時間'], ...rows.map(r => { let h = []; try { h = JSON.parse(r.detail).history || []; } catch { /* 略過 */ } return [r.workspace, r.student, r.act, r.sessionNo, STAGE[r.fromStage] || r.fromStage, STAGE[r.toStage] || r.toStage, WHY[r.reason] || r.reason, h.map(x => `第${x.no}節 ${x.acc}%`).join('、'), new Date(r.at).toISOString()]; })]));
    };
    $('expEvents').onclick = async () => {
      const student = $('evStudent').value, phase = $('evPhase').value, from = Number($('evFrom').value || 1), to = Number($('evTo').value || 9999);
      let rows; try { rows = (await S.api(`/api/study/export?type=events&student=${encodeURIComponent(student.trim().toUpperCase())}&phase=${encodeURIComponent(phase.trim())}&from=${from}&to=${to}`)).rows; } catch { $('expMsg').textContent = '匯出失敗，請檢查代號。'; return; }
      const keys = [...new Set(rows.flatMap(e => Object.keys(e)))], obs = window.areaObs;
      S.download(`research_events_${today()}.csv`, S.toCsv([[...keys, 'obsLabel', 'obsCandidate'], ...rows.map(e => { let o = ''; try { o = JSON.parse(e.detail || '{}').obs || ''; } catch { /* 略過 */ } return [...keys.map(k => typeof e[k] === 'object' ? JSON.stringify(e[k]) : e[k]), o && obs ? obs.label(o) : '', o && obs ? obs.candidate(o) : '']; })]));
      $('expMsg').textContent = `已匯出 ${rows.length} 筆。`;
    };
    // 第 29 版：每一節的開始時間與作廢紀錄（作廢的節次不算進應有方向、支持階段和摘要，原始紀錄仍在研究紀錄裡，欄位 sessionInvalid）
    const INVALID = { device: '設備或網路問題', unwell: '學生身體不適或情緒', interrupted: '課程中斷', other: '其他' };
    $('expSessions').onclick = async () => {
      const rows = await get('sessions'); if (!rows) return;
      S.download(`sessions_${today()}.csv`, S.toCsv([['工作區', '學生', '節次', '開始', '班級代碼', '裝置', '作廢', '作廢原因', '補充', '作廢時間', '操作者'], ...rows.map(r => [r.workspace, r.student, r.sessionNo, new Date(r.startedAt).toLocaleString('zh-TW'), r.classCode, r.device, r.invalidAt ? '是' : '否', INVALID[r.invalidReason] || '', r.invalidNote, r.invalidAt ? new Date(r.invalidAt).toLocaleString('zh-TW') : '', r.invalidBy])]));
    };
    // 第 29 版：自我監控的兩個指標分開算（依 Gemini 審查建議）
    // 作答中自行修正：某一步第一次檢核答錯，之後自己改對，中間沒有求助（請求提示、問 AI、看示範、我卡住了）；答錯後網站自動升一層提示不算求助
    // 題末錯誤覺察：小老師小方題末對照時，學生指出的步驟和實際不同的步驟完全一樣
    const HELP = new Set(['請求提示', '請求AI提示', '看示範', '看示範影片', '我卡住了', '卡住時選擇']);
    $('expMonitor').onclick = async () => {
      const student = $('evStudent').value, phase = $('evPhase').value, from = Number($('evFrom').value || 1), to = Number($('evTo').value || 9999);
      let rows; try { rows = (await S.api(`/api/study/export?type=events&student=${encodeURIComponent(student.trim().toUpperCase())}&phase=${encodeURIComponent(phase.trim())}&from=${from}&to=${to}`)).rows; } catch { $('expMsg').textContent = '匯出失敗，請檢查代號。'; return; }
      const groups = new Map();
      for (const e of rows) {
        if (e.sheet && e.sheet !== '操作紀錄') continue;
        if (e.cycle === '' || e.cycle == null || !e.actId) continue;
        const k = [e.student, e.sessionNo ?? '', e.actId, e.cycle].join('|');
        if (!groups.has(k)) groups.set(k, { student: e.student, sessionNo: e.sessionNo ?? '', actId: e.actId, cycle: e.cycle, invalid: e.sessionInvalid || '', steps: new Map(), compare: null });
        const g = groups.get(k), step = String(e.step ?? ''), st = g.steps.get(step);
        if (e.event === '步驟檢核') {
          const ok = e.correct === '是' || e.correct === true;
          if (!st) g.steps.set(step, { first: ok, fixed: false, help: false, fixedNoHelp: false });
          else if (ok && st.first === false && !st.fixed) { st.fixed = true; st.fixedNoHelp = !st.help; }
        } else if (HELP.has(e.event) && st && st.first === false && !st.fixed) st.help = true;
        else if (e.event === '題末對照') { let d = {}; try { d = JSON.parse(e.detail || '{}'); } catch { /* 略過 */ } if (Array.isArray(d.different)) g.compare = d; }
      }
      const list = [...groups.values()].filter(g => g.steps.size || g.compare), yn = v => v === undefined || v === null ? '' : v ? '是' : '否';
      S.download(`self_monitoring_${today()}.csv`, S.toCsv([['學生', '節次', '本節作廢', '活動', '第幾題', '有檢核的步驟數', '第一次就錯的步驟數', '作答中自行修正（沒有求助）', '作答中改對（有求助）', '題末對照：不同的步驟', '題末對照：學生指出的步驟', '題末錯誤覺察（指認全對）'],
        ...list.map(g => { const s = [...g.steps.values()], wrong = s.filter(x => x.first === false); return [g.student, g.sessionNo, g.invalid ? '是' : '', g.actId, g.cycle, s.length, wrong.length, wrong.filter(x => x.fixedNoHelp).length, wrong.filter(x => x.fixed && !x.fixedNoHelp).length, g.compare ? g.compare.different.join('、') : '', g.compare && Array.isArray(g.compare.studentMarked) ? g.compare.studentMarked.join('、') : '', g.compare ? yn(g.compare.correct) : '']; })]));
      $('expMsg').textContent = `已匯出 ${list.length} 題。`;
    };
    $('expAi').onclick = async () => {
      const rows = await get('ai'); if (!rows) return;
      S.download(`ai_outputs_${today()}.csv`, S.toCsv([['編號', '用途', '工作區', '對象', '提供者', '模型', '提示詞版本', '來源', '原因', '毫秒', '時間', '輸入', '輸出全文'], ...rows.map(r => [r.id, r.task, r.workspace, r.subject, r.provider, r.model, r.promptVersion, r.source === 'ai' ? 'AI' : '固定內容', r.error, r.ms, new Date(r.at).toISOString(), r.input, r.text])]));
    };
    $('expChanges').onclick = async () => {
      const rows = await get('changes'); if (!rows) return;
      S.download(`setting_changes_all_${today()}.csv`, S.toCsv([['工作區', '學生', '活動', '節次', '項目', '改前', '改後', '方向', '主要理由', '補充', '操作者', '時間'], ...rows.map(r => [r.workspace, r.student, r.act, r.sessionNo ?? '', S.FIELD[r.field] || r.field, r.before, r.after, S.DIRECTION[r.direction] || r.direction, S.REASON[r.reason] || r.reason, r.note, r.actor, new Date(r.at).toISOString()])]));
    };
  }
  start();
})();
