import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.calls=[];
    window.ipc={postMessage:s=>calls.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();await q('#workspace').click();
  const src='\ufeff不能覆盖👩‍💻\r\n\r\n第二行\r\n末尾';
  const link='[参考](%E5%8F%82%E8%80%83.md)';
  await p.evaluate(text=>{
    rillNative({type:'folder',name:'文稿',root:true,key:'root',
      entries:[{key:'a',name:'当前.md',folder:false},{key:'b',name:'参考.md',folder:false}]});
    rillNative({type:'opened',name:'当前.md',documentId:2,entryKey:'a',size:46,text});
    window.treeDrop=(target,x,y)=>{
      const n=document.querySelector('[title="参考.md"]');
      const data=new DataTransfer();
      const fire=(el,type)=>{
        const e=new DragEvent(type,{dataTransfer:data,bubbles:true,cancelable:true,clientX:x,clientY:y});
        if(e.dataTransfer!==data)Object.defineProperty(e,'dataTransfer',{value:data});
        el.dispatchEvent(e);
        return e.defaultPrevented;
      };
      fire(n,'dragstart');
      const handled=fire(target,'drop');
      fire(n,'dragend');
      return handled;
    };
    draw(0,4);
  },src);
  const bytes=()=>p.evaluate(()=>serialized());
  for(const raw of [false,true]){
    await p.evaluate(raw=>{state.raw=raw;draw(0,4)},raw);
    assert.ok(await p.evaluate(()=>treeDrop(paper,0,0)));
    assert.equal(await bytes(),src,'blank margin cannot insert at a stale selection');
    assert.ok(await f.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return treeDrop(el,Math.ceil(r.left+1),Math.ceil(r.top+parseFloat(getComputedStyle(el).lineHeight)*.6));
    }));
    assert.equal(await bytes(),src.replace('不能',link+'不能'));
    await k.press('Control+z');assert.equal(await bytes(),src);
    await k.press('Control+y');assert.equal(await bytes(),src.replace('不能',link+'不能'));
    await k.press('Control+z');assert.equal(await bytes(),src);
  }
  assert.deepEqual(await p.evaluate(()=>calls.filter(m=>['moveEntry','save','saveAs','openEntry'].includes(m.op))),[]);
  console.log('Tree links use the pointer in prose and source, reject blank margins and preserve the old selection and line endings');
});
