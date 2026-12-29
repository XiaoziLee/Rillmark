import {test} from './browser.mjs';
import assert from 'node:assert/strict';
const text='火星 A&B + 20% #天气';
await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:m=>outbox.push(JSON.parse(m))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=()=>p.evaluate(()=>rillNative({type:'menu',command:'web-search'}));
  const calls=()=>p.evaluate(()=>outbox.filter(m=>m.op==='openExternal'));
  const confirm=q('#web-accept'),dialog=q('#web-action');
  await open();assert.ok(await dialog.isHidden());
  await f.fill('前缀'+text+'后缀');
  const select=()=>f.evaluate((el,n)=>{el.focus();el.setSelectionRange(2,2+n)},text.length);
  await select();await q('#search-selection').click();
  assert.equal(await dialog.locator('blockquote').textContent(),text);
  assert.equal(await dialog.locator('code').textContent(),'https://duckduckgo.com/?q='+encodeURIComponent(text));
  await k.press('Escape');
  assert.deepEqual(await calls(),[]);
  await select();await open();
  await dialog.locator('select').selectOption('custom');
  const input=dialog.locator('input');
  for(const value of ['file:///tmp/{query}','http://a.invalid/?q={query}','https://{query}.invalid/a','https://a.invalid','https://a.invalid/q={query}&d={query}','https://a.invalid/#{query}']){
    await input.fill(value);assert.ok(await confirm.isDisabled(),value);
  }
  const pattern='https://find.invalid/?q={query}&t=all';
  await input.fill(pattern);
  assert.deepEqual(await calls(),[]);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await confirm.click();
  assert.deepEqual(await calls(),[{op:'openExternal',url:pattern.replace('{query}',encodeURIComponent(text))}]);
  assert.equal(await f.inputValue(),'前缀'+text+'后缀');
  await p.reload();await q('body[data-ready]').waitFor();
  await f.fill('新选区');await f.selectText();await open();
  assert.equal(await input.inputValue(),pattern);
  assert.equal(await dialog.locator('blockquote').textContent(),'新选区');
  assert.deepEqual(requests,[]);
  assert.deepEqual(await calls(),[]);
},{width:360,height:550});
