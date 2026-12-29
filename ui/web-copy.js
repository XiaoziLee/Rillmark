// A separate file, never a new binding for the current document. Read back
// the chosen copy before reporting success. Unvisited source bytes stay as
// Blob slices, even when they aren't valid UTF-8.
const webCopy=(()=>{
  let current;
  const available=()=>!desktop&&typeof window.showSaveFilePicker==='function';
  const chunk=512*1024;
  function check(job){
    if(job.cancelled)throw new DOMException('已取消另存','AbortError');
  }
  async function read(file,at){
    const end=Math.min(at+chunk,file.size);
    const part=webCopySlice(file,at,end);
    const bytes=new Uint8Array(await part.arrayBuffer());
    if(bytes.byteLength!==end-at)throw Error('读取的文件不完整');
    return bytes;
  }
  async function write(job,handle,source,progress){
    if(!/\.md$/i.test(handle.name))throw Error('请选择新的 .md 文件名');
    const original=await handle.getFile();
    if(original.size!==0)throw Error('目标已有内容，请换一个新的文件名');
    check(job);
    const stream=await handle.createWritable({mode:'exclusive'});
    try{
      for(let at=0;at<source.size;at+=chunk){
        check(job);
        // Do not delegate an unchecked Blob stream to the destination:
        // a silent source short read must still be abortable before close.
        const bytes=await read(source,at);
        check(job);
        await stream.write(bytes);
        progress('写入',at+bytes.byteLength);
      }
      check(job);
      const latest=await handle.getFile();
      if(latest.size!==0||latest.lastModified!==original.lastModified)
        throw Error('目标文件已变化，停止写入');
      check(job);
      job.closing=true;
      progress('提交',source.size);
      await stream.close();
    }catch(error){
      try{await stream.abort()}catch{}
      throw error;
    }
    job.written=true;
    progress('校验',0);
    const copy=await handle.getFile();
    if(copy.size!==source.size)throw Error('文件长度不符');
    for(let at=0;at<source.size;at+=chunk){
      // Drain both reads before admitting another job, even if one failed.
      const pair=await Promise.allSettled([read(source,at),read(copy,at)]);
      for(const result of pair)if(result.status==='rejected')throw result.reason;
      const [a,b]=pair.map(result=>result.value);
      for(let i=0;i<a.length;i++)if(a[i]!==b[i])throw Error('第 '+(at+i+1)+' 字节不符');
      progress('校验',at+a.length);
    }
    const last=await handle.getFile();
    if(last.size!==copy.size||last.lastModified!==copy.lastModified)
      throw Error('校验期间文件已变化');
  }
  async function save(){
    if(!available()||pageBusy||switching||composing)return;
    if(current)return notify('上一份副本仍在处理中');
    const job=current={};
    const panel=document.createElement('aside');
    panel.id='web-copy';
    panel.innerHTML='<output></output><progress></progress><button type="button">取消</button>';
    const output=panel.querySelector('output'),meter=panel.querySelector('progress'),cancel=panel.querySelector('button');
    cancel.onmousedown=e=>e.preventDefault();
    cancel.onclick=()=>{if(!job.closing){job.cancelled=true;cancel.disabled=true;output.textContent='正在取消…'}};
    job.panel=panel;
    try{
      if(state.large&&!browserFile)throw Error('请重新选择原文件');
      const source=state.large?patchedWebDocument(browserFile,sortedPatches()):
        new Blob([serialized()],{type:'text/markdown;charset=utf-8'});
      const base=state.name.replace(/\.[^.]*$/,'')||'未命名';
      const handle=await window.showSaveFilePicker({suggestedName:base+'-副本.md',
        types:[{description:'Markdown',accept:{'text/markdown':['.md']}}]});
      check(job);
      if(!handle)return;
      document.body.insertBefore(panel,$('#toast'));
      meter.max=source.size||1;
      const progress=(phase,n)=>{
        if(job.cancelled)return;
        cancel.hidden=!!job.closing;
        meter.value=n;meter.setAttribute('aria-label',phase+'副本');
        output.textContent=phase+'副本 '+(source.size?Math.floor(100*n/source.size):100)+'%';
      };
      progress('写入',0);
      await write(job,handle,source,progress);
      if(current===job)notify('已逐字节校验副本 '+handle.name+
        (job.changed?' · 后续编辑未写入该副本':dirty?' · 原稿仍有未保存的更改':''));
    }catch(error){
      if(current!==job)return;
      if(job.written)notify('副本已写入，校验失败 · '+error.message);
      else if(job.closing)notify('未确认副本是否写入，请检查目标文件');
      else if(error.name==='AbortError'||job.cancelled)notify('已取消另存副本');
      else if(['SecurityError','NotAllowedError','NotSupportedError'].includes(error.name))
        notify('浏览器未允许直接写入，可用「下载」保存副本');
      else notify('另存副本失败 · '+error.message);
    }finally{
      panel.remove();
      if(current===job)current=null;
    }
  }
  resetHooks.push(()=>{
    if(!current)return;
    current.cancelled=true;current.panel.remove();current=null;
  });
  hooks.changes.push(()=>{if(current)current.changed=true});
  return {available,save,get busy(){return !!current},get committing(){return !!current?.closing}};
})();
