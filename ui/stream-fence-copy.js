// Resolve the scanner's exact opener. A backwards search for a matching
// marker could copy a neighbouring block or an example inside this one.
const streamCodeCopy=(()=>{
  const max=2*1024*1024;
  const stale='代码范围已变化，请重新选择代码块';
  const limit='整块代码过长，请使用「复制此段」或缩小选区';
  const unclosed='未找到闭合围栏，未复制代码';
  let pending,revision=0;
  function reject(){throw Error(stale)}
  async function locate(block,store,check){
    const origin=block.literal.codeOrigin;
    if(!origin.carried)return store.point(origin.blockStart);
    const head=store.pieces[0].page;
    const here=flow.cachedContext(head)??await flow.readContext(head);
    check();
    if(here?.blockKind!=='code'||here.fence?.[0]!==origin.marker||
        here.fenceLength!==origin.width||!Number.isSafeInteger(here.blockPage)||
        here.blockPage<0||here.blockPage>=head)reject();
    const page=here.blockPage;
    const base=page?flow.cachedContext(page)??await flow.readContext(page):{line:1};
    check();
    if(!base||here.blockLine<base.line||here.blockLine===base.line&&base.continued)reject();
    return {page,line:here.blockLine-base.line};
  }
  function offset(text,origin){
    let start=origin.offset;
    if(origin.line!=null){
      start=0;
      for(let i=0;i<origin.line;i++){
        start=text.indexOf('\n',start)+1;
        if(!start)reject();
      }
    }
    if(!Number.isSafeInteger(start)||start<0||start>text.length||start&&text[start-1]!=='\n')reject();
    return start;
  }
  // Each chunk ends on a UTF-8 and CRLF boundary. Retain incomplete
  // physical lines until the following chunk or EOF proves their extent.
  async function collect({origin,anchor,marker,width,total,read,check,progress}){
    if(origin.page>anchor.page||width<3||!Number.isSafeInteger(width))reject();
    let buffer='',cursor=0,body=-1,hit=-1,lines=0;
    for(let page=origin.page;page<total;page++){
      if(page-origin.page>=128)throw Error(limit);
      check();
      const text=await read(page);
      check();
      const start=page===origin.page?offset(text,origin):0;
      if(page===anchor.page){
        if(anchor.offset<start||anchor.offset>text.length)reject();
        hit=buffer.length+anchor.offset-start;
      }
      buffer+=text.slice(start,max+8194+1-buffer.length+start);
      const eof=page===total-1&&buffer.length<=max+8194;
      while(cursor<buffer.length){
        const end=buffer.indexOf('\n',cursor);
        if(end<0&&!eof)break;
        const line=buffer.slice(cursor,end<0?buffer.length:end);
        if(body<0){
          if(line.length>4096)throw Error(limit);
          const opening=/^ {0,3}(\x60{3,}|~{3,})/.exec(line);
          if(!opening||opening[1][0]!==marker||opening[1].length!==width)reject();
          if(end<0)throw Error(unclosed);
          body=end+1;
        }else{
          const closing=/^ {0,3}(\x60{3,}|~{3,})[ \t]*$/.exec(line);
          if(closing&&closing[1][0]===marker&&closing[1].length>=width){
            if(hit<0||hit>cursor)reject();
            const code=buffer.slice(body,Math.max(body,cursor-1));
            if(!code)throw Error('代码块为空');
            if(code.length>max)throw Error(limit);
            return {code,lines};
          }
          lines++;
        }
        cursor=end<0?buffer.length:end+1;
      }
      if(buffer.length>max+8194||body<0&&buffer.length>4096)throw Error(limit);
      if(eof)throw Error(unclosed);
      progress(page-origin.page+1);
      if((page-origin.page)%4===3)await new Promise(resolve=>setTimeout(resolve,0));
    }
    throw Error(unclosed);
  }
  async function open(block){
    if(pending||pageBusy||switching||composing||!flow.store||!block.node.isConnected)return;
    if(flow.reading||pendingSave!==null)return notify('文稿正在读取或保存，请稍后重试');
    const store=flow.store,source=state.text,epoch=revision,owner=fileInfo;
    const anchor=store.point(block.start);
    const {marker,width}=block.literal.codeOrigin;
    const dialog=document.createElement('dialog');
    dialog.id='stream-code-copy';dialog.setAttribute('aria-labelledby','stream-code-title');
    dialog.innerHTML='<strong id="stream-code-title">复制整块代码</strong>'+
      '<output aria-live="polite">正在核对围栏…</output>'+
      '<div><button type="button" autofocus>取消</button><button type="button" disabled>复制</button></div>';
    const [cancel,accept]=dialog.querySelectorAll('button'),status=dialog.querySelector('output');
    const check=()=>{
      if(pending!==close||!dialog.open||revision!==epoch||owner!==fileInfo||
         flow.store!==store||state.text!==source||!pageBusy||switching||composing||pendingSave!==null)reject();
    };
    function close(){
      if(pending!==close)return;
      pending=null;
      dialog.close();dialog.remove();
      if(flow.store===store&&pageBusy)lockPage(false);
    }
    pending=close;
    cancel.onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close()};
    dialog.onkeydown=e=>e.stopPropagation();
    document.body.append(dialog);dialog.showModal();lockPage(true);
    try{
      const origin=await locate(block,store,check);
      const read=async page=>{
        if(!state.large)return source;
        const [record]=await store.fetch(page,1);
        const edit=pageEdits.get(page);
        if(record.page!==page||edit&&record.text!==edit.original)reject();
        return pagePlain(edit?.text??record.text,page);
      };
      const progress=n=>{status.textContent='已读取 '+n+' 个区段，可随时取消'};
      const {code,lines}=await collect({origin,anchor,marker,width,total:store.total,read,check,progress});
      check();
      status.textContent='共 '+lines+' 行，不含围栏标记。';
      accept.disabled=false;
      // Clipboard access requires a fresh gesture after asynchronous reads.
      accept.onclick=()=>{
        try{check()}catch{close();return notify(stale)}
        close();copyAs('markdown',code);
      };
    }catch(error){
      if(pending!==close)return;
      status.textContent=error.message;
      cancel.textContent='返回';accept.hidden=true;
    }
  }
  hooks.start.push(()=>{
    pageChanged.push(()=>revision++);
    pageReset.push(()=>{revision++;pending?.()});
  });
  return {open,collect};
})();
