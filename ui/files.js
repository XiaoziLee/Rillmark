const desktop=!!window.ipc?.postMessage;
let documentId=0, switching=false, priorFocus;
let readingTimer,readingDialog,readingId;
const send=(op,data={})=>window.ipc.postMessage(JSON.stringify({
  op,...data,...(documentId?{documentId}:{})
}));
function switchDocument(op,data){
  if(switching||pageBusy||pendingSave!==null)return;
  if(streamInput.recovering)return notify('请先复制未应用的输入并关闭恢复窗口');
  if(streamInput.pending)return notify('请等待选区输入完成，或按 Esc 取消');
  closedPositions.capture();
  priorFocus=document.activeElement;
  switching=true;
  document.body.inert=true;
  try{send(op,data)}
  catch(err){finishSwitch(true);notify('无法切换文档 · '+err.message)}
}
function readingFile(id,diskAction=false){
  clearTimeout(readingTimer);readingDialog?.remove();
  readingId=id;
  if(!switching){
    priorFocus=document.activeElement;
    switching=true;
  }
  document.body.inert=true;
  readingTimer=setTimeout(()=>{
    if(!switching||readingId!==id)return;
    const dialog=readingDialog=document.createElement('dialog');
    const label=diskAction?'正在处理磁盘文稿':'正在读取文稿';
    dialog.id='opening-file';dialog.setAttribute('aria-label',label);
    const message=document.createElement('p');
    message.textContent=label+'…';
    const cancel=document.createElement('button');
    cancel.textContent=diskAction?'取消操作':'取消打开';
    function stop(){
      if(!cancel.disabled){cancel.disabled=true;send('cancelOpen',{id})}
    }
    cancel.onclick=stop;
    dialog.oncancel=e=>{e.preventDefault();stop()};
    dialog.append(message,cancel);document.body.append(dialog);
    // showModal isolates the rest of the page while keeping Cancel operable.
    document.body.inert=false;
    dialog.showModal();
  },350);
}
function finishSwitch(restore){
  if(!switching||windowClosing.held)return;
  clearTimeout(readingTimer);readingDialog?.remove();readingDialog=null;readingId=null;
  switching=false;
  document.body.inert=false;
  if(restore&&priorFocus?.isConnected)priorFocus.focus({preventScroll:true});
  priorFocus=null;
}
document.addEventListener('keydown',e=>{
  if(switching&&!e.target.closest?.('#opening-file')){e.preventDefault();e.stopImmediatePropagation()}
},true);
const startupTickets=desktop&&window.__rillFileTickets===1;
let fileInfo={newEnding:newDocumentEnding.value(),writeTickets:startupTickets,draftTickets:startupTickets};
let sentDirty=false,pendingSave=null,browserFile=null;
const LIMIT=2*1024*1024;
const resetHooks=[];
let retryDraft=()=>{}, flushDraft=()=>{}, resumedDraft=()=>{}, draftReply=()=>{};
function canReplaceDocument(){
  if(streamInput.recovering){notify('请先复制未应用的输入并关闭恢复窗口');return false}
  if(macReadInput.current){notify('请等待读取目标位置，或按 Esc 取消');return false}
  if(desktop)return true;
  // The Web file can finish reading long after the picker returned,
  // including while an export or bulk change owns the page lock.
  if(pageBusy||pendingSave){notify('请等待当前文稿处理完成后再打开文件');return false}
  if(composing||streamInput.pending){notify('请先结束输入再切换文稿');return false}
  if(webCopy.busy){
    notify(webCopy.committing?'正在提交或校验副本，请稍后再切换文稿':'请先完成或取消另存副本再切换文稿');
    return false;
  }
  return true;
}
const discard=$name=>new Promise(resolve=>{
  if(!canReplaceDocument()){resolve(false);return}
  if(!dirty){resolve(true);return}
  const ask=document.createElement('dialog');
  const msg=document.createElement('p');
  msg.textContent='放弃「'+state.name+'」未保存的更改并'+$name+'？';
  ask.append(msg);
  for(const name of ['取消','放弃更改']){
    const action=document.createElement('button');
    action.textContent=name;
    action.onclick=()=>ask.close(name);
    ask.append(action);
  }
  ask.onclose=()=>{ask.remove();resolve(ask.returnValue==='放弃更改')};
  document.body.append(ask);ask.showModal();
});
function loadFile(info,fresh=false){
  const moving=info.large&&info.paged&&state.large;
  if(info.paged&&!moving)return;
  const resume=info.live?livePageSave.resume(info):null;
  const savedCell=info.saved&&!info.live&&pendingSave?.cell;
  if(resume){
    const {live,...base}=info;
    info={...base,patches:live.patches};
  }
  // WebKit can reattach an ordinary DOM selection to the first blocks
  // of the replacement paper. It must never become the new file's range.
  if(desktop&&window.__rillMac===true){
    const range=getSelection();
    if(range&&!range.isCollapsed&&(paper.contains(range.anchorNode)||paper.contains(range.focusNode)))
      range.removeAllRanges();
  }
  if(!moving)resetPageState();
  if(desktop&&info.large&&(info.recovered||resume)&&Array.isArray(info.patches)){
    // Keep the loaded page's original bytes as the immutable baseline.
    // All other pages, even distant ones, are overlaid lazily by the store.
    const {patches,...base}=info;
    for(const edit of patches)pageEdits.set(edit.page,edit);
    info=base;
  }
  const raw=info.text;
  const bom=!info.page&&raw.startsWith('\ufeff')?'\ufeff':'';
  const source=raw.slice(bom.length);
  const ending=source.match(/\r\n?|\n/)?.[0];
  const endings=info.large?undefined:lineEndings.read(source,ending);
  const text=source.replace(/\r\n?/g,'\n');
  if(info.saved&&!info.pathChanged)info={entryKey:fileInfo.entryKey,...info};
  fileInfo={...info,bom,ending,endings,original:text,originalEndings:endings,savedEndings:endings};
  // Native "new" has no disk size. A real zero-byte file reports size=0,
  // even when the user gave it the same display name as an untitled document.
  if(!info.large&&!info.recovered&&!info.imported&&!info.saved&&raw===''&&
     (fresh||(desktop&&info.type==='opened'&&info.size===undefined&&info.name==='未命名.md')))
    fileInfo.newEnding=newDocumentEnding.value();
  state.name=info.name;state.text=text;state.saved=info.recovered||info.imported?null:text;
  state.caret=0;state.raw=resume?.raw??false;state.large=!!info.large;
  pendingSave=null;
  if(!moving)sentDirty=false;
  if(info.large)state.text=pagePlain(pageEdits.get(info.page)?.text??raw,info.page);
  if(info.pathChanged)imageView.reset(true);
  else if(typeof resetImages==='function')resetImages();
  if(!moving)resetHooks.forEach(fn=>fn());
  if(info.large&&(info.recovered||resume))resumedDraft();
  scrollPane.scrollTop=0;
  const restore=info.reopened&&closedPositions.restore(info);
  status();
  if(resume)resume.draw();
  else if(restore)restore();
  else draw(text?null:0);
  if(savedCell)void streamGridPath.saved(savedCell,info.savedAnchor);
}
function serialized(text=state.text,endings=fileInfo.endings){
  if(text===fileInfo.original&&endings===fileInfo.originalEndings)return fileInfo.text;
  const first=fileInfo.ending||fileInfo.newEnding||'\n';
  let i=0,afterCR=-1;
  return (fileInfo.bom||'')+text.replace(/\n/g,(_,at)=>{
    const code=endings?.[i++];
    const eol=code==='B'?'\r\n':code||first;
    // Deleting the text between a bare CR and LF must leave two lines.
    if(at===afterCR&&eol==='\n')return '\r\n';
    afterCR=eol==='\r'?at+1:-1;
    return eol;
  });
}
function independentWindow(item){
  if(switching||pageBusy||composing)return;
  if(desktop)send('newWindow',item?{key:item.key}:{});
  else window.open(location.href,'_blank','noopener');
}
async function newFile(){
  if(pageBusy||pendingSave)return;
  if(!await discard('新建文档')||!canReplaceDocument())return;
  if(desktop)return switchDocument('new');
  browserFile=null;
  loadFile({name:'未命名.md',text:''},true);
}
async function webOpen(file){
  if(!file)return;
  if(file.size>LIMIT)return webPage(file,0,true);
  const id=++requestSerial;
  try{
    const bytes=await file.arrayBuffer();
    if(id!==requestSerial)return;
    if(bytes.byteLength!==file.size)throw Error('读取的文档不完整，请重试');
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    if(!await discard('打开其他文件')||id!==requestSerial||!canReplaceDocument())return;
    browserFile=file;
    loadFile({name:file.name,text});
  }catch(e){if(id===requestSerial)notify('无法打开 UTF-8 文档 · '+e.message)}
}
function openFile(){
  if(pageBusy)return;
  if(desktop)return switchDocument('open');
  const input=document.createElement('input');
  input.type='file';input.accept='.md,.txt,.markdown,.mdown,.mkd';
  input.onchange=()=>webOpen(input.files[0]);
  input.click();
}
// Keep untagged IPC for older hosts. Live page saves have their own ID.
let writeSerial=0;
function sendWrite(op,data){
  if(pendingSave&&fileInfo.writeTickets===true){
    pendingSave.ticket=++writeSerial;
    return send(op,{...data,writeTicket:pendingSave.ticket});
  }
  return send(op,data);
}
function saveFile(as=false,automatic=false){
  if(!as&&!automatic&&macSaveInput.current){macSaveInput.current.request();return}
  if(switching||pageBusy)return;
  if(pendingSave!==null){
    if(desktop&&window.__rillMac===true&&!automatic&&!as){
      if(streamInput.deferSave(false,false)||deferCompositionSave(false,false)||deferHeadingSave(false,false))return;
      if(pendingSave.large)return livePageSave.request();
      // The current write may finish several keystrokes later. Keep just
      // the newest explicit checkpoint, not a reference to the live buffer.
      ordinaryHistory.checkpoint();
      const text=state.text,endings=fileInfo.endings;
      pendingSave.next=text===pendingSave.text&&endings===pendingSave.endings?
        null:{text,endings,documentId};
      notify(pendingSave.next?'已排队保存当前修改':'正在保存当前版本');
    }
    return;
  }
  if(streamInput.deferSave(as,automatic)||deferCompositionSave(as,automatic)||deferHeadingSave(as,automatic))return;
  if(desktop&&!as&&diskChanges.conflict()){
    if(!automatic)diskChanges.review();
    return;
  }
  // A single undo after more typing must be able to return to exactly the
  // submitted snapshot, including before a delayed save reply arrives.
  if(!state.large)ordinaryHistory.checkpoint();
  if(!desktop){
    if(as&&webCopy.available())return webCopy.save();
    if(state.large)return savePages(as);
    return downloadMarkdown(new Blob([serialized()],{type:'text/markdown;charset=utf-8'}));
  }
  if(state.large&&!pageEdits.size&&!as&&!fileInfo.recovered)return savePages(false);
  desktopAutoSave.cancel();
  // The user can continue typing while a regular save is in flight.
  // Only the submitted snapshot is clean when the native write succeeds.
  pendingSave={automatic,as:as||!!fileInfo.imported||!!fileInfo.recovered,large:state.large,text:state.large?null:state.text,endings:fileInfo.endings};
  try{
    if(state.large){
      flushDraft();
      if(!as&&livePageSave.start())return;
      if(automatic)notify('正在自动保存大文稿，已暂停编辑…');
      return savePages(as||!!fileInfo.recovered);
    }
    sendWrite(as||fileInfo.imported?'saveAs':'save',{text:serialized()});
  }catch(err){endSave(err.message||'无法发送保存请求')}
}
// Preserve the failure reason beyond the transient toast, without changing
// the button's action or moving it under a typing user's pointer.
let failedWrite;
function clearWriteWarning(){
  if(!failedWrite)return;
  const {button,title}=failedWrite;
  button.title=title;
  button.removeAttribute('aria-description');
  button.removeAttribute('data-write-failed');
  failedWrite=null;
}
function markWriteFailure(as,reason){
  clearWriteWarning();
  const button=$(as?'#save-as':'#save');
  if(!button)return;
  failedWrite={button,title:button.title};
  const message=(as?'另存失败':'保存失败')+' · '+reason;
  button.title=message;
  button.setAttribute('aria-description',message);
  button.setAttribute('data-write-failed','');
}
resetHooks.push(clearWriteWarning);

