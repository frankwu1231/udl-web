import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const box = { window: {} }; vm.runInNewContext(fs.readFileSync(new URL('../public/tutor-hints.js', import.meta.url), 'utf8'), box);
const { ROWS, STEPS, find, text } = box.window.areaTutorHints;
test('小老師的錯誤類型提示：每句不超過 25 字、沒有數字；每一列都用得到，步驟表只指到有的列', () => {
  const lines = Object.values(ROWS).flatMap(r => [r.first, r.again]);
  assert.equal(new Set(lines).size, lines.length, '沒有重複的句子');
  for (const l of lines) { assert.ok(l.length <= 25, l); assert.doesNotMatch(l, /[0-9０-９二三四五六七八九十百千萬兩]|周長|公式|垂直|全等|對應/, l); }
  const used = new Set(['unfinished', 'other', 'perForArea', 'areaForPer', 'unitLength', 'unitArea', 'unitRead']);
  for (const steps of Object.values(STEPS)) for (const s of steps) for (const id of Object.values(s)) { assert.ok(ROWS[id], id); used.add(id); }
  const pkg = { window: {} }; vm.runInNewContext(fs.readFileSync(new URL('../public/content-area.js', import.meta.url), 'utf8'), pkg);
  assert.deepEqual(Object.values(pkg.window.lessonPackages)[0].activities.map(a => a.id).filter(id => !STEPS[id]).join(), '', '面積的每個活動都有步驟表');
  assert.deepEqual(Object.keys(ROWS).filter(id => !used.has(id)), []);
});
test('小老師的錯誤類型提示：同一個觀察代碼在不同步驟說不同的話', () => {
  const cases = [['rectangle', 0, 'chosePerimeter', 'perForArea'], ['rectangle', 0, 'wrongChoice', 'corner'], ['rectangle', 1, 'countShort', 'countShort'], ['rectangle', 2, 'swapped', 'swapRows'], ['rectangle', 4, 'choseSum', 'addForArea'], ['rectangle', 4, 'chosePerimeter', 'perForArea'], ['rectangle', 4, 'other', 'fillBox'], ['rectangle', 5, 'countShort', 'calc'], ['rectangle', 5, 'eqPerimeter', 'areaAsPer'], ['rectangle', 6, 'unitLength', 'unitLength'], ['rectangle', 1, 'unfinished', 'unfinished'],
    ['parallelogram', 1, 'wrongChoice', 'cutSame'], ['parallelogram', 3, 'wrongChoice', 'height'], ['parallelogram', 3, 'countOver', 'readSide'], ['parallelogram', 4, 'wrongChoice', 'slant'], ['triangle', 1, undefined, 'pieceRel'], ['triangle', 4, 'choseFull', 'fullFig'], ['triangle', 5, 'eqDouble', 'fullFig'],
    ['trapezoid', 2, 'swapped', 'topBottom'], ['trapezoid', 4, 'wrongChoice', 'topTimesBottom'], ['trapezoid', 5, 'eqSum', 'onlyBases'], ['estimate', 3, 'eqDouble', 'halfCell'], ['perimeter', 2, 'wrongChoice', 'halfPer'], ['perimeter', 3, 'unitArea', 'unitArea'], ['inverse', 1, 'countShort', 'tileCount'], ['composite', 3, 'countShort', 'missPiece'],
    ['squareMeter', 1, 'unitScale', 'unitThing'], ['squareMeter', 3, 'unitScale', 'unitRead'], ['word', 1, undefined, 'wordFormula'], ['arMat', 3, 'roundDown', 'roundUp'], ['arBorder', 4, 'eqAreaValue', 'decide'], ['which', 0, 'choseArea', 'areaForPer'], ['which', 2, 'chosePerimeter', 'perForArea'], ['time-any', 0, 'handSwap', 'other']];
  for (const [act, s, obs, id] of cases) assert.equal(find(act, s, obs), id, `${act} ${s} ${obs}`);
  assert.equal(find('mixAP', 1, 'wrongChoice', { code: 'formula', kind: 'per' }), 'halfPer'); assert.equal(find('mixAP', 1, 'wrongChoice', { code: 'formula', kind: 'area' }), 'addForArea'); assert.equal(find('arBorder', 1, 'other', { hint: 'halfPer' }), 'halfPer');
  assert.notEqual(text('calc', false), text('calc', true)); assert.equal(text('沒有這列', false), ROWS.other.first);
});
