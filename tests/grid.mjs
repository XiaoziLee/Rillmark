// Run from the repository root after building the release WASM target.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { browserType } from './browser.mjs';

const wasm = readFileSync('target/wasm32-unknown-unknown/release/rillmark.wasm');
const browser = await browserType.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<main id="host"></main>');
  await page.addStyleTag({ path: 'ui/grid.css' });
  // Exercise the web editor with the real shared Tab and history handlers.
  // This isolated document has no native shell or surrounding paragraphs.
  await page.evaluate(()=>{
    window.desktop=false;
    window.hooks={mount:[],key:[]};
    window.active={start:0};
  });
  for (const path of ['ui/bridge.js','ui/format-tab.js','ui/grid-mac-history.js','ui/grid.js'])
    await page.addScriptTag({path});
  await page.evaluate(async binary => {
    const { instance } = await WebAssembly.instantiate(Uint8Array.from(atob(binary), c => c.charCodeAt(0)));
    window.call = connect(instance.exports);
    window.changes = [];
    window.exits = [];
    window.notices = [];
    window.replaceActive = text => changes.push(text);
    window.finish = next => exits.push(next);
    window.notify = message => notices.push(message);
  }, wasm.toString('base64'));

  const open = (text, r, c) => page.evaluate(([text, r, c]) => {
    changes.length = exits.length = notices.length = 0;
    openGrid(document.getElementById('host'), text, r, c);
  }, [text, r, c]);
  const cell = (r, c) => page.locator('input[data-row="' + r + '"][data-col="' + c + '"]');
  const focused = () => page.evaluate(() => [
    Number(document.activeElement.dataset.row), Number(document.activeElement.dataset.col)
  ]);
  const saved = () => page.evaluate(() => call({ op:'grid', action:'parse', text:changes.at(-1) }));
  const button = name => page.getByRole('button', { name, exact: true });
  const sample = '| 长度 | 单位 |\n| --- | ---: |\n| 12 | 米 |';

  await open(sample);
  assert.deepEqual(await focused(), [1, 0]);
  assert.equal(await cell(1, 1).evaluate(el => getComputedStyle(el).textAlign), 'right');
  assert.equal(await page.evaluate(() => changes.length), 0);
  await cell(1, 1).fill('a|b');
  assert.equal((await saved()).rows[1][1], 'a|b');
  assert.ok((await saved()).source.includes('a\\|b'));
  await cell(0, 0).fill('<button>不可执行</button>');
  assert.equal(await page.locator('#host table button').count(), 0);
  await button('完成').click();
  assert.deepEqual(await page.evaluate(() => exits), [false]);

  await open(sample, 1, 1);
  const client = browserType.name()==='chromium' ? await page.context().newCDPSession(page) : null;
  // Only Chromium exposes a native IME driver. Other engines exercise the same
  // input and composition boundaries via DOM events on the real grid field.
  const compose = (draft,text) => cell(1,1).evaluate((input,{draft,text})=>{
    const emit=type=>input.dispatchEvent(new CompositionEvent(type,{bubbles:true,data:text}));
    if(draft)emit('compositionstart');
    input.value='米'+text;
    input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,data:text}));
    if(!draft)emit('compositionend');
  },{draft,text});
  if(client)await client.send('Input.imeSetComposition', { text: 'li', selectionStart: 2, selectionEnd: 2 });
  else await compose(true,'li');
  await cell(1, 1).dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  assert.deepEqual(await focused(), [1, 1]);
  assert.equal(await page.evaluate(() => changes.length), 0);
  if(client)await client.send('Input.insertText', { text: '厘米' });
  else await compose(false,'厘米');
  assert.equal((await saved()).rows[1][1], '米厘米');
  assert.equal(await page.evaluate(() => changes.length), 1);
  await client?.detach();

  await open(sample, 0, 1);
  const press = key => page.keyboard.press(key);
  await press('ArrowRight');
  assert.deepEqual(await focused(), [0, 1]);
  await press('Tab');
  assert.deepEqual(await focused(), [1, 0]);
  await press('Shift+Tab');
  assert.deepEqual(await focused(), [0, 1]);
  await press('Enter');
  assert.deepEqual(await focused(), [1, 1]);
  await press('Tab');
  assert.deepEqual(await focused(), [2, 0]);
  assert.deepEqual((await saved()).rows[2], ['', '']);
  await press('Tab');
  await press('Enter');
  assert.deepEqual(await focused(), [3, 1]);
  await press('Shift+Enter');
  assert.deepEqual(await focused(), [2, 1]);
  await press('Meta+Enter');
  assert.deepEqual(await focused(),[3,1]);
  assert.equal((await saved()).rows.length,5);
  await press('Meta+Shift+Backspace');
  assert.equal((await saved()).rows.length,4);
  await cell(0,0).focus();
  await press('Control+Shift+Backspace');
  assert.equal((await saved()).rows.length,4);
  await press('Escape');
  await press('Meta+Shift+Enter');
  await press('Control+Shift+Enter');
  assert.deepEqual(await page.evaluate(() => exits), [false, true, true]);
  await open('|仅表头|\n|---|');
  assert.deepEqual(await focused(), [0, 0]);
  await press('Tab');
  assert.deepEqual(await focused(), [1, 0]);

  await open(sample, 0, 1);
  assert.ok(await button('删除当前行').isDisabled());
  await button('在下方插入行').click();
  assert.deepEqual(await focused(), [1, 1]);
  assert.deepEqual((await saved()).rows[1], ['', '']);
  await button('删除当前行').click();
  await button('在右侧插入列').click();
  assert.deepEqual(await focused(), [1, 2]);
  assert.deepEqual((await saved()).rows[1], ['12', '米', '']);
  await button('删除当前列').click();
  assert.deepEqual(await focused(), [1, 1]);
  assert.equal((await saved()).source, sample);
  await button('删除当前列').click();
  assert.ok(await button('删除当前列').isDisabled());
  assert.deepEqual(await focused(), [1, 0]);

  await open(sample, 1, 1);
  assert.equal(await button('右对齐').getAttribute('aria-pressed'), 'true');
  for (const [label, style] of [['居中对齐', 'center'], ['左对齐', 'left'], ['默认对齐', 'none'], ['右对齐', 'right']]) {
    await button(label).click();
    assert.deepEqual((await saved()).align, ['none', style]);
    assert.equal(await button(label).getAttribute('aria-pressed'), 'true');
    for (const r of [0, 1]) {
      assert.equal(await cell(r, 1).evaluate(el => el.style.textAlign), style === 'none' ? 'start' : style);
    }
  }

  const twoRows = sample + '\n| 13 | 寸 |';
  await open(twoRows, 1, 0);
  assert.ok(await button('上移当前行').isDisabled());
  assert.ok(await button('左移当前列').isDisabled());
  await button('下移当前行').click();
  await button('右移当前列').click();
  assert.deepEqual(await focused(), [2, 1]);
  assert.deepEqual((await saved()).rows, [['单位','长度'], ['寸','13'], ['米','12']]);
  assert.deepEqual((await saved()).align, ['right', 'none']);
  await button('左移当前列').click();
  await button('上移当前行').click();
  assert.equal((await saved()).source, twoRows);

  await page.setViewportSize({ width: 360, height: 600 });
  const wide = '|列'.repeat(12) + '|\n' + '|---'.repeat(12) + '|';
  await open(wide, 0, 11);
  assert.deepEqual(await focused(), [0, 11]);
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  const rect = await cell(0, 11).boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= 360);

  assert.deepEqual(errors, []);
  console.log('Table editor + Rust WASM OK');
} finally {
  await browser.close();
}
