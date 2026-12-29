// Desktop only. A literal file path or command in a document must never
// initiate a job. The native adapter accepts raster bytes and a numeric id.
const imageHost=(()=>{
  let seq=0,pending,policy=false,option;
  const enabled=()=>desktop&&!switching&&!state.readOnly&&!pageBusy&&!composing&&pendingSave===null;
  function receive(info){
    if(!pending||pending.id!==info.id)return;
    const {resolve,reject,timer}=pending;
    clearTimeout(timer);pending=null;
    if(info.message)reject(Error(info.message));else resolve(info);
  }
  function submit(data){
    if(pending||!enabled())return Promise.reject(Error('请等待当前操作结束'));
    const id=++seq;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>receive({id,message:'上传器未响应，未更新文稿'}),52000);
      pending={id,resolve,reject,timer};
      try{send('uploadImage',data?{id,data}:{id,check:true})}
      catch{receive({id,message:'无法启动上传器'})}
    });
  }
  function link(source,url){
    const path=imageDestination(url||'');
    if(!path||!/^https?:\/\//i.test(path))throw Error('未收到有效图片地址');
    const ref=/^(!\[(?:\\.|[^\]\\\n])*\]\([ \t]*)(<[^<>]*>|[^\s)]+)/.exec(source);
    if(!ref)throw Error('无法更新图片引用');
    const next=ref[1]+path+source.slice(ref[0].length);
    const ranges=call({op:'imageRanges',text:next,inline:false});
    if(ranges.length!==1||ranges[0][0]!==0||ranges[0][1]!==next.length)
      throw Error('该引用需手动更新');
    return next;
  }
  function confirmJob(message,submitLabel,run,files=[]){
    if(!enabled()||pending)return notify('请等待当前操作结束');
    const box=document.createElement('dialog');box.id='image-host';
    box.setAttribute('aria-label','PicGo-Core 图床');
    box.innerHTML='<strong>PicGo-Core 图床</strong><p></p><small>图片会发到本机 PicGo-Core 配置的图床，可能公开可见。撤销文稿更改不会删除远程图片。</small><output></output><div><button>取消</button><button></button></div>';
    box.querySelector('p').textContent=message;
    const [cancel,go]=box.querySelectorAll('button'),status=box.querySelector('output');
    if(files.length){
      const list=document.createElement('ul');
      for(const file of files){
        const item=document.createElement('li');
        item.textContent=file;list.append(item);
      }
      status.before(list);
    }
    go.textContent=submitLabel;
    const source=state.text,owner=fileInfo,id=documentId;
    const current=()=>box.open&&source===state.text&&owner===fileInfo&&id===documentId&&enabled();
    const close=()=>{box.close();box.remove()};
    box.oncancel=e=>{e.preventDefault();close()};
    cancel.onclick=close;
    go.onclick=async()=>{
      if(!current())return close();
      go.disabled=true;cancel.textContent='停止后续操作';
      status.textContent='正在处理…';
      try{
        const commit=await run(current,status);
        if(!current()){
          if(box.open){close();notify('文稿已改变，未替换引用')}
          return;
        }
        close();commit();
      }catch(e){
        if(box.open){status.textContent=e.message;cancel.textContent='关闭'}
      }
    };
    document.body.append(box);box.showModal();cancel.focus();
  }
  function single(row,dialog,src,raw,start,valid){
    if(!desktop||!raw.startsWith('!['))return;
    const button=document.createElement('button');button.type='button';button.textContent='上传图片…';button.id='image-publish';
    row.append(button);
    button.onclick=()=>confirmJob('只上传所选图片，替换这一处引用。','上传并替换',async current=>{
      if(!valid())throw Error('图片已变化');
      const {url}=await submit(src);
      const next=link(raw,url);
      if(!current()||!valid())throw Error('文稿已变化，未更新引用');
      return ()=>{
        dialog.close();replaceRange(start,start+raw.length,next);state.caret=start;draw();
        notify('已上传并替换一处引用');
      };
    });
  }
  function batch(){
    if(!enabled())return;
    if(state.large||fileInfo.recovered)return notify('请在普通文稿中上传本文图片');
    const source=state.text;
    let items,skipped;
    try{({items,skipped}=pictureReferences(source))}
    catch(error){return notify(error.message)}
    for(const item of items){
      const markdown=item.refs.filter(ref=>ref.raw.startsWith('!['));
      skipped+=item.refs.length-markdown.length;
      item.refs=markdown;
    }
    items=items.filter(item=>item.refs.length);
    if(!items.length)return notify('没有可上传的本地 Markdown 图片');
    const names=items.map(item=>(item.path.startsWith('data:')?'嵌入图片 · '+item.label.slice(0,80):item.path)+' · '+item.refs.length+' 处');
    confirmJob('上传以下 '+items.length+' 张图片。跳过 '+skipped+' 处外部或不支持的引用。只替换成功项，可一次撤销。','上传并替换',async(current,status)=>{
      let sent=0,failed=0,size=0;
      const edits=[];
      for(const item of items){
        if(!current())return;
        status.textContent='正在处理 '+(sent+failed+1)+' / '+items.length;
        try{
          const data=await imageView.resolve(item.path);
          if(!current())return;
          if(size+data.length>32*1024*1024)throw Error('批量图片超限');
          size+=data.length;
          const {url}=await submit(data);
          if(!current())return;
          edits.push(...item.refs.map(ref=>({...ref,text:link(ref.raw,url)})));
          sent++;
        }catch{failed++}
      }
      if(!edits.length)throw Error('未能替换图片。请检查本地图片、大小和图床设置。');
      let next='',at=0;
      edits.sort((a,b)=>a.start-b.start);
      for(const edit of edits){
        next+=source.slice(at,edit.start)+edit.text;at=edit.end;
      }
      next+=source.slice(at);
      if(new Blob([next]).size+4>LIMIT)throw Error('正文将超过 2 MiB，图片已上传，未改动正文。');
      return ()=>{
        replaceRange(0,source.length,next);state.caret=edits[0].start;draw();
        notify('已上传 '+sent+' 张，更新 '+edits.length+' 处引用，未完成 '+failed+' 张');
      };
    },names);
  }
  function mount(row){
    const control=(id,title,fn)=>{
      const btn=document.createElement('button');btn.type='button';btn.id=id;btn.textContent=title;
      btn.onclick=fn;row.append(btn);return btn;
    };
    control('check-image-host','检查 PicGo-Core',async()=>{
      try{
        const result=await submit();
        notify('PicGo-Core '+result.version+' · 仅检查版本，未上传图片');
      }catch(e){notify(e.message)}
    });
    control('publish-images','上传本文图片…',batch);
    option=control('enable-image-host','插入时上传…',()=>{
      if(policy)return change(false);
      confirmJob('仅对当前打开的文稿生效。此后选取、粘贴或拖入的新图片将自动上传，优先于本地复制。','为本文开启',async()=>()=>change(true));
    });
    change(false);
    resetHooks.push(()=>change(false));
  }
  function change(on){
    if(policy&&!on)imageTransfer.disableUploads();
    policy=on;
    option.setAttribute('aria-pressed',String(on));
    option.textContent=on?'关闭本文自动上传':'插入时上传…';
    document.body.classList.toggle('image-host-active',on);
  }
  async function inserted(ref){
    if(!policy)throw Error('上传已关闭');
    const data=ref.slice(ref.indexOf('](data:image/')+2,-1);
    if(!data.startsWith('data:image/'))throw Error('图片格式无效');
    const info=await submit(data);
    return link(ref,info.url);
  }
  return {mount,single,receive,inserted,disable:()=>change(false),get active(){return policy}};
})();
