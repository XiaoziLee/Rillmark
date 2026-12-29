// File System Access writes go to a staged stream. Never truncate a
// nonempty destination or retry an exclusive writer as an unlocked one.
// Compare both ends directly. Retain a SHA-256 digest per complete 512 KiB
// interior block, so a same-length change in the middle is detected too.
async function streamWebWriter(handle,ext,check){
  const name=handle.name;
  async function inspect(){
    let file;
    try{file=await handle.getFile()}
    catch{throw Error('无法重读导出目标，请检查是否已移动、改名或失去权限')}
    if(handle.name!==name||file.name!==name||!Number.isFinite(file.lastModified))
      throw Error('导出目标已改名或无法核对，请重新选择');
    return file;
  }
  check();
  if(!name.toLowerCase().endsWith(ext))throw Error('请选择新的 '+ext+' 文件名');
  const initial=await inspect();
  if(initial.size!==0)throw Error('请选择未使用的 '+ext+' 文件名，以免覆盖已有文件');
  check();
  const sample=65536,block=512*1024,head=new Uint8Array(sample);
  const tail=new Uint8Array(block+sample),hashes=[];
  let pending=0;
  const encoder=new TextEncoder();
  let size=0,closing=false,committed=false,stream;
  try{stream=await handle.createWritable({mode:'exclusive'})}
  catch(error){
    if(error.name==='NoModificationAllowedError')throw Error('目标文件正被写入，请稍后重试或换一个文件名');
    throw error;
  }
  async function hash(data){
    if(!globalThis.crypto?.subtle)throw Error('浏览器无法校验全文，请改用桌面版导出');
    return new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  }
  async function capture(data){
    let at=Math.min(data.length,Math.max(0,sample-size));
    if(at)head.set(data.subarray(0,at),size);
    size+=data.length;
    while(at<data.length){
      const count=Math.min(data.length-at,tail.length-pending);
      tail.set(data.subarray(at,at+count),pending);
      at+=count;pending+=count;
      // Delay hashing until the final sample is safe to keep in memory.
      if(pending===tail.length){
        hashes.push(await hash(tail.subarray(0,block)));
        check();
        tail.copyWithin(0,block);pending=sample;
      }
    }
  }
  async function verify(progress){
    const file=await inspect();
    if(file.size!==size)throw Error('导出文件长度不符');
    let at=0;
    async function next(count){
      const bytes=new Uint8Array(await file.slice(at,at+count).arrayBuffer());
      if(bytes.length!==count)throw Error('未读全导出文件');
      at+=count;
      return bytes;
    }
    async function compare(expected){
      if(!expected.length)return;
      const offset=at,actual=await next(expected.length);
      for(let i=0;i<actual.length;i++)
        if(actual[i]!==expected[i])throw Error('第 '+(offset+i+1)+' 字节不符');
    }
    progress(0,size);
    await compare(head.subarray(0,Math.min(size,sample)));
    for(const expected of hashes){
      const actual=await hash(await next(block));
      if(!expected.every((b,i)=>actual[i]===b))throw Error('第 '+(at-block+1)+' 至 '+at+' 字节校验不符');
      progress(at,size);
    }
    await compare(tail.subarray(0,pending));
    if(at!==size)throw Error('未核对完整文件');
    const last=await inspect();
    if(last.size!==size||last.lastModified!==file.lastModified)throw Error('校验期间目标文件已变化');
    progress(at,size);
  }
  return {
    get closing(){return closing},
    async write(text){
      check();
      const bytes=encoder.encode(text);
      await capture(bytes);
      check();
      try{await stream.write(bytes)}
      catch(error){
        if(error.name==='AbortError')throw Error('浏览器中断了文件写入，请重新选择目标');
        throw error;
      }
    },
    async finish(commit,progress=()=>{}){
      check();
      const latest=await inspect();
      if(latest.size!==0||latest.lastModified!==initial.lastModified)throw Error('导出目标已变化，停止写入');
      // The caller can still cancel during the last asynchronous read.
      // Once close starts, its outcome must be reported even on AbortError.
      check();commit();closing=true;
      try{await stream.close()}
      catch{throw Error('未确认导出文件是否写入，请检查目标文件')}
      committed=true;
      try{await verify(progress)}
      catch(error){throw Error('文件已写入，校验失败 · '+error.message)}
      return '已导出 '+name+' · 已分块校验全文';
    },
    async abort(){if(!committed)await stream.abort()}
  };
}
