import {test} from '../browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const name='风中的纸船.md',text=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.packets=[];
    window.ipc={postMessage:s=>packets.push(JSON.parse(s))};
  });
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(info=>rillNative(info),{type:'opened',documentId:29,text,name,size:Buffer.byteLength(text)});
  await p.evaluate(()=>document.fonts.ready);
  const shot=async label=>p.screenshot({path:'test-results/boat-'+label+'.png',animations:'disabled'});
  const block=q('#paper .math');
  assert.equal(await block.locator('.rm-fixed-mark').count(),3);
  assert.equal(await q('#paper .rm-fixed-mark').count(),5);
  assert.equal(await q('#paper msqrt').count(),1);
  assert.equal(await q('#paper .static-html strong').textContent(),'溪边手记');
  await shot('read');
  await q('#paper .static-html a').click({modifiers:['Meta']});
  assert.equal(await p.evaluate(()=>packets.find(m=>m.op==='openLink')?.destination),'山谷里的回声.md');
  await p.evaluate(()=>rillNative({type:'cancelled'}));
  await q('#paper .static-html strong').click();await shot('source');
  const header=text.split('\n\n')[0];
  assert.equal(await f.inputValue(),header);
  await f.fill(header.replace('手记','来信'));await k.press('Escape');
  assert.equal(await q('#paper strong').first().textContent(),'溪边来信');
  await block.locator('mover').first().click();
  await k.press('Meta+a');await k.insertText('\\vec{v}=\\dot{x}\\,\\hat{x}+\\dot{y}\\,\\hat{y}');
  assert.equal(await q('.equation-preview .rm-fixed-mark').count(),5);
  await shot('math');
  await k.press('Meta+z');await k.press('Meta+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  console.log('Boat note, local document link, HTML source, inline accents, change velocity formula and full undo passed');
},{width:820,height:775});
