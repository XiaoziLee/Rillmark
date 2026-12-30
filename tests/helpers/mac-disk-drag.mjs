import assert from 'node:assert/strict';
import {macTextPoint} from './mac-text-point.mjs';

export async function diskDrag(p,k,q){
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:async raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(op==='readWindow')rillNative({id,documentId,type:'windowData',pages:await readWebPages(disk,first,count)});
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const text='### Upstream **river**\n\nBefore moonlight\n\n> 轻舟 🌊 clear morning\n\n- [x] Bright waters\n\nBelow green banks';
  const physical=s=>'\ufeff'+s.replaceAll('\n','\r\n');
  let id=100;
  return async function prepare([from,start],[to,end],activeWord){
    await p.evaluate(async({source,id})=>{
      window.disk=new File([source,'\n\r\n','tail '.repeat(80).concat('\n\n').repeat(6100)],'River.md');
      rillNative({...await readWebPage(disk,0),type:'opened',documentId:id,liveSave:true});
    },{source:physical(text),id:++id});
    await p.waitForFunction(()=>state.large&&!flow.reading&&!!paper.querySelector('h3'));
    const begin=await macTextPoint(p,from,start),last=await macTextPoint(p,to,end);
    const u=text.indexOf(from)+start,v=text.indexOf(to)+end;
    const show=()=>p.evaluate(at=>draw(at),text.indexOf(activeWord));
    const check=async(focus=v)=>{
      const a=Math.min(u,focus),b=Math.max(u,focus);
      const selection=async()=>{
        assert.deepEqual(await p.evaluate(()=>{
          const s=streamSelection.current;
          return [s?.anchor,s?.focus,s?.data?.text,document.activeElement.id,pageEdits.size,dirty];
        }),[{page:0,offset:u},{page:0,offset:focus},text.slice(a,b),'stream-selection',0,false]);
      };
      await selection();
      for(const add of ['水面🌙','']){
        if(add)await k.insertText(add);
        else await k.press('Backspace');
        await p.waitForFunction(()=>dirty&&!flow.reading);
        const edits=await p.evaluate(()=>sortedPatches());
        assert.equal(edits.length,1);
        assert.equal(edits[0].offset,0);
        const {original,text:written}=edits[0];
        assert.ok(original.startsWith(physical(text)+'\n\r\n'));
        const expected=physical(text.slice(0,a)+add+text.slice(b))+original.slice(physical(text).length);
        assert.ok(Buffer.from(written).equals(Buffer.from(expected)),'unexpected bytes outside the drag');
        await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!flow.reading);
        await selection();
      }
    };
    return {begin,last,show,check,text};
  };
}
