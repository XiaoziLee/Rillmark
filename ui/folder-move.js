// Enumerate loaded folders only. The destination is an existing native key,
// never a path derived from the label, drag data or text input.
function moveDestinations(root,source,before){
  const queue=[{folder:root,path:root.name,ancestors:[root]}];
  for(let i=0;i<queue.length;i++){
    const {folder,path,ancestors}=queue[i];
    for(const child of folder.entries||[]){
      if(child.folder&&child!==source){
        queue.push({folder:child,path:path+'/'+child.name,ancestors:[...ancestors,child]});
      }
    }
  }
  return queue.filter(d=>d.folder!==before);
}
// The literal "internal" would match a drag from any window. Keep a
// per-gesture token instead, without disclosing an entry key or path.
function treeDragTicket(){
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

function folderMoveDrag(tree,catalog,menu){
  const panel=$('#workspace-panel'),title=$('#workspace-name');
  let drag,over;
  const type='application/x-rillmark-move';
  function reset(){
    over?.classList.remove('move-target');over=null;drag=null;
  }
  function destination(event){
    if(!drag||drag.root!==catalog.root()||!drag.node.isConnected||pageBusy||switching)return;
    const node=event.target.closest('.workspace-folder,#workspace-name');
    if(!node||node===drag.node||node!==title&&node.title.startsWith(drag.node.title+'/'))return;
    return node;
  }
  tree.addEventListener('dragstart',e=>{
    reset();
    const node=e.target.closest('button');
    if(!node?.workspaceEntry||e.defaultPrevented||composing)return;
    drag={node,root:catalog.root(),ticket:treeDragTicket()};
    e.dataTransfer.effectAllowed='copyMove';
    e.dataTransfer.setData(type,drag.ticket);
  });
  panel.addEventListener('dragover',e=>{
    const next=destination(e);
    if(next!==over){over?.classList.remove('move-target');over=next;next?.classList.add('move-target')}
    if(next){e.preventDefault();e.dataTransfer.dropEffect='move'}
  });
  panel.addEventListener('dragleave',e=>{
    if(!panel.contains(e.relatedTarget)){over?.classList.remove('move-target');over=null}
  });
  panel.addEventListener('drop',e=>{
    const next=destination(e);
    if(!next||e.dataTransfer.getData(type)!==drag.ticket)return reset();
    e.preventDefault();const {node}=drag;reset();
    menu(node.workspaceEntry,node.title,next===title?catalog.root():next.workspaceEntry);
  });
  window.addEventListener('blur',reset);
  tree.addEventListener('dragend',reset);resetHooks.push(reset);
}
