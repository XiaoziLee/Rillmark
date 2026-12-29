import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(op==='readWindow'){
        const respond=async()=>rillNative({type:'windowData',id,documentId,
          pages:await readWebPages(disk,first,count)});
        if(window.hold)window.read=respond;else respond();
      }
      if(op==='liveSavePages')queueMicrotask(()=>rillNative({type:'liveSave',id,documentId,status:'prepared'}));
      if(op==='finishLiveSave')window.finish=async(mode)=>{
        if(mode==='failure')return rillNative({type:'liveSave',status:'failed',id,documentId,message:'模拟冲突'});
        window.disk=new File(['字',disk],disk.name);
        window.hold=true;
        rillNative({...await readWebPage(disk,0),type:'opened',saved:true,liveSave:true,documentId:documentId+1,
          live:{id,documentId,positions:[{from:0,page:0,offset:0}],patches:[]}});
      };
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [i,mode] of ['success','failure','delete','cancel'].entries()){
    await p.evaluate(async i=>{
      window.hold=false;window.read=window.finish=null;
      window.disk=new File([('abcdefgh'.repeat(8)+'\n\n').repeat(45000)],'跨页稿.md');
      rillNative({...await readWebPage(disk,0),type:'opened',liveSave:true,documentId:1+2*i});
      await flow.jump({page:0,offset:0});
    },i);
    await k.insertText('字');
    await p.evaluate(()=>streamSelection.select({page:2,offset:3},{page:0,offset:4}));
    await p.waitForFunction(()=>streamSelection.current?.data);
    const initial=await p.evaluate(()=>streamSelection.current.data.text);
    await k.press('Meta+s');
    await p.waitForFunction(()=>window.finish);
    if(mode==='delete')await k.press('Backspace');
    else await k.insertText('山');
    await p.evaluate(mode=>finish(mode),mode);
    if(mode!=='failure'){
      await p.waitForFunction(()=>!!window.read);
      if(mode==='cancel'){
        await k.press('Escape');
        await q('#stream-input-recovery').waitFor();
        assert.equal(await q('#stream-input-recovery textarea').inputValue(),'山');
        assert.equal(await p.evaluate(()=>dirty),false);
        await q('#stream-input-recovery button').click();
        await p.evaluate(()=>read());continue;
      }
      if(mode==='success'){
        const {compose,commit}=await startPreedit(p);
        await compose('lu');
        await p.evaluate(()=>{window.hold=false;return read()});
        assert.equal(await p.evaluate(()=>document.activeElement.id),'mac-save-input');
        await commit('路');
      }else await p.evaluate(()=>{window.hold=false;return read()});
    }
    await p.waitForFunction(()=>!pageBusy&&!pendingSave&&dirty&&!!active?.field);
    const replacement=mode==='delete'?'':mode==='failure'?'山':'山路';
    assert.ok(await p.evaluate(replacement=>state.text.startsWith('字abc'+replacement+'\nabcdefgh'),replacement));
    await k.press('Meta+z');
    await p.waitForFunction(()=>!!streamSelection.current?.data);
    assert.ok(await p.evaluate(s=>streamSelection.current.data.text===s&&
      streamSelection.current.span.direction==='backward',initial));
  }
});
console.log('Mac confirmed cross-page edits, IME while reading the saved selection, failure, cancellation, and backward undo');
