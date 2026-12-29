import {test} from './browser.mjs';
import assert from 'node:assert/strict';

import {readFile} from 'node:fs/promises';
const source=await readFile('docs/数学排版.md','utf8');

await test(async (page,keys,field,q) => {
  await page.emulateMedia({colorScheme:'light'});
  await page.evaluate(text => loadFile({name:'数学排版.md',text}),source);
  await q('#inline').click();
  await q('#equation-tags').selectOption('all');
  await page.evaluate(() => document.fonts.ready);
  const capture = async name => {
    if(name==='light')await page.screenshot({path:(process.env.RILLMARK_PREVIEW==='1'?'target/preview/':'dist/')+'math.png'});
    if (process.env.RILLMARK_MATH_SHOTS) {
      await page.screenshot({path:'test-results/' + process.env.RILLMARK_MATH_SHOTS + '-' + name + '.png'});
    }
  };
  const checkLayout = async () => {
    const rows = await q('math[display=block] > mtable > mtr').evaluateAll(rows => rows.map(row => {
      const coords = el => el.getBoundingClientRect();
      const cells = [...row.children];
      const tag = coords(cells.at(-1).querySelector('mtext'));
      const first = coords(cells[1]);
      const last = coords(cells.at(-2));
      const formula = coords(row.closest('math'));
      const end = Math.max(...[...cells.at(-2).children].map(e=>coords(e).right));
      return {
        center:(first.left + last.right - formula.left - formula.right)/2,
        right:formula.right-tag.right,
        gap:tag.left-end,
        vertical:Math.abs(tag.top+tag.height/2 - (first.top+first.height/2))
      };
    }));
    assert.equal(rows.length,6);
    for(const row of rows) {
      assert.ok(Math.abs(row.center) < 1,JSON.stringify(row));
      assert.ok(Math.abs(row.right) < 1,JSON.stringify(row));
      assert.ok(row.gap > 2,JSON.stringify(row));
      assert.ok(row.vertical < 6,JSON.stringify(row));
    }
  };
  const metrics = await page.evaluate(() => {
    const box = e => e.getBoundingClientRect();
    const inline = document.querySelector('p math');
    const script = document.querySelector('p msubsup');
    const [base,sub,sup] = [...script.children].map(box);
    const matrix = document.querySelector('mtable mtable');
    const sum = document.querySelector('munderover');
    const parent = document.querySelector('p');
    return {
      inlineSize:box(inline).height, lineHeight:parseFloat(getComputedStyle(parent).lineHeight),
      baseline:getComputedStyle(inline).verticalAlign,
      scripts:sub.bottom > base.bottom && sup.top < base.top &&
        parseFloat(getComputedStyle(script.lastElementChild).fontSize) < parseFloat(getComputedStyle(script).fontSize),
      bracket:box(matrix.previousElementSibling).height, matrix:box(matrix).height,
      sum:box(sum.firstElementChild).height, letter:box(sum.nextElementSibling).height,
      root:box(document.querySelector('math[display=block] msqrt')).height
    };
  });
  assert.ok(metrics.scripts && metrics.baseline === 'baseline',JSON.stringify(metrics));
  assert.ok(metrics.inlineSize <= metrics.lineHeight,JSON.stringify(metrics));
  assert.ok(metrics.bracket >= metrics.matrix*.9,JSON.stringify(metrics));
  assert.ok(metrics.sum > metrics.letter && metrics.root > 20,JSON.stringify(metrics));
  await capture('light');
  await checkLayout();
  const color = async () => q('math').first().evaluate(el => getComputedStyle(el).color);
  const light = await color();
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(() => document.documentElement.dataset.palette === 'dark');
  assert.notEqual(await color(),light);
  await capture('dark');
  await checkLayout();
  await page.setViewportSize({width:390,height:820});
  await capture('narrow');
  await checkLayout();
  await page.setViewportSize({width:960,height:840});
  await q('math[display=block] mfrac').first().click();
  assert.ok(await q('.equation-preview math').isVisible());
  await capture('preview');
  await keys.press('Escape');
  assert.equal(await page.evaluate(() => state.text),source);
},{width:960,height:840});
await test(async (page,keys,field,q) => {
  const source = '$$' + 'a_i+'.repeat(56) + 'z$$';
  await page.evaluate(text => loadFile({name:'long.md',text}),source);
  await page.evaluate(() => document.fonts.ready);
  for (const tags of ['none','all']) {
    await q('#equation-tags').selectOption(tags);
    const result = await q('math').evaluate(el => {
      // With a native MathML block, WebKit exposes the scrollbar on the
      // containing section and Chromium on math itself. Verify actual motion.
      const scroller=[el,el.parentElement].find(node=>node.scrollWidth>node.clientWidth&&
        /^(auto|scroll)$/.test(getComputedStyle(node).overflowX)&&node.clientWidth>0);
      if(!scroller)throw Error('No horizontal math scroller');
      scroller.scrollLeft=0;
      const start = el.querySelector('mi').getBoundingClientRect().left;
      const box = scroller.getBoundingClientRect();
      scroller.scrollLeft = scroller.scrollWidth;
      const end = el.querySelector('mtext') ?? Array.from(el.querySelectorAll('mi')).at(-1);
      return {start, left:box.left, right:box.right, end:end.getBoundingClientRect().right,
        scroll:scroller.scrollLeft, overflow:document.body.scrollWidth-innerWidth};
    });
    assert.ok(result.start >= result.left-1 && result.start<result.right &&
      result.end <= result.right+1 && result.end>result.left &&
      result.scroll > 0 && result.overflow === 0,JSON.stringify(result));
  }
},{width:360,height:640});
console.log('Display math, aligned tags, radicals, matrices, scripts, baseline, dark preview and scrolling OK');
