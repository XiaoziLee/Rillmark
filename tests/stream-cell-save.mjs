import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';
import {test} from './browser.mjs';

async function desktop(p){
  await p.addInitScript(()=>{
    window.messages=[];
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw);messages.push(req);
      if(req.op==='readWindow'){
        const {first,count,documentId,id}=req;
        readWebPages(window.disk,first,count).then(pages=>rillNative({type:'windowData',documentId,id,pages}));
      }
    }};
  });
  await p.reload();await p.waitForSelector('body[data-ready]');
  await p.evaluate(async()=>{
    const fixed=line=>line.padEnd(62,' ')+'\r\n';
    const header=fixed('| ID | Value | Tail |')+fixed('| --- | --- | --- |');
    window.disk=new File([header+Array.from({length:35000},(_,i)=>fixed('| r'+i+' | v'+i+' | t'+i+' |')).join('')],'长表.md');
    rillNative({type:'opened',documentId:1,liveSave:true,...await readWebPage(disk,0)});
    window.focusRow=i=>{
      const at=state.text.indexOf('| r'+i+' |');
      if(at<0)throw Error('missing row '+i);
      draw(at+2,at+2,{fragmentRow:at,col:1,still:true});
    };
    focusRow(0);
  });
}
await test(async(p,k,f,q)=>{
  await desktop(p);
  const cell=q('.table-fragment input:focus');
  // Force the final physical row of old page 0 onto the new page 1.
  await cell.fill('长'.repeat(90));
  await p.evaluate(()=>focusRow(1021));
  await cell.evaluate(el=>el.setSelectionRange(1,4,'backward'));
  await q('#save-as').click();
  assert.ok(await p.evaluate(()=>pageBusy&&messages.at(-1).op==='savePages'));
  await p.evaluate(()=>rillNative({type:'cancelled'}));
  assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[1,4,'backward']);
  await q('#save-as').click();
  await p.evaluate(async()=>{
    const req=messages.filter(x=>x.op==='savePages').at(-1);
    if(req.page!==0||!req.asNew)throw Error('wrong saved page origin');
    disk=new File([req.patches[0].text,disk.slice(PAGE)],'副本.md');
    rillNative({type:'opened',saved:true,documentId:2,...await readWebPage(disk,0),
      savedAnchor:{from:0,page:0,offset:0}});
  });
  await cell.waitFor();
  assert.equal(await cell.inputValue(),'v1021');
  assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[1,4,'backward']);
  assert.ok(await p.evaluate(()=>!dirty&&streamGridPath.capture().point.page===1));
  await k.insertText('改');
  assert.equal(await cell.inputValue(),'v改1');
});
await test(async(p,k,f,q)=>{
  await desktop(p);
  const cell=q('.table-fragment input:focus');
  await cell.fill('快照');
  await k.press('Control+s');
  const {compose,commit}=await startPreedit(p);
  await compose('hou');
  await p.evaluate(()=>{
    const {id}=messages.find(x=>x.op==='liveSavePages');
    rillNative({type:'liveSave',status:'prepared',documentId:1,id});
  });
  assert.ok(await p.evaluate(()=>composing&&!messages.some(m=>m.op==='finishLiveSave')));
  await commit('后');
  await p.waitForFunction(()=>messages.some(m=>m.op==='finishLiveSave'));
  await p.evaluate(async()=>{
    const {id,patches:[delta]}=messages.find(x=>x.op==='finishLiveSave');
    disk=new File([delta.original,disk.slice(PAGE)],disk.name);
    const entry=await readWebPage(disk,0);
    rillNative({...entry,type:'opened',saved:true,liveSave:true,documentId:2,live:{
      id,documentId:1,positions:[{from:0,page:0,offset:0}],
      patches:[{...delta,original:entry.text,offset:0,next:entry.next,text:entry.text.replace('快照','快照后')}]
    }});
  });
  await cell.waitFor();
  assert.equal(await cell.inputValue(),'快照后');
  assert.equal(await cell.evaluate(el=>el.selectionStart),3);
  assert.ok(await p.evaluate(()=>dirty&&!pageBusy&&!composing));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&state.text.includes('快照')&&!state.text.includes('快照后'));
});
console.log('long-table save-as cancellation, row remap, live IME, post-save focus and undo OK');
