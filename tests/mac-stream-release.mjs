import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw);
      const {first,count,id,documentId}=req;
      if(req.op==='readIndex')window.resolveIndex=()=>rillNative({type:'indexData',id,documentId,
        pages:[{page:first,fence:'',continued:false}]});
      if(req.op!=='readWindow')return;
      const pages=Array.from({length:count},(_,i)=>{
        const page=first+i;
        return {page,text:page===39?'前面的内容不动\r\n\r\n尾声🌙\n\r':'abcd.\n\n\n'.repeat(8192),
          offset:page*65536,next:page===39?39*65536+37:(page+1)*65536};
      });
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const jump=async id=>p.evaluate(async id=>{
    rillNative({type:'opened',name:'末行.md',large:true,page:0,offset:0,next:PAGE,size:39*PAGE+37,
      text:'Start.\n\n'.repeat(PAGE/8),documentId:id});
    await flow.jump({page:39,offset:Infinity},undefined,false);
    scrollPane.scrollTop=scrollPane.scrollHeight;
  },id);
  const coords=word=>p.evaluate(word=>{
    const scan=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT);
    while(scan.nextNode()){
      const node=scan.currentNode,i=node.data.indexOf(word);
      if(i<0)continue;
      const r=document.createRange();r.setStart(node,i+1);r.collapse(true);
      const b=r.getBoundingClientRect();
      if(b.height)return {x:b.left,y:b.top+b.height/2};
    }
    throw Error('missing '+word);
  },word);
  const settle=async()=>{
    await p.evaluate(()=>resolveIndex());
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  };
  const check=async()=>{
    assert.deepEqual(await p.evaluate(()=>[!!streamSelection.current,active?.field===document.activeElement,
      active?.field?.value,active?.field?.selectionStart,active?.field?.selectionEnd,dirty]),
      [false,true,'尾声🌙',1,1,false]);
    await k.insertText('新');
    assert.ok(await p.evaluate(()=>pageEdits.size===1&&pageEdits.get(39)?.text==='前面的内容不动\r\n\r\n尾新声🌙\n\r'));
    await k.press('Meta+z');
    await p.waitForFunction(()=>!flow.reading&&!dirty&&pageEdits.size===0);
    assert.deepEqual(await p.evaluate(()=>[active.field.value,active.field.selectionStart]),['尾声🌙',1]);
  };
  // The pending text node goes away while the mouse is held still.
  // An obsolete press must not take focus in a different document.
  await jump(4);
  const old=await coords('尾声');
  await p.mouse.move(old.x,old.y);await p.mouse.down();await settle();
  await p.evaluate(()=>rillNative({type:'opened',name:'下一份.md',documentId:41,text:'保留这一行'}));
  await p.mouse.up();
  assert.ok(await p.evaluate(()=>!active&&!dirty&&state.text==='保留这一行'&&!streamSelection.current));
  await jump(5);
  const first=await coords('尾声');
  await p.mouse.move(first.x,first.y);await p.mouse.down();
  await settle();
  await p.mouse.up();
  await check();
  // A coalesced move can leave the drag preview on the preceding line.
  // The actual pointerup coordinate wins over the last pointermove.
  await jump(6);await settle();
  const start=await coords('尾声'),other=await coords('前面的');
  await p.evaluate(({start,other})=>{
    const send=(type,point,buttons)=>document.elementFromPoint(point.x,point.y).dispatchEvent(
      new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:9,pointerType:'mouse',
        button:0,buttons,clientX:point.x,clientY:point.y}));
    send('pointerdown',start,1);
    send('pointermove',other,1);
    window.release=()=>send('pointerup',start,0);
  },{start,other});
  await p.waitForFunction(()=>streamSelection.current?.preview===true);
  await p.evaluate(()=>release());
  await check();
});
