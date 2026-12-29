import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const text = [
  '函数 $f(x)=x_i^2$ 与 $\\sqrt{x}$',
  '$$\\int_0^1\\frac{dx}{1+x^2}=\\frac{\\pi}{4}\\tag{A}$$',
  '$$\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}$$'
].join('\n\n');
const fontStatus = () => [...document.fonts].find(f => f.family.includes('Latin Modern Math'))?.status;

await test(async (page,keys,field,q) => {
  const download = async id => {
    const done = page.waitForEvent('download');
    await q('#export').click();
    await q(id).click();
    return readFile(await (await done).path(),'utf8');
  };
  await q('#inline').click();
  await q('#source').click();
  await field.fill(text);
  const styled = await download('#export-html');
  assert.ok(styled.includes('GUST Font License') && styled.includes('https://mirrors.ctan.org/fonts/lm-math.zip'));
  assert.equal(styled.match(/data:font\/woff;base64,/g)?.length,1);
  assert.ok(styled.includes('font-src data:'));
  const reader = await page.context().browser().newPage();
  const requests = [];
  reader.on('request',request => {if (/^https?:/.test(request.url())) requests.push(request.url());});
  await reader.setContent(styled);
  await reader.evaluate(() => document.fonts.ready);
  assert.deepEqual(requests,[]);
  assert.equal(await reader.evaluate(fontStatus),'loaded');
  assert.equal(await reader.locator('script,iframe').count(),0);
  assert.equal(await reader.locator('math').count(),4);
  assert.equal(await reader.locator('mfrac').count(),2);
  const number = await reader.locator('mtd mtext').first().evaluate(tag => {
    const row = tag.closest('math');
    return row.getBoundingClientRect().right-tag.getBoundingClientRect().right;
  });
  assert.ok(Math.abs(number)<1);
  if(process.env.RILLMARK_MATH_SHOTS) {
    await reader.setViewportSize({width:920,height:380});
    await reader.screenshot({path:'test-results/' + process.env.RILLMARK_MATH_SHOTS + '-export.png'});
  }
  await reader.close();

  const plain = await download('#export-plain');
  assert.ok(plain.includes('<math') && plain.includes('<msqrt>'));
  assert.ok(!/font-src|data:font|<style\b|<script\b/.test(plain));
  await field.fill('无数学公式');
  const short = await download('#export-html');
  assert.ok(!/font-src|data:font/.test(short));
  assert.ok(short.length < 10000);

  await field.fill(text);
  assert.equal(await page.evaluate(fontStatus),'unloaded');
  await page.evaluate(() => {
    window.print = () => {
      window.readyFont = [...document.fonts].find(f => f.family.includes('Latin Modern Math'))?.status;
    };
  });
  await keys.press('Control+p');
  await page.waitForFunction(() => window.readyFont === 'loaded');
  await page.emulateMedia({media:'print'});
  assert.equal(await q('#print-document math').count(),4);
  assert.match(await q('#print-document msqrt').evaluate(el => getComputedStyle(el).fontFamily),/Latin Modern Math/);
  await page.emulateMedia({media:'screen'});
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  assert.equal(await field.inputValue(),text);
});
console.log('Offline MathML HTML includes a licensed font only when needed, with source-mode print ready OK');
