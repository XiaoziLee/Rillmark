import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=()=>p.evaluate(()=>{
    const issues=[];
    for(const ol of paper.querySelectorAll('ol')){
      const first=/River (\d+)/.exec(ol.firstElementChild.textContent);
      if(!first||ol.start!==Number(first[1])+12)issues.push([ol.start,first?.[1]]);
    }
    return [state.dense,paper.querySelectorAll('ol').length>0,issues];
  });
  const count=9600;
  for(const [delimiter,pad] of [['.',0],[')',30]]){
    const text='Intro\n\n'+Array.from({length:count},(_,i)=>(i?1:12)+delimiter+
      ' River '+i+' 🌔 **echo**'+'v'.repeat(pad)).join('\n')+'\n\nEnd';
    await p.evaluate(text=>{loadFile({name:'Stream.md',text})},text);
    for(const i of [0,3260,9599,4400]){
      const at=text.indexOf('River '+i+' ')+2;
      await p.evaluate(at=>draw(at),at);
      await p.waitForFunction(()=>active?.field===document.activeElement);
      assert.deepEqual(await check(),[true,true,[]]);
      await k.insertText('溪');await k.press('Backspace');
      assert.equal(await p.evaluate(()=>serialized()),text);
      await k.press('Meta+z');
      assert.equal(await p.evaluate(()=>serialized()),text.slice(0,at)+'溪'+text.slice(at));
      await k.press('Meta+z');await k.press('Escape');
      assert.equal(await p.evaluate(()=>serialized()),text);
      assert.deepEqual(await check(),[true,true,[]]);
    }
  }
  const pages=await p.evaluate(()=>{
    const row='1. Flow 🌜\n',list='27. River\n'+row.repeat(6);
    const out=[];
    for(const at of [0,1,2,3,6,row.length-1,row.length]){
      const text=row.slice(at)+row.repeat(250);
      const {pages}=call({op:'scanContext',pages:[{page:0,text:list+row.slice(0,at)},{page:1,text}]});
      const meta=pages[1];
      const {ranges}=call({op:'streamRanges',text,meta,first:false,last:true,limit:512});
      const original=JSON.stringify(ranges);
      const planned=macLists.prepare(ranges,text,meta);
      out.push([at,planned.find(r=>r.kind==='list')?.list?.number,original===JSON.stringify(ranges)]);
    }
    return out;
  });
  for(const [at,number,immutable] of pages)assert.deepEqual([number,immutable],[at===0?34:35,true],'split '+at);
},{width:760,height:740});
console.log('Continuous ordered lists retain their initial ordinal after seeks and edits, even when a page splits a marker');
