import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const sample=['### River','> Depth **15** metres','- Current\n- Water level','Bank 🌙',
    '> [!TIP]\n>\n> Stay on the bank','- [ ] Note the date','[toc]'];
  const lines=[...sample,...Array.from({length:2393},(_,i)=>'Observation '+i)];
  const text='\ufeff'+lines.map((s,i)=>s+(i%2?'\r\n\r\n':'\n\n')).join('');
  await p.evaluate(text=>{
    loadFile({name:'Mixed.md',text});
    window.before=text;
    window.sections=blocks.map(b=>b.node);
    window.originalBlocks=blocks;
  },text);
  const retained=async index=>{
    const observation=await p.evaluate(()=>[originalBlocks===blocks,blocks.indexOf(active?.block),
      sections.filter((el,i)=>el!==blocks[i].node||!el.isConnected).length,
      active?.field===document.activeElement,dirty]);
    assert.deepEqual(observation,[true,index,index<0?0:1,index>=0,false]);
    assert.equal(await p.evaluate(()=>serialized()===window.before),true);
    if(index>=0)assert.equal(await f.inputValue(),lines[index]);
  };
  const click=i=>q('#paper > section').nth(i).click({position:{x:60,y:13}});
  for(const i of [0,1,2,3,4,5,1,0]){
    await click(i);await retained(i);
    if(i===4)await k.press('ArrowDown');
    await k.press('Meta+ArrowRight');
    await k.insertText('田🌱');
    assert.ok(await p.evaluate(()=>dirty));
    await k.press('Meta+z');await retained(i);
  }
  await k.press('Meta+ArrowRight');await k.press('ArrowRight');await retained(1);
  await k.press('ArrowLeft');await retained(0);
  await k.press('Escape');await retained(-1);
  await click(0);await k.press('Meta+ArrowRight');await k.insertText(' delta');
  await click(1);await k.press('Escape');
  assert.equal(await q('#paper h3').first().textContent(),'River delta');
  assert.equal(await q('.doc-toc button').first().textContent(),'River delta');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('River','River delta'));
  await k.press('Meta+z');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),text);
  await q('#paper input[type=checkbox]').first().click();
  assert.equal(await p.evaluate(()=>serialized()),text.replace('[ ]','[x]'));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),text);
});
console.log('Mac text block focus and exact undo reuse unchanged neighbors while edits invalidate the outline');
