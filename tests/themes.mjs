import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const text = '~~~rust\nfn main() { let value = 3; }\n~~~\n\n中文排版与 English';
const load = page => page.evaluate(text => loadFile({name:'测试.md',text}),text);
const palette = (page,mode) => page.waitForFunction(expected =>
  document.documentElement.dataset.palette === expected, mode);
const colors = page => page.evaluate(() => ({
  paper:getComputedStyle(document.body).backgroundColor,
  scheme:getComputedStyle(document.documentElement).colorScheme,
  keyword:getComputedStyle(document.querySelector('.syntax-keyword')).color,
  code:getComputedStyle(document.querySelector('pre')).backgroundColor
}));

await test(async (page,keys,field,q) => {
  await load(page);
  await page.emulateMedia({colorScheme:'light'});
  await palette(page,'light');
  const light = await colors(page);
  assert.equal(light.scheme,'light');
  await page.emulateMedia({colorScheme:'dark'});
  await palette(page,'dark');
  const dark = await colors(page);
  assert.equal(dark.scheme,'dark');
  for (const key in dark) assert.notEqual(light[key],dark[key]);
  await q('#view').click();
  assert.equal(await q('#appearance-system').getAttribute('aria-pressed'),'true');
  await q('#appearance-light').click();
  assert.deepEqual(await colors(page),light);
  await keys.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.id),'appearance-dark');
  await keys.press('Enter');
  await page.emulateMedia({colorScheme:'light'});
  assert.deepEqual(await colors(page),dark);
  await keys.press('Escape');
  assert.ok(await page.evaluate(() => !dirty && state.text === state.saved));
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await load(page);
  assert.deepEqual(await colors(page),dark);
  await q('#view').click();
  assert.equal(await q('#appearance-dark').getAttribute('aria-pressed'),'true');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({media:'print'});
  assert.ok(await q('#view-panel').isHidden());
  assert.ok(await q('#print-document').isVisible());
  assert.equal(await q('body').evaluate(el => getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await q('#print-document pre').evaluate(el => getComputedStyle(el).backgroundColor),light.code);
  assert.equal(await q('#print-document pre').innerText(),'fn main() { let value = 3; }\n');
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({media:'screen'});
  assert.deepEqual(await colors(page),dark);
  await q('#appearance-system').click();
  assert.deepEqual(await colors(page),light);
  await page.emulateMedia({colorScheme:'dark'});
  await palette(page,'dark');
  assert.deepEqual(await colors(page),dark);
});

await test(async (page,keys,field,q) => {
  await page.addInitScript(() => Object.defineProperty(window,'localStorage',{
    get(){throw new DOMException('Storage unavailable','SecurityError');}
  }));
  await page.emulateMedia({colorScheme:'light'});
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await q('#view').click();
  await q('#appearance-dark').click();
  await palette(page,'dark');
  assert.match(await q('#toast').innerText(),/本次/);
  const bounds = await q('#view-panel').boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320);
  assert.ok(bounds.y >= 70 && bounds.y + bounds.height <= 300);
  assert.ok(await q('#view-panel').evaluate(el => el.scrollWidth <= el.clientWidth));
  await q('#reading-chinese').click();
  assert.equal(await q('#reading-chinese').getAttribute('aria-pressed'),'true');
  const last = await q('#reading-chinese').boundingBox();
  assert.ok(last.y >= bounds.y && last.y + last.height <= bounds.y + bounds.height + 1);
  await keys.press('Escape');
  assert.ok(await field.isEditable());
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await palette(page,'light');
}, {width:320,height:300});

await test(async (page,keys,field,q) => {
  await load(page);
  const font = selector => q(selector).evaluate(el => getComputedStyle(el).fontFamily);
  const initial = await font('#paper');
  const toolbar = await font('header');
  const code = await font('pre code');
  const width = (await q('#paper').boundingBox()).width;
  const line = () => q('#paper').evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  const initialLine = await line();
  await q('#paper p').click();
  await field.fill('长段落与 English 排版。'.repeat(50));
  await field.evaluate(el => {
    window.typingField = el;
    el.setSelectionRange(2,9);
  });
  const draft = await page.evaluate(() => state.text);
  await q('#view').click();
  assert.equal(await q('#reading-sans').getAttribute('aria-pressed'),'true');
  await q('#reading-serif').click();
  assert.match(await font('#paper'),/Charter/);
  assert.equal(await font('header'),toolbar);
  assert.equal(await font('pre code'),code);
  await q('#reading-chinese').click();
  const chinese = await font('#paper');
  assert.match(chinese,/Songti/);
  assert.notEqual(chinese,initial);
  assert.ok((await q('#paper').boundingBox()).width < width);
  assert.ok((await line()) > initialLine);
  await keys.press('Escape');
  assert.ok(await field.evaluate(el => el === window.typingField && el === document.activeElement &&
    el.selectionStart === 2 && el.selectionEnd === 9 && el.clientHeight >= el.scrollHeight));
  assert.equal(await page.evaluate(() => state.text),draft);
  await keys.press('Control+/');
  assert.equal(await font('#raw'),code);
  assert.equal(await field.inputValue(),draft);
  await keys.press('Control+z');
  assert.equal(await page.evaluate(() => state.text),text);
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await load(page);
  assert.equal(await font('#paper'),chinese);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({media:'print'});
  assert.equal(await font('#print-document'),chinese);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({media:'screen'});
  await q('#view').click();
  await q('#readonly-mode').click();
  await q('#view').click();
  await q('#reading-sans').click();
  assert.equal(await font('#paper'),initial);
  assert.ok(await page.evaluate(() => state.readOnly && !dirty && !active));
});

console.log('Palettes and typography, restart, code colours, print, live selection and narrow storage fallback OK');
