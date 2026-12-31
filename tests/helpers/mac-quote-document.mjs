import assert from 'node:assert/strict';

// Keep an independent byte representation of the document so an
// otherwise invisible change to a continuation's EOL fails the test.
export async function quoteDocument(p,q){
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:async raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(op==='readIndex'){
        let cursor,rows=[];
        for(let i=0;i<first+count;i+=4){
          const pages=await readWebPages(disk,i,Math.min(4,first+count-i));
          const scan=call({op:'scanContext',pages,cursor});
          cursor=scan.cursor;
          rows.push(...scan.pages.filter(row=>row.page>=first));
        }
        rillNative({type:'indexData',id,documentId,pages:rows});
      }
      if(op==='readWindow')rillNative({type:'windowData',id,documentId,pages:await readWebPages(disk,first,count)});
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  let id=120;
  return async(text,at,mode)=>{
    const tail=mode==='disk'?'\r\n\r\n'+'Dust\r\n\r\n'.repeat(335000):
      mode==='dense'?'\r\n\r\n'+'Dust\r\n\r\n'.repeat(3456):'';
    const original=Buffer.from(text+tail);
    await p.evaluate(async({text,at,mode,id})=>{
      const name='Shore.md';
      if(mode==='disk'){
        window.disk=new File([text],name);
        rillNative({type:'opened',documentId:id,...await readWebPage(disk,0)});
        await flow.jump({page:0,offset:at});
      }else{loadFile({name,text});draw(at)}
    },{text:text+tail,at,mode,id:id++});
    const check=async(expected,start,end=start,direction)=>{
      const cell=typeof start==='object';
      await p.waitForFunction(cell=>!flow.reading&&!pageBusy&&(cell?
        macGridHistory.owns(document.activeElement):active?.field===document.activeElement),cell);
      const result=await p.evaluate(cell=>{
        const field=document.activeElement,{start}=active;
        const pos=cell?{row:+field.dataset.row,col:+field.dataset.col,value:field.value,
          selection:[field.selectionStart,field.selectionEnd]}:[start+field.selectionStart,start+field.selectionEnd];
        return {dirty,mode:state.large?'disk':state.dense?'dense':'ordinary',
          pos,direction:field.selectionDirection,
          ...(state.large?{changes:sortedPatches()}:{source:serialized()})};
      },cell);
      assert.equal(result.mode,mode);
      assert.deepEqual(result.pos,cell?start:[start,end]);
      if(direction)assert.equal(result.direction,direction);
      const parts=[];
      if(mode==='disk'){
        let off=0;
        for(const change of result.changes){
          assert.ok(off<=change.offset&&original.subarray(change.offset,change.next).equals(Buffer.from(change.original)));
          parts.push(original.subarray(off,change.offset),Buffer.from(change.text));off=change.next;
        }
        parts.push(original.subarray(off));
      }else parts.push(Buffer.from(result.source));
      const actual=Buffer.concat(parts);
      assert.ok(actual.equals(Buffer.from(expected+tail)),JSON.stringify({mode,expected,actual:actual.subarray(0,128).toString()}));
      assert.equal(result.dirty,text!==expected);
    };
    await check(text,at);
    return check;
  };
}
