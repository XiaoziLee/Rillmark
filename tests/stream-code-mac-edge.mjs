import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const page=65536;
  const program='~~~~js\n'.padEnd(63,'a')+'\n'+('const water = 3;'.padEnd(63,' ')+'\n').repeat(1023);
  assert.equal(program.length,page);
  for(const mode of ['protect','join','shorter','typing','escape','failure']){
    await p.evaluate(({program,mode})=>{
      const tail=(mode==='protect'?'  ~~~~~ \n\nAfter':(mode==='shorter'?'~~~':'next')+'\n~~~~\n\nAfter');
      const data=[program,tail.padEnd(PAGE,'x'),'end'];
      const entry=i=>({page:i,text:data[i],offset:i*PAGE,next:i*PAGE+data[i].length});
      rillNative({type:'opened',name:'Page.md',large:true,...entry(0),size:2*PAGE+3,documentId:77});
      const gate=new Promise(done=>window.resume=done);
      window.pending=0;
      flow.store.fetch=async(first,count)=>{
        pending++;
        try{
          await gate;
          if(mode==='failure')throw Error('Delayed code read failed');
          return Array.from({length:count},(_,i)=>entry(first+i));
        }finally{pending--}
      };
      draw(PAGE-1);
    },{program,mode});
    assert.equal(await q('.code-fragment.editing .mac-code-layer').count(),1);
    await k.press('Delete');
    assert.deepEqual(await p.evaluate(()=>[pageEdits.size,dirty]),[0,false]);
    if(mode==='typing')await k.insertText('山');
    if(mode==='escape')await k.press('Escape');
    await p.evaluate(()=>resume());
    await p.waitForFunction(()=>!pending&&!flow.reading);
    if(mode==='join'||mode==='shorter'){
      const joined=program.slice(0,-1)+(mode==='join'?'next':'~~~')+'\n~~~~\n\nAfter';
      assert.ok(await p.evaluate(s=>dirty&&state.text.startsWith(s),joined));
      await k.press('Meta+z');
      await p.waitForFunction(()=>!dirty&&!flow.reading);
      assert.ok(await p.evaluate(s=>state.text.startsWith(s),program));
    }else if(mode==='typing'){
      assert.ok(await p.evaluate(s=>dirty&&pageEdits.get(0)?.text===s,program.slice(0,-1)+'山\n'));
    }else{
      assert.deepEqual(await p.evaluate(()=>[pageEdits.size,dirty]),[0,false]);
      if(mode==='protect'){
        assert.ok(await p.evaluate(s=>state.text.startsWith(s),program+'  ~~~~~ \n\nAfter'));
        assert.equal(await p.evaluate(()=>active.start+active.field.selectionStart),page);
      }
    }
  }
},{width:1040,height:700});
console.log('An unread line after a Mac code page is checked before Delete, and delayed reads cannot overwrite later input');
