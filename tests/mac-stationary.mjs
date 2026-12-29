import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from './browser.mjs';
const text=readFileSync('docs/交互试写.md','utf8');

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const blocks=()=>p.evaluate(async()=>{
    await document.fonts.ready;await new Promise(requestAnimationFrame);
    return Array.from(document.querySelectorAll('#paper .block'),el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return [x,y,width,height];
    });
  });
  for(const [index,selector] of ['h3','strong','blockquote p','ul li','a[data-heading]','h2','ul:has(input) li'].entries()){
    await p.evaluate(text=>loadFile({name:'交互试写.md',text}),text);
    const initial=await blocks();
    await q('#paper '+selector).first().click();
    assert.equal(await f.count(),1);
    const active=await blocks();
    assert.deepEqual(active[index],initial[index],selector);
    assert.deepEqual(active[index+1],initial[index+1],selector+' moved the following paragraph');
    await k.press('Escape');assert.deepEqual(await blocks(),initial,selector+' shifted after blur');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('Seven short Mac blocks stay in place on click and blur without moving the next paragraph');
