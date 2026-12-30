import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,r=>{network.push(r.request().url());return r.abort()});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const line='[One](#One) [**Two**][ref] 读 [Log](docs/day.md) $\\frac{1}{2}$ '+
    '[Bay](https://bay.invalid/a?q=1&z=2 "Water") https://bay.invalid/sea [Skip](javascript:bad)';
  const extra='\n\n[ref]: #Two\n\n## One\n\n## Two';
  const text=line+extra,cmd={modifiers:['Meta']};
  const start=async at=>p.evaluate(({text,at})=>{
    sent.length=0;
    rillNative({type:'opened',name:'Day.md',documentId:9,size:text.length,text});draw(at);
    window.firstField=active.field;window.firstFraction=active.node.querySelector('mfrac');
  },{text,at});
  await start(line.indexOf('读'));
  const live=q('.inline-sheet'),dialog=q('#web-action');
  const external=live.locator('a[data-external]');
  assert.equal(await live.locator('a[href],a[tabindex]').count(),0);
  assert.equal(await live.locator('a[role=link]').count(),5);
  assert.equal(await external.first().getAttribute('title'),'Water');
  assert.equal(await live.locator('a').last().getAttribute('role'),null);
  await external.first().click(cmd);
  assert.equal(await dialog.locator('code').textContent(),'https://bay.invalid/a?q=1&z=2');
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await p.evaluate(()=>firstFraction.isConnected),true);
  await k.press('Escape');
  await f.waitFor({state:'attached'});
  assert.deepEqual(await p.evaluate(()=>[firstField===document.activeElement,firstField.selectionStart,serialized(),dirty]),
    [true,line.indexOf('读'),text,false]);
  await external.last().click(cmd);
  assert.equal(await dialog.locator('code').textContent(),'https://bay.invalid/sea');
  await dialog.locator('button').first().click();
  await live.locator('a[data-heading] strong').click(cmd);
  assert.equal(await p.evaluate(()=>state.caret),text.indexOf('## Two'));
  await q('#heading-return').click();
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'Two');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);

  await start(line.indexOf('读'));
  const doc=live.locator('a[data-document]');
  await doc.dispatchEvent('click',{metaKey:true});
  const events=()=>p.evaluate(()=>sent.filter(m=>m.op==='openLink'||m.op==='openExternal'));
  assert.deepEqual(await events(),[]);
  await doc.click(cmd);
  assert.deepEqual(await events(),[{op:'openLink',documentId:9,destination:'docs/day.md'}]);
  await p.evaluate(()=>rillNative({type:'cancelled'}));
  await start(line.indexOf('q=1')+2);
  await k.press('Backspace');
  await k.insertText('ue=');
  await external.first().click(cmd);
  assert.equal(await dialog.locator('code').textContent(),'https://bay.invalid/a?que=1&z=2');
  await k.press('Escape');
  await k.press('Meta+z');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('q=1','q1'));
  assert.deepEqual(await events(),[]);
  assert.deepEqual(network,[]);
});
console.log('Command-click in an active Mac paragraph follows the current heading, file or confirmed web link without moving the caret');
