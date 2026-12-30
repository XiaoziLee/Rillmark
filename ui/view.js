hooks.start.push(() => {
  const trigger = button('header nav:last-child','视图','调整写作视图',toggleMenu,'view');
  $('#source').before(trigger);
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.setAttribute('aria-expanded','false');
  const panel = document.createElement('div');
  panel.id = 'view-panel';
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','写作视图');
  const modes = [];
  const heldControls = new Set();
  let previous, resume, wasRaw, wasLarge;

  function close(restore = false) {
    if (!panel.isConnected) return;
    preferences.restore();
    panel.remove();
    trigger.setAttribute('aria-expanded','false');
    if (restore) (previous?.isConnected ? previous : active?.field??trigger).focus({preventScroll:true});
    previous = null;
  }

  function toggleMenu() {
    if (trigger.disabled) return;
    if (panel.isConnected) return close(true);
    previous = document.activeElement === document.body ? trigger : document.activeElement;
    windowScreen.refresh();
    topBar.refresh();statusBar.refresh();
    document.body.append(panel);
    trigger.setAttribute('aria-expanded','true');
    panel.querySelector('button:enabled').focus({preventScroll:true});
  }

  function addMode(id,label,shortcut) {
    const item = document.createElement('button');
    item.type = 'button';
    item.id = id;
    item.textContent = label;
    item.setAttribute('aria-pressed','false');
    const key = document.createElement('kbd');
    key.textContent = shortcut;
    key.setAttribute('aria-hidden','true');
    item.append(key);
    panel.append(item);
    const mode = {id,label,item,shortcut,enabled:false};
    modes.push(mode);
    item.onclick = () => toggleMode(mode);
    return mode;
  }

  function refresh() {
    wasRaw = state.raw;
    wasLarge = state.large;
    trigger.hidden = false;
    // A dense document can fall back to source during the first locked draw.
    // Keep the menu reachable so the user can always leave read-only mode.
    trigger.disabled = state.raw && !state.readOnly;
    trigger.textContent = state.readOnly ? '只读' : '视图';
    trigger.title = state.readOnly ? '当前文档只读，打开视图菜单恢复编辑' :
      state.raw ? '请切回排版视图后使用' : '调整写作视图';
    // Preserve any control that was already disabled by its own feature.
    if (state.readOnly && !lock.enabled) {
      for (const control of document.querySelectorAll('#tools :is(button,select,input):enabled')) {
        heldControls.add(control);
        control.disabled = true;
      }
    } else if (!state.readOnly && lock.enabled) {
      for (const control of heldControls) control.disabled = false;
      heldControls.clear();
    }
    $('#source').disabled = state.readOnly;
    if (trigger.disabled) close();
    lock.enabled = state.readOnly;
    lock.item.firstChild.textContent = state.readOnly ? '恢复编辑' : '只读模式';
    trigger.classList.toggle('enabled', !trigger.disabled && modes.some(m => m.enabled));
    for (const mode of modes) {
      mode.item.disabled = state.readOnly && mode !== lock;
      mode.item.setAttribute('aria-pressed',String(mode.enabled));
      paper.classList.toggle(mode.id, !trigger.disabled && !mode.item.disabled && mode.enabled);
    }
  }

  function toggleReadOnly() {
    if(composing||pageBusy||switching)return;
    // Redrawing the locked paper removes the temporary selection field.
    // Its pending replacement (and a deferred Save) still belongs to it.
    if(streamInput.pending){
      $('#stream-selection')?.focus({preventScroll:true});
      return notify('请等待选区输入完成再切换只读，或按 Esc 取消输入');
    }
    // Leave the search overlay on its own path: it owns a temporary source
    // textarea and possibly a saved block selection from before the search.
    if ($('#find-panel')) $('#find-button').click();
    if (!state.readOnly) {
      markCaret();
      // A table edit may have shortened the block since it was activated.
      // Resume at its stable start, using the original cell coordinates.
      const cell = active?.node.querySelector('.grid-editor :is(input,textarea.mac-grid-lines):focus');
      const fragment=streamGridPath.capture();
      if(fragment)state.caret=flow.store.local(fragment.point);
      else if (active && !active.field) state.caret = active.start;
      const start = state.caret;
      const end = active?.field ? active.start + active.field.selectionEnd : start;
      const grid = cell ? {row:+cell.dataset.row, col:+cell.dataset.col} : {};
      // Window-local UTF-16 offsets can repeat in distant parts of a
      // continuous document. Remember both edges in file coordinates.
      const span=state.large&&flow.store&&{from:flow.store.point(start),to:flow.store.point(end)};
      resume = {start, end, editing:!!active, grid, fragment, span};
    }
    state.readOnly = !state.readOnly;
    status();
    if (state.readOnly) {
      draw();
      notify(state.large?'当前文档只读，仍可复制和查找':'当前文档只读，仍可复制、查找和导出');
    } else {
      const {start,end,editing,grid,fragment,span} = resume;
      resume = null;
      const same = state.caret === start && (!span ||
        flow.store?.local(span.from)===start && flow.store?.local(span.to)===end);
      if(fragment){
        // A reading-mode jump may have replaced this window entirely.
        // Do not pull it back to an old, now off-screen cell.
        const shown=flow.store?.local(fragment.point);
        const present=same&&shown===start&&blocks.some(b=>b.gridPart&&b.start<=shown&&shown<b.end);
        draw();
        if(present)void streamGridPath.restore(fragment);
      }else if (state.raw || editing) draw(state.caret, same ? end : state.caret, same ? {still:true,...grid} : {});
      else draw();
      scheduleCenter();
    }
  }

  function toggleMode(mode) {
    if (trigger.disabled || mode.item.disabled) return;
    close(true);
    if (mode === lock) return toggleReadOnly();
    const anchor = active?.node;
    const top = anchor?.getBoundingClientRect().top;
    placedByPointer=false;
    mode.enabled = !mode.enabled;
    refresh();
    // When invoked from the reading surface, focus the first visible block.
    // A live textarea and its current selection are never replaced here.
    if (mode.enabled && !active && blocks.length) {
      const edge = scrollPane.getBoundingClientRect().top;
      const target = blocks.find(b => b.node.getBoundingClientRect().bottom > edge) || blocks.at(-1);
      draw(target.start,target.start,{still:true});
    }
    if (mode.id === 'typewriter-mode' && !mode.enabled && anchor?.isConnected) {
      scrollPane.scrollTop += anchor.getBoundingClientRect().top - top;
    }
    scheduleCenter();
  }

  addMode('focus-mode','专注模式','F8');
  addMode('typewriter-mode','打字机模式','F9');
  const lock = addMode('readonly-mode','只读模式','');
  lock.item.title = '仅当前文档，打开其他文件后自动解除';
  const mouse=document.createElement('button');
  mouse.id='typewriter-pointer';
  mouse.textContent='点选时也居中';
  mouse.title='打字机模式下，用鼠标点选或拖选后也将光标居中';
  let centerPointer=true,placedByPointer=false;
  try{centerPointer=localStorage.getItem('rillmark.centerPointer')!=='0'}catch{}
  mouse.setAttribute('aria-pressed',String(centerPointer));
  mouse.onclick=()=>{
    centerPointer=!centerPointer;
    mouse.setAttribute('aria-pressed',String(centerPointer));
    try{localStorage.setItem('rillmark.centerPointer',centerPointer?'1':'0')}catch{}
    placedByPointer=false;
    close(true);
    if(centerPointer)scheduleCenter();
  };
  panel.append(mouse);
  windowScreen.attach(panel,()=>close(true));
  windowPin.attach(panel,()=>close(true));
  topBar.attach(panel,()=>close(true));
  statusBar.attach(panel,()=>close(true));
  addThemeControls(panel,()=>close(true));
  documentZoom.mount(panel);
  macSurface.bind?.(panel);
  spellingPanel(panel);
  desktopAutoSave.mount(panel);
  newDocumentEnding.mount(panel);
  shortcutEditor.attach(panel,()=>close(true));
  syntaxPanel(panel);
  pairPanel(panel);
  macInlineTab.panel(panel);
  window.addSelectionToggle(panel);
  window.addClipboardPreference(panel);

  const guide=document.createElement('button');
  guide.type='button';guide.id='guide-open';guide.innerHTML='帮助与示例…<kbd>F1</kbd>';
  guide.onclick=()=>{close(true);editorGuide.open()};
  const edge=panel.querySelector('#hide-statusbar')??mouse;
  edge.after(guide);
  const preferences=preferencesDialog(panel,close);
  window.openPreferences=()=>{
    if(trigger.disabled||composing||switching||pageBusy||$('dialog[open]'))return;
    if(!panel.isConnected)toggleMenu();
    preferences.show();
  };
  let frame, selecting = false;
  function scheduleCenter() {
    if (frame || !paper.classList.contains('typewriter-mode')) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const field = document.activeElement;
      if (state.raw || composing || selecting || placedByPointer ||
          !paper.classList.contains('typewriter-mode') || !active?.node?.contains(field) ||
          !field.matches('textarea,input[type=text],.image-editor input')) return;
      const view = scrollPane.getBoundingClientRect();
      const delta = caretY(field) - view.top - view.height/2;
      if (Math.abs(delta) > 1) scrollPane.scrollTop += delta;
    });
  }
  paper.addEventListener('pointerdown', () => {
    selecting=true;
    placedByPointer=!centerPointer&&paper.classList.contains('typewriter-mode');
  },true);
  function resumeTyping(){placedByPointer=false;scheduleCenter()}
  for(const name of ['keydown','beforeinput','input','compositionend'])paper.addEventListener(name,resumeTyping,true);
  function endSelection() {
    if (!selecting) return;
    selecting = false;
    scheduleCenter();
  }
  document.addEventListener('pointerup',endSelection,true);
  document.addEventListener('pointercancel',endSelection,true);
  window.addEventListener('blur',endSelection);
  for (const name of ['focusin','keyup','click']) {
    paper.addEventListener(name,scheduleCenter);
  }
  hooks.update.push(scheduleCenter);
  document.addEventListener('selectionchange',scheduleCenter);
  window.addEventListener('resize',scheduleCenter);
  hooks.key.push((event,key,mod) => {
    if(mod&&!event.altKey&&!event.shiftKey&&(key===','||event.code==='Comma')&&!trigger.disabled){
      event.preventDefault();
      if(!event.repeat)window.openPreferences();
      return true;
    }
    // WebKit can leave focus on the body after clicking a panel button.
    if (panel.isConnected && key==='escape' && event.target===document.body) {
      event.preventDefault();
      close(true);
      return true;
    }
    if (state.readOnly && !state.raw && mod && key === 'a' &&
        !event.target.closest('dialog,input,textarea,[role=dialog]')) {
      event.preventDefault();
      getSelection().selectAllChildren(paper);
      return true;
    }
    if (state.raw || mod || event.altKey || event.shiftKey ||
        event.target.closest('dialog')) return false;
    const mode = modes.find(m => m.shortcut.toLowerCase() === key);
    if (!mode) return false;
    event.preventDefault();
    if (!event.repeat) toggleMode(mode);
    return true;
  });

  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.target.matches('select')) return;
    const row = e.target.closest('.theme-options');
    const horizontal = row && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
    if (horizontal || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const available = Array.from((horizontal ? row : panel).querySelectorAll('button:enabled,select:enabled'));
      const index = available.indexOf(e.target);
      const n = available.length;
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      available[(index+n+step)%n].focus();
    }
  });
  function outside(e) {
    if(preferences.active())return;
    if (!trigger.contains(e.target) && !panel.contains(e.target)) close();
  }
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('focusin',outside);
  hooks.status.push(() => {
    if (state.raw !== wasRaw || state.large !== wasLarge || state.readOnly !== lock.enabled) refresh();
  });
  resetHooks.push(() => {
    close();
    placedByPointer=false;
    // Successful saves and explicit reloads replace the buffer but keep
    // the user's reading mode. Any old cell or selection belongs to the
    // previous layout, possibly even a different large-file window.
    const reopened=fileInfo.reopened===true&&
      (fileInfo.reopenReadOnly===true||fileInfo.position?.readOnly===true);
    state.readOnly = reopened || (!!state.readOnly && (fileInfo.saved===true || fileInfo.reloaded===true));
    resume = state.readOnly ? {start:0,end:0,editing:false,grid:{},fragment:null} : null;
  });
  refresh();
});
