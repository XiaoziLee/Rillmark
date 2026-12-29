// Feed complete top-level Markdown blocks to the normal Rust parser. The
// trailing block stays pending until another block or EOF confirms its end.
const streamExport=(()=>{
  const limit=96*1024,step=32*1024;
  let serial=0,pending=null;
  function split(text,n){
    return /[\udc00-\udfff]/.test(text.charAt(n))?n+1:n;
  }
  // An oversized block is emitted as literal source one piece at a time.
  // Retain just its delimiter and a bounded prefix of the current line.
  function overflow(source){
    const opener=/^ {0,3}(\x60{3,}|~{3,}|\$\$|\\\[)/.exec(source)?.[1];
    let tail='',long=false,opened=false;
    return (text,last)=>{
      let pos=0;
      while(pos<text.length){
        const newline=text.indexOf('\n',pos),end=newline<0?text.length:newline;
        if(end-pos+tail.length>4096)long=true;
        if(!long)tail+=text.slice(pos,end);
        if(newline<0&&!last)return -1;
        pos=end+1;
        let done=false;
        if(opened&&!long){
          const line=tail.trim();
          if(!opener)done=!line;
          else if(opener==='$$')done=line==='$$';
          else if(opener==='\\[')done=line==='\\]';
          else done=/^ {0,3}[\x60~]/.test(tail)&&line.startsWith(opener)&&
            [...line].every(c=>c===opener[0]);
        }
        if(done)return Math.min(pos,text.length);
        tail='';opened=true;long=false;
      }
      return last?text.length:-1;
    };
  }

  // An embedded screenshot routinely exceeds the ordinary block cap. Extend
  // only a stand-alone raster, using the same byte budget as the live editor.
  // -1 means ordinary block, 0 requests more input, otherwise consume N units.
  function imageLength(text,last){
    if(text.length<=limit||!/^(?:!\[|<img[ \t])/i.test(text))return -1;
    const end=streamImageEnd(text);
    if(!end&&!last&&text.length<=streamImageLimit+8192)return 0;
    if(end<=0)return -1;
    const tail=text.slice(end);
    const blank=/^[ \t]*\n[ \t]*\n/.exec(tail);
    if(blank)return end+blank[0].length;
    if(!/^[ \t]*\n?[ \t]*$/.test(tail)||tail.length>4096)return -1;
    return last?text.length:0;
  }

  async function blocks(store,write,check,progress,openBlock,range){
    const begin=range?.start.page??0;
    const stop=range?.end?range.end.page+Number(range.end.offset>0):store.total;
    if(begin<0||begin>=stop||stop>store.total)throw Error('章节范围无效');
    let buffer='',first=true,raw=null,chunker=null,oversized=0;
    async function emit(length,literal=false,ending=false){
      check();
      const text=buffer.slice(0,length);
      buffer=buffer.slice(length);
      await write({text,first,literal,ending});
      if(text)first=false;
      check();
    }
    async function drain(last){
      while(buffer||last&&(raw||chunker)){
        check();
        if(chunker){
          if(!last&&buffer.length<step)return;
          const {consumed,done,literal}=await chunker(buffer,last);
          if(consumed){
            buffer=buffer.slice(consumed);
            first=false;
          }
          if(!done&&!consumed)return;
          if(done)chunker=null;
          if(literal){oversized++;raw=overflow('')}
          continue;
        }
        if(raw){
          const end=raw(buffer,last);
          await emit(end<0?buffer.length:end,true,end>=0);
          if(end<0)return;
          raw=null;
          continue;
        }
        if(!last&&buffer.length<step)return;
        if(first&&!last&&/^---[ \t]*\n[^\n:]+:[ \t]/.test(buffer)&&!/\n(?:---|\.\.\.)[ \t]*\n/.test(buffer)){
          if(buffer.length>limit)throw Error('文档头部过长，无法安全区分元数据');
          return;
        }
        const size=imageLength(buffer,last);
        if(!size)return;
        if(size>0){await emit(size);continue}
        // Each retained suffix starts at a confirmed top-level boundary.
        // An unfinished row such as a lone "|" can make the parser close
        // a table one row early. Wait for its line terminator before using
        // it to prove that a preceding block is complete. Oversized physical
        // lines still go through the bounded fallback below.
        const complete=last?buffer.length:buffer.lastIndexOf('\n')+1;
        if(!complete&&buffer.length<=limit)return;
        const prefix=buffer.length-complete>limit?buffer:buffer.slice(0,complete);
        const plan=call({op:'streamRanges',text:prefix,first:true,last,limit});
        const partial=plan.ranges.find(r=>r.partial);
        const cut=partial?.start??prefix.length;
        if(cut)await emit(cut);
        if(!partial)return;
        const length=partial.blockEnd-cut;
        if(length<=limit)return;
        if(cut&&imageLength(buffer,last)>=0)continue;
        if(openBlock){
          chunker=openBlock(buffer,limit,partial.kind);
          if(chunker)continue;
        }
        oversized++;
        if(last||buffer.slice(length).trim()){
          await emit(length,true,true);
        }else raw=overflow(buffer);
      }
    }
    let clock=performance.now();
    for(let i=begin;i<stop;i+=4){
      check();
      const records=await store.fetch(i,Math.min(4,stop-i));
      for(const {page,text:original} of records){
        check();
        const full=pagePlain(pageEdits.get(page)?.text??original,page);
        const left=range&&page===begin?range.start.offset:0;
        const right=page===range?.end?.page?range.end.offset:full.length;
        if(left<0||left>right||right>full.length)throw Error('章节位置已发生变化，请重新选择');
        const text=full.slice(left,right);
        for(let start=0;start<text.length;){
          const end=split(text,start+step);
          buffer+=text.slice(start,end);
          start=end;
          await drain(false);
          if(performance.now()-clock>16){
            await new Promise(resolve=>setTimeout(resolve,0));
            check();clock=performance.now();
          }
        }
        progress(page+1-begin,stop-begin);
      }
    }
    await drain(true);
    return oversized;
  }

  // The desktop sends one acknowledgement per write. The renderer does not
  // choose a path and cannot publish a partial or cancelled file.
  function reply(info){
    if(!pending||pending.id!==info.id)return;
    const {resolve,reject}=pending;
    pending=null;
    if(info.message)reject(Error(info.message));
    else if(info.cancelled)reject(new DOMException('已取消导出','AbortError'));
    else resolve(info);
  }
  function request(data){
    return new Promise((resolve,reject)=>{
      if(pending)return reject(Error('请等待当前导出完成'));
      pending={id:data.id,resolve,reject};
      try{send('streamExport',data)}
      catch(err){pending=null;reject(err)}
    });
  }
  async function nativeSink(format){
    const id=++serial;
    let index=0;
    const ask=(action,extra={})=>request({id,action,index,...extra});
    await ask('begin',{format});
    return {
      async write(text){
        const info=await ask('write',{text});
        if(info.next!==++index)throw Error('导出响应顺序错误');
      },
      async finish(commit){commit();return '已导出 '+(await ask('finish')).name},
      abort(){reply({id,cancelled:true});send('streamExport',{id,action:'cancel'})}
    };
  }
  function download(blob,fileName){
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.download=fileName;link.href=url;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    return '已请求下载 '+fileName;
  }

  // Ordinary documents have a complete in-memory projection. Keep the
  // desktop save dialog on the same scoped response channel as long exports.
  async function plain(name){
    if(state.large||pageBusy||switching||pendingSave||composing)return;
    const owner=fileInfo;
    try{
      if(state.text.length>8*1024*1024)throw Error('文稿过长，请先保存并重新打开后分块导出');
      const text=call({op:'plainText',text:state.text,first:true,inline:state.inline});
      const blob=new Blob([text],{type:'text/plain;charset=utf-8'});
      if(!blob.size||blob.size>8*1024*1024)throw Error('纯文本为空或超过 8 MiB');
      if(!desktop)return notify(download(blob,name+'-导出.txt'));
      const result=await request({id:++serial,action:'text',text});
      if(fileInfo===owner)notify('已导出 '+result.name);
    }catch(error){
      if(fileInfo===owner)notify(error.name==='AbortError'?'已取消导出':'无法导出 · '+error.message);
    }
  }

  async function webSink(format,name,check){
    const html=format==='html',ext=html?'.html':'.txt';
    const mime=html?'text/html':'text/plain',fileName=name+'-导出'+ext;
    // Where supported, write very large files directly to a user-selected
    // new destination. Never open a nonempty input file for writing.
    if(fileInfo.size>16*1024*1024&&typeof window.showSaveFilePicker==='function'){
      let handle;
      try{
        handle=await window.showSaveFilePicker({suggestedName:fileName,
          types:[{description:html?'HTML':'UTF-8 纯文本',accept:{[mime]:[ext]}}]});
      }catch(err){
        // A local file URL may expose the picker but disallow invoking it.
        if(err.name!=='SecurityError'&&err.name!=='NotSupportedError')throw err;
      }
      if(handle)return streamWebWriter(handle,ext,check);
    }
    // Local pages and older browsers may lack a direct writable file handle.
    // Apply backpressure through the browser's Blob consumer and bound its
    // fallback size even on engines that keep the entire Blob in memory.
    const enc=new TextEncoder(),pipe=new TransformStream(),writer=pipe.writable.getWriter();
    const blob=new Response(pipe.readable,{headers:{'content-type':mime+';charset=utf-8'}}).blob();
    blob.catch(()=>{});
    let bytes=0;
    return {
      async write(text){
        const data=enc.encode(text);
        bytes+=data.length;
        if(bytes>64*1024*1024)throw Error('浏览器暂存上限为 64 MiB，请使用桌面版导出');
        await writer.write(data);
      },
      abort:()=>writer.abort(),
      async finish(commit){
        commit();
        await writer.close();
        return download(await blob,fileName);
      }
    };
  }

  async function start(format,name,style,embed=false,indexed=false,media){
    if(!state.large||!flow.store||pageBusy||composing)return;
    const store=flow.store;
    const dialog=document.createElement('dialog');
    dialog.id='stream-export-progress';
    dialog.setAttribute('aria-label','导出完整文档');
    const label=document.createElement('output'),meter=document.createElement('progress');
    const cancel=document.createElement('button');
    cancel.textContent='取消导出';
    let cancelled=false,sink,interrupt,html;
    cancel.onclick=()=>{
      cancelled=true;cancel.disabled=true;label.textContent='正在取消…';
      interrupt?.(new DOMException('已取消导出','AbortError'));
    };
    dialog.oncancel=e=>{e.preventDefault();if(!cancel.disabled)cancel.click()};
    const reset=()=>{if(!cancel.disabled)cancel.click()};
    const check=()=>{
      if(cancelled||store!==flow.store||!pageBusy)throw new DOMException('已取消导出','AbortError');
    };
    async function confirmSource(count){
      const previous=interrupt;
      const keep=document.createElement('button');
      keep.id='stream-source-continue';
      keep.textContent='保留源码并导出';
      const problem=count?count+' 个超长块无法完整排版。':'发现无法转换为纯文本的超长块。';
      label.textContent=problem+'本次导出会直接显示这类区块的源码，其中可能有隐藏的注释、图片地址或本地文件路径。';
      label.id='stream-source-warning';
      dialog.setAttribute('aria-describedby',label.id);
      meter.hidden=true;
      dialog.append(keep);
      cancel.focus();
      try{
        await new Promise((resolve,reject)=>{interrupt=reject;keep.onclick=resolve});
        check();
      }finally{
        interrupt=previous;keep.remove();meter.hidden=false;
        dialog.removeAttribute('aria-describedby');
        label.removeAttribute('id');
      }
    }
    const twoPass=format==='html';
    let scanning=twoPass;
    const progress=(done,total)=>{
      meter.max=twoPass?2*total:total;
      meter.value=done+(twoPass&&!scanning?total:0);
      label.textContent=(scanning?'正在读取标题与公式':'正在导出完整文档')+' · '+Math.floor(100*meter.value/meter.max)+'%';
    };
    progress(0,store.total);
    dialog.append(label,meter,cancel);
    document.body.append(dialog);dialog.showModal();
    lockPage(true);
    pageReset.push(reset);
    try{
      sink=desktop?await nativeSink(format):await webSink(format,name,check);
      await new Promise(resolve=>setTimeout(resolve,0));
      check();
      const write=async data=>{
        for(let i=0;i<data.length;){
          check();
          const end=split(data,i+128*1024);
          await sink.write(data.slice(i,end));
          i=end;
        }
      };
      html=format==='html'?streamHtml(name,style,write,embed,check,indexed,false,media):null;
      const scan=async(fn,open)=>{
        const interrupted=new Promise((_,reject)=>{interrupt=reject});
        try{return await Promise.race([blocks(store,fn,check,progress,open),interrupted])}
        finally{interrupt=null}
      };
      let approved=0;
      if(html){
        const rejectSource=htmlExportOptions.rejectSource;
        approved=await scan(part=>{
          if(part.literal&&rejectSource)throw Error('已按设置停止导出，以免超长块显示源码');
          html.inspect(part);
        },html.inspectBlock);
        check();
        if(approved)await confirmSource(approved);
        check();html.prepare();scanning=false;progress(0,store.total);
      }
      if(html)await html.header(await htmlExportOptions.stream(store,check,style!==null));
      const changed=()=>Error('需要保留源码的区块发生变化，请重新导出');
      const project=html?(part=>{
        if(part.literal&&!approved)throw changed();
        return html.project(part);
      }):(async ({text,first,literal})=>{
        // A text export has no inspection pass. Pause before writing the
        // first fallback, keeping prior chunks private in the staged sink.
        if(literal&&!approved){await confirmSource();approved=1}
        await write(literal?text:call({op:'plainText',text,first,inline:state.inline}));
      });
      function plainBlock(buffer,limit,kind){
        if(kind==='table')return streamPlainTable(buffer,limit,write);
        if(kind!=='code')return;
        let pendingNewline=false;
        return streamExportFence(buffer,(body,first,done)=>{
          // As in Rust's plain projection, separate the end of a code block
          // from the next paragraph even for an unfinished fence at EOF.
          if(body)pendingNewline=!body.endsWith('\n');
          return write(body+(done&&pendingNewline?'\n':''));
        });
      }
      const oversized=await scan(project,html?.openBlock??plainBlock);
      if(html&&oversized!==approved)throw changed();
      if(html)await html.footer();
      const message=await sink.finish(()=>{
        check();cancel.disabled=true;
        label.textContent='正在完成导出…';
      },(done,total)=>{
        meter.max=total||1;meter.value=done;
        label.textContent='正在校验导出文件 · '+(total?Math.floor(100*done/total):100)+'%';
      });
      sink=null;
      notify(message+(oversized?' · '+oversized+' 个超长块保留源码':'')+
        (html?.included?' · 已嵌入 '+html.included+' 张图片':'')+
        (html?.images?' · '+html.images+' 处图片显示替代文字':''));
    }catch(err){
      if(sink)try{await sink.abort()}catch{}
      if(store===flow.store)notify(sink?.closing?err.message:
        err.name==='AbortError'?'已取消导出':'无法导出 · '+err.message);
    }finally{
      html?.release();
      const slot=pageReset.indexOf(reset);
      if(slot!==-1)pageReset.splice(slot,1);
      dialog.close();dialog.remove();
      if(store===flow.store)lockPage(false);
    }
  }
  return {start,reply,imageLength,blocks,plain};
})();
