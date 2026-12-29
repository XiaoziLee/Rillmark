// Insertion owns only its proposed Markdown change. Once bytes have gone to
// the host, cancelling must not claim to remove a disk file or remote object.
const imageTransfer=(()=>{
  let pending;
  function begin(publish,total){
    if(pending)throw Error('请等待当前图片操作，或先停止插入');
    const panel=document.createElement('aside');
    panel.id='picture-transfer';
    panel.innerHTML='<span role="status"></span><button type="button">停止插入</button>';
    const output=panel.querySelector('span'),button=panel.querySelector('button');
    let decide;
    const job=pending={
      publish,started:false,
      update(index){
        job.started=index>0;
        const action=index?(publish?'正在上传':'正在复制'):'准备插入';
        output.textContent=action+'图片 '+(index||1)+' / '+total;
      },
      get current(){return pending===job},
      partial(count,reason){
        if(!job.current||count<1||count>=total)return false;
        const action=publish?'上传':'复制';
        output.textContent='已'+action+' '+count+' / '+total+' 张，后续'+action+'已停止。'+reason+
          (publish?'':' 不插入或撤销正文都会保留磁盘副本。');
        panel.classList.add('partial');
        button.textContent='不插入';
        const accept=document.createElement('button');
        accept.type='button';accept.id=publish?'insert-uploaded':'insert-copied';
        accept.textContent='插入已'+action+'的 '+count+' 张';
        accept.onmousedown=e=>e.preventDefault();
        panel.append(accept);
        return new Promise(resolve=>{
          decide=resolve;
          accept.onclick=()=>{
            if(!job.current||!decide)return;
            accept.disabled=true;decide(true);decide=null;
          };
        });
      },
      finish(){
        decide?.(false);decide=null;
        if(pending===job)pending=null;
        panel.remove();
      }
    };
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{if(job.current)stop()};
    job.update(0);
    document.body.insertBefore(panel,$('#toast'));
    return job;
  }
  function stop(silent=false){
    const job=pending;
    if(!job)return;
    job.finish();
    if(silent)return;
    const sideEffect=job.publish?'已提交给图床的图片可能已上传':'已提交写入的副本可能保留在磁盘上';
    notify('已停止插入图片'+(job.started?' · '+sideEffect:''));
  }
  function cancel(event){
    if(!pending||event.defaultPrevented||!event.cancelable||composing||event.isComposing||
       document.querySelector('dialog[open]')||event.target!==document.body&&
       !paper.contains(event.target)&&!event.target.closest?.('#picture-transfer'))return;
    if(event.type==='beforeinput'?event.inputType!=='historyUndo':
       event.key!=='Escape'&&!(event.key?.toLowerCase()==='z'&&(event.metaKey||event.ctrlKey)&&!event.altKey&&!event.shiftKey))return;
    event.preventDefault();event.stopImmediatePropagation();stop();
  }
  window.addEventListener('keydown',cancel,true);
  window.addEventListener('beforeinput',cancel,true);
  // New typing invalidates the proposed insertion, even after an undo
  // brings the document back to exactly the same string.
  hooks.changes.push(()=>stop());
  return {begin,stop,disableUploads(){if(pending?.publish)stop()}};
})();
