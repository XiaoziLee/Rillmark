import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='沿坡滑行.md',text=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async(id=1)=>p.evaluate(({name,text,id})=>rillNative({type:'opened',name,text,documentId:id}),{name,text,id});
  const check=async()=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  const drawFrame=async path=>{
    await p.evaluate(async()=>{
      await document.fonts.ready;
      for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
    });
    await p.screenshot({path:'test-results/'+path+'.png',animations:'disabled'});
  };
  await open();
  assert.equal(await q('#paper table tbody tr').count(),2);
  assert.equal(await q('#paper math[display=block]').count(),2);
  assert.equal(await q('#paper input[type=checkbox]').count(),2);
  await drawFrame('slope-reading');
  await q('#paper mfrac').first().click();
  await drawFrame('slope-editing');
  await k.press('ArrowDown');
  const where=await f.evaluate(el=>el.selectionStart);
  assert.equal(await f.inputValue(),'### 最高点的速度是多少？');
  assert.ok(where>4);
  await k.insertText('新');
  const index=text.indexOf('### ')+where;
  assert.equal(await p.evaluate(()=>serialized()),text.slice(0,index)+'新'+text.slice(index));
  await k.press('Meta+z');await check();
  await k.press('ArrowUp');
  assert.ok((await f.inputValue()).includes('v_x'));
  await k.press('Meta+ArrowLeft');await k.press('ArrowDown');
  assert.equal(await f.evaluate(el=>el.selectionStart),4);
  await check();
  await open(2);
  await q('#paper math[display=block]').last().click();
  await k.press('ArrowDown');
  assert.ok((await f.inputValue()).startsWith('> 保持坡度不变'));
  const pos=await f.evaluate(el=>el.selectionStart);
  assert.ok(pos>2);
  await k.insertText('再');await k.press('Meta+z');await check();
  await p.setViewportSize({width:365,height:760});
  await open(3);await q('#paper mfrac').first().click();
  await drawFrame('slope-compact');
  assert.ok(await p.evaluate(()=>{
    const box=paper.querySelector('.equation-preview'),tag=box.querySelector('mtext');
    return tag.textContent==='(1)'&&tag.getBoundingClientRect().right<=box.getBoundingClientRect().right
      &&box.scrollWidth<=box.clientWidth+1;
  }));
  await check();
  console.log('Two numbered displays, heading and quote exits, undo, table, tasks and compact editing passed');
},{width:890,height:920});
