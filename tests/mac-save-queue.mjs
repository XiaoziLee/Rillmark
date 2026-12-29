import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.events=[];
    window.ipc={postMessage:raw=>events.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=data=>p.evaluate(data=>rillNative(data),data);
  const events=op=>p.evaluate(op=>events.filter(m=>m.op===op),op);
  const raw=s=>'\ufeff'+s+'\r\n\r\n'+'晚风\n\n原野\r'.repeat(2000);
  const file={type:'opened',name:'长文.md',large:true,liveSave:true,liveUndo:true,
    size:65536*41,page:0,offset:0,next:65536};
  const patch=(s,base='甲')=>({page:0,original:raw(base),text:raw(s)});
  const mapped=s=>({...patch(s),offset:0,next:65536});
  for(const [i,mode] of ['ordinary','same','cancel','fail','ime','missing','clean'].entries()){
    const documentId=i*2+1;
    await reply({...file,documentId,text:raw('旧')});
    await p.evaluate(()=>{events.length=0;draw(0)});
    await f.fill('甲');await k.press('Meta+s');
    const [{id}]=await events('liveSavePages');
    if(mode==='ime'){
      const ime=await startPreedit(p);
      await ime.compose('y');await k.press('Meta+s');await ime.commit('乙');
      await p.waitForFunction(()=>!!pendingSave.live.checkpoint);
    }else{
      await k.insertText('乙');await reply({type:'menu',command:'save'});
    }
    const status=state=>reply({type:'liveSave',documentId,id,status:state});
    if(mode==='cancel'||mode==='fail'){
      if(mode==='cancel'){
        await q('#cancel-live-save').evaluate(button=>button.click());
        assert.equal((await events('abortLiveSave'))[0].id,id);
      }
      await status(mode==='cancel'?'aborted':'failed');
      assert.ok(await p.evaluate(()=>dirty&&!pendingSave&&!pageBusy));
      assert.equal(await f.inputValue(),'甲乙');
      assert.equal((await events('liveSavePages')).length,1);
      continue;
    }
    const latest=mode==='same'?'甲乙':mode==='clean'?'甲':'甲乙丙';
    if(mode==='clean')await k.press('Meta+z');
    else if(mode!=='same')await k.insertText('丙');
    await status('prepared');
    const [finish]=await events('finishLiveSave');
    assert.deepEqual(finish.checkpoint,[patch('甲乙')]);
    assert.deepEqual(finish.patches,latest==='甲'?[]:[patch(latest)]);
    await reply({...file,saved:true,text:raw('甲'),documentId:documentId+1,
      live:{documentId,id,positions:[{from:0,page:0,offset:0}],
        patches:latest==='甲'?[]:[mapped(latest)],checkpoint:mode==='missing'?undefined:[mapped('甲乙')]}});
    const starts=await events('liveSavePages');
    assert.equal(await f.inputValue(),latest);
    if(mode==='missing'){
      assert.equal(starts.length,1,'never substitute the draft for a missing checkpoint');
      assert.match(await q('#toast').textContent(),/重新保存/);
      continue;
    }
    assert.equal(starts.length,2);
    assert.equal(starts[1].documentId,documentId+1);
    assert.deepEqual(starts[1].patches,[patch('甲乙')]);
    if(mode==='clean'){
      const ops=await p.evaluate(()=>events.filter(e=>e.documentId===documentId&&['liveSavePages','dirty'].includes(e.op)));
      assert.equal(ops.at(-2)?.dirty,true,'re-arm the native writer even after undo to clean');
    }
    await reply({type:'liveSave',documentId:documentId+1,id:starts[1].id,status:'prepared'});
    const second=(await events('finishLiveSave'))[1];
    assert.deepEqual(second.patches,latest==='甲乙'?[]:[patch(latest,'甲乙')]);
    assert.equal(second.checkpoint,undefined);
    await reply({type:'liveSave',documentId:documentId+1,id:starts[1].id,status:'failed',message:'冲突'});
    assert.equal(await f.inputValue(),latest);
    assert.equal((await events('liveSavePages')).length,2,'failed follow-up is never retried');
  }
});
console.log('Mac long saves distinguish queued text from live drafts, manual undo, composition, cancellation and failure');
