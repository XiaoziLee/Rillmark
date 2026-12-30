import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const line='\t'.repeat(46)+'const night = "🌙"';
  const sample='~~~js\n'+line+'\n~~~\n\nEnd';
  await p.evaluate(text=>rillNative({type:'opened',documentId:44,name:'Edge.md',text}),sample);
  await q('.fence-lines').click();
  const check=async offset=>{
    const result=await f.evaluate(e=>{
      const layer=paper.querySelector('.mac-code-layer'),bounds=e.getBoundingClientRect();
      const last=layer.querySelector('code').lastChild;
      const r=document.createRange();
      r.selectNodeContents(last);
      const end=r.getBoundingClientRect().right;
      return [e===document.activeElement,e.selectionStart,e.scrollLeft>1000,
        Math.abs(e.scrollLeft-layer.scrollLeft)<=1,end>=bounds.left&&end<=bounds.right+1];
    });
    assert.deepEqual(result,[true,offset,true,true,true]);
  };
  await q('.paragraph').click();await k.press('Meta+ArrowLeft');
  await k.press('ArrowUp');await k.press('ArrowUp');
  const at=6+line.length;
  await check(at);
  const extra=' + "瀑布"'.repeat(10);
  await k.insertText(extra);await check(at+extra.length);
  assert.equal(await p.evaluate(()=>serialized()),sample.replace(line,line+extra));
  await k.press('Meta+z');await check(at);
  await k.press('Meta+Shift+z');await check(at+extra.length);
  await k.press('Meta+z');await check(at);
  await k.press('ArrowRight');await k.press('ArrowLeft');await check(at);
  await k.press('Shift+Enter');await k.insertText('x');
  assert.equal(await f.evaluate(e=>e.scrollLeft),0);
  assert.equal(await p.evaluate(()=>serialized()),sample.replace(line,line+'\nx'));
},{width:500,height:600});
console.log('Mac code reveals a distant caret on entry, continued typing and history without a click');
