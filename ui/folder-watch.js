// One outstanding metadata request per visible workspace. Foreground reads
// have their own queue. A poll never locks a dialog or claims a document.
function folderWatch({root,panel,tree,paused,update,report}){
  const checked=new WeakMap();
  let timer=0,seq=0,pending,targets=[],index=0,cycle=0,holding=false;
  const visible=()=>desktop&&root()&&!panel.hidden&&document.visibilityState==='visible'&&document.hasFocus();
  const allowed=()=>visible()&&!paused()&&!holding&&!composing&&!switching&&!pageBusy&&!pendingSave&&
    !document.querySelector('dialog[open]');
  function schedule(){
    clearTimeout(timer);timer=0;
    if(visible())timer=setTimeout(poll,1400);
  }
  function poll(){
    schedule();
    if(!allowed())return;
    const now=performance.now();
    if(pending&&now-pending.sent<15000)return;
    const branch=targets.length&&cycle++%3!==0;
    const item=branch?targets[index++%targets.length]:root();
    if(!item?.key)return;
    const id=++seq;
    // A parent timestamp normally detects add/remove/rename. Periodically
    // list again to catch coarse filesystems and changed child file times.
    if(!checked.has(item))checked.set(item,now);
    const stamp=now-checked.get(item)<30000?item.stamp:undefined;
    pending={item,id,owner:root(),doc:documentId,sent:now};
    try{send('watchFolder',{id,key:item.key,stamp})}
    catch{pending=null;report(item,false)}
  }
  function receive(info){
    if(!pending||pending.id!==info.watch)return;
    const {owner,item,doc}=pending;
    pending=null;
    if(owner!==root()||info.stale||item!==root()&&!targets.includes(item))return;
    if(!allowed()||doc!==documentId){
      // The filesystem may already have advanced. Force a fresh listing
      // after the foreground operation, without disturbing it now.
      checked.set(item,-Infinity);
      return;
    }
    if(info.failed){report(item,false);return}
    if(info.key!==item.key)return;
    report(item,true);
    if(info.unchanged||!Array.isArray(info.entries))return;
    checked.set(item,performance.now());
    item.stamp=info.stamp;
    update(item,info);
  }
  function reset(){
    pending=null;targets=[];index=cycle=0;
    schedule();
  }
  if(desktop){
    document.addEventListener('visibilitychange',schedule);
    window.addEventListener('focus',schedule);
    window.addEventListener('blur',()=>{holding=false;schedule()});
    tree.addEventListener('pointerdown',()=>{holding=true},true);
    for(const event of ['pointerup','pointercancel','dragend','drop'])
      document.addEventListener(event,()=>{holding=false},true);
  }
  return {reset,schedule,receive,observe:items=>{targets=items}};
}

// Reconcile by opaque identity, never by display name. Retained objects
// carry expansion, lazy descendants and the undo references for app moves.
function mergeFolder(item,reply){
  const old=new Map((item.entries||[]).map(entry=>[entry.key,entry]));
  let changed=!item.entries||old.size!==reply.entries.length||!!item.truncated!==!!reply.truncated;
  const next=reply.entries.map(entry=>{
    const previous=old.get(entry.key);
    if(!previous||previous.folder!==entry.folder||previous.name!==entry.name){
      changed=true;
      return entry;
    }
    if(previous.modified!==entry.modified||previous.created!==entry.created)changed=true;
    return Object.assign(previous,entry);
  });
  // These lists are never merged into the keyed document registry. Reuse
  // surviving metadata objects so a refresh keeps keyboard focus in the tree.
  for(const group of ['pictures','otherFiles']){
    const a=item[group]||[],b=reply[group]||[],flag=group+'Truncated';
    if(!!item[flag]===!!reply[flag]&&a.length===b.length&&
      b.every((p,i)=>p.name===a[i].name&&p.modified===a[i].modified&&p.created===a[i].created))continue;
    const prior=new Map(a.map(row=>[row.name,row]));
    item[group]=b.map(row=>prior.has(row.name)?Object.assign(prior.get(row.name),row):row);
    item[flag]=!!reply[flag];
    changed=true;
  }
  if(changed){
    item.entries=next;
    item.truncated=!!reply.truncated;
  }
  return changed;
}
