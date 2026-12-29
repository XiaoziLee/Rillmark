// The active document is searched through its live edit overlay. An unopened
// desktop document stays in Rust. No full-text index is written to disk.
function workspaceSearch(api){
  const box=document.createElement('dialog');
  box.id='folder-search';box.setAttribute('aria-label','搜索文件夹内容');
  box.innerHTML='<div><input type="search" placeholder="在文件夹中查找文字" aria-label="搜索文件夹内容" autocomplete="off" spellcheck="false">'+
    '<button id="folder-case" aria-pressed="false" aria-label="区分大小写" title="区分大小写">Aa</button>'+
    '<button id="folder-whole" aria-pressed="false" aria-label="整词" title="整词匹配">整词</button>'+
    '<button id="folder-regex" aria-pressed="false" aria-label="正则表达式" title="正则表达式">.*</button>'+
    '<button aria-label="关闭搜索">×</button></div><section role="listbox" aria-label="匹配位置"></section><output></output>';
  const input=box.querySelector('input'),list=box.querySelector('section'),note=box.querySelector('output');
  const toggled=id=>box.querySelector('#folder-'+id).getAttribute('aria-pressed')==='true';
  const options=()=>({sensitive:toggled('case'),whole:toggled('whole'),regex:toggled('regex')});
  const regexHint='正则按行识别锚点，分段预读 8 KiB，仅列出 1 至 4096 字节的匹配。';
  let ticket=0,serial=0,pending,timer,rows=[],selected=-1;
  workspaceMatches=reply=>{
    if(!pending||pending.id!==reply.id)return;
    const request=pending;pending=null;
    request.resolve(reply.failed?null:reply);
  };
  function cancel(){
    ticket++;clearTimeout(timer);
    if(pending){
      pending.resolve(null);pending=null;
      send('stopEntrySearch');
    }
  }
  function close(){
    cancel();box.close();box.remove();list.replaceChildren();rows=[];
  }
  function scanPage(query,{sensitive,whole,regex},text='',page=0,left='',value='',start=0,limit=32){
    return call({op:'folderScan',query,case_sensitive:sensitive,whole,regex,text,page,left,value,start,limit});
  }
  async function scanFile(item,query,opts,valid){
    const current=api.current(item);
    if(!current&&desktop){
      return new Promise(resolve=>{
        pending={id:++serial,resolve};
        send('searchEntry',{key:item.key,id:serial,query,...opts});
      });
    }
    if(current&&!state.large)return scanPage(query,opts,state.text);
    if(!current&&item.file.size<=LIMIT){
      const bytes=await item.file.arrayBuffer();
      const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
      if(!valid())return null;
      return scanPage(query,opts,pagePlain(raw,0));
    }
    const store=current?flow.store:null;
    const total=current?store.total:Math.ceil(item.file.size/PAGE);
    const result={hits:[],limited:false},hits=result.hits;
    const parts=[],ahead=8192;
    let size=0,left='',skip=0,last=performance.now();
    const flush=()=>{
      const {page,text}=parts.shift();
      size-=text.length;
      // Supply at least 8192 UTF-8 bytes when available. The shared Rust
      // scanner clamps this UTF-16 prefix at exactly the native byte limit.
      let look='';
      for(const part of parts){
        look+=searchHead(part.text,ahead-look.length);
        if(look.length>=ahead)break;
      }
      const found=scanPage(query,opts,text,page,left,look,skip,32-hits.length);
      result.limited||=found.limited;
      result.stopped=found.stopped;
      left=lastSearchScalar(text);
      skip=found.skip;
      for(const hit of found.hits){
        if(hit.endPage!==page){
          for(const part of parts){
            hit.endPage=part.page;
            if(hit.end<=part.text.length)break;
            hit.end-=part.text.length;
          }
        }
        hits.push(hit);
      }
    };
    for(let first=0;first<total&&valid();first+=4){
      const count=Math.min(4,total-first);
      const entries=current?await store.fetch(first,count):
        await Promise.all(Array.from({length:count},(_,j)=>readWebPage(item.file,first+j)));
      if(!valid())return null;
      for(const entry of entries){
        const page=entry.page;
        const text=pagePlain(current?pageEdits.get(page)?.text??entry.text:entry.text,page);
        if(!text)continue;
        parts.push({page,text});size+=text.length;
        while(parts.length>1&&size-parts[0].text.length>=ahead){
          flush();if(result.stopped||hits.length>=32)return result;
          if(performance.now()-last>30){
            await new Promise(resolve=>setTimeout(resolve,0));
            if(!valid())return null;
            last=performance.now();
          }
        }
      }
    }
    while(parts.length&&hits.length<32&&!result.stopped)flush();
    return result;
  }
  async function reveal(item,hit){
    const changed=()=>notify('文件内容已改变，请重新搜索');
    if(!api.current(item))return;
    const {page,start,endPage,end,matched}=hit;
    if(!state.large){
      if(page||endPage||state.text.slice(start,end)!==matched)return changed();
      draw(start,end);return;
    }
    try{
      const store=flow.store;
      const span=endPage-page+1;
      if(span<1||span>15)return notify('匹配跨越过多编辑区段，请在文稿内查找');
      const entries=await store.fetch(page,span);
      if(store!==flow.store||!api.current(item))return;
      const actual=entries.map(entry=>{
        const text=pagePlain(pageEdits.get(entry.page)?.text??entry.text,entry.page);
        return text.slice(entry.page===page?start:0,entry.page===endPage?end:undefined);
      }).join('');
      if(actual!==matched)return changed();
      if(!await flow.jump({page,offset:start},{page:endPage,offset:end}))changed();
    }catch{changed()}
  }
  function pick(row){
    if(!row||!box.open)return;
    close();api.open(row.item,()=>reveal(row.item,row.hit));
  }
  function highlight(index){
    if(!rows.length)return;
    list.children[selected]?.setAttribute('aria-selected','false');
    selected=(index+rows.length)%rows.length;
    const node=list.children[selected];
    node.setAttribute('aria-selected','true');input.setAttribute('aria-activedescendant',node.id);
    node.scrollIntoView({block:'nearest'});
  }
  function append(item,path,hit){
    const node=document.createElement('button');
    node.type='button';node.tabIndex=-1;node.title=path;
    node.id='folder-hit-'+rows.length;
    node.setAttribute('role','option');node.setAttribute('aria-selected','false');
    const label=document.createElement('small'),snippet=document.createElement('span'),mark=document.createElement('mark');
    label.textContent=path;mark.textContent=hit.matched;
    snippet.append(hit.before,mark,hit.after);node.append(label,snippet);
    const row={item,hit};rows.push(row);list.append(node);
    node.onmousedown=e=>e.preventDefault();node.onclick=()=>pick(row);
    if(selected===-1)highlight(0);
  }
  async function run(id,query){
    const valid=()=>id===ticket&&box.open;
    const queue=[{entry:api.root(),path:''}];
    let files=0,failed=0,capped=false,limited=false,stopped=0,last=performance.now();
    const opts=options();
    // Validate once before walking directories or asking the desktop
    // process to open files. Invalid patterns are not unreadable documents.
    try{scanPage(query,opts)}catch(error){note.textContent=error.message;return}
    const status=busy=>note.textContent=(busy?'正在搜索 · ':'')+files+' 个文稿 · '+rows.length+' 处'+
      (capped?' · 仅列出部分结果':'')+(failed?' · 跳过 '+failed+' 项':'')+
      (limited?' · 已跳过零宽或超长匹配':'')+(stopped?' · '+stopped+' 个文稿提前停止':'')+
      (opts.regex?' · '+regexHint:'');
    for(let i=0;i<queue.length&&valid()&&rows.length<300;i++){
      const {entry,path}=queue[i];
      const items=entry.entries??await api.children(entry);
      if(!valid())return;
      if(!items){failed++;continue}
      capped||=!!entry.truncated;
      for(const item of api.shown(items,path)){
        if(!valid())return;
        const location=path+item.name;
        if(item.folder){queue.push({entry:item,path:location+'/'});continue}
        let result;
        try{result=await scanFile(item,query,opts,valid)}catch{result=null}
        if(!valid())return;
        files++;
        if(!result)failed++;
        else{
          const {hits}=result;
          limited||=!!result.limited;
          if(result.stopped)stopped++;
          capped||=hits.length===32;
          for(const hit of hits){
            append(item,location,hit);
            if(rows.length===300){capped=true;break}
          }
        }
        if(rows.length===300)break;
        if(performance.now()-last>70){
          status(true);last=performance.now();
          await new Promise(resolve=>setTimeout(resolve,0));
        }
      }
    }
    if(valid())status(false);
  }
  function schedule(){
    cancel();selected=-1;rows=[];list.replaceChildren();input.removeAttribute('aria-activedescendant');
    const id=ticket,query=input.value;
    if(!query){note.textContent=toggled('regex')?regexHint:'查找 Markdown 源文 · 包括当前未保存的修改';return}
    if(new TextEncoder().encode(query).length>1024){note.textContent='搜索词超过 1024 字节';return}
    note.textContent='正在搜索…';
    timer=setTimeout(()=>run(id,query),180);
  }
  function open(){
    if(box.open||pageBusy||switching)return;
    if(!api.root()){api.choose();return}
    document.body.append(box);box.showModal();input.focus();input.select();schedule();
  }
  for(const option of box.querySelectorAll('[aria-pressed]'))option.onclick=()=>{
    option.setAttribute('aria-pressed',String(option.getAttribute('aria-pressed')!=='true'));
    schedule();input.focus();
  };
  input.oninput=e=>{if(!e.isComposing)schedule();else cancel()};
  input.oncompositionend=schedule;
  box.querySelector('button:last-child').onclick=close;
  box.oncancel=e=>{e.preventDefault();close()};
  box.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.target!==input)return;
    if(!['ArrowUp','ArrowDown','Enter'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='Enter')pick(rows[selected]);
    else highlight(selected+(e.key==='ArrowUp'?-1:1));
  };
  hooks.key.unshift((e,key,mod)=>{
    if(!mod||!e.shiftKey||e.altKey||key!=='f')return false;
    e.preventDefault();open();return true;
  });
  const reset=()=>{if(box.open)close()};
  resetHooks.push(reset);
  return {open,reset(){reset();input.value=''}};
}
