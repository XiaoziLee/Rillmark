// The native window owns the file picker, trust prompt and chosen executable.
// No JS state, preset or document can provide a path.
const pandocTool=(()=>{
  let serial=0,dialog,pending;
  hooks.start.push(()=>resetHooks.push(()=>dialog?.close()));
  function receive(info) {
    if (!pending||pending.id!==info.id||!dialog?.open) return;
    const {timer,finish}=pending;
    pending=null;
    clearTimeout(timer);
    finish(info);
  }
  function edit() {
    if (!desktop||pendingSave||switching||pageBusy||composing||document.querySelector('dialog[open]')) return;
    clearTimeout(pending?.timer);
    pending=null;
    dialog?.remove();
    const box=dialog=document.createElement('dialog');
    box.id='pandoc-tool-settings';
    box.className='export-settings';
    box.setAttribute('aria-labelledby','pandoc-tool-title');
    box.innerHTML=`<form method="dialog">
      <h3 id="pandoc-tool-title">Pandoc 安装位置</h3>
      <strong></strong>
      <p>默认从系统常用位置查找。若安装在其他目录，请选择可信的 pandoc 程序（Windows 为 pandoc.exe），并在系统窗口中确认。</p>
      <p>仅在手动导入或导出时运行。关闭此窗口后恢复自动查找。</p>
      <p role="status"></p>
      <div class="export-actions"><button type="button" name="automatic">恢复自动查找</button>
        <button type="button" name="choose">选择程序…</button><button type="submit">完成</button></div>
      </form>`;
    const {automatic,choose}=box.querySelector('form').elements;
    const label=box.querySelector('strong'),status=box.querySelector('[role=status]');
    let custom=false;
    function request(action) {
      if (pending||dialog!==box||!box.open) return;
      const id=++serial;
      automatic.disabled=choose.disabled=true;
      status.textContent=action==='choose'?'请在系统窗口选择并确认程序…':'正在检查安装位置…';
      const timer=setTimeout(()=>receive({id,message:'未收到答复，请重试。'}),action==='choose'?180000:10000);
      pending={id,timer,finish:info=>{
        if (typeof info.custom==='boolean') {
          custom=info.custom;
          label.textContent=custom?(info.available?'使用已确认的程序':'所选程序已变化或被移走，请重新选择')
            :(info.available?'自动查找 · 已找到 Pandoc':'自动查找 · 未找到 Pandoc');
        }
        status.textContent=info.message||(info.cancelled?'已取消，安装位置未更改。':'');
        automatic.disabled=!custom;
        choose.disabled=false;
      }};
      try {send('pandocTool',{id,action});}
      catch {receive({id,message:'无法发送请求，请关闭后重试。'});}
    }
    choose.onclick=()=>request('choose');
    automatic.onclick=()=>request('reset');
    box.onclose=()=>{
      box.remove();
      if (dialog===box) {
        clearTimeout(pending?.timer);
        pending=dialog=null;
      }
    };
    document.body.append(box);
    box.showModal();
    request('read');
  }
  return {edit,receive};
})();
