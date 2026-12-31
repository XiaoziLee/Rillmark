import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';
import {source as program} from './helpers/mac-long-code.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const languages=['js','JSX','mjs','cjs','javascript','ts','TypeScript','tsx','rust','python','json',''];
  const widths=()=>p.evaluate(xs=>xs.map(x=>Number(codePreferences.widthFor(x))),languages);
  const defaults=[2,2,2,2,2,2,2,2,4,4,4,4];
  assert.deepEqual(await widths(),defaults);
  const choose=async value=>{
    await q('.fence-settings').click();
    await q('#code-width').selectOption(value);
    await q('#code-options button[type=submit]').click();
    await q('#code-options').waitFor({state:'detached'});
  };
  const width=()=>f.evaluate(el=>getComputedStyle(el).tabSize);
  const source='~~~javascript\nconst x = {};\n\tfoo();\n~~~',at=source.indexOf('}');
  const check=await open(source,at,'ordinary');
  assert.equal(await width(),'2');
  await k.press('Enter');await check(source.replace('{}','{\n  \n}'),at+3);
  await k.press('Meta+z');await check(source,at);
  for(const n of [4,8,2]){
    await choose(String(n));
    assert.deepEqual(await widths(),languages.map(()=>n));
    assert.equal(await width(),String(n));await check(source,at);
    await k.press('Tab');await check(source.replace('const',' '.repeat(n)+'const'),at+n);
    await k.press('Meta+z');await check(source,at);
  }
  await choose('auto');await check(source,at);
  await p.reload();await q('body[data-ready]').waitFor();
  assert.deepEqual(await widths(),defaults);
  await open(source,at,'ordinary');
  await q('.fence-language').selectOption('rust');
  assert.equal(await width(),'4');
  await k.press('Meta+z');assert.equal(await width(),'2');
  const mid=program.indexOf('item0054');
  await p.evaluate(({program,mid})=>{loadFile({name:'River.md',text:program});draw(mid)},{program,mid});
  assert.ok(await p.evaluate(()=>!!active.block.literal));
  assert.equal(await width(),'2');
  await k.press('Tab');
  assert.equal(await p.evaluate(()=>serialized()),program.replace('const item0054','  const item0054'));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),program);
});
console.log('Mac JavaScript and TypeScript fences use two spaces by default, honor saved widths and preserve existing tabs');
