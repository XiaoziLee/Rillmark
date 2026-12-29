import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.messages=[];window.ipc={postMessage:s=>messages.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();await q('#workspace').click();
  await p.evaluate(()=>{
    rillNative({type:'folder',name:'私人目录',root:true,key:'root-secret',entries:[
      {key:'first-secret',name:'第一份.md',folder:false},
      {key:'second-secret',name:'第二份.md',folder:false},
      {key:'sub-secret',name:'目录',folder:true},
      {key:'active-secret',name:'当前.md',folder:false}
    ]});
    rillNative({type:'opened',entryKey:'active-secret',name:'当前.md',text:'不可覆盖\n\n独立正文'});
    const fire=(node,type,transfer)=>{
      const rect=node.getBoundingClientRect();
      const event=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer,
        clientX:Math.ceil(rect.left+3),clientY:Math.ceil(rect.top+rect.height/2)});
      if(event.dataTransfer!==transfer)Object.defineProperty(event,'dataTransfer',{value:transfer});
      node.dispatchEvent(event);
    };
    window.begin=name=>{
      const transfer=new DataTransfer();
      fire(document.querySelector('[title="'+name+'"]'),'dragstart',transfer);
      return transfer;
    };
    window.put=(where,transfer)=>fire(document.querySelector(where),'drop',transfer);
  });
  const before=await p.evaluate(()=>state.text);
  const after=await p.evaluate(()=>{
    const previous=begin('第一份.md');
    const latest=begin('第二份.md');
    for(const transfer of [previous,latest]){
      const leaked=Array.from(transfer.types).some(t=>/secret|私人|份|文件|\.md/.test(transfer.getData(t)));
      if(leaked)throw Error('private item data escaped on dragstart');
    }
    put('#paper p',previous);
    return state.text;
  });
  assert.equal(after,before,'an obsolete payload must not insert the newer selection');
  await p.evaluate(()=>{
    const previous=begin('第一份.md');
    begin('第二份.md');
    put('.workspace-folder',previous);
  });
  assert.equal(await q('#folder-actions').count(),0);
  await p.evaluate(()=>{
    const data=begin('第一份.md');
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    put('#paper p',data);
    put('.workspace-folder',data);
  });
  assert.equal(await p.evaluate(()=>state.text),before);
  assert.equal(await q('#folder-actions').count(),0);
  await p.evaluate(()=>put('#paper p',begin('第二份.md')));
  assert.match(await p.evaluate(()=>state.text),/\[第二份\]/);
  await k.press('Control+z');assert.equal(await p.evaluate(()=>state.text),before);
  await p.evaluate(()=>put('.workspace-folder',begin('第一份.md')));
  assert.equal(await q('#entry-label').textContent(),'第一份.md');
  await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>messages.filter(m=>['relocateEntry','createEntry','trashEntry','save'].includes(m.op))),[]);
  console.log('Internal drags carry no paths and match only the current uninterrupted gesture');
});
