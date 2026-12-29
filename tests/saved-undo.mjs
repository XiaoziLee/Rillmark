import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const raw=value=>'\ufeff'+value+'\r\n\r\n'+'正文\r\n\n'.repeat(6000);
const file={type:'opened',name:'长稿.md',large:true,liveSave:true,liveUndo:true,
  page:0,offset:0,next:65536,size:40*65536,text:raw('甲'),documentId:7};
const change=(a,b)=>({page:0,original:raw(a),text:raw(b)});
const staged=(a,b)=>({...change(a,b),offset:0,next:65536});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const send=info=>p.evaluate(info=>rillNative(info),info);
  await send(file);
  await k.press('Control+Home');
  await f.fill('乙🌕');
  await f.fill('丙🌿');
  await k.press('Control+s');
  const message=await p.evaluate(()=>requests.find(m=>m.op==='liveSavePages'));
  const {id}=message;
  assert.deepEqual(message.history,[[change('丙🌿','乙🌕')],[change('乙🌕','甲')]]);
  await f.fill('保存中');
  await send({type:'liveSave',documentId:7,status:'prepared',id});
  await p.waitForFunction(()=>requests.some(m=>m.op==='finishLiveSave'));
  await send({...file,saved:true,text:raw('丙🌿'),documentId:8,live:{
    id,documentId:7,positions:[{from:0,page:0,offset:0}],
    patches:[staged('丙🌿','保存中')],
    history:[[staged('丙🌿','乙🌕')],[staged('丙🌿','甲')]]
  }});
  const verify=async value=>{
    await p.waitForFunction(value=>!pageBusy&&!flow.reading&&active?.field?.value===value,value);
    assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.get(0)?.text??fileInfo.text]),
      [value!=='丙🌿',raw(value)]);
  };
  await verify('保存中');
  for(const value of ['丙🌿','乙🌕','甲']){
    await k.press('Control+z');await verify(value);
  }
  for(const value of ['乙🌕','丙🌿','保存中']){
    await k.press('Control+y');await verify(value);
  }
  await k.press('Control+z');await verify('丙🌿');
  await f.fill('分支');await k.press('Control+y');await verify('分支');
  await send({...file,documentId:9,text:raw('另一稿')});
  await k.press('Control+Home');await k.press('Control+z');
  assert.equal(await f.inputValue(),'另一稿');
});
console.log('Saved large-file history undoes and redoes separate actions across the clean checkpoint and resets on open');
