'use strict';
// 第 19 版：學習地圖的單元與活動，以及新活動共用的工具。
// 每個新活動（外掛）用 areaActs.register(id, plugin) 註冊，學生頁（seven.js）用同一套
// 「看題選方法 → 動手做 → 檢查回顧」、三層提示、示範影片與紀錄來執行。
(() => {
  // 教材包（content-area.js、content-surface.js…）要比這個檔先載入。
  // 第 27 版：可以有好幾個教材包；老師在學習地圖選用哪一個（config.map.pkg），頁面讀到設定後呼叫 use()
  const PKGS = window.lessonPackages || {};
  let P = window.lessonPackage || Object.values(PKGS)[0];
  const allActs = () => Object.values(PKGS).flatMap(p => p.activities);
  const plugins = {};
  const available = () => P.activities.filter(a => a.kind === 'shape' || plugins[a.id]);
  const use = id => { if (id && PKGS[id]) P = PKGS[id]; return P; };
  const pkgOf = actId => Object.values(PKGS).find(p => p.activities.some(a => a.id === actId)) || null;

  // ---------- 共用工具 ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pick = (list, i) => list[((i % list.length) + list.length) % list.length];
  const shuffle = (a, random = Math.random) => { const l = a.slice(); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
  const rectCells = (w, h, x0 = 0, y0 = 0) => { const c = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c.push([x0 + x, y0 + y]); return c; };
  const key = c => c[0] + ',' + c[1];

  // 方格圖：cells = [{x,y,cls,label,half:'tl'|'tr'|'bl'|'br',attrs}]，每格 u 像素
  function gridSVG(o) {
    const { cols, rows, u = 40, cells = [], lines = true, outline = null, extra = '', pad = 26, padX = pad, aria = '方格圖', id = '' } = o;
    const W = cols * u, H = rows * u;
    let g = '';
    if (lines) { for (let x = 0; x <= cols; x++) g += `M${x * u} 0V${H}`; for (let y = 0; y <= rows; y++) g += `M0 ${y * u}H${W}`; }
    const tri = { tl: (x, y) => `${x},${y} ${x + u},${y} ${x},${y + u}`, br: (x, y) => `${x + u},${y} ${x + u},${y + u} ${x},${y + u}`, tr: (x, y) => `${x},${y} ${x + u},${y} ${x + u},${y + u}`, bl: (x, y) => `${x},${y} ${x},${y + u} ${x + u},${y + u}` };
    const body = cells.map(c => {
      const x = c.x * u, y = c.y * u, cls = c.cls || 'ac-fill', at = c.attrs || '';
      const shape = c.half ? `<polygon points="${tri[c.half](x, y)}" class="${cls}" ${at}/>` : `<rect x="${x}" y="${y}" width="${u}" height="${u}" class="${cls}" ${at}/>`;
      const lb = c.label != null && c.label !== '' ? `<text x="${x + u / 2}" y="${y + u / 2 + 6}" text-anchor="middle" class="ac-num${c.delay != null ? ' ac-count' : ''}"${c.delay != null ? ` style="animation-delay:${Number(c.delay)}s"` : ''}>${esc(c.label)}</text>` : '';
      return shape + lb;
    }).join('');
    const ol = outline ? `<path d="${outline}" class="ac-outline"/>` : '';
    return `<svg class="ac-svg" ${id ? `id="${id}"` : ''} viewBox="${-padX} ${-pad} ${W + 2 * padX} ${H + 2 * pad}" role="img" aria-label="${esc(aria)}"><path d="${g}" class="ac-grid"/>${body}${ol}${extra}</svg>`;
  }
  // 由格子集合算出外框路徑（直角多邊形的邊）
  function outlineOf(cells, u = 40) {
    const set = new Set(cells.map(key)); let d = '';
    for (const [x, y] of cells) {
      if (!set.has(key([x, y - 1]))) d += `M${x * u} ${y * u}H${(x + 1) * u}`;
      if (!set.has(key([x, y + 1]))) d += `M${x * u} ${(y + 1) * u}H${(x + 1) * u}`;
      if (!set.has(key([x - 1, y]))) d += `M${x * u} ${y * u}V${(y + 1) * u}`;
      if (!set.has(key([x + 1, y]))) d += `M${(x + 1) * u} ${y * u}V${(y + 1) * u}`;
    }
    return d;
  }
  const bounds = cells => ({ w: Math.max(...cells.map(c => c[0])) + 1, h: Math.max(...cells.map(c => c[1])) + 1 });
  // 第 35 版：全形數字（１６、０）和全形小數點也接受，先換成半形
  const half = v => String(v ?? '').trim().replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  const num = v => { const s = half(v); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
  const fieldHtml = (ctx, id, label, step) => `<label class="field"><span data-read data-say>${label}</span><input id="${id}" data-answer="${id}" data-step="${step}" inputmode="decimal" autocomplete="off" value="${esc(ctx.answers[id] ?? '')}"></label>`;

  // 動畫示範的兩個畫面：先看題（例題），再看做好的樣子。例題每次重新產生，數字和學生的題目不同。
  // current：學生這一題的題目。第 23 版：例題的數字答案一定和學生這一題不同，照抄示範不會矇對。
  function demoScenes(pl, s, level = 'standard', settings = {}, current = null) {
    const st = pl.steps[s], first = s === 0 && judgment(pl.id, settings);
    const blank = problem => {
      const ex = { answers: {}, state: {}, plugin: pl, settings, method: 'mark', level, hint: () => 0, checked: () => false, invalidate() {}, refreshFigure() {}, rerender() {}, log() {}, problem };
      ex.choice = (id, title, items) => `<fieldset class="choice"><legend>${title}</legend><div class="options">${items.map(x => `<button type="button" aria-pressed="${ex.answers[id] === x[0]}">${unitLabel(pl.id, x[1])}</button>`).join('')}</div></fieldset>`;
      return ex;
    };
    // 這一步做完時填的數字（選項不算，選項本來就會一樣）
    const numbers = problem => { const e = blank(problem); try { st.solve(e); } catch { return ''; } return Object.values(e.answers).filter(v => /^\d/.test(String(v ?? ''))).join('|'); };
    const target = current ? numbers(current) : '', same = p => current && JSON.stringify(p) === JSON.stringify(current);
    const ok = p => !same(p) && (!target || numbers(p) !== target) && (pl.id !== 'mixAP' || !current || p.answer !== current.answer);
    // 固定種子的亂數，讓「隨機都抽不到」時可以有系統地找
    const seeded = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    // 例題和學生這一題用同一個做法階段（例如表面積先一個一個加，之後才乘 2）
    const opt = pl.id === 'mixAP' && current ? { kind: current.kind, scale: current.scale } : current && 'add' in current ? { done: current.add ? 0 : Infinity } : {};
    const mk = (lv, i, r) => pl.makeProblem(lv, i, r, opt);
    const make = () => {
      for (let i = 0; i < 30; i++) { const p = mk(level, 1 + Math.floor(Math.random() * 6), Math.random); if (ok(p)) return blank(p); }
      // 再依序找：先找同一個難度，再找其他難度（例如 3-3 一般難度每題都是 12 格，只能換難度）
      for (const lv of [level, ...['easy', 'standard', 'challenge'].filter(x => x !== level)])
        for (let i = 0; i < 6; i++) for (let seed = 1; seed <= 20; seed++) { const p = mk(lv, i, seeded(seed)); if (ok(p)) return blank(p); }
      return blank(mk(level, 1, Math.random));   // 這一步的答案和數字無關（例如選單位），用哪一題都一樣
    };
    let ex = make();
    const view = () => `<div class="sd-plugin">${st.figure ? `<div class="sd-pfig">${st.figure(ex)}</div>` : ''}<div class="sd-ans">${st.answer(ex)}</div></div>`;
    return [
      // 有 A、B 兩個圖形時，手指分別指 A 和 B（第 23 版：不再指在兩個圖形中間）
      { say: first ? first.hints[0] : st.think || st.hints[0], html: () => { ex = make(); return view(); }, act: async D => { if (st.demoIntro) return st.demoIntro(D, ex); if (pkgOf(pl.id)?.id === 'area' && D.els('.sd-pfig .ac-side').length) return D.sideStart(); if (D.els('.sd-pfig .ac-a').length && D.els('.sd-pfig .ac-b').length) { await D.pointGroup('.sd-pfig .ac-a'); await D.pointGroup('.sd-pfig .ac-b'); } else await D.point('.sd-pfig svg, .sd-pfig, .sd-ans'); } },
      // 步驟可以自訂示範動作（st.demo），例如 3-2 沿著左邊一排一排往下數
      // 第 25 版：格子和記號從 1 數到最後一個（以前只指前 4 個）
      { demoBlank: st.demoBlank, say: () => st.say ? st.say(ex) : st.hints[2], html: () => { if (!st.demoBlank) st.solve(ex); else if (first) first.solve(ex.answers); return view(); }, act: async D => { if (st.demo) { if (first) await D.pointAll('.sd-ans [aria-pressed=true]'); await st.demo(D, ex); return; } if (D.els('.sd-pfig .ac-mark, .sd-pfig .ac-tile').length) await D.countAll('.sd-pfig .ac-mark, .sd-pfig .ac-tile'); await D.pointAll('.sd-pfig .ac-side.on, .sd-ans [aria-pressed=true], .sd-ans input.sd-filled'); } }
    ];
  }

  // 第 40 版：原生圖形沿用 target。找邊長時，先辨別已知的量，再判斷答案的單位。
  const judgePlugins = ['perimeter', 'inverse', 'composite', 'squareMeter'];
  function judgment(id, settings) {
    if (!settings?.judgeFirst || !(id === 'rectangle' || id === 'square' || judgePlugins.includes(id))) return null;
    const native = id === 'rectangle' || id === 'square', per = id === 'perimeter', inverse = id === 'inverse', meter = id === 'squareMeter';
    const key = native ? 'target' : 'judge', area = native ? 'inside' : 'area', border = native ? 'border' : 'per';
    const length = meter ? '公尺' : '公分', base = meter ? 'm' : 'cm', unit = per || inverse ? base : base + '2';
    const items = [[area, '面積（蓋滿裡面）'], [border, '周長（沿著邊走一圈）']], units = [[base + '2', '平方' + length], [base, length]];
    const title = inverse ? '題目已經告訴你什麼？' : '這題要算什麼？';
    const why = inverse ? '已經知道面積，要找一條邊的長度，用公分。' : per ? '圍一圈算周長，量長度用公分。' : `蓋滿裡面算面積，用平方${length}。`;
    const hints = [inverse ? '先找題目給的數字，再看要找哪一條邊。' : '想一想，要蓋滿裡面，還是沿著邊走一圈？', `量長度用${length}，量面積用平方${length}。`, why];
    const check = (a, field) => {
      if (!field || field === key) {
        if (!a[key]) return { code: 'judge', blank: true, msg: title };
        if (a[key] !== (per ? border : area)) return { code: 'judge', obs: per ? 'choseArea' : 'chosePerimeter', msg: '面積是裡面的大小，周長是沿著邊走一圈的長度。' + why };
      }
      if (!field || field === 'unitFirst') {
        if (!a.unitFirst) return { code: 'unitFirst', blank: true, msg: '請選答案的單位。' };
        if (a.unitFirst !== unit) return { code: 'unitFirst', obs: unit === base ? 'unitArea' : 'unitLength', msg: hints[1] + why };
      }
      return null;
    };
    return { key, items, units, hints, why, check,
      html: choice => choice(key, title, items) + choice('unitFirst', '答案的單位是？', units),
      solve: a => { a[key] = per ? border : area; a.unitFirst = unit; } };
  }

  // 第 40 版：圖示只補充形狀，按鈕名稱和朗讀沿用原文字。
  function unitLabel(id, text) {
    if (!/^(?:(?:平方)?公[分尺]|格|塊)$/.test(text) || pkgOf(id)?.id !== 'area') return text;
    const square = text.startsWith('平方');
    const mark = ['格', '塊'].includes(text) ? '<rect x="4" y="4" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"/>' : square ? '<rect x="4" y="4" width="16" height="16" fill="currentColor"/>' : '<path d="M2 12H22M2 7V17M22 7V17" fill="none" stroke="currentColor" stroke-width="2.5"/>';
    return `<svg class="unit-icon" aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24">${mark}</svg>${text}`;
  }

  // 第 40 版：紙本題只標已知的長度，未知邊不放進圖形或朗讀文字。
  function paperRect(w, h, scale = 'cm', unknown = '') {
    const label = scale === 'm' ? '公尺' : '公分';
    const top = unknown === 'both' ? '？' : w + ' ' + label, side = unknown ? '？' : h + ' ' + label;
    return gridSVG({ cols: w, rows: h, lines: false, padX: 100, pad: 44, outline: `M0 0H${40*w}V${40*h}H0Z`,
      extra: `<text class="ac-len" x="${20*w}" y="-12" text-anchor="middle">${top}</text><text class="ac-len" x="${40*w+8}" y="${20*h+6}">${side}</text>`,
      aria: `上邊 ${top}，右邊 ${side}` });
  }
  // 第 40 版：精簡畫面又開自動朗讀時，指令文字再短一點；只開精簡畫面時維持原文。
  const brief = ctx => !!(ctx.settings?.simple && ctx.settings?.autoRead);
  function paperTask(prompt, figure, answer, unit) {
    return { prompt, figure, answer, unit, units: unit.startsWith('cm') ? ['cm', 'cm2'] : ['m', 'm2'] };
  }

  function register(id, plugin) {
    if (judgePlugins.includes(id)) {
      const st = plugin.steps[0], get = ctx => judgment(id, ctx.settings);
      plugin.steps[0] = { ...st, ids: [...st.ids, 'judge', 'unitFirst'],
        answer: ctx => {
          const first = get(ctx);
          if (!first) return st.answer(ctx);
          return `<p class="lesson-prompt" data-read data-say>${esc(ctx.problem.prompt)}</p>` + first.html(ctx.choice) + st.answer(ctx);
        },
        check: ctx => get(ctx)?.check(ctx.answers) || st.check(ctx),
        solve: ctx => { get(ctx)?.solve(ctx.answers); st.solve(ctx); },
        say: ex => (get(ex)?.why || '') + st.say(ex) };
    }
    plugins[id] = { id, ...allActs().find(a => a.id === id), ...plugin };
  }

  window.areaActs = { get UNITS() { return P.units; }, get LIST() { return P.activities; }, get PATHS() { return P.paths; }, get pkg() { return P; }, packages: PKGS, use, pkgOf,
    plugins, available, register, demoScenes, get: id => plugins[id] || null, info: id => allActs().find(a => a.id === id) || null,
    util: { unitLabel, paperRect, brief, paperTask, judgment, esc, pick, shuffle, rectCells, key, gridSVG, outlineOf, bounds, num, fieldHtml } };
})();