// A confirmation belongs to one version of one document. Retire only our
// own toast, without announcing another save or hiding a newer warning.
const saveNotice=(()=>{
  let receipt;
  function retire(){
    if(receipt&&receipt.timer===toastTimer)$('#toast').hidden=true;
    receipt=null;
  }
  resetHooks.push(retire);
  hooks.status.push(()=>{
    if(receipt&&(receipt.timer!==toastTimer||receipt.dirty!==dirty))retire();
  });
  return (info,automatic,full=false)=>{
    const label=(automatic?'已自动保存 ':full?'已完整保存 ':'已保存 ')+info.name;
    function show(){
      notify(!dirty?label:info.live?'已保存先前版本，后续输入仍未保存':label+' · 后续输入仍未保存');
      if(window.__rillMac===true)receipt={dirty,timer:toastTimer};
    }
    if(!macSaveInput.current){
      if(!streamInput.recovering)show();
      return;
    }
    // Cell lookup and marked input can outlast the disk reply. Do not
    // infer a clean document from a page map still being reconstructed.
    notify('已保存先前版本，正在恢复输入');
    const timer=toastTimer;
    macSaveInput.current.notice=applied=>{
      if(timer!==toastTimer)return;
      if(applied)show();
      else $('#toast').hidden=true;
    };
  };
})();
function endSave(message){
  const {automatic,as,large,live,cell}=pendingSave;
  pendingSave=null;
  if(message){desktopAutoSave.failed();markWriteFailure(as,message)}
  if(large&&(!live||live.locked))lockPage(false);
  else status();
  streamGridPath.cancelled(cell??live?.cell);
  if(message)notify(automatic?'自动保存已暂停 · '+message+'，请手动保存或另存':message);
}
function downloadMarkdown(blob){
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;link.download=state.name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  notify('已请求下载，请确认文件保存成功');
}
let workspaceMatches,imageCopyReply;
window.rillNative=info=>{
  const ticket=pendingSave?.ticket;
  if(info.writeTicket!==undefined&&info.writeTicket!==ticket)return;
  const writeReply=ticket===undefined||info.writeTicket===ticket;
  if(!writeReply&&(info.type==='saved'||info.type==='opened'&&info.saved))return;
  const reading=switching;
  if(['picturePasteBegin','picturePaste','picturePasteError'].includes(info.type)){imageView.finder(info);return}
  if(info.type==='macFileInfo'){macFileInfo(info);return}
  if(info.type==='grammarResult'){macGrammar.receive(info);return}
  if(info.type==='systemPhrase'){macPhrase.receive(info);return}
  if(info.type==='spellWord'){macSpelling.receive(info);return}
  if(info.type==='definition'){if(typeof macDictionary!=='undefined')macDictionary.receive(info);return}
  if(info.type==='windowPin'){windowPin.receive(info);return}
  if(info.type==='fullscreen'){windowScreen.receive(info);return}
  if(info.type==='diskCheck'||info.type==='diskPreview'){diskChanges.receive(info);return}
  if(info.type==='diskBackup'){
    if(switching&&readingId===info.id){
      finishSwitch(true);
      notify('已备份修改区段至 '+info.backup+'，当前编辑仍未保存');
    }
    return;
  }
  if(info.type==='liveSave'){livePageSave.receive(info);return}
  if(info.type==='opened'&&(info.live||pendingSave?.live)&&!livePageSave.accept(info))return;
  if(info.type==='revealError'){notify('无法在文件管理器中显示，请检查项目是否仍在原处');return}
  if(info.type==='entryPath'){workspaceCatalog?.located?.(info);return}
  if(info.type==='entryCreated'){workspaceCatalog?.created(info);return}
  if(info.type==='versions'){revisions.receive(info);return}
  if(info.type==='exportLocation'){exportLocation.receive(info);return}
  if(info.type==='pandocTool'){pandocTool.receive(info);return}
  if(info.type==='recents'){recentDocuments.receive(info);return}
  if(info.type==='shareError'||info.type==='externalError'||info.type==='conversion'||info.type==='diagramClipboard'){notify(info.message);return}
  if(info.type==='windowError'){notify('无法新建窗口，请检查文件是否可用');return}
  if(info.openingFolder)workspaceCatalog.openingFolder();
  if(info.type==='openingFolder'){finishSwitch(true);workspaceCatalog.openingFolder();return}
  if(info.type==='linkedHeading'){
    finishSwitch(true);
    if(info.fragment)jumpHeadingFragment(info.fragment,null);
    else if(headingIndex.virtual())void flow.jump({page:0,offset:0},undefined,false);
    else scrollPane.scrollTop=0;
    return;
  }
  if(info.type==='openingFile'){readingFile(info.id,info.diskAction);return}
  if(info.type==='menu'){runMenu(info.command);return}
  if(info.type==='streamExport'){streamExport.reply(info);return}
  if(info.type==='entryMatches'){workspaceMatches?.(info);return}
  if(info.type==='headingData'){headingIndex.accept(info);return}
  if(info.type==='metricsData'){sourceMetrics.accept(info);return}
  if(info.type==='windowData'||info.type==='indexData'||info.type==='mathData'||info.type==='referenceData'){
    acceptWindow(info);return;
  }
  if(info.type==='opened'){
    finishSwitch(false);
    documentId=info.documentId??documentId;
  }else if(['folderError','error','cancelled','staleDocument'].includes(info.type)){
    finishSwitch(true);
  }
  if(info.type==='staleDocument'){
    if(writeReply&&!reading&&pendingSave&&!pendingSave.live)return endSave('文件已切换，忽略上一文档的请求');
    notify('文件已切换，忽略上一文档的请求');
    return;
  }
  if(typeof workspaceReply==='function'){
    if(info.type==='folder'||info.type==='folderError'){workspaceReply(info);return}
    if(info.type==='cancelled')workspaceReply(info);
  }
  if(info.type==='draftNotice'){draftNotice(info);return}
  if(info.type==='draftError'||info.type==='draftSaved'){draftReply(info);return}
  if(info.type==="findResult"){longSearch.result(info);return}
  if(info.type==='shortcutExport'){document.querySelector('#shortcut-profile')?.exportResult?.(info);return}
  if(info.type==='exported'){notify('已导出 '+info.name);return}
  if(info.type==='opened'){
    pageBusy=false;
    const automatic=pendingSave?.automatic;
    loadFile(info);
    if(info.recovered)notify('已打开恢复副本，保存时请选择新位置');
    if(info.reloaded)notify('已重新载入磁盘文稿'+(info.backup?' · 本地编辑已备份至 '+info.backup:''));
    if(info.imported)notify('已导入为未保存副本'+(info.simplified?'，已简化 '+info.simplified+' 处图片、链接或原始标记':'')+'，请另存为新 Markdown 文稿');
    if(info.saved)versionNotice(info);
    if(info.saved&&info.directoryWarning)directoryNotice(info);
    else if(info.saved)saveNotice(info,automatic,true);
    if(!info.paged)reportFrame(true);
    if(info.linkedHeading)jumpHeadingFragment(info.linkedHeading,null);
    return;
  }
  if(info.type==='image'){if((info.base??0)!==imageView.base)return;receiveImage(info.path,info.url,info.message,info.siteRoot);return}
  if(info.type==='uploadedImage'){imageHost.receive(info);return}
  if(info.type==='mediaData'){localPlayer.receive(info);return}
  if(info.type==='pictureLocation'){pictureLocation.receive(info);return}
  if(info.type==='pictureMoved'){pictureMoves.receive(info);return}
  if(info.type==='imageCopy'){imageCopyReply?.(info);return}
  if(info.type==='saved'){
    if(!pendingSave||pendingSave.large)return;
    const {text,endings,automatic,next}=pendingSave;
    pendingSave=null;
    state.name=info.name;
    state.saved=text;
    fileInfo.savedEndings=endings;
    fileInfo.recovered=false;
    fileInfo.imported=false;
    if(info.pathChanged)workspaceCatalog.relocate(info.name,info.entryKey??null);
    clearWriteWarning();
    desktopAutoSave.saved();
    diskChanges.saved();
    sentDirty=false;
    if(state.text!==text||fileInfo.endings!==endings)retryDraft();
    status();
    versionNotice(info);
    if(info.directoryWarning)directoryNotice(info);
    else if(!next)saveNotice(info,automatic);
    if(next&&next.documentId===documentId){
      // Only a matching success can drain this queue. Failure, cancellation
      // or a document change discards it without retrying a conflicted write.
      desktopAutoSave.cancel();
      pendingSave={automatic:false,as:false,large:false,text:next.text,endings:next.endings};
      try{sendWrite('save',{text:serialized(next.text,next.endings)})}
      catch(err){endSave(err.message||'无法发送保存请求')}
    }
    return;
  }
  // An unrelated open, folder or background read must not resolve a save
  // or release the edit lock owned by an export or a batch replacement.
  if(writeReply&&!reading&&pendingSave&&!pendingSave.live){
    if(info.type==='error')return endSave(info.message||'无法写入文件');
    if(info.type==='cancelled'&&!pendingSave.automatic)return endSave();
  }
  if(info.type==='error')notify(info.message);
};
hooks.start.push(()=>{
  button('#files','新建','新建 (⌘N) · 按住 Shift 点击新建窗口',e=>e.shiftKey?independentWindow():newFile(),'new');
  button('#files','打开','打开文件 (⌘O)',openFile,'open');
  button('#files',desktop?'保存':'下载',desktop?'保存 (⌘S)':'下载 Markdown (Ctrl S)',()=>saveFile(),'save');
  if(desktop)button('#files','另存','另存为 (⌘⇧S)',()=>saveFile(true),'save-as');
  if(desktop){send('ready');reportFrame(false)}
  else window.onbeforeunload=e=>{
    // A marked IME candidate can be the very first edit. The Markdown
    // buffer and dirty flag do not change until compositionend.
    if(dirty||composing||streamInput.pending||streamInput.recovering||webCopy.busy||$('#stream-export-progress[open]')){
      e.preventDefault();
      e.returnValue='';
    }
  };
});
hooks.status.push(()=>{
  const nativeDirty=dirty||!!pendingSave?.live||!!macSaveInput.current;
  if(desktop&&sentDirty!==nativeDirty){
    sentDirty=nativeDirty;send('dirty',{dirty:nativeDirty});
  }
  document.title=(dirty?'• ':'')+state.name+' — Rillmark';
  $('#tools').hidden=state.readOnly;
  for(const el of document.querySelectorAll('#new,#open,#save,#save-as'))el.disabled=pageBusy||!!pendingSave?.live&&
    !(el.id==='save'&&window.__rillMac===true&&['copying','prepared'].includes(pendingSave.live.phase));
  if(state.large)pageStatus();
});
hooks.key.push((e,key,mod)=>{
  // Command-Option-O belongs to ordered lists. A modified letter on
  // another layout must not start a file switch while writing.
  if(!mod||!['o','s','n'].includes(key)||desktop&&window.__rillMac===true&&e.metaKey&&e.altKey)return false;
  e.preventDefault();
  if(key==='n'&&e.shiftKey)independentWindow();
  else if(key==='s')saveFile(e.shiftKey);
  else if(key==='o')openFile();
  else newFile();
  return true;
});

