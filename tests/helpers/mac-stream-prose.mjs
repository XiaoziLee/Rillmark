import assert from 'node:assert/strict';

// macOS IPC backed by a local File. Keep the real UTF-8 page reader,
// patch generator and CRLF/BOM handling all the way through undo.
export async function macStreamProse(p,k,q,raw,paragraphPages=0){
  await p.addInitScript(paragraphPages=>{
    window.__rillMac=true;
    window.ipc={postMessage:async raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      // Only the aligned fixture guarantees an empty paragraph at every seam.
      if(op==='readIndex'&&first<paragraphPages)
        queueMicrotask(()=>rillNative({id,documentId,type:'indexData',pages:[{page:first,fence:'',continued:false}]}));
      if(op==='readWindow'){
        const pages=await readWebPages(disk,first,count);
        rillNative({id,documentId,type:'windowData',pages});
      }
    }};
  },paragraphPages);
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async raw=>{
    syntaxFeatures.smart=syntaxFeatures.emoji=state.inline=true;
    window.disk=new File([raw,'tail '.repeat(80).concat('\n\n').repeat(6100)],'Shore.md');
    rillNative({...await readWebPage(disk,0),type:'opened',documentId:401,liveSave:true});
  },raw);
  await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&!!paper.querySelector('p'));
  const ready=()=>p.waitForFunction(()=>streamSelection.current?.data&&!pageBusy&&!flow.reading);
  const check=async(anchor,focus,text)=>{
    await ready();
    assert.deepEqual(await p.evaluate(()=>{
      const s=streamSelection.current;
      return [s.anchor,s.focus,s.data.text,document.activeElement.id,dirty,pageEdits.size];
    }),[anchor,focus,text,'stream-selection',false,0]);
  };
  const select=async(anchor,focus)=>{
    await p.evaluate(({anchor,focus})=>streamSelection.select(anchor,focus),{anchor,focus});
    await ready();
  };
  async function replace(a,b,value){
    if(value)await k.insertText(value);
    else await k.press('Backspace');
    await p.waitForFunction(()=>dirty&&!flow.reading);
    const rows=await p.evaluate(()=>sortedPatches());
    const original=Buffer.from(raw),parts=[];
    let cursor=0;
    for(const row of rows){
      const {offset,next,text}=row;
      assert.ok(cursor<=offset&&next<=original.length&&Buffer.from(row.original).equals(original.subarray(offset,next)));
      parts.push(original.subarray(cursor,offset),Buffer.from(text));
      cursor=next;
    }
    parts.push(original.subarray(cursor));
    const expected=Buffer.from(raw.slice(0,a)+value+raw.slice(b));
    assert.ok(Buffer.concat(parts).equals(expected),'bytes changed beyond the two verified endpoints');
    await k.press('Meta+z');await ready();
  }
  return {select,ready,check,replace};
}
