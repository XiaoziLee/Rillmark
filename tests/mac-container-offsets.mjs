import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      if(msg.op==='save')window.snapshot=msg.text;
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  // The renderer puts line feeds around its own list and quote tags,
  // including a leading one between an input element and its label.
  for(const [prefix,sep] of [['1. ','\n'],['- [ ] ','\n'],['> ','\n>\n'],['- ','\n\n'],
    ['1.\t','\n'],['- \t[ ] ','\n']]){
    const row=prefix+'Wave **echo**';
    const raw=Array(185).fill(row).join(sep);
    const open=async()=>p.evaluate(text=>{
      state.inline=true;
      rillNative({type:'opened',documentId:849,name:'Echo.md',text});
    },raw);
    await open();
    await p.evaluate(()=>document.fonts.ready);
    const exact=await p.evaluate(()=>{
      const data=[];
      for(const b of blocks){
        if(!b.node?.querySelector('strong'))continue;
        const s=state.text.slice(b.start,b.end);
        for(const run of sourceRuns(b,s,emojiProjection(s,b))){
          if(run.node.nodeType!==3)continue;
          const text=run.node.data.slice(run.skip??0);
          if(text==='echo'||text==='Wave ')data.push([text,b.start+run.from+(run.skip??0)]);
        }
      }
      return data;
    });
    const pos=i=>i*(row.length+sep.length)+prefix.length;
    // Check the text and bold word separately. Without a row map the
    // bug shifts every repeated word by exactly one physical list item.
    assert.deepEqual(exact.slice(0,6),Array.from({length:3},(_,i)=>[['Wave ',pos(i)],['echo',pos(i)+7]]).flat());
    const box=await q('#paper strong').first().boundingBox();
    await p.mouse.click(box.x+1,box.y+box.height/2);
    const at=pos(0)+7;
    assert.equal(await p.evaluate(()=>active.start+active.field.selectionStart),at,prefix);
    await k.insertText('水');
    const expected=raw.slice(0,at)+'水'+raw.slice(at);
    assert.equal(await p.evaluate(()=>serialized()),expected);
    await k.press('Meta+s');assert.equal(await p.evaluate(()=>window.snapshot),expected);
    await p.evaluate(()=>rillNative({type:'saved',name:'Echo.md'}));
    await k.press('Meta+z');
    assert.equal(await p.evaluate(()=>serialized()),raw);
    await k.press('Escape');
  }
},{width:760,height:740});
console.log('Rendered line feeds never move duplicate list labels or quote text to the next source row');
