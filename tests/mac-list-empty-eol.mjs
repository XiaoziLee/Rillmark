import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Deleting an empty task produces the same visible text whether the LF
// before or after it was removed. Only one of those edits is byte-correct.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:async raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(op==='readWindow')rillNative({id,documentId,type:'windowData',pages:await readWebPages(disk,first,count)});
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const failures=[];
  let id=250;
  for(const marker of ['- [ ] ','- ','1. ']){
    for(const mode of ['short','section','dense','disk','seam']){
      const first=marker+'Lake 🌊',last=marker+'Willow';
      const pad=marker+'River\n';
      let head='\ufeff'+pad.repeat(mode==='short'?0:63);
      if(mode==='seam'){
        const missing=65536-Buffer.byteLength(head+first)-1;
        head+=pad.repeat(Math.floor((missing-64)/pad.length));
        head+=marker+'x'.repeat(65536-Buffer.byteLength(head+marker+'\n'+first)-1)+'\n';
        assert.equal(Buffer.byteLength(head+first+'\r'),65536);
      }
      const suffix='\n'+last+'\n'+pad.repeat(mode==='short'?1:mode==='section'?143:32000);
      const left=head+first;
      const original=left+'\r\n'+marker+suffix,joined=left+suffix;
      const at=left.length-1; // exclude the byte order mark
      await p.evaluate(async({original,id,mode,at})=>{
        if(mode==='disk'||mode==='seam'){
          window.disk=new File([original],'Willow.md');
          rillNative({...await readWebPage(disk,0),type:'opened',documentId:id});
          await flow.jump({page:0,offset:at},undefined,false);
        }else loadFile({text:original,name:'Willow.md'});
        draw(at);
      },{original,id:++id,mode,at});
      const check=async(expected,edited)=>{
        const [large,dense,dirty,where,live,raw]=await p.evaluate(async()=>{
          const raw=state.large?new TextDecoder('utf-8',{ignoreBOM:true}).decode(
            await patchedWebDocument(disk,sortedPatches()).arrayBuffer()):serialized();
          return [state.large,state.dense,dirty,active.start+active.field.selectionStart,
            !!active.node.querySelector('.mac-structured li'),raw];
        });
        assert.deepEqual([!!large,!!dense,dirty,where,live],[mode==='disk'||mode==='seam',mode==='dense',edited,at,true],mode+marker);
        if(raw!==expected)failures.push([marker,mode,raw.slice(at-6,at+18),expected.slice(at-6,at+18)]);
      };
      await check(original,false);
      await k.press('Delete');await check(joined,true);
      await k.press('Meta+z');await check(original,false);
      await k.press('Meta+Shift+z');await check(joined,true);
      await k.press('Escape');
    }
  }
  assert.deepEqual(failures,[]);
},{width:870,height:730});
console.log('Deleting an empty Mac list item removes the chosen physical separator even at the 64 KiB edge');