// Two animation callbacks give the WebView one rendering opportunity.
// This is a scheduling signal, not a hardware display timestamp.
function reportFrame(loaded){
  if(!desktop)return;
  const info={loaded,name:state.name,large:state.large};
  // The ready hook runs before the remaining startup hooks. Serialize this
  // reference only in the second animation callback, after start() returns.
  if(markStartup)info.webMs=window.__rillWebMs;
  requestAnimationFrame(()=>requestAnimationFrame(()=>send('painted',info)));
}

// Recovery snapshots are local desktop drafts. They never change the source
// file or clear its dirty flag. Large file pages must never become full drafts.
if(desktop){
  let draftTimer,deadline,previous,draftSerial=0,inFlight,ackTimer,failures=0;
  const sentPages=new Map();
  function forgetDraft(){
    clearTimeout(ackTimer);inFlight=undefined;
    previous=undefined;
    sentPages.clear();
  }
  function resolved(){
    clearTimeout(ackTimer);inFlight=undefined;failures=0;
    const name=$('#name');
    if(!name?.hasAttribute('data-draft-warning'))return;
    name.removeAttribute('data-draft-warning');
    name.removeAttribute('aria-description');
    name.removeAttribute('title');
  }
  function failed(reason){
    forgetDraft();
    if(!dirty)return;
    const name=$('#name');
    name.setAttribute('data-draft-warning','');
    name.title=reason;
    name.setAttribute('aria-description',reason);
    if(!failures)notify(reason);
    const delay=[1500,4500,13500][failures++];
    if(delay!==undefined){
      clearTimeout(draftTimer);
      draftTimer=setTimeout(flushDraft,delay);
    }
  }
  draftReply=info=>{
    if(!dirty||info.draftTicket!==inFlight||(fileInfo.draftTickets===true&&inFlight===undefined))return;
    if(info.type==='draftSaved'&&inFlight!==undefined)resolved();
    if(info.type==='draftError')failed(info.message||'恢复草稿写入失败，请手动保存');
  };
  function checkpoint(op,data){
    if(fileInfo.draftTickets===true){
      // Time the entire unconfirmed interval. A constant stream of
      // edits must not keep a stalled writer looking healthy forever.
      if(inFlight===undefined)
        ackTimer=setTimeout(()=>failed('未收到恢复草稿的写入确认，请手动保存'),20000);
      data.draftTicket=inFlight=++draftSerial;
    }
    send(op,data);
  }
  function clearDraftTimer(){
    clearTimeout(draftTimer);clearTimeout(deadline);deadline=null;
    forgetDraft();resolved();
  }
  resumedDraft=()=>{
    for(const [page,edit] of pageEdits)sentPages.set(page,edit);
  };
  flushDraft=()=>{
    clearTimeout(draftTimer);clearTimeout(deadline);deadline=null;
    if(!dirty)return;
    if(state.large){
      let patches=[];
      for(const [page,edit] of pageEdits){
        if(sentPages.get(page)?.text!==edit.text)
          patches.push({page,original:edit.original,text:edit.text});
      }
      if(!patches.length&&sentPages.size===pageEdits.size)return;
      // Never make an incremental update depend on an unconfirmed write.
      // A late error for that write could otherwise leave an older edit in
      // the recovery journal even when the next update succeeds.
      if(inFlight!==undefined)patches=sortedPatches().map(({page,original,text})=>({page,original,text}));
      const page=flow.store?flow.cursor().page:fileInfo.page;
      try{
        checkpoint('draftPages',{page,active:[...pageEdits.keys()],patches});
        sentPages.clear();resumedDraft();
      }catch{
        failed('大文档草稿暂存失败，请及时保存文件');
      }
      return;
    }
    if(previous&&state.text===previous.text&&fileInfo.endings===previous.endings)return;
    previous={text:state.text,endings:fileInfo.endings};
    try{checkpoint('draft',{text:serialized()})}
    catch{failed('恢复草稿暂存失败，请及时保存文件')}
  };
  retryDraft=()=>{forgetDraft();resolved()};
  resetHooks.push(clearDraftTimer);
  hooks.status.push(()=>{
    if(!dirty){clearDraftTimer();return}
    clearTimeout(draftTimer);
    draftTimer=setTimeout(flushDraft,500);
    // Bound the wait even when keystrokes never pause for 500 ms.
    if(!deadline)deadline=setTimeout(flushDraft,2500);
  });
  window.addEventListener('blur',flushDraft);
}
