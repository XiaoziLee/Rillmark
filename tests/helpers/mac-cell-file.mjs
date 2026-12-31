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
  async function away(via='wheel'){
    if(via==='wheel'){
      const {x,y,distance}=await p.evaluate(()=>{
        window.cellOwner=document.activeElement;
        const box=scrollPane.getBoundingClientRect();
        return {x:box.right-30,y:box.bottom-70,distance:scrollPane.scrollHeight};
      });
      await p.mouse.move(x,y);
      await p.mouse.wheel(0,distance);
    }else{
      assert.equal(via,'thumb');
      // In WebKit two script writes in one paint can replay the preceding
      // reveal. Move the thumb from the frame the user actually sees.
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        window.cellOwner=document.activeElement;
        scrollPane.scrollTop=scrollPane.scrollHeight;
        done();
      }))));
    }
    await p.waitForFunction(()=>!active&&!flow.reading&&flow.store.pieces.at(-1).page===flow.store.total-1&&
      scrollPane.scrollTop+scrollPane.clientHeight>=scrollPane.scrollHeight-2);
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

export async function macTableWindow(p,k,q,n){
  const editor=await macCellFile(p,q,true,true),{cell}=editor;
  await p.evaluate(async()=>{
    // Rebuild the context for each incoming page, including the table
    // header that was originally encountered several windows earlier.
    const pages=[];
    for(let i=0;i<flow.store.total;i+=12)
      pages.push(...await readWebPages(disk,i,Math.min(12,flow.store.total-i)));
    const contexts=call({op:'scanContext',pages}).pages,send=window.ipc.postMessage;
    window.ipc.postMessage=raw=>{
      const {op,id,documentId,first}=JSON.parse(raw);
      if(op==='readIndex')queueMicrotask(()=>rillNative({type:'indexData',id,documentId,pages:[contexts[first]]}));
      else send(raw);
    };
  });
  const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const settle=async()=>{
    await frame();
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending'));
    await frame();
  };
  // Every padded data row occupies 64 bytes after two header lines.
  await k.press('Escape');await settle();
  await p.evaluate(n=>flow.jump({page:Math.floor(n/1024),offset:0},undefined,false),n);
  await settle();
  await p.evaluate(n=>{
    const at=state.text.indexOf('| r'+n+' |');
    if(at<0)throw Error('Missing starting row');
    draw(at+2,at+2,{fragmentRow:at,col:1});
  },n);
  assert.equal(await cell.inputValue(),'v'+n);
  await cell.evaluate(t=>{window.original=t;t.setSelectionRange(0,2,'backward')});
  await settle();
  return {...editor,settle};
}
