import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  const source='---\ntitle: "A--B"\n---\n\n"Tea" -- don\'t... 🌏 `"a--b"` $a--b$\n\n~~~\nx--y...\n~~~';
  await p.evaluate(text=>loadFile({name:'标点.md',text}),source);
  await q('#inline').click();
  await q('#view').click();await q('#syntax-smart').click();
  assert.match(await q('#paper p').textContent(),/“Tea” – don’t…/);
  assert.equal(await q('#paper p code').textContent(),'"a--b"');
  assert.equal(await q('#paper math').count(),1);
  assert.equal(await q('#paper pre code').textContent().then(x=>x.trim()),'x--y...');
  assert.ok((await q('#paper .metadata').textContent()).includes('"A--B"'));
  await k.press('Escape');await q('#source').click();
  assert.equal(await f.inputValue(),source);
  assert.equal(await p.evaluate(()=>dirty),false);
  await p.reload();await q('body[data-ready]').waitFor();
  await f.fill('A --- B...');await k.press('Escape');
  assert.equal(await q('#paper p').textContent(),'A — B…');
},{width:390,height:650})
