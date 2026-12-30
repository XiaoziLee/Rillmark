import assert from 'node:assert/strict';

// The same rendered value lives in either a complete table or one fragment
// of a 35,000-row table. Both use the native reader's UTF-8 byte offsets.
export async function macCellFile(p,q,fragment,lines){
  p.setDefaultTimeout(12000);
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
  await p.evaluate(async ({fragment,lines})=>{
    const fixed=line=>line.padEnd(62,' ')+'\r\n';
    const header=fixed('| ID | Value | Tail |')+fixed('| --- | --- | --- |');
    const body=Array.from({length:fragment?35000:3},(_,i)=>fixed('| r'+i+' | '+(lines&&i===1?'昼<Br />':'')+'v'+i+' | t'+i+' |')).join('');
    const tail=fragment?'':'\r\n'+fixed('末尾').repeat(36000);
    window.disk=new File([header+body+tail],'文稿.md');
    rillNative({type:'opened',documentId:1,liveSave:true,...await readWebPage(disk,0)});
    const at=state.text.indexOf('| r1 |');
    draw(at+2,at+2,{fragmentRow:at,row:2,col:1,still:true});
  },{fragment,lines});
  const cell=q('#paper .grid-editor [data-col]:focus');
  const prefix=lines?'昼\n':'',raw=lines?'昼<Br />':'';
  assert.equal(await cell.inputValue(),prefix+'v1');
  // An offset of 65536 can split the first Chinese glyph of the next
  // page. Hold its incomplete bytes for that page, as the file does.
  const first=await p.evaluate(async()=>new TextDecoder('utf-8',{fatal:true}).decode(
    await disk.slice(0,PAGE).arrayBuffer(),{stream:true}));
  async function away(){
    await p.evaluate(()=>{window.cellOwner=document.activeElement;scrollPane.scrollTop=scrollPane.scrollHeight});
    await p.waitForFunction(()=>!active&&!flow.reading&&flow.store.pieces.at(-1).page===flow.store.total-1);
    assert.ok(await p.evaluate(()=>cellOwner===flow.parkedField&&cellOwner===document.activeElement));
  }
  async function edit(before,after){
    const next=first.replace('| '+raw+before+' | t1 |','| '+raw+after+' | t1 |');
    assert.notEqual(first,next);
    assert.ok(await p.evaluate(([first,next])=>{
      const [patch,...other]=sortedPatches();
      return dirty&&!other.length&&patch?.page===0&&patch.original===first&&patch.text===next;
    },[first,next]),'expected one physical cell change with exact surrounding source');
  }
  return {cell,prefix,raw,away,edit,first};
}
