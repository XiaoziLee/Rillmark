// RILLMARK_ENGINE=webkit node tests/bench/mac-river-round.mjs
import {test} from '../browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  const text=readFileSync('docs/河岸巡测.md','utf8');
  await p.evaluate(async text=>{loadFile({name:'河岸巡测.md',text});await document.fonts.ready},text);
  const positions=()=>p.evaluate(async()=>{
    await new Promise(requestAnimationFrame);
    return Array.from(paper.querySelectorAll('li,input[type=checkbox],h3,math'),node=>{
      const {x,y,width}=node.getBoundingClientRect();
      return [node.localName,...[x,y,width].map(Math.round)];
    });
  });
  const counts={};
  const shot=async label=>{
    // The status bar updates after a burst of typing. Wait for the
    // current document's own count instead of sleeping for a fixed delay.
    const words=await p.evaluate(()=>call({op:'stats',text:state.text}).words);
    const expected=words+' 字';
    await p.waitForFunction(label=>document.querySelector('#count').textContent===label,expected);
    counts[label]=words;
    await p.screenshot({path:'test-results/river-'+label+'.png',animations:'disabled'});
  };
  const read=await positions();await shot('read');
  assert.equal(await q('li').count(),14);
  assert.equal(await q('input[type=checkbox]').count(),3);
  assert.equal(await q('math').count(),1);
  await q('ol li').filter({hasText:'记录水面高度'}).click();
  await k.press('Meta+ArrowRight');
  const cursor=()=>f.evaluate(el=>active.start+el.selectionStart);
  assert.equal(await cursor(),text.indexOf('高度')+2);
  assert.deepEqual(await positions(),read);
  await k.insertText('和时间');
  const measure=text.replace('记录水面高度','记录水面高度和时间');
  assert.equal(await p.evaluate(()=>serialized()),measure);
  assert.deepEqual(await positions(),read);
  await shot('edit');
  await k.press('Escape');assert.deepEqual(await positions(),read);
  await q('ol[start="8"] > li').first().click();
  await k.press('Meta+ArrowRight');await k.press('Enter');await k.insertText('布置浮标');
  const shifted=measure.replace('9. 河湾测速','9. 布置浮标\n10. 河湾测速')
    .replace('   - [x] 校准','    - [x] 校准').replaceAll('\n     ','\n      ').replace('10. 返回','11. 返回');
  assert.equal(await p.evaluate(()=>serialized()),shifted);
  const moving=await positions();await shot('shift');
  assert.equal(await q('.mac-structured ol ul ol li').count(),2);
  await k.press('Escape');assert.deepEqual(await positions(),moving);
  await p.evaluate(note=>loadFile({name:'复查.md',text:note}),shifted);
  assert.deepEqual(await positions(),moving);
  assert.equal(await q('ol[start="8"] > li').count(),4);
  assert.equal(await q('blockquote li').count(),1);
  assert.ok((await q('blockquote li').textContent()).includes('2026.'));
  assert.equal(counts.edit,counts.read+3);
  assert.ok(counts.shift>counts.edit);
  console.log(JSON.stringify({read,shifted:moving,counts}));
},{width:820,height:850});
