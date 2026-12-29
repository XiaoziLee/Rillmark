import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  const before='之前\n\n'.repeat(35);
  const text=before+'![尚未加载](./pc.png)\n\n~~~rs\nfn main() {}\n~~~\n\n目标段落\n\n'+'之后\n\n'.repeat(55);
  await p.evaluate(()=>{window.ipc={postMessage(){}}});
  await p.evaluate(text=>loadFile({text,name:'锚点.md'}),text);
  await p.evaluate(()=>{
    const b=blocks.find(b=>b.node.textContent.trim()==='目标段落');
    draw(b.start+1);
    scrollPane.scrollTop+=active.field.getBoundingClientRect().top-185;
  });
  const center=()=>f.evaluate(el=>el.getBoundingClientRect().top+parseFloat(getComputedStyle(el).lineHeight)/2);
  const y=await center();
  await k.press('Control+/');
  assert.equal(await f.evaluate(el=>el.selectionStart),text.indexOf('目标段落')+1);
  const rawY=await p.evaluate(()=>caretY(active.field));
  assert.ok(Math.abs(rawY-y)<4,JSON.stringify({y,rawY}));
  await k.press('Control+/');
  assert.ok(Math.abs(await center()-y)<4);
  await p.evaluate(()=>{
    const src=document.createElement('canvas');
    src.width=400;src.height=410;
    receiveImage('./pc.png',src.toDataURL());
  });
  await p.waitForFunction(()=>paper.querySelector('img')?.naturalHeight===410);
  await p.waitForFunction(y=>Math.abs(caretY(active.field)-y)<5,y);
  await k.insertText('新');
  await k.press('Control+z');assert.equal(await p.evaluate(()=>state.text),text);
});
