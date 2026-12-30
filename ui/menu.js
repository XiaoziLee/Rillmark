// Native menu choices arrive as data, including when a file picker, IME or
// confirmation is pending. Only dispatch known commands into a ready view.
function runMenu(action){
  if(desktop)executeEditorCommand(action);
}
function enableInlineMath(){
  if(state.inline)return;
  state.inline=true;$('#inline').setAttribute('aria-pressed','true');
}
function executeEditorCommand(action){
  if(action==='save'&&macSaveInput.current)return saveFile();
  if(!document.body.dataset.ready||switching||pageBusy)return;
  if(composing&&action!=='save'&&action!=='save-as')return;
  const focus=document.activeElement;
  if(focus===flow.parkedField&&focus.closest('.grid-editor')&&
     ['undo','redo','jump-selection','select-context','select-cell','delete-context'].includes(action)&&
     !flow.resumeField())return;
  if(action==='select-all'){
    const select=new KeyboardEvent('keydown',{key:'a',metaKey:true,bubbles:true,cancelable:true});
    if((focus??document.body).dispatchEvent(select))document.execCommand('selectAll');
    return;
  }
  if(action==='undo'||action==='redo'){
    // Fragment cell commands change document history, not the native
    // undo stack of their decoded cell.
    if(focus?.matches('input, [contenteditable=true]')&&focus!==active?.fragmentCell?.input&&
       !macGridHistory.owns(focus))document.execCommand(action);
    else if(!document.querySelector('dialog[open]')&&!state.readOnly){
      (active?.field??document.body).dispatchEvent(new KeyboardEvent('keydown',{
        key:'z',metaKey:true,shiftKey:action==='redo',bubbles:true,cancelable:true
      }));
    }
    return;
  }
  if(document.querySelector('dialog[open]'))return;
  if(typeof action==='string'&&/^help-(?:about|start|keys|markdown|formula|table|picture|large|export|privacy)$/.test(action))
    return editorGuide.open(action.slice(5));
  if(typeof macSurface!=='undefined'&&macSurface.run(action))return;
  if(action==='preferences')return window.openPreferences();
  if(['count','select-context','select-cell'].includes(action)&&focus?.closest('.grid-editor')){
    focus.dispatchEvent(new Event(action==='select-cell'?'select-grid-cell':'select-grid-row',{bubbles:true}));
    return;
  }
  if(action==='delete-context'&&focus?.closest('.grid-editor,#stream-grid-selection')){
    focus.dispatchEvent(new KeyboardEvent('keydown',{
      key:'Backspace',metaKey:true,shiftKey:true,bubbles:true,cancelable:true
    }));
    return;
  }
  if(action==='jump-selection')return editCommands.reveal();
  if(action==='check-grammar')return macGrammar.open();
  if(action==='system-phrase')return macPhrase.open();
  if(action==='spell-word')return macSpelling.open();
  if(action==='lookup-definition'&&typeof macDictionary!=='undefined')return macDictionary.open();
  if(action==='new-window')return independentWindow();
  if(action==='new-tab'&&desktop)return send('newWindow',{tab:true});
  if(desktop&&(action==='tab-prev'||action==='tab-next')){
    return send('switchWindow',{action:'tab',backward:action==='tab-prev'});
  }
  if(desktop&&(action==='merge-tabs'||action==='split-tab')){
    return send('switchWindow',{action:action==='merge-tabs'?'mergeTabs':'splitTab'});
  }
  if(action==='windows')return editorWindows.open();
  if(action==='window-prev'||action==='window-next')return editorWindows.cycle(action==='window-prev');
  if(action==='window-pin')return windowPin.toggle();
  if(action==='fullscreen')return windowScreen.toggle();
  if(action==='versions')return revisions.open();
  if(action==='recents')return recentDocuments.open();
  if(action==='reopen-closed')return recentDocuments.reopen();
  if(action==='quick')return workspaceCatalog.quick();
  // The disk and the old selection may both appear unchanged while a
  // replacement is waiting on a read. Do not share either snapshot yet.
  if((action==='share-file'||action==='share-selection')&&streamInput.hold())return;
  if(action==='share-file'){
    if(dirty||pendingSave||fileInfo.recovered||fileInfo.imported||!documentId)return notify('请先将当前文稿保存到本机');
    send('share',{kind:'file'});return;
  }
  if(action==='share-selection'){
    const text=webSearch.selectedText();
    if(!text?.trim()||new TextEncoder().encode(text).length>1024*1024)return notify('请选取 1 MiB 以内的文字');
    send('share',{kind:'selection',text});return;
  }
  if(action==='speech')return localSpeech.open(webSearch.selectedText());
  if(action==='web-search')return webSearch.search();
  if(action==='folder-search')return workspaceCatalog.search();
  if(action==='open-folder')return workspaceCatalog.pick();
  if(action==='find')return $(state.large?'#scan-file':'#find-button').click();
  if(action==='print'){
    if(!$('#export-panel'))$('#export').click();
    $('#print')?.click();return;
  }
  if(['focus-mode','typewriter-mode','readonly-mode'].includes(action)){
    if($('#view').disabled)return notify('请先切换到排版视图');
    if(!$('#view-panel'))$('#view').click();
    document.getElementById(action)?.click();return;
  }
  if(['workspace','open','new','save','save-as','export','outline','source','view','count'].includes(action)){
    document.getElementById(action)?.click();return;
  }
  if(state.readOnly||$('#find-panel')||$('#page-search'))return;
  if(!flow.resumeField())return;
  // Keyboard focus may be on a different (even identically named) task
  // than the last text caret. Reuse that checkbox's parser-backed index.
  if(action==='toggleTasks'&&focus?.matches('#paper .block input[type=checkbox]')){
    focus.dispatchEvent(new Event('toggle-task-and-edit'));return;
  }
  const adjacent=action==='insert-before'||action==='insert-after';
  if(macGridFormat.handle(action))return;
  if(active?.fragmentCell?.input===focus){
    if(action==='insert-image'||action==='insert-image-link')return document.getElementById(action).click();
    if(action==='inlineMath'){
      if(active.fragmentCell.command(action))enableInlineMath();
      return;
    }
  }
  if(focus?.matches('input,textarea.mac-grid-lines')&&!(adjacent&&focus.closest('.grid-editor')))return;
  if(action==='promote'||action==='demote')return applyHeading(action);
  if(/^h[0-6]$/.test(action))return applyHeading(+action[1]);
  // Do not fall back to the old local caret for unsupported operations.
  if(streamSelection.handleCommand(action))return;
  if(adjacent)return insertAdjacentParagraph(action==='insert-before');
  if(action==='clear-format'){
    const selected=$('#selection-tools:not([hidden]) [data-format="clear-format"]');
    if(selected&&!active?.field)return selected.click();
    return clearInlineFormat();
  }
  if(action==='edit-commands')return editCommands.open();
  if(action==='select-cell')return editCommands.execute('select',desktop&&window.__rillMac===true?'style':'word');
  if(/^select-(word|sentence|line|style|block|context)$/.test(action))return editCommands.execute('select',action.slice(7));
  if(action==='delete-word'&&focus===active?.field)return editCommands.execute('delete','word');
  if(action==='delete-context')return editCommands.execute('delete','context');
  if(action==='move-line-up'||action==='move-line-down'){
    return editCommands.execute(action==='move-line-up'?'previous':'next','line');
  }
  if(['insert-table','insert-toc','insert-image','insert-image-link','formula'].includes(action)){
    document.getElementById(action)?.click();return;
  }
  if(action==='reference-link')return insertReference();
  if(action==='footnote')return insertFootnote();
  if(action==='frontmatter')return openFrontMatter();
  if(action==='code-block')return insertCodeFence();
  if(action==='rule')return insertBlock('---\n\n',5);
  if(Object.hasOwn(paragraphKinds,action))return applyParagraph(action);
  if(!['bold','italic','underline','strike','code','kbd','mark','sup','sub','comment','link','inlineMath'].includes(action))return;
  if(action==='inlineMath')enableInlineMath();
  const selected=$('#selection-tools:not([hidden]) [data-format="'+action+'"]');
  if(selected&&!active?.field)return selected.click();
  format(action);
}

// Option can change e.key to a printable symbol. Resolve the hardware
// key after the custom binding handler, never from an IME candidate.
hooks.key.push((event,key)=>{
  if(!desktop||window.__rillMac!==true||!event.metaKey||!event.altKey||event.shiftKey||event.ctrlKey||
     event.target!==active?.field&&event.target!==document.body)return false;
  const code=event.code||(/^[a-z]$/.test(key)?'Key'+key.toUpperCase():'');
  const action={KeyB:'formula',KeyT:'insert-table',KeyQ:'quote',KeyO:'numbers',KeyU:'bullets',KeyX:'tasks'}[code];
  if(!action||shortcutEditor.taken('Mod+Alt+'+code))return false;
  event.preventDefault();
  if(!event.repeat)executeEditorCommand(action);
  return true;
});

hooks.key.push((event,key)=>{
  if(!desktop||window.__rillMac!==true||!event.shiftKey||event.altKey||event.metaKey===event.ctrlKey||
      (event.code!=='Backquote'&&(event.code||!['`','~'].includes(key)))||
      event.target!==active?.field&&event.target.id!=='stream-selection')return false;
  event.preventDefault();
  if(!event.repeat)executeEditorCommand(event.metaKey?'code':'strike');
  return true;
});
