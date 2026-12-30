import assert from 'node:assert/strict';
import {macAway} from './mac-away.mjs';

export async function macAwaySave(p,k,q){
  const fixture=await macAway(p,k,q);
  const {n,point,place,away,changed}=fixture;
  await p.evaluate(()=>{
    const prior=ipc.postMessage;
    ipc.postMessage=raw=>{
      const request=JSON.parse(raw);
      if(request.op==='liveSavePages')window.copyRequest=request;
      if(request.op==='finishLiveSave')window.commitRequest=request;
      return prior(raw);
    };
  });
  // Commit one same-length edit on the first page, with the insertion
  // point on page n and the reading position at the end of the file.
  await place(point('Blue',0,0),point('Blue',4,0));
  await k.insertText('West');await changed('Blue','West',0);
  await place(point('Blue'),point('Blue',4),true);
  await away();await k.press('Meta+s');
  assert.ok(await p.evaluate(()=>{
    const {id,documentId,patches}=copyRequest;
    return patches.length===1&&patches[0].page===0&&patches[0].text.includes('West')&&
      rillNative({type:'liveSave',id,documentId,status:'prepared'})==null;
  }));
  assert.deepEqual(await p.evaluate(()=>[commitRequest.page,commitRequest.patches,pageBusy,
    document.activeElement.id,document.activeElement.selectionDirection]),[n,[],true,'mac-save-input','backward']);
  async function finish(success){
    await p.evaluate(async success=>{
      const {id,documentId,page}=commitRequest;
      if(!success)return rillNative({type:'liveSave',id,documentId,status:'failed',message:'模拟原件冲突'});
      window.disk=new File([copyRequest.patches[0].text,disk.slice(65536)],disk.name);
      rillNative({...await readWebPage(disk,page),type:'opened',saved:true,documentId:documentId+1,liveSave:true,
        live:{id,documentId,positions:[{from:page,page,offset:0}],patches:[]}});
    },success);
  }
  return {...fixture,finish};
}
