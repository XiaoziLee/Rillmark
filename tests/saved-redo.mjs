import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const raw=s=>'\ufeff'+s+'\r\n\r\n'+'正文\r\n\n'.repeat(6000);
const file={type:'opened',name:'长稿.md',large:true,liveSave:true,liveUndo:true,
  page:0,offset:0,next:65536,size:40*65536,text:raw('原件'),documentId:7};
const change=(a,b)=>({page:0,original:raw(a),text:raw(b)});
const patch=(a,b)=>({...change(a,b),offset:0,next:65536});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const send=info=>p.evaluate(info=>rillNative(info),info);
  const verify=async (value,changed)=>{
    await p.waitForFunction(s=>!flow.reading&&!pageBusy&&active?.field?.value===s,value);
    assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.get(0)?.text??fileInfo.text]),
      [changed,raw(value)]);
  };
  for(const branched of [false,true]){
    await send(file);await k.press('Control+Home');
    await f.fill('期间');await f.fill('增加🌿');await f.fill('已删除');
    await k.press('Control+z');await verify('增加🌿',true);
    await k.press('Control+z');await verify('期间',true);
    await k.press('Control+s');
    const request=await p.evaluate(()=>requests.filter(m=>m.op==='liveSavePages').at(-1));
    const {id}=request;
    assert.deepEqual(request.history,[[change('期间','原件')]]);
    assert.deepEqual(request.redo,[[change('期间','增加🌿')],[change('增加🌿','已删除')]]);
    if(branched){
      await f.fill('临时分支');await k.press('Control+z');await verify('期间',true);
    }
    await send({type:'liveSave',documentId:7,status:'prepared',id});
    await p.waitForFunction(id=>requests.some(m=>m.op==='finishLiveSave'&&m.id===id),id);
    await send({...file,saved:true,text:raw('期间'),documentId:8,live:{
      id,documentId:7,positions:[{from:0,page:0,offset:0}],patches:[],
      history:[[patch('期间','原件')]],redo:[[patch('期间','增加🌿')],[patch('期间','已删除')]]
    }});
    await verify('期间',false);
    await k.press('Control+z');await verify('原件',true);
    await k.press('Control+y');await verify('期间',false);
    await k.press('Control+y');
    if(branched)await verify('期间',false);
    else{
      await verify('增加🌿',true);
      await k.press('Control+Shift+z');await verify('已删除',true);
      await k.press('Control+z');await verify('增加🌿',true);
      await f.fill('新分支');await k.press('Control+y');await verify('新分支',true);
    }
  }
});
console.log('Redo after saving an undone snapshot, both shortcuts, branches before and after commit OK');
