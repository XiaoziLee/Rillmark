// Exercise the exact keystrokes and capture the real editor at the first stop.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.34/Drift.md','utf8');
for(const width of [780,392])await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,route=>{network.push(route.request().url());return route.abort()});
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const theme of ['light','dark']){
    await p.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await p.evaluate(text=>rillNative({type:'opened',documentId:715,name:'Drift.md',text}),text);
    const first=q('pre .syntax-keyword');
    assert.equal(await first.count(),3);
    const point=await q('pre code').evaluate(code=>{
      const walk=document.createTreeWalker(code,NodeFilter.SHOW_TEXT);
      while(walk.nextNode()){
        const node=walk.currentNode,i=node.data.indexOf('speed');
        if(i<0)continue;
        const range=document.createRange();
        range.setStart(node,i);range.setEnd(node,i+5);
        const rect=range.getBoundingClientRect();
        return [rect.x+rect.width/2,rect.y+rect.height/2];
      }
    });
    await p.mouse.click(...point);
    const at=await f.evaluate(e=>e.selectionStart);
    const word=(await f.inputValue()).indexOf('speed');
    assert.ok(at>word&&at<word+5);
    await p.mouse.move(width-4,700);
    await k.press('ArrowDown');
    const field=q('.fence-custom input');
    assert.deepEqual(await field.evaluate(e=>[e===document.activeElement,e.value,e.selectionStart,e.selectionEnd]),
      [true,'javascript',0,10]);
    assert.equal(await q('.mac-code-layer .syntax-keyword').count(),3);
    await p.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const title=await q('#paper h1').boundingBox(),last=await q('#paper p').last().boundingBox();
    const x=Math.max(0,Math.floor(title.x)-28),y=Math.floor(title.y)-18;
    const bottom=Math.ceil(last.y+last.height)+20;
    assert.ok(y>0&&bottom<700);
    assert.ok(await p.evaluate(y=>document.querySelector('#editor-header').getBoundingClientRect().bottom<=y,y));
    const name='drift-'+theme+(width<500?'-narrow':'')+'.png';
    await writeSample(name,await p.screenshot({animations:'disabled',clip:{x,y,width:width-2*x,height:bottom-y}}));
    console.log(name,width-2*x,bottom-y);
    await k.press('ArrowDown');
    assert.ok(await f.evaluate(e=>e.value.startsWith('Its average')&&e.selectionStart===0));
    await k.press('ArrowUp');
    assert.deepEqual(await field.evaluate(e=>[e.selectionStart,e.selectionEnd]),[0,0]);
    await k.press('ArrowUp');
    assert.ok(await f.evaluate((e,at)=>e===document.activeElement&&e.selectionStart===at&&e.selectionEnd===at,at));
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    await k.press('ArrowDown');await k.insertText('js');await k.press('Enter');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text.replace('javascript','js'),true]);
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
  assert.deepEqual(network,[]);
},{width,height:800,deviceScaleFactor:2});
console.log('Both themes and widths preserve the code column across language and prose, rename and undo offline');
