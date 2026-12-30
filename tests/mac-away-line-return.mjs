import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// The original 64 KiB window starts one page earlier than the
// fragment encountered by reversing the wheel. Each row repeats
// the selected word, so a text search cannot restore the selection.
for(const [mode,n,direction] of [['list',7326,'backward'],['quote',7841,'forward']])await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async({mode,n,direction})=>{
    const rows=Array.from({length:16000},(_,i)=>
      (mode==='quote'?'> ':'1. ')+'Shore **r'+String(i).padStart(5,'0')+'** '+'.'.repeat(45+i%33)+(mode==='quote'?'\n>\n':'\n'));
    const text=rows.join('');
    const pages=Array.from({length:Math.ceil(text.length/PAGE)},(_,page)=>({
      page,offset:page*PAGE,next:Math.min(text.length,(page+1)*PAGE),text:text.slice(page*PAGE,(page+1)*PAGE)
    }));
    const contexts=call({op:'scanContext',pages}).pages;
    window.ipc.postMessage=raw=>{
      const {op,first,count,id,documentId}=JSON.parse(raw);
      if(op==='readIndex')queueMicrotask(()=>rillNative({type:'indexData',id,documentId,pages:[contexts[first]]}));
      if(op==='readWindow')queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages:pages.slice(first,first+count)}));
    };
    rillNative({type:'opened',documentId:1,name:'Shore.md',large:true,size:text.length,...pages[0]});
    const at=text.indexOf(rows[n])+rows[n].indexOf('Shore')+1;
    const point={page:Math.floor(at/PAGE),offset:at%PAGE};
    await flow.jump(point,{...point,offset:point.offset+3},true,undefined,{direction});
    window.targetPoint=point;window.expectedPage=pages[point.page].text;window.original=active.field;
    original.setSelectionRange(original.selectionStart,original.selectionEnd,direction);
  },{mode,n,direction});
  const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const read=async(delta=0)=>{
    if(delta)await p.mouse.wheel(0,delta);
    await frame();
    await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending'));
    await frame();
    return p.evaluate(n=>{
      const view=scrollPane.getBoundingClientRect();
      const rows=[...paper.querySelectorAll('.flow-run:not(.parked-field) strong')].filter(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=view.top&&r.bottom<=view.bottom;
      }).map(el=>Number(el.textContent.slice(1)));
      return {first:rows[0],visible:rows.includes(n),focus:document.activeElement===original,
        restored:active?.field===original,parked:flow.parkedField===original};
    },n);
  };
  const selected=async()=>{
    assert.deepEqual(await p.evaluate(()=>{
      const t=active.field;
      return [flow.cursor().page===targetPoint.page,flow.cursor().offset-targetPoint.offset,
        t.selectionDirection,t.value.slice(t.selectionStart,t.selectionEnd),
        active.node.querySelector('.mac-text-selection')?.textContent,dirty,pageEdits.size];
    }),[true,0,direction,'hor','hor',false,0]);
  };
  await q('#scroll').hover();
  let row=await read();
  await selected();
  for(let i=0;i<36&&!row.parked;i++)row=await read(5000);
  assert.ok(row.parked&&row.focus&&row.first>n,JSON.stringify(row));
  for(let i=0;i<75&&!row.visible;i++){
    const diff=(row.first??n+35)-n;
    row=await read(diff>100?-4100:diff>20?-720:diff>0?-285:235);
  }
  assert.ok(row.visible&&row.focus&&row.restored&&!row.parked,JSON.stringify(row));
  await selected();
  const edited=async word=>assert.ok(await p.evaluate(word=>{
    const {page,offset}=targetPoint,[change,...rest]=sortedPatches();
    return !rest.length&&change?.page===page&&change.original===expectedPage&&
      change.text===expectedPage.slice(0,offset)+word+expectedPage.slice(offset+3);
  },word));
  await k.press('Backspace');await edited('');
  await k.press('Meta+z');await read();await selected();
  await k.insertText('溪🌙');await edited('溪🌙');
  await k.press('Meta+z');await read();await selected();
},{width:830,height:760});
console.log('Mac wheel reversal recovers directed selections in re-split lists and quotes, then edits the original bytes');
