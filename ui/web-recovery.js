// A regular Web download still needs every unmodified byte in the original
// browser File. Rescue the edit map alone if that File is no longer readable.
// One JSON record per line keeps line endings, BOMs and empty deletions exact.
const webRecovery=(()=>{
  const limit=32*1024*1024,format='rillmark-edits-1';
  async function checksum(bytes){
    if(!globalThis.crypto?.subtle)throw Error('当前环境无法校验备份，请在安全的浏览器环境中打开');
    const result=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(result),n=>n.toString(16).padStart(2,'0')).join('');
  }
  function validate(entry,previous,size){
    if(!entry||!Number.isSafeInteger(entry.page)||entry.page<=previous||entry.page>=Math.ceil(size/PAGE)||
      typeof entry.original!=='string'||!entry.original.length||entry.original.length>PAGE+3||
      typeof entry.text!=='string'||entry.original===entry.text)throw Error('备份中的区段无效');
    if(/[\ud800-\udfff]/u.test(entry.text)||/[\ud800-\udfff]/u.test(entry.original))
      throw Error('备份含不完整的 Unicode 字符');
  }
  async function encode(size,entries){
    if(!Number.isSafeInteger(size)||size<=LIMIT)throw Error('原文长度无效');
    if(!entries.length)throw Error('没有需要备份的修改');
    const full=()=>Error('修改区段备份超过 32 MiB，请下载整篇文稿');
    const parts=[];
    let length=0,last=-1;
    function add(record){
      const part=new Blob([JSON.stringify(record),'\n']);
      length+=part.size;
      if(length>limit)throw full();
      parts.push(part);
    }
    add({sourceBytes:size,count:entries.length});
    for(const entry of entries){
      validate(entry,last,size);
      const {page,original,text}=entry;
      if(text.length>limit-length)throw full();
      add({page,original,text});
      last=page;
    }
    const payload=new Blob(parts);
    const sha256=await checksum(await payload.arrayBuffer());
    return new Blob([JSON.stringify({format,sha256}),'\n',payload],{type:'application/x-ndjson'});
  }
  async function rebuild(backup,source,current=()=>true){
    const invalid=()=>Error('无法识别这份修改备份');
    const check=()=>{if(!current())throw Error('文稿已切换，停止恢复')};
    check();
    if(!Number.isSafeInteger(backup.size)||!backup.size||backup.size>limit+128)throw invalid();
    const bytes=new Uint8Array(await backup.arrayBuffer());
    check();
    if(bytes.length!==backup.size)throw Error('未能完整读取备份');
    const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
    let at=0;
    function line(max){
      const end=bytes.indexOf(10,at);
      if(end<=at||end-at>max)throw invalid();
      try{
        const json=JSON.parse(decoder.decode(bytes.subarray(at,end)));
        at=end+1;
        return json;
      }catch{throw invalid()}
    }
    const header=line(127);
    if(header?.format!==format||!(/^[0-9a-f]{64}$/).test(header.sha256))throw invalid();
    if(await checksum(bytes.subarray(at))!==header.sha256)throw Error('备份校验失败，请检查下载文件是否完整');
    check();
    const meta=line(128);
    if(!Number.isSafeInteger(meta?.sourceBytes)||meta.sourceBytes<=LIMIT||
       !Number.isSafeInteger(meta.count)||meta.count<=0||meta.count>Math.ceil(meta.sourceBytes/PAGE))throw invalid();
    if(source.size!==meta.sourceBytes)throw Error('文稿长度与备份不符，请打开保存修改前的原件');
    const edits=[];
    let previous=-1;
    for(let i=0;i<meta.count;i++){
      const entry=line(limit);
      validate(entry,previous,source.size);
      const {page,original,text}=entry;
      // Compute offsets and CR/LF seams from the actual file. No file
      // positions or boundary flags supplied by a backup are trusted.
      const data=await readWebPage(source,page);
      check();
      if(data.text!==original)throw Error('第 '+(page+1)+' 个区段原文不一致，停止恢复');
      edits.push({offset:data.offset,next:data.next,leftCR:data.leftCR,rightLF:data.rightLF,text});
      previous=page;
    }
    if(at!==bytes.length)throw invalid();
    return {count:edits.length,blob:patchedWebDocument(source,edits)};
  }
  function request(blob,name){
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    try{link.href=url;link.download=name;link.click()}
    finally{setTimeout(()=>URL.revokeObjectURL(url),30000)}
  }
  function open(){
    if(desktop||!state.large||!browserFile||composing||pageBusy||switching||$('dialog[open]'))return;
    const owner=fileInfo,box=document.createElement('dialog');
    box.id='web-recovery';
    box.setAttribute('aria-labelledby','web-recovery-heading');
    box.innerHTML='<strong id="web-recovery-heading">备份与恢复修改区段</strong>'+
      '<p>备份只包含已修改区段的原文和编辑结果，包含删除前的文字。未修改的区段仍需原件。</p>'+
      '<p id="web-recovery-name"></p>'+
      '<details><summary>从修改备份恢复副本</summary>'+
      '<p>请打开未改动的原件，再选择自己的备份。恢复副本将沿用当前文件中未修改的区段。</p>'+
      '<input type="file" accept=".rillmark-edits" aria-label="选择修改备份">'+
      '<button type="button" id="web-recovery-restore" disabled>下载恢复副本</button></details>'+
      '<p role="status"></p>'+
      '<footer><button type="button" id="web-recovery-close">关闭</button>'+
      '<button type="button" id="web-recovery-save">下载修改备份</button></footer>';
    const find=sel=>box.querySelector(sel),output=find('[role=status]');
    const save=find('#web-recovery-save'),close=find('#web-recovery-close');
    const current=()=>box.open&&owner===fileInfo&&state.large&&!pageBusy&&!switching;
    find('#web-recovery-name').textContent=state.name+' · 已修改 '+pageEdits.size+' 个区段';
    save.disabled=!pageEdits.size;
    const picker=find('input'),restore=find('#web-recovery-restore');
    let prepared,job=0;
    const canRestore=()=>current()&&!dirty&&!pageEdits.size;
    picker.disabled=!!pageEdits.size;
    if(picker.disabled)find('summary').textContent='恢复时请先打开一份未编辑的原件';
    picker.onchange=async()=>{
      const id=++job,file=picker.files[0];
      const valid=()=>id===job&&canRestore();
      restore.disabled=true;
      prepared=null;
      if(!file||!valid())return;
      output.textContent='正在核对原文…';
      try{
        const result=await rebuild(file,browserFile,valid);
        if(!valid())return;
        prepared=result.blob;
        restore.disabled=false;
        output.textContent='已核对 '+result.count+' 个区段。未核对其余文字，请确认打开的是原件。';
      }catch(error){if(valid())output.textContent=error.message}
    };
    restore.onclick=()=>{
      if(!canRestore()||!prepared)return;
      request(prepared,state.name.replace(/\.[^.]+$/,'')+'-恢复副本.md');
      output.textContent='已请求下载恢复副本，请打开并核对内容。当前文稿未改动。';
    };
    close.onclick=()=>box.close();
    box.onclose=()=>box.remove();
    save.onclick=async()=>{
      if(!current()||save.disabled)return;
      save.disabled=true;
      output.textContent='正在校验备份…';
      try{
        const copy=await encode(owner.size,sortedPatches());
        if(!current())return;
        request(copy,state.name.replace(/\.[^.]+$/,'')+'-修改备份.rillmark-edits');
        output.textContent='已请求下载，请核对备份。当前文稿仍未保存。';
      }catch(error){if(current())output.textContent=error.message}
      finally{save.disabled=!pageEdits.size}
    };
    document.body.append(box);box.showModal();close.focus();
  }
  return {encode,rebuild,open};
})();
