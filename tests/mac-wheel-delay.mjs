import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// The file is one GiB but only requested pages are generated. Each
// numbered paragraph occupies exactly 1024 bytes including its heading.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.requests=[];
    window.contentFor=page=>Array.from({length:64},(_,i)=>('### Row '+(page*64+i)+'\n\n').padEnd(1022,'p')+'\n\n').join('');
    window.ipc={postMessage:raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(op==='readIndex'){
        const pages=Array.from({length:count},(_,i)=>({page:first+i,fence:'',continued:false}));
        queueMicrotask(()=>rillNative({id,documentId,type:'indexData',pages}));
      }
      if(op==='readWindow'){
        requests.push([first,count]);
        const pages=Array.from({length:count},(_,i)=>{
          const page=first+i;
          return {page,offset:page*PAGE,next:(page+1)*PAGE,text:contentFor(page)};
        });
        const send=()=>rillNative({id,documentId,type:'windowData',pages});
        if(window.hold&&!window.release){window.release=send;window.hold=false}else queueMicrotask(send);
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const position=()=>p.evaluate(async()=>{
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const rect=scrollPane.getBoundingClientRect();
    const visible=[...paper.querySelectorAll('.flow-run:not(.parked-field) h3')].find(e=>e.getBoundingClientRect().bottom>=rect.top);
    const middle=document.elementFromPoint(rect.left+rect.width*.45,rect.top+rect.height/2);
    const onPage=!!middle?.closest('.flow-run');
    return {onPage,top:Math.round(scrollPane.scrollTop),first:flow.store.pieces[0].page,
      row:Number(visible?.textContent.split(' ')[1]),last:requests.at(-1)?.[0],
      hold:!!window.release,busy:flow.reading};
  });

  let id=720;
  for(const [direction,action] of [[-1,'carry'],[1,'carry'],[1,'reverse'],[-1,'seek'],[-1,'edited'],[1,'edited']]){
    await p.evaluate(async({direction,id,edit})=>{
      window.hold=false;window.release=null;window.requests=[];
      rillNative({type:'opened',name:'River.md',large:true,editedIndex:true,page:0,offset:0,next:PAGE,size:16384*PAGE,
        text:contentFor(0),documentId:id});
      const offset=edit?(direction===1?63*1024:0)+14:direction===1?65530:0;
      await flow.jump({page:8192,offset},undefined,edit);
    },{direction,id:id++,edit:action==='edited'});
    const ready=()=>p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending')&&!!paper.querySelector('h3'));
    await ready();
    const original='### Row '+(8192*64+(direction===1?63:0));
    if(action==='edited'){
      await k.insertText('潮');
      assert.equal(await f.inputValue(),original+'潮');
    }
    await q('#scroll').hover();await p.evaluate(()=>window.hold=true);
    const wheel=async dir=>{await p.mouse.wheel(0,dir*620);return position()};
    let edge;
    for(let n=0;n<150;n++){
      const current=await wheel(direction);
      if(current.hold){edge=current;break}
    }
    assert.ok(edge?.busy);
    let held;
    for(let i=0;i<9;i++){
      held=await wheel(direction);
      assert.ok(held.onPage&&held.busy,JSON.stringify({action,edge,i,held}));
    }
    if(action==='reverse'){
      const returned=await wheel(-1);
      assert.ok(returned.top<held.top-500&&returned.onPage);
      held=returned;
    }
    await p.evaluate(seek=>{
      if(seek)scrollPane.scrollTop=0;
      release();window.release=null;
    },action==='seek');
    if(action==='seek')await p.waitForFunction(()=>flow.store.pieces[0].page===0);
    await ready();
    await position();const next=await position();
    const why=JSON.stringify({action,direction,edge,held,next});
    assert.ok(next.onPage&&!next.busy,why);
    if(action==='seek'){
      assert.equal(next.row,0,why);assert.equal(next.top,0,why);
      continue;
    }
    assert.equal(next.first,direction<0?8190:8193,why);
    if(action==='reverse')assert.ok(Math.abs(next.row-held.row)<=1,why);
    else{
      const moved=(next.row-edge.row)*direction;
      assert.ok(moved>=7&&moved<=15,why);
    }
    if(action==='edited'){
      assert.deepEqual(await p.evaluate(()=>[flow.parkedField?.value,dirty,pageEdits.size]),
        [original+'潮',true,1],why);
    }
    const located=await p.evaluate(()=>{
      const box=scrollPane.getBoundingClientRect();
      const node=[...paper.querySelectorAll('.flow-run:not(.parked-field) h3')].find(el=>{
        const r=el.getBoundingClientRect();return r.top>=box.top+6&&r.bottom<box.bottom-6;
      });
      if(!node)return;
      const r=node.getBoundingClientRect();
      return [node.textContent,r.left+15,r.top+r.height/2];
    });
    assert.ok(located,why);
    const [row,x,y]=located;
    await p.mouse.click(x,y);await k.press('Meta+ArrowRight');
    assert.equal(await f.inputValue(),'### '+row);
    await k.insertText('潮');await k.press('Backspace');await k.press('Meta+z');
    assert.equal(await f.inputValue(),'### '+row+'潮');
    await k.press('Meta+z');
    const status=()=>p.evaluate(()=>[active?.field?.value,dirty,pageEdits.size]);
    assert.deepEqual(await status(),['### '+row,action==='edited',Number(action==='edited')]);
    if(action==='edited'){
      await k.press('Meta+z');await ready();
      assert.deepEqual(await status(),[original,false,0]);
      await k.press('Meta+Shift+z');await ready();
      assert.deepEqual(await status(),[original+'潮',true,1]);
    }
  }
},{width:830,height:760});
console.log('Delayed Mac reads keep measured wheel travel, reverse immediately, accept a thumb seek and edit the visible heading');
