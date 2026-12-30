'use strict';
// 小老師小方（第三年 BC 階段）的錯誤類型提示：固定語句版和 AI 提示版共用同一張表（主持人 2026-12-23 核可的 45 種情形、90 句）。
// 對錯和錯誤類型由網站程式判斷。固定語句版直接說表裡的話；AI 提示版只拿到「提示重點」，自己說一句，不合格或太慢就說表裡的同一格。
// name 錯誤類型、focus 提示重點、act 再錯時請學生做的動作（這兩個只給 AI 看）、first 第一次錯、again 同一步再錯同樣的錯。
// words、leak、pair 是 AI 版的檢查：words 至少要說到其中一個；leak 一個都不能說；pair 是二選一的題目，不能只說其中一邊（等於說出答案）。
// ban 是試說時看過、會讓學生看不懂或誤會的說法（v31 試說，2026-12-30），也不能說。
// 伺服器（worker）在建置時讀同一份，改語句只改這裡；改了要跟著升提示詞版本。
(() => {
  const ROWS = {
    perForArea: { name: '面積的題目選了「沿著邊」', focus: '分辨題目要裡面還是邊', act: '唸題目，用手指比題目說的地方', first: '題目要的是裡面，還是邊邊？', again: '用手指摸摸看，題目說的是哪個地方？', words: '題目|裡面|邊', pair: 'area' },
    areaForPer: { name: '一圈的題目選了面積', focus: '看題目說的是鋪滿還是圍一圈', act: '唸題目，用手指比題目說的地方', first: '題目說的是鋪滿，還是圍一圈？', again: '用手指照題目做一次，看手指走過哪裡。', words: '題目|鋪|圍|圈', pair: 'area', ban: '用圍|用鋪|圍的|鋪的|哪個？' },
    areaAsPer: { name: '算面積，答案卻是一圈的長', focus: '回到一排一排的格子', act: '用手指一排一排點格子', first: '你算的是邊邊，還是裡面的格子？', again: '看看圖，一排有幾格？有這樣的幾排？', words: '格子|裡面|一排|幾排|邊邊', leak: '乘|×' },
    perAsArea: { name: '算一圈，答案卻是面積', focus: '回到四周的邊，想剛剛算的是裡面還是邊邊', act: '用手指沿著邊走一圈', first: '你算的是裡面，還是邊邊一圈？', again: '用手指沿著邊走，每一條邊都要加進去。', words: '邊|圈', leak: '×|乘', ban: '會是什麼' },
    corner: { name: '選了「數角」', focus: '看題目要找什麼', act: '唸題目，用手指比題目說的地方', first: '題目要找的是角嗎？再唸一次題目。', again: '用手指比一比，題目說的地方在哪裡？', words: '題目|角' },
    unitLength: { name: '面積選了長度的單位', focus: '看數的是線還是方格', act: '指著圖上的一格，看它是線還是方格', first: '想一想，我們數的是線，還是方格？', again: '指著圖上的一格，它是一條線嗎？', words: '線|方格|格', leak: '平方', pair: 'line' },
    unitArea: { name: '一圈的長選了面積的單位', focus: '看量的是線還是方格', act: '用手指沿著邊走，看走過的是線還是方格', first: '想一想，我們量的是線，還是方格？', again: '用手指沿著邊走，走過的是方格嗎？', words: '線|方格|格|邊', leak: '平方', pair: 'line' },
    unitRead: { name: '單位的大小選錯（看題目）', focus: '看題目的長度單位', act: '指著題目數字後面的單位，唸出來', first: '看看題目的長度，用的是什麼單位？', again: '指出題目裡數字後面的單位，再選一次。', words: '單位', leak: '平方' },
    unitThing: { name: '單位的大小選錯（看東西）', focus: '想東西有多大', act: '用手比一比它有多大', first: '想一想，這個東西比課桌大嗎？', again: '用手比比看，它大概有多大？', words: '大|小', leak: '平方' },
    addForArea: { name: '面積選了相加的算式，或把邊加起來', focus: '回到一排一排的格子', act: '用手指點一排一排的格子', first: '把邊加起來，會知道裡面有幾格嗎？', again: '看看圖，每一排的格子都一樣多嗎？', words: '格|排|邊', leak: '乘|×' },
    halfPer: { name: '一圈只加了一半的邊', focus: '檢查有沒有走完', act: '用手指沿著每一條邊走一圈', first: '這樣加，有走完一整圈嗎？', again: '用手指走一圈，看看哪一條邊還沒加。', words: '圈|邊' },
    fullFig: { name: '算成拼好的整個圖', focus: '拼好的圖裡有題目的那一片，找出是哪一片', act: '在拼好的圖上，用手指點出題目的那一片', first: '拼好的圖裡，哪一片才是題目的？', again: '比比看，拼好的圖和題目的圖一樣大嗎？', words: '拼|題目的圖', leak: '一半|除|÷', ban: '地面|地板|原來的圖|多了' },
    slant: { name: '算式用了斜的邊', focus: '找直角記號', act: '用手指點圖上的直角記號', first: '算式裡的這條邊，有直角記號嗎？', again: '在圖上找找看，直角記號在哪裡？', words: '直角' },
    topTimesBottom: { name: '上底乘下底', focus: '看拼好的圖，找出它的底從哪裡到哪裡', act: '用手指從底的左邊滑到右邊', first: '看看拼好的圖，它的底是哪一段？', again: '用手指從底的左邊滑到右邊，看經過哪些邊。', words: '底|拼', ban: '平行' },
    onlyBases: { name: '只加了上底和下底', focus: '算式還沒做完', act: '指著算式，一步一步唸', first: '看看算式，後面還有哪一步沒做？', again: '每做完一步就指著它，再看下一步。', words: '步|算式', leak: '乘|除|×|÷|高' },
    wordFormula: { name: '應用題選錯算式', focus: '看題目的圖形是什麼形狀，想要算裡面還是邊邊', act: '唸題目，用手指比題目要算的地方', first: '看看題目的圖形，它是什麼形狀？', again: '再唸一次題目，想想要算裡面還是邊邊。', words: '題目|形狀|圖', leak: '乘|除|加|×|÷', ban: '在說什麼' },
    fillBox: { name: '算式的方格填錯數', focus: '點一下算式的方格，看圖上亮的是哪條邊', act: '指著亮的那條邊，唸出它旁邊的數字', first: '點一下方格，看圖上亮的是哪條邊。', again: '指著亮的那條邊，唸出它的數字。', words: '邊|方格', ban: '長方形|方格數' },
    countShort: { name: '格子數少了', focus: '找漏掉的格子', act: '用手指一格一格點', first: '找找看，有沒有漏掉的格子？', again: '從左上角開始，一格一格再點一次。', words: '漏|格' },
    countOver: { name: '格子數多了', focus: '找重複的格子', act: '用手指一格一格點，點過的不要再點', first: '想一想，有沒有重複數的格子？', again: '從左上角開始，點過的就不要再數。', words: '重複|點過|格' },
    close: { name: '只差一點點', focus: '慢慢再數', act: '用手指慢慢點著格子再數一次', first: '很接近了，再慢慢數一次。', again: '一邊點一邊數，看看最後停在哪裡。', words: '數' },
    halfCell: { name: '半格當成整格', focus: '半格要湊', act: '用手指點出可以湊在一起的半格', first: '半格和整格一樣大嗎？', again: '把半格湊成整格，再數數看。', words: '半格' },
    swapRows: { name: '一排幾格和有幾排弄反', focus: '分清這個數是一排的格子，還是有幾排', act: '用手指橫著走一排，看是一排的格子還是有幾排', first: '這個數是一排的格子，還是有幾排？', again: '用手指橫著走一次，再直著走一次。', words: '排|橫|直', ban: '方向' },
    topBottom: { name: '上底和下底弄反', focus: '對照上下的位置', act: '用手指點上面的邊', first: '看看圖，上面的邊是哪一條？', again: '點一下上面的邊，再看它旁邊的數字。', words: '上面|下面|上底|下底' },
    readSide: { name: '邊長讀錯', focus: '看邊旁邊的數字', act: '指著那條邊，唸出旁邊的數字', first: '看看那條邊旁邊的數字。', again: '用手指指著那條邊，再唸出數字。', words: '邊|數字', ban: '第一' },
    height: { name: '選錯高', focus: '找直角記號', act: '用手指點每一條線，找直角記號', first: '這條線和底有直角記號嗎？', again: '把每一條線都看一遍，找直角記號。', words: '直角' },
    areaAsSide: { name: '把面積填成邊長', focus: '想這個數是一共幾格，還是邊有多長；看圖上排了幾排', act: '用手指在圖上一排一排點，看排了幾排', first: '這個數是一共幾格，還是邊有多長？', again: '看看圖，一共排了幾排？', words: '排|格|邊', ban: '各有|說說' },
    tileCount: { name: '排的格子太少或太多', focus: '把排出來的全部格數和題目的格數比，不夠就加一排，太多就拿掉一排', act: '用手指點排好的格子，和題目的格數比', first: '和題目說的格數比比看，一樣多嗎？', again: '加一排或拿掉一排，再看一次格數。', words: '格|排', ban: '每一排|先' },
    calc: { name: '計算錯', focus: '照算式再算', act: '指著算式，一步一步唸', first: '照著算式，慢慢再算一次。', again: '把算式一步一步寫在紙上再算。', words: '算' },
    compareSize: { name: '比大小選錯', focus: '比每個圖形的格數，看哪個比較多', act: '指著每個圖形，唸出它的格數', first: '看看你數的格數，哪一個比較多？', again: '指著每個圖形，再唸一次它的格數。', words: '格', ban: '每個格子|每一個格子' },
    tileRule: { name: '鋪方格的規則選錯', focus: '看空隙和邊界', act: '用手指點方塊的邊邊，看有沒有空隙', first: '這樣鋪，會不會有空隙或跑出去？', again: '看看圖的邊邊，方塊都在裡面嗎？', words: '空隙|跑出去|邊|裡面', leak: '不能|不可以|不重疊' },
    cutSame: { name: '以為剪開再拼，面積會變', focus: '有沒有多或少', act: '用手指點剪開前和拼好後的格子', first: '剪開的時候，有拿走什麼嗎？', again: '看看前後的格子，有變多或變少嗎？', words: '剪|格|拿走', leak: '一樣|不變|沒變|沒有變|不會變' },
    pieceRel: { name: '拼好的圖，片數或大小關係錯', focus: '比較原來的一片和拼好的圖', act: '指著原來的一片，和拼好的圖比一比', first: '看看拼好的圖，用了幾片一樣的？', again: '把原來的那片和拼好的圖比比看。', words: '拼|片', leak: '一半|除' },
    arrangeSame: { name: '以為排法不同，面積不同', focus: '看用了幾格', act: '指著每一種排法，唸出用了幾格', first: '每一種排法，用的格子一樣多嗎？', again: '指著每一種排法，唸出它用了幾格。', words: '格', leak: '都一樣|一樣大|不變' },
    sameNot: { name: '以為一圈一樣長，面積就一樣', focus: '看算出來的數；先看一圈的長，再看裡面的格子', act: '指著算出來的數，一個一個唸', first: '看看你算出來的數，都一樣嗎？', again: '先比一圈的長，再比裡面的格子。', words: '算出來|一圈', leak: '不一定|不一樣' },
    known: { name: '不知道題目給了什麼', focus: '找題目已經告訴我們的數字', act: '指著題目裡的數字，唸出來', first: '再讀題目，哪個數已經告訴我們了？', again: '唸出題目裡的數字，它說的是什麼？', words: '題目', ban: '用來' },
    cutShape: { name: '切成不好算的形狀', focus: '每一塊是不是長方形', act: '用手指沿著切出來的每一塊走一圈，看是不是長方形', first: '這樣切，每一塊都是長方形嗎？', again: '換一條虛線，再看看切出的形狀。', words: '長方形|虛線|塊', leak: '直的切|橫的切' },
    missPiece: { name: '忘了加另一塊', focus: '每一塊都加', act: '用手指點每一塊，看有沒有加到', first: '每一塊的面積都加進去了嗎？', again: '指著每一塊，再看看有沒有加到。', words: '塊' },
    m2Big: { name: '不清楚 1 平方公尺多大', focus: '看邊長的單位', act: '指著邊長，唸出它的單位', first: '看看圖，它是一條線，還是一塊？', again: '看看它的邊長，寫的是什麼單位？', words: '線|一塊|邊長', leak: '平方' },
    estimate: { name: '估得太大或太小', focus: '用課桌想像', act: '和我們的教室比一比', first: '想一想，用課桌排滿要排多少？', again: '和我們的教室比比看，它比較大嗎？', words: '課桌|教室|大' },
    convert: { name: '平方公尺換算錯', focus: '一排幾格、有幾排', act: '用手指點一排的格子，再看有幾排', first: '想一想，一排有幾格？有幾排？', again: '看看邊長換成公分是多少，再算一次。', words: '排|邊長' },
    roundUp: { name: '有剩下，沒有多買一包', focus: '看買的地墊夠不夠鋪滿', act: '用手指點買的地墊，看夠不夠鋪滿', first: '剩下的地墊，要從哪裡來呢？', again: '看看買的地墊，夠不夠鋪滿？', words: '地墊|剩下', leak: '多買|再買', ban: '也要|要用|算進去|指它們' },
    packMethod: { name: '選錯算幾包的方法', focus: '想一包有幾塊', act: '用手指把地墊一包一包圈起來', first: '想一想，一包裡面有幾塊？', again: '畫畫看，把地墊一包一包圈起來。', words: '包', leak: '乘|除|×|÷' },
    decide: { name: '最後的決定選錯', focus: '比較要的和有的', act: '指著要的和有的，比一比', first: '把要的和有的放在一起比比看。', again: '指出你要比的數，再看哪個比較大。', words: '比|放在一起' },
    unfinished: { name: '操作還沒做完', focus: '找還沒做的地方', act: '用手指點還沒做的地方', first: '這一步還沒做完，看看還缺什麼。', again: '看看圖上，還有哪裡沒有點到？', words: '還|完', ban: '鋪|方格' },
    other: { name: '程式認不出的錯', focus: '回到題目', act: '用手指著題目，再唸一次', first: '再看一次圖，慢慢想。', again: '再唸一次題目，想想要找什麼。', words: '題目|圖' },
  };
  const PAIRS = { area: ['裡面|鋪', '邊|圈|圍'], line: ['格', '線|邊'] };

  // ---------- 這一步、這種錯誤要用哪一列。每個活動的步驟順序同 act-*.js ----------
  // 面積題、周長題的計算步驟：認得出的錯誤先對，其他算計算錯
  const AREA = { eqPerimeter: 'areaAsPer', eqSum: 'addForArea', '*': 'calc' };
  const PER = { eqAreaValue: 'perAsArea', eqSum: 'halfPer', '*': 'calc' };
  const COUNT = { countShort: 'countShort', countOver: 'countOver', offByOne: 'close' };
  const CALC = { '*': 'calc' }, DECIDE = { '*': 'decide' }, READ = { '*': 'readSide' };
  const LOOK = { wrongChoice: 'corner' };
  const grid = [LOOK, COUNT, { swapped: 'swapRows', ...COUNT }, { swapped: 'swapRows', ...COUNT }, { choseSum: 'addForArea', other: 'fillBox' }, AREA, {}];
  const slant = (relation, wrong) => [LOOK, { '*': relation }, READ, { wrongChoice: 'height', '*': 'readSide' }, { choseSum: 'addForArea', choseFull: 'fullFig', wrongChoice: wrong, other: 'fillBox' }, { eqDouble: 'fullFig', ...AREA }, {}];
  const TILES = { countShort: 'tileCount', countOver: 'tileCount' };
  const STEPS = {
    compare: [{}, COUNT, { '*': 'compareSize' }],
    tile: [{ '*': 'tileRule' }, {}, COUNT, { eqPerimeter: 'areaAsPer', eqSum: 'addForArea', ...COUNT }],
    conserve: [{}, {}, COUNT, { '*': 'cutSame' }],
    estimate: [{}, COUNT, COUNT, { eqDouble: 'halfCell', '*': 'calc' }],
    perimeter: [LOOK, {}, { choseArea: 'perAsArea', wrongChoice: 'halfPer', ...PER }, {}],
    which: [{}, {}, {}],
    samePerimeter: [{}, PER, AREA, { '*': 'sameNot' }],
    mixAP: [{}, { '*': 'calc' }, {}],
    rectangle: grid, square: grid,
    inverse: [{ '*': 'known' }, TILES, { offByOne: 'close', '*': 'areaAsSide' }, CALC],
    arrange: [TILES, TILES, TILES, { '*': 'arrangeSame' }],
    composite: [{ '*': 'cutShape' }, { other: 'readSide', ...AREA }, { other: 'readSide', ...AREA }, { countShort: 'missPiece', '*': 'calc' }, {}],
    squareMeter: [{ '*': 'm2Big' }, { unitScale: 'unitThing' }, { '*': 'estimate' }, AREA, { '*': 'convert' }],
    parallelogram: slant('cutSame', 'slant'), triangle: slant('pieceRel', 'other'),
    trapezoid: [LOOK, { '*': 'pieceRel' }, { swapped: 'topBottom', '*': 'readSide' }, { wrongChoice: 'height', '*': 'readSide' }, { eqDouble: 'fullFig', wrongChoice: 'topTimesBottom', '*': 'fillBox' }, { eqDouble: 'fullFig', eqSum: 'onlyBases', '*': 'calc' }, {}],
    word: [{}, { '*': 'wordFormula' }, CALC, {}],
    arMat: [{}, AREA, { '*': 'packMethod' }, { roundDown: 'roundUp', '*': 'calc' }, DECIDE],
    arBorder: [{}, PER, {}, AREA, DECIDE],
    arRoom: [{ wrongChoice: 'perForArea' }, AREA, AREA, DECIDE],
    arGarden: [AREA, CALC, CALC, DECIDE]
  };
  // 不管在哪一步，意思都一樣的錯誤
  const SAME = { unfinished: 'unfinished', chosePerimeter: 'perForArea', choseArea: 'areaForPer', unitLength: 'unitLength', unitArea: 'unitArea', unitScale: 'unitRead' };

  // act 活動、s 第幾步（從 0 起）、obs 觀察代碼、code 檢核結果的欄位、hint 活動直接指定的列、kind 這一題要算面積（area）還是周長（per）
  function find(act, s, obs = 'other', { code = '', kind = '', hint = '' } = {}) {
    if (ROWS[hint]) return hint;
    if (obs === 'unfinished') return 'unfinished';
    // 2-4：選了「長 + 寬」在周長題是只加一半的邊，在面積題是用加的
    if (act === 'mixAP' && s === 1 && code === 'formula' && obs === 'wrongChoice') return kind === 'per' ? 'halfPer' : 'addForArea';
    const step = STEPS[act]?.[s]; if (!step) return 'other';   // 其他教材包還沒有自己的語句表
    return step[obs] || SAME[obs] || step['*'] || 'other';
  }
  // 研究管理頁「試說」用：每一列挑一個會遇到的活動和步驟
  const EXAMPLE = { perForArea: ['which', 0], areaForPer: ['which', 1], unitLength: ['rectangle', 6], unitArea: ['perimeter', 3], unitRead: ['word', 3], unfinished: ['tile', 1], other: ['word', 1] };
  function example(id) {
    if (EXAMPLE[id]) return EXAMPLE[id];
    for (const [act, steps] of Object.entries(STEPS)) { const s = steps.findIndex(x => Object.values(x).includes(id)); if (s >= 0) return [act, s]; }
    return ['rectangle', 0];
  }
  const text = (id, again) => (ROWS[id] || ROWS.other)[again ? 'again' : 'first'];
  window.areaTutorHints = { ROWS, PAIRS, STEPS, find, text, example };
})();
