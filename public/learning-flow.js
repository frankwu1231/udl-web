'use strict';
// 共用：流程、設定、題組。學生頁與教師頁都會載入。
(() => {
  // 活動編號：0 看題目、1 數格／操作、2 找底（第一個邊長）、3 找高（另一個邊長）、4 列算式、5 計算與比較、6 單位
  const OPTIONAL = [0, 1, 2, 3];
  // 第 40 版：備課與教師觀察共用同一組欄位與型別。
  const aidLabels = { judgeFirst: '先判斷面積或周長與單位', demoFirst: '第一次進入每一步先播示範', modeLadder: '第 1 題老師示範、第 2 題一起做，之後依教學階段練習', autoRead: '自動朗讀每一步的題目', leastPrompt: '我卡住了：依序給提示、看示範、請老師', paperLast: '最後幾題自己挑戰', mixReview: '插入前面單元的複習題', calcAid: '計算輔助' };
  const aidOptions = { paperLast: [0, 1, 2], mixReview: [0, 2, 3], calcAid: ['off', 'times', 'add'] };
  const aidDefaults = { judgeFirst: false, paperLast: 0, mixReview: 0, demoFirst: false, modeLadder: false, autoRead: false, leastPrompt: false, calcAid: 'off' };
  const aidForm = s => Object.entries(aidLabels).map(([k, label]) => {
    const list = aidOptions[k];
    if (!list) return `<label class="check"><input type="checkbox" id="${k}" ${s[k] ? 'checked' : ''}> ${label}</label>`;
    return `<label>${label}<select id="${k}">${list.map(v => `<option value="${v}"${s[k] === v ? ' selected' : ''}>${({ off: '關閉', times: '九九表', add: '連加條' })[v] || (v ? v + ' 題' : '關閉')}</option>`).join('')}</select></label>`;
  }).join('') + '<p class="subtle">自己挑戰和混合複習只在「這次做幾題」設為固定題數時生效，選「不限」時不生效。</p><p id="aidPlan" class="subtle" role="status"></p>';
  // 第 40 版：先告訴老師這次實際會有哪些題，避免題數少時沒有「一起做」和複習。
  // 第 40 版第 1 輪複測後：自己挑戰題不會吃掉「老師示範」「一起做」那兩題
  const paperCount = (goal, { paperLast = 0, modeLadder = false } = {}) => goal > 0 ? Math.min(paperLast || 0, Math.max(0, goal - (modeLadder ? 2 : 0))) : 0;
  // paper：這個活動有沒有自己挑戰題。bc：學生在研究 BC 階段（小老師取代分階段）。
  function aidPlan(goal, { paperLast = 0, mixReview = 0, modeLadder = false }, { paper = true, bc = false, teacherPage = false } = {}) {
    const note = teacherPage && modeLadder && paperLast && paper ? '研究 BC 階段由小老師取代分階段，自己挑戰會照設定的題數。' : '';
    if (!goal || !(paperLast || mixReview)) return '';   // 老師兩項都沒選才不說明
    if (!paper) paperLast = 0;
    if (bc) modeLadder = false;
    const normal = goal - paperCount(goal, { paperLast, modeLadder }), review = Math.min(mixReview, Math.floor(normal / 2));
    const missing = !normal ? (bc ? '沒有一般題，學生不會練到小老師' : '沒有一般題可以練習') : modeLadder && normal < 3 ? (normal < 2 ? '學生不會練到「一起做」和「自己做」' : '學生不會練到「自己做」') : '';
    const tips = [missing, mixReview && !review && '一般題不到 2 題，不會出現複習題'].filter(Boolean);
    return (paper ? '' : '這個活動沒有自己挑戰題。') + `這次 ${goal} 題：一般題 ${normal} 題、自己挑戰 ${goal - normal} 題，另外複習最多 ${review} 題。` + (tips.length ? `${tips.join('；')}。建議增加題數，或把自己挑戰改少。` : '') + note;
  }
  function bindAidPlan(info) {
    const $ = id => document.getElementById(id), goal = $('lessonGoal') || $('goalCount'), ids = ['paperLast', 'mixReview', 'modeLadder'];
    const draw = () => { if ($('aidPlan') && goal) $('aidPlan').textContent = aidPlan(Number(goal.value), readAids(), info); };
    [goal, ...ids.map($)].forEach(el => el?.addEventListener('change', draw)); draw();
  }
  const readAids = () => Object.fromEntries(Object.keys(aidLabels).map(k => {
    const el = document.getElementById(k);
    return [k, el.type === 'checkbox' ? el.checked : k === 'calcAid' ? el.value : Number(el.value)];
  }));
  const defaults = {
    ...aidDefaults,
    flow: 'seven',          // seven｜three｜custom
    keep: [0, 1, 2, 3],     // 自訂時保留的可省略活動
    support: 'full',        // full：自動顯示第一層提示；faded：需要時才看
    labels: 'reveal',       // reveal：學生找到後才顯示長度；always：一直顯示
    ai: true,               // 是否開放 AI 線索與 AI 反思
    reward: true,           // 答對時的動畫與音效
    grid: false,            // 圖上顯示 1 公分方格線（降低難度）
    sound: true,
    rate: 'normal',         // 朗讀速度：slow｜normal
    hintGate: false,
    difficulty: 'standard',
    // 第 18 版：自我調整（SRL）
    mode: 'self',           // self 自己做｜together 一起做｜demo 老師示範｜probe 小測驗（維持評量，不給提示）
    goalKind: 'hints',      // hints：最多看幾個提示｜firstTry：幾步一次答對
    confidence: true,       // 作答前問「有多少把握」
    selfAsk: true,          // 解題頁顯示「我的自問卡」
    badges: true,           // 集章
    voice: false,           // 回顧頁可以錄音
    rest: 0,                // 每做幾題提醒休息（0＝不提醒）
    handsOn: false,         // 規劃頁提醒先用實物做
    fading: false,          // 第 21 版：例題逐步留空（反向退除）：先看完整例題，再一題一題把最後幾步換學生做
    video: 'hint',
    convert: false,         // 3-5 平方公尺：是否加入換算平方公分（預設關閉）          // 示範影片：off 不用｜hint 老師示範模式與第 3 層提示｜always 每一步都可以看
    methods: ['mark', 'row', 'self'],   // 開放的方法（row 一排一排加，只用在長方形、正方形）
    // 閱讀輔助（學生也可以自己切換）
    zhuyin: false,
    textSize: 'normal',     // normal｜large｜xlarge
    contrast: false,
    // 第 22 版：學習小幫手「小方」
    buddy: true,            // 解題時右下角的小幫手：很久沒動或一直答錯時主動幫忙
    buddyWait: 60,          // 同一步幾秒沒有動，小幫手才問要不要幫忙：30｜60｜90
    buddyVoice: true,       // 小幫手把話唸出來
    attention: false,       // 鏡頭專心提醒（學生按「好」才開；影像只在本機，不上傳）
    attentionSec: 5,        // 轉頭或離開幾秒才提醒：3｜5｜8
    // 第 23 版：依第 19 版教師回饋
    srlAsk: 'first',        // 目標和把握什麼時候問：first 每個活動的第一題｜every3 每 3 題｜always 每一題｜off 不問（只問「你想先怎麼做」）
    lessonGoal: 0,          // 這次要做幾題（0＝不限）；畫面顯示「第 2／5 題」，做完提醒休息
    stepNames: {},          // 自訂步驟名稱：{ '0': '看題目', … }，每個最多 12 字
    // 第 25 版：第 3 個提示（會很接近答案）要先自己試一次才開放
    tryFirst: true,
    // 第 29 版：精簡畫面（預設開）：只留題目、作答區、檢查、我卡住了；老師可以一項一項打開
    simple: true,
    simpleShow: [],         // 精簡畫面也顯示：aids 閱讀輔助列｜say 每句的🔊｜progress 學習階段與步驟點｜selfAsk 自問卡｜hint 給我提示按鈕
    tour: true,             // 第一次使用時小方帶著認識畫面（每位學生一次）
    practice: true,         // 第 30 版：第一次先做 1 分鐘的操作練習（不碰數學；每位學生一次）
    guide: true             // 第 30 版：現在該按的地方發光（作答區 → 檢查 → 下一步），其他照常可以按
  };
  const SIMPLE_ITEMS = ['aids', 'say', 'progress', 'selfAsk', 'hint'];
  // 第 30 版：建議設定（一鍵套用到全部活動；套用後老師仍可微調，畫面會標出改過幾項）
  const PROFILES = {
    mid: { name: '輕度智能障礙建議', note: '題目簡單、提示自動出現、每一步都可以看示範、國字加注音、字大一點；做 5 題提醒休息。', settings: { difficulty: 'easy', support: 'full', video: 'always', tryFirst: true, srlAsk: 'first', confidence: false, selfAsk: false, zhuyin: true, textSize: 'large', buddy: true, buddyWait: 60, buddyVoice: true, simple: true, simpleShow: ['say'], guide: true, practice: true, tour: true, rest: 3, lessonGoal: 5, judgeFirst: true, paperLast: 2, mixReview: 2, demoFirst: true, modeLadder: true, autoRead: true, leastPrompt: true, calcAid: 'add' } },
    ld: { name: '學習障礙建議', note: '標準難度、需要時才看提示、保留朗讀鍵和自問卡、字大一點。', settings: { difficulty: 'standard', support: 'faded', video: 'hint', tryFirst: true, srlAsk: 'first', confidence: true, selfAsk: true, zhuyin: false, textSize: 'large', buddy: true, buddyWait: 60, buddyVoice: true, simple: true, simpleShow: ['say', 'selfAsk'], guide: true, practice: true, tour: true, rest: 0, lessonGoal: 0, ...aidDefaults } },
    general: { name: '一般練習', note: '標準難度、需要時才看提示、顯示進度和提示鍵，每 3 題問一次目標。', settings: { difficulty: 'standard', support: 'faded', video: 'hint', tryFirst: true, srlAsk: 'every3', confidence: true, selfAsk: true, zhuyin: false, textSize: 'normal', buddy: true, buddyWait: 60, buddyVoice: false, simple: true, simpleShow: ['progress', 'hint'], guide: false, practice: true, tour: true, rest: 0, lessonGoal: 0, ...aidDefaults } }
  };
  const profileDiff = (s, id) => { const p = PROFILES[id]; return p ? Object.keys(p.settings).filter(k => JSON.stringify(s[k] ?? defaults[k]) !== JSON.stringify(p.settings[k])) : []; };
  const SRL_ASK = ['first', 'every3', 'always', 'off'], LESSON_GOALS = [0, 2, 3, 5, 8, 10];
  const validNames = n => n === undefined || (!!n && typeof n === 'object' && !Array.isArray(n) && Object.entries(n).every(([k, v]) => /^[0-6]$/.test(k) && typeof v === 'string' && v.trim().length <= 12 && !/[<>&"'`]/.test(v)));
  const METHODS = ['mark', 'row', 'self'];
  const MODES = ['self', 'together', 'demo', 'probe'];

  function settings(section) {
    const s = { ...defaults, ...(section && section.settings) };
    if (!Array.isArray(s.keep)) s.keep = OPTIONAL.slice();
    s.keep = OPTIONAL.filter(n => s.keep.includes(n));
    if (!Array.isArray(s.methods) || !s.methods.some(m => METHODS.includes(m))) s.methods = defaults.methods.slice();
    s.methods = METHODS.filter(m => s.methods.includes(m));
    if (!MODES.includes(s.mode)) s.mode = 'self';
    if (!SRL_ASK.includes(s.srlAsk)) s.srlAsk = defaults.srlAsk;
    if (!LESSON_GOALS.includes(s.lessonGoal)) s.lessonGoal = 0;
    s.simpleShow = Array.isArray(s.simpleShow) ? SIMPLE_ITEMS.filter(v => s.simpleShow.includes(v)) : [];
    s.stepNames = validNames(s.stepNames) && s.stepNames ? { ...s.stepNames } : {};
    delete s.breaks;
    return s;
  }

  // 回傳每一頁要出現的活動。3 步：看題（含「要找什麼」）在規劃頁，單位在回顧頁。
  function pages(s) {
    if (s.flow === 'three') return [[4, 5]];
    if (s.flow === 'custom') return [...OPTIONAL.filter(n => s.keep.includes(n)).map(n => [n]), [4], [5], [6]];
    return [[0], [1], [2], [3], [4], [5], [6]];
  }
  const active = s => pages(s).flat();
  const hasActivity = (s, n) => active(s).includes(n);
  // 3 步把「這題要找什麼」放在規劃頁、單位放在回顧頁
  const targetInPlan = s => s.flow === 'three';
  const unitInReflect = s => s.flow === 'three';

  function valid(s) {
    return !!s && ['seven', 'three', 'custom'].includes(s.flow)
      && ['full', 'faded'].includes(s.support)
      && ['reveal', 'always'].includes(s.labels ?? 'reveal')
      && ['ai', 'reward', 'sound', 'hintGate', 'grid'].every(k => s[k] === undefined || typeof s[k] === 'boolean')
      && ['easy', 'standard', 'challenge', 'custom'].includes(s.difficulty)
      && ['slow', 'normal', undefined].includes(s.rate)
      && (s.keep === undefined || (Array.isArray(s.keep) && s.keep.every(v => OPTIONAL.includes(v))))
      && Object.entries(aidOptions).every(([k, list]) => s[k] === undefined || list.includes(s[k]))
      && ['judgeFirst', 'demoFirst', 'modeLadder', 'autoRead', 'leastPrompt', 'confidence', 'selfAsk', 'badges', 'voice', 'handsOn', 'zhuyin', 'contrast', 'convert', 'fading', 'buddy', 'buddyVoice', 'attention', 'tryFirst', 'simple', 'tour', 'guide', 'practice'].every(k => s[k] === undefined || typeof s[k] === 'boolean')
      && (s.simpleShow === undefined || (Array.isArray(s.simpleShow) && s.simpleShow.length <= SIMPLE_ITEMS.length && s.simpleShow.every(v => SIMPLE_ITEMS.includes(v))))
      && [undefined, 30, 60, 90].includes(s.buddyWait) && [undefined, 3, 5, 8].includes(s.attentionSec)
      && [undefined, ...MODES].includes(s.mode) && [undefined, 'hints', 'firstTry'].includes(s.goalKind)
      && [undefined, 'off', 'hint', 'always'].includes(s.video) && [undefined, 'normal', 'large', 'xlarge'].includes(s.textSize) && [undefined, 0, 2, 3].includes(s.rest)
      && (s.methods === undefined || (Array.isArray(s.methods) && s.methods.length > 0 && s.methods.every(v => METHODS.includes(v))))
      && [undefined, ...Object.keys(PROFILES)].includes(s.profile)
      && [undefined, ...SRL_ASK].includes(s.srlAsk) && [undefined, ...LESSON_GOALS].includes(s.lessonGoal) && validNames(s.stepNames);
  }

  // 小測驗用：在難度範圍內隨機出題（每次不同）
  function randomProblem(shape, level = 'standard', random = Math.random) {
    const r = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));
    const R = { easy: [2, 5, 2, 4], standard: [3, 7, 2, 5], challenge: [5, 9, 4, 7] }[level] || [3, 7, 2, 5];
    if (shape === 'square') { const a = r(R[0], R[1]); return { a, b: a, offset: 0 }; }
    let a = r(Math.max(3, R[0]), R[1]), b = r(R[2], R[3]);
    if (shape === 'rectangle') { if (a === b) a++; return { a, b, offset: 0 }; }
    if (shape === 'triangle') return { a, b, offset: level === 'easy' ? 0 : r(-1, 1) };
    return { a, b, offset: r(1, Math.min(3, a - 1)) };
  }

  function shuffle(items, random = Math.random) {
    const list = items.slice();
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function preset(shape, level) {
    // 長方形不用長寬相等的題目；正方形三題邊長都不同
    const sets = { easy: [[3, 2], [4, 2], [4, 3]], standard: [[4, 3], [5, 3], [6, 4]], challenge: [[7, 5], [8, 6], [9, 7]] };
    const squares = { easy: [2, 3, 4], standard: [3, 4, 5], challenge: [6, 7, 8] };
    return sets[level].map(([a, b], i) => ({
      a: shape === 'square' ? squares[level][i] : a,
      b: shape === 'square' ? squares[level][i] : b,
      offset: ['rectangle', 'square'].includes(shape) ? 0
        : shape === 'triangle' ? (level === 'easy' ? 0 : level === 'challenge' ? -2 : i - 1)
        : level === 'easy' ? 1 : Math.min(a - 1, i + 1)
    }));
  }

  window.learningFlow = { paperCount, defaults, aidLabels, aidForm, readAids, aidPlan, bindAidPlan, SIMPLE_ITEMS, PROFILES, profileDiff, OPTIONAL, METHODS, MODES, SRL_ASK, LESSON_GOALS, randomProblem, settings, pages, active, hasActivity, targetInPlan, unitInReflect, valid, shuffle, preset };
})();
