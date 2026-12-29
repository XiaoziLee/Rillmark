import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async (page,keys,field,q) => {
  const raw = '\ufeff甲\r乙\n丙\r\n丁';
  await page.evaluate(text => loadFile({name:'换行.md',text}),raw);
  await q('#source').click();
  await field.evaluate(el => el.setSelectionRange(2,3));
  await keys.press('Backspace');
  assert.equal(await field.inputValue(),'甲\n\n丙\n丁');
  assert.equal(await page.evaluate(() => serialized()),'\ufeff甲\r\r\n丙\r\n丁');
  await keys.press('Control+z');
  assert.equal(await page.evaluate(() => serialized()),raw);
});

await test(async page => {
  const cases = await page.evaluate(() => {
    const examples = [];
    for (const left of ['\n','\r','\r\n']) {
      for (const right of ['\n','\r','\r\n']) {
        for (const replacement of ['', '\n', '中\n', '\n文', '🪐\n\n🌍']) {
          const raw = '\ufeff首' + left + '甲' + right + '尾';
          const expected = '首\n' + replacement + '\n尾';
          const merged = mergePage(raw,0,pagePlain(raw,0),expected);
          if (!merged.startsWith('\ufeff') || pagePlain(merged,0) !== expected)
            examples.push({left,right,replacement,expected,merged});
        }
      }
    }
    return examples;
  });
  assert.deepEqual(cases,[]);
});

await test(async page => {
  const results = await page.evaluate(async () => {
    const blank = 'a'.repeat(PAGE);
    const A = 'x'.repeat(PAGE-1) + '\r', B = '\n' + 'b'.repeat(PAGE-1);
    async function check(text,edits,expected) {
      const file = new File([text],'eol.md');
      const changes = [];
      for (const [page,value] of edits) {
        const info = await readWebPage(file,page);
        changes.push({...info,text:value});
      }
      return await patchedWebDocument(file,changes).text() === expected;
    }
    return [
      await check(A + blank,[[1,'\n右']],A + '\r\n右'),
      await check(blank + B,[[0,'左\r']],'左\r\r' + B),
      await check(blank + blank,[[0,'左\r'],[1,'\n右']],'左\r\r\n右'),
      await check(A + blank + blank + B,[[1,''],[2,'']],A + '\r' + B),
      await check(A + B,[] ,A + B),
      await check(A + B,[[0,'左\r']], '左\r\r\n' + B.slice(1)),
      await check(blank + B,[[0,'左\r\n']], '左\r\n' + B),
      await check(blank + blank + B,[[0,'左\r'],[2,'\n右']],'左\r' + blank + '\n右'),
      // The left neighbour can be four bytes before the nominal page start.
      await check(A.slice(3) + '🌍尾',[[1,'\n右']], A.slice(3) + '\r\n右')
    ];
  });
  assert.ok(results.every(Boolean),JSON.stringify(results));
});
console.log('Mixed line breaks survive deletion, empty pages and both sides of edited UTF-8 page seams');
