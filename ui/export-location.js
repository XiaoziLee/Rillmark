// Only window-local preferences and opaque selection IDs cross the bridge.
// Neither the document nor the renderer can supply a filesystem destination.
const exportLocation=(()=>{
  let serial=0,dialog,pending;
  hooks.start.push(()=>resetHooks.push(()=>dialog?.close()));
  function receive(info) {
    if (info.id!==pending?.id||!dialog?.open) return;
    const finish=pending.finish;
    pending=null;
    finish(info);
  }
  function edit() {
    if (!desktop||pendingSave||switching||pageBusy||composing||document.querySelector('dialog[open]')) return;
    dialog?.remove();
    const box=dialog=document.createElement('dialog');
    box.className='export-settings';
    box.id='export-location-settings';
    box.setAttribute('aria-labelledby','export-location-title');
    box.innerHTML=`<form><h3 id="export-location-title">导出位置与结果</h3>
      <label>在此窗口中，保存对话框从这里打开
        <select name="mode"><option value="auto">系统默认</option>
          <option value="beside">当前文稿所在目录</option><option value="folder">指定文件夹</option>
        </select>
      </label>
      <div class="export-section"><span class="location-name"></span>
        <button type="button" name="choose">选择文件夹…</button>
      </div>
      <label class="export-check"><input type="checkbox" name="repeat">再次导出同一格式时，询问是否替换上次结果</label>
      <p>首次导出需选择文件。替换仅适用于当前普通文稿的两种 HTML 和整篇图片。更改位置后需重新选择。打印位置由系统决定。</p>
      <div class="export-section"><strong>当前文稿上次导出</strong></div>
      <span class="location-result"></span>
      <div class="export-row">
        <button type="button" name="reveal">显示所在位置</button>
        <button type="button" name="launch">用默认应用打开</button>
      </div>
      <p role="status"></p>
      <div class="export-actions"><button type="button" name="cancel">取消</button>
      <button type="submit">应用设置</button></div></form>`;
    const form=box.querySelector('form');
    const {mode,repeat,choose,cancel,launch,reveal}=form.elements;
    const folder=box.querySelector('.location-name'),result=box.querySelector('.location-result');
    const status=box.querySelector('[role=status]'),apply=box.querySelector('[type=submit]');
    let ready=false,candidate,last;
    function refresh() {
      const busy=!!pending||!ready;
      mode.disabled=repeat.disabled=choose.disabled=busy;
      reveal.disabled=launch.disabled=busy||!last;
      apply.disabled=busy||(mode.value==='folder'&&!candidate);
      folder.textContent=candidate?.name||'尚未指定';
      result.textContent=last?.name||'暂无记录';
    }
    function request(action,values,done) {
      if (!box.open||pending||dialog!==box) return;
      const id=++serial;
      const timer=setTimeout(()=>receive({id,message:'未收到答复，请关闭后重试。'}),action==='choose'?180000:10000);
      pending={id,timer,finish:info=>{
        clearTimeout(timer);
        status.textContent=info.message||'';
        if (!info.message&&!info.cancelled) done(info);
        refresh();
      }};
      status.textContent=action==='choose'?'请在系统窗口选择文件夹…':'';
      refresh();
      try {send('exportLocation',{id,action,...values});}
      catch {receive({id,message:'无法发送请求，请关闭后重试。'});}
    }
    mode.onchange=refresh;
    choose.onclick=()=>request('choose',{},info=>{
      candidate=info.folder;
      mode.value='folder';
    });
    cancel.onclick=()=>box.close();
    for (const item of [reveal,launch]) item.onclick=()=>{
      if (last) request(item.name,{receipt:last.id},()=>box.close());
    };
    form.onsubmit=e=>{
      e.preventDefault();
      if (!apply.disabled) request('apply',{mode:mode.value,repeat:repeat.checked,
        ...(mode.value==='folder'?{ticket:candidate.id}:{})},()=>box.close());
    };
    box.onclose=()=>{
      box.remove();
      if (dialog===box) {
        clearTimeout(pending?.timer);
        pending=dialog=null;
      }
    };
    clearTimeout(pending?.timer);
    pending=null;
    document.body.append(box);
    box.showModal();
    request('read',{},info=>{
      ready=true;
      mode.value=info.mode;
      repeat.checked=!!info.repeat;
      candidate=info.folder;
      last=info.last;
    });
  }
  return {edit,receive};
})();
