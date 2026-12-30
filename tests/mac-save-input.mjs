import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';

// Hold the LAST reply. The immutable copy has already been made, the
// frontend has submitted its delta and the next document id is not known.
const raw=s=>'\ufeff'+s+'\r\n\r\n'+'其他内容\r\n\r\n'.repeat(3500);
const file={type:'opened',name:'长文.md',documentId:7,large:true,liveSave:true,liveUndo:true,
  size:65536*41,page:0,offset:0,next:65536,text:raw('开头')};
async function trial(run){
  await test(async(p,k,f,q)=>{
    await p.addInitScript(()=>{
      window.__rillMac=true;window.requests=[];
      window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
    });
    await p.reload();await q('body[data-ready]').waitFor();
    const reply=info=>p.evaluate(info=>rillNative(info),info);
    const sent=op=>p.evaluate(op=>requests.filter(m=>m.op===op),op);
    const stateOf=()=>p.evaluate(()=>{
      const f=active?.field;
      return [documentId,dirty,f?.value,f?.selectionStart,f?.selectionEnd,
        f===document.activeElement,!!pendingSave,pageBusy];
    });
    await reply(file);await k.press('Meta+Home');
    await f.fill('尾声🌙新');
    await k.press('Meta+ArrowRight');
    const lock=async (during)=>{
      await k.press('Meta+s');
      const [{id}]=await sent('liveSavePages');
      if(during)await during();
      await reply({type:'liveSave',documentId:7,id,status:'prepared'});
      assert.equal((await sent('finishLiveSave')).length,1);
      assert.ok(await p.evaluate(()=>pageBusy));
      const saved='尾声🌙新';
      return {
        success:(extra={})=>reply({...file,saved:true,documentId:8,text:raw(saved),
          live:{id,documentId:7,positions:[{from:0,page:0,offset:0}],patches:[],...extra}}),
        failure:()=>reply({type:'liveSave',id,documentId:7,status:'failed',message:'模拟写入冲突'})
      };
    };
    await run({p,k,q,reply,sent,stateOf,lock});
  });
}

await trial(async({p,k,lock,stateOf,sent})=>{
  const {success}=await lock();
  await k.type('###');
  await k.insertText('明');
  assert.equal(await p.evaluate(()=>state.text.split('\n')[0]),'尾声🌙新','in-flight Markdown stays immutable');
  await success();
  const value='尾声🌙新###明';
  assert.deepEqual(await stateOf(),[8,true,value,value.length,value.length,true,false,false]);
  await k.press('Meta+z');
  await p.waitForFunction(()=>!flow.reading&&!dirty);
  assert.deepEqual(await stateOf(),[8,false,'尾声🌙新',5,5,true,false,false]);
  await k.press('Meta+Shift+z');
  await p.waitForFunction(()=>!flow.reading&&dirty);
  assert.deepEqual(await stateOf(),[8,true,value,value.length,value.length,true,false,false]);
  await k.press('Meta+s');
  const request=(await sent('liveSavePages')).at(-1);
  assert.equal(request.documentId,8);
  assert.deepEqual(request.patches,[{page:0,original:raw('尾声🌙新'),text:raw(value)}]);
});

await trial(async({p,k,lock,stateOf,sent,q})=>{
  const {failure}=await lock();
  await k.insertText('🌙');
  await k.press('Backspace');
  await k.insertText('提交失败');
  await failure();
  const value='尾声🌙新提交失败';
  assert.deepEqual(await stateOf(),[7,true,value,9,9,true,false,false]);
  assert.match(await q('#toast').textContent(),/模拟写入冲突/);
  assert.equal((await sent('draftPages')).at(-1).patches[0].text,raw(value));
  await k.press('Meta+z');
  await p.waitForFunction(()=>!flow.reading);
  assert.deepEqual(await stateOf(),[7,true,'尾声🌙新',5,5,true,false,false]);
  assert.equal((await sent('liveSavePages')).length,1);
});

await trial(async({p,k,lock,reply,sent})=>{
  const {success}=await lock();
  await k.insertText('月');
  await reply({type:'menu',command:'save'});
  assert.equal((await sent('liveSavePages')).length,1);
  await success();
  const requests=await sent('liveSavePages');
  assert.equal(requests.length,2);
  assert.equal(requests[1].documentId,8);
  assert.equal(requests[1].patches[0].text,raw('尾声🌙新月'));
});

await trial(async({k,lock,q})=>{
  const {success}=await lock();
  await success();
  assert.match(await q('#toast').innerText(),/已完整保存/);
  await k.insertText('明');
  assert.ok(await q('#toast').isHidden());
});

