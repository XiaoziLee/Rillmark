// Keep the section at the far end of a backwards selection off disk until released.
export function pendingSelection(p,q){
  let first=true;
  async function select(raw=false){
    if(!first){await p.reload();await q('body[data-ready]').waitFor()}
    first=false;
    await p.evaluate(async raw=>{
      const prefix='\ufeff前😀',head=prefix+'甲\r\n';
      const filler='a'.repeat(6*65536-new TextEncoder().encode(head).length);
      const tail='\r\n\r结尾\n\n'+'t'.repeat(2200000);
      const source=head+filler+'末尾'+tail;
      await webOpen(new File([source],'等待选区.md'));
      state.raw=raw;
      await flow.jump({page:0,offset:1});
      const gate=new Promise(resolve=>window.release=resolve);
      const store=flow.store,read=store.fetch;
      store.fetch=async(...args)=>{
        if(!args[0]&&args[1]===4){
          await gate;
          if(window.failRead)throw Error('读取故障');
        }
        return read(...args);
      };
      const downloads=window.downloads=[];
      downloadMarkdown=blob=>downloads.push(blob);
      window.exact=async(value,blob=patchedWebDocument(browserFile,sortedPatches()))=>{
        const bytes=await blob.arrayBuffer();
        return new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)===(value==null?source:prefix+value+tail);
      };
      streamSelection.select({page:6,offset:2},{page:0,offset:3});
    },raw);
  }
  return select;
}

// A reload destroys file:// blob URLs. Assert the result of the active
// selection's asynchronous count before tearing down the whole document.
export async function checkRestoredCount(p){
  await p.waitForFunction(()=>!!streamSelection.current?.data?.text);
  const label=await p.evaluate(()=>{
    const {text}=streamSelection.current.data;
    return '选中 '+call({op:'stats',text}).words.toLocaleString('zh-CN')+' 字';
  });
  await p.waitForFunction(label=>document.getElementById('count').textContent===label,label);
}
