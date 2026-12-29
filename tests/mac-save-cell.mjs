import {startPreedit} from './helpers/preedit.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

for(const fragment of [false,true])await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.messages=[];window.__rillMac=true;
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw);messages.push(req);
      if(req.op==='readWindow'){
        const {first,count,documentId,id}=req;
        readWebPages(disk,first,count).then(pages=>rillNative({type:'windowData',documentId,id,pages}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async fragment=>{
    const fixed=line=>line.padEnd(62,' ')+'\r\n';
    const header=fixed('| ID | Value | Tail |')+fixed('| --- | --- | --- |');
    const body=Array.from({length:fragment?35000:3},(_,i)=>fixed('| r'+i+' | v'+i+' | t'+i+' |')).join('');
    const tail=fragment?'':'\r\n'+fixed('末尾').repeat(36000);
    window.disk=new File([header+body+tail],'文稿.md');
    rillNative({type:'opened',documentId:1,liveSave:true,...await readWebPage(disk,0)});
    const at=state.text.indexOf('| r1 |');
    draw(at+2,at+2,{fragmentRow:at,row:2,col:1,still:true});
  },fragment);
  const cell=q('#paper .grid-editor input:focus');
  assert.equal(await cell.inputValue(),'v1');
  await cell.fill('夏🌙天');
  await cell.evaluate(el=>el.setSelectionRange(1,3,'backward'));
  await k.press('Meta+s');
  await p.evaluate(()=>{
    const {id}=messages.find(m=>m.op==='liveSavePages');
    rillNative({type:'liveSave',status:'prepared',id,documentId:1});
  });
  assert.equal(await p.evaluate(()=>document.activeElement.id),'mac-save-input');
  const {compose,commit}=await startPreedit(p);
  await compose('ri');
  await p.evaluate(async()=>{
    const {id,patches}=messages.find(m=>m.op==='liveSavePages');
    disk=new File([patches[0].text,disk.slice(PAGE)],disk.name);
    rillNative({...await readWebPage(disk,0),type:'opened',saved:true,documentId:2,liveSave:true,
      live:{id,documentId:1,positions:[{from:0,page:0,offset:0}],patches:[]}});
  });
  assert.equal(await p.evaluate(()=>document.activeElement.id),'mac-save-input');
  await commit('日');
  await cell.waitFor();
  assert.equal(await cell.inputValue(),'夏日天');
  assert.equal(await q('#toast').textContent(),'已保存先前版本，后续输入仍未保存');
  assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.dataset.col]),[2,'1']);
  await k.insertText('|云');
  assert.equal(await cell.inputValue(),'夏日|云天');
  assert.ok(await p.evaluate(()=>dirty&&state.text.includes('夏日\\|云天')&&!state.text.includes('夏🌙天')));
  await k.press('Meta+s');
  await p.waitForFunction(()=>messages.filter(m=>m.op==='liveSavePages').length===2);
  await p.evaluate(()=>{
    const {id}=messages.filter(m=>m.op==='liveSavePages').at(-1);
    rillNative({type:'liveSave',status:'prepared',id,documentId:2});
  });
  await k.insertText('月');
  await p.evaluate(()=>{
    const {id}=messages.filter(m=>m.op==='liveSavePages').at(-1);
    rillNative({type:'liveSave',status:'failed',message:'模拟写入失败',id,documentId:2});
  });
  assert.equal(await cell.inputValue(),'夏日|云月天');
  assert.ok(await p.evaluate(()=>dirty&&state.text.includes('夏日\\|云月天')&&!pageBusy&&!pendingSave));
});
console.log('Mac short and fragmented tables keep a marked replacement, escaped pipe and later text across commit or failure');