for(const cancel of [false,true])await trial(async({p,k,lock,stateOf,sent})=>{
  const {success}=await lock();
  const {compose,commit}=await startPreedit(p);
  await compose('ming');
  await success();
  assert.ok(await p.evaluate(()=>pageBusy&&document.activeElement.id==='mac-save-input'));
  assert.equal((await sent('draftPages')).some(m=>m.patches.some(r=>r.text.includes('ming'))),false);
  await commit(cancel?'':'明');
  await p.waitForFunction(()=>!pageBusy&&active?.field===document.activeElement);
  const suffix=cancel?'':'明',n=5+suffix.length;
  assert.equal(await p.evaluate(()=>$('#toast').textContent),
    cancel?'已完整保存 长文.md':'已保存先前版本，后续输入仍未保存');
  assert.deepEqual(await stateOf(),[8,!cancel,'尾声🌙新'+suffix,n,n,true,false,false]);
  assert.equal((await sent('draftPages')).some(m=>m.patches.some(r=>r.text.includes('ming'))),false);
});

await trial(async({p,lock,stateOf,sent})=>{
  await p.evaluate(()=>active.field.setSelectionRange(2,4,'backward'));
  const {success}=await lock();
  const {compose}=await startPreedit(p);
  await compose('yue');
  await success();
  await compose('');
  await p.waitForFunction(()=>!pageBusy&&active?.field===document.activeElement);
  assert.deepEqual(await stateOf(),[8,false,'尾声🌙新',2,4,true,false,false]);
  assert.equal(await p.evaluate(()=>active.field.selectionDirection),'backward');
  assert.equal((await sent('liveSavePages')).length,1);
});

await trial(async({p,k,lock,stateOf})=>{
  await p.evaluate(()=>active.field.setSelectionRange(2,4,'backward'));
  const {success}=await lock();
  await k.insertText('夜');
  await success();
  assert.deepEqual(await stateOf(),[8,true,'尾声夜新',3,3,true,false,false]);
  await k.press('Meta+z');
  await p.waitForFunction(()=>!flow.reading&&!dirty);
  assert.deepEqual(await stateOf(),[8,false,'尾声🌙新',2,4,true,false,false]);
  assert.equal(await p.evaluate(()=>active.field.selectionDirection),'backward');
});

await trial(async({p,k,lock,stateOf})=>{
  const saved='尾声🌙新',late=saved+'月';
  const {success}=await lock(()=>k.insertText('月'));
  await k.insertText('明');
  await success({patches:[{page:0,original:raw(saved),text:raw(late),offset:0,next:65536}]});
  assert.deepEqual(await stateOf(),[8,true,late+'明',7,7,true,false,false]);
  await k.press('Meta+z');
  await p.waitForFunction(()=>!flow.reading);
  assert.deepEqual(await stateOf(),[8,true,late,6,6,true,false,false]);
  await k.press('Meta+z');
  await p.waitForFunction(()=>!flow.reading&&!dirty);
  assert.equal((await stateOf())[2],saved);
});
await trial(async({p,k,lock,q})=>{
  const {success}=await lock();
  await k.insertText('保留这段');
  await success({positions:[{from:1,page:1,offset:0}]});
  await q('#stream-input-recovery').waitFor();
  assert.equal(await q('#stream-input-recovery textarea').inputValue(),'尾声🌙新保留这段');
  assert.equal(await p.evaluate(()=>pageEdits.has(0)),false);
});

await trial(async({p,k,lock,stateOf})=>{
  const {success}=await lock();
  await k.press('Enter');
  await k.type('### ');
  await k.insertText('云起');
  await success();
  const source=await p.evaluate(()=>state.text.split('其他内容')[0]);
  assert.equal(source,'尾声🌙新\n\n### 云起\n\n');
  assert.equal((await stateOf())[2],'### 云起');
  await k.press('Meta+z');
  await p.waitForFunction(()=>!flow.reading&&!dirty);
  assert.equal((await stateOf())[2],'尾声🌙新');
});
for(const mode of ['late','undo','ime','unchanged'])await trial(async({p,k,lock,sent})=>{
  const {success}=await lock();
  if(mode==='ime'){
    const ime=await startPreedit(p);
    await ime.compose('y');
    await k.press('Meta+s');
    await ime.commit('月');
    await p.waitForFunction(()=>macSaveInput.current&&!macSaveInput.current.marked);
  }else{
    if(mode!=='unchanged')await k.insertText('月');
    await k.press('Meta+s');
  }
  if(mode==='undo')await k.press('Backspace');
  else await k.insertText('光');
  await success();
  const requests=await sent('liveSavePages');
  const latest='尾声🌙新'+(mode==='undo'?'':mode==='unchanged'?'光':'月光');
  assert.equal(await p.evaluate(()=>active.field.value),latest);
  if(mode==='unchanged'){
    assert.equal(requests.length,1,'do not replace a no-op save with later typing');
    assert.ok(await p.evaluate(()=>dirty&&!pendingSave));
  }else{
    assert.equal(requests.length,2);
    assert.deepEqual(requests[1].patches,[{page:0,original:raw('尾声🌙新'),text:raw('尾声🌙新月')}]);
    assert.equal(await p.evaluate(()=>dirty),mode!=='undo');
  }
});

console.log('Mac final save reply keeps keystrokes, failed saves, IME commit and cancellation, next save, selected emoji and both undo boundaries');
