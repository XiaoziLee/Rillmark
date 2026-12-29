// Fuzzy matching works on names, never file contents. Prefer exact stems,
// contiguous matches and path segment starts before sparse subsequences.
function pathScore(path,query){
  const name=path.normalize().toLowerCase();
  const target=query.normalize().trim().toLowerCase().replace(/\s+/g,'');
  if(!target)return 0;
  const stem=name.slice(name.lastIndexOf('/')+1).replace(/\.[^.]+$/,'');
  if(stem===target)return 10000;
  let score=stem.startsWith(target)?2000:stem.includes(target)?1000:name.includes(target)?500:0;
  let p=0;
  for(const ch of target){
    const next=name.indexOf(ch,p);
    if(next<0)return -Infinity;
    if(next===0||'/ _-.'.includes(name[next-1]))score+=16;
    if(next===p)score+=12;
    else score-=Math.min(12,next-p);
    p=next+ch.length;
  }
  return score-Math.min(200,name.length)/100;
}
function quickPicker(api){
  const box=document.createElement('dialog');
  box.id='quick-open';box.setAttribute('aria-label','快速打开');
  box.innerHTML='<div><input type="search" role="combobox" aria-expanded="true" aria-controls="quick-matches" aria-autocomplete="list" placeholder="文件名或路径" aria-label="快速打开文件" autocomplete="off" spellcheck="false"><button aria-label="关闭快速打开">×</button></div><section id="quick-matches" role="listbox" aria-label="文稿和文件夹"></section><output></output>';
  const input=box.querySelector('input'),list=box.querySelector('section'),note=box.querySelector('output');
  const id=item=>item.key??item.file;
  const mac=/Mac|iPhone|iPad/.test(navigator.platform);
  const label='快速打开 ('+(mac?'⌘⇧O':desktop?'Ctrl+P':'Ctrl+Shift+O')+')';
  const recent=[];
  let rows=[],shown=[],index=0,token=0,scanning=false,limited=false;
  let history=[],source='all',pending=false,failed=false,navigated=false;
  const filters=new Map();
  function filter(value){
    source=value;
    for(const [key,button] of filters)button.setAttribute('aria-pressed',String(source===key));
    input.focus({preventScroll:true});
    refresh(true);
  }
  if(desktop){
    input.placeholder='搜索文稿、目录或路径';
    const bar=document.createElement('nav');
    bar.id='quick-sources';
    bar.setAttribute('aria-label','筛选来源');
    for(const [key,title] of [['all','全部'],['workspace','工作区'],['recent','最近'],['pinned','固定']]){
      const button=document.createElement('button');
      button.type='button';button.textContent=title;
      button.dataset.source=key;
      button.onclick=()=>filter(key);
      filters.set(key,button);bar.append(button);
    }
    const choose=document.createElement('button');
    choose.type='button';choose.id='quick-folder';
    choose.textContent='选目录…';
    choose.onclick=()=>{close();api.pick()};
    const parent=document.createElement('button');
    parent.type='button';parent.id='quick-parent';
    parent.textContent='文稿所在目录';
    parent.onclick=()=>{close();api.documentFolder()};
    bar.append(choose,parent);list.before(bar);
  }
  function close(){
    token++;scanning=pending=false;box.close();box.remove();rows=shown=history=[];list.replaceChildren();
  }
  function pick(row){
    if(!row||!box.open||pageBusy||switching||pendingSave)return;
    close();
    if(row.history)recentDocuments.choose(row.item);
    else api.open(row.item);
  }
  function highlight(n){
    if(!shown.length)return;
    list.children[index]?.setAttribute('aria-selected','false');
    index=(n+shown.length)%shown.length;
    const child=list.children[index];
    child.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',child.id);
    child.scrollIntoView({block:'nearest'});
  }
  function refresh(reset=false){
    if(!box.open)return;
    if(reset)navigated=false;
    const selected=navigated&&shown[index];
    const keyword=input.value;
    const matches=[],workspace=new Map();
    if(source==='all'||source==='workspace')for(const row of rows){
      const score=pathScore(row.path,keyword);
      if(score===-Infinity)continue;
      const place=recent.indexOf(id(row.item));
      const match={row,score:score+(place<0?0:100-place)};
      if(source==='all'&&desktop)workspace.set(row.relative,match);
      matches.push(match);
    }
    if(source!=='workspace')for(const row of history){
      if(source==='pinned'&&!row.item.pinned)continue;
      const score=pathScore(row.path,keyword);
      if(score===-Infinity)continue;
      const ranked=score+(row.item.pinned?75:60)-row.place/2;
      const existing=!row.item.folder&&workspace.get(row.relative);
      if(existing){
        existing.score=Math.max(existing.score,ranked);
        existing.shared=true;
      }else matches.push({row,score:ranked});
    }
    matches.sort((a,b)=>b.score-a.score);
    shown=matches.slice(0,100).map(m=>m.row);
    const fragment=document.createDocumentFragment();
    for(const [i,row] of shown.entries()){
      const el=document.createElement('button');
      el.type='button';el.tabIndex=-1;el.id='match-'+i;
      el.setAttribute('role','option');
      el.setAttribute('aria-selected','false');
      const name=document.createElement('strong'),path=document.createElement('small');
      name.textContent=row.item.name;path.textContent=row.path;
      el.title=row.path;el.append(name,path);
      if(desktop){
        const origin=document.createElement('span');
        origin.textContent=matches[i].shared?'工作区 · 最近':!row.history?'工作区':row.item.pinned?'已固定':row.item.folder?'最近目录':'最近文稿';
        el.dataset.source=!row.history?'workspace':row.item.pinned?'pinned':'recent';
        el.append(origin);
      }
      el.onmousedown=e=>e.preventDefault();
      el.onclick=()=>pick(row);fragment.append(el);
    }
    list.replaceChildren(fragment);input.removeAttribute('aria-activedescendant');
    let position=shown.indexOf(selected);
    if(position<0&&selected?.relative&&!selected.item.folder)
      position=shown.findIndex(row=>!row.item.folder&&row.relative===selected.relative);
    highlight(Math.max(0,position));
    const total=matches.length>100?'显示前 100 项，共 '+matches.length+' 项':matches.length?matches.length+' 项':'没有匹配项';
    const checking=scanning&&source!=='recent'&&source!=='pinned';
    const fetching=pending&&source!=='workspace';
    const messages=[];
    if(checking)messages.push('正在读取文件名');
    if(fetching)messages.push('正在读取最近记录');
    if(matches.length||!checking&&!fetching)messages.push(total);
    if(source!=='workspace'&&failed)messages.push('最近记录暂不可用');
    if(source==='workspace'&&!api.root())messages.push('请先选择文件夹');
    if(limited&&source!=='recent'&&source!=='pinned')messages.push('部分目录未列出');
    note.textContent=messages.join(' · ');
  }
  function historyRows(info){
    if(info.failed||!Array.isArray(info.rows)){failed=true;return []}
    const results=[];
    const root=api.root();
    entries:for(const [place,item] of info.rows.entries()){
      // Never infer identity from parent labels. Only the native host knows
      // whether a recent path belongs to this workspace.
      const relative=root&&typeof item.relative==='string'?item.relative:undefined;
      if(relative&&!root.showHidden&&relative.split('/').some(name=>name.startsWith('.')))continue;
      const dirs=relative!==undefined?relative.split('/').slice(0,-1):item.parent?.split('/')||[];
      let prefix='';
      for(const name of dirs){
        if(!api.shown([{name,folder:true}],prefix).length)continue entries;
        prefix+=name+'/';
      }
      if(!api.shown([item],prefix).length)continue;
      const path=relative!==undefined&&relative?root.name+'/'+relative:[item.parent,item.name].filter(Boolean).join('/');
      results.push({item,path,place,history:true,relative});
    }
    return results;
  }
  async function scan(root,seq){
    const queue=[{entry:root,path:''}];
    let last=0;
    for(let i=0;i<queue.length&&seq===token;i++){
      const {entry,path}=queue[i];
      const items=entry.entries??await api.children(entry);
      if(seq!==token||!box.open)return;
      if(!items){limited=true;continue}
      limited||=!!entry.truncated;
      for(const item of api.shown(items,path)){
        const location=path+item.name;
        if(item.folder)queue.push({entry:item,path:location+'/'});
        else rows.push({item,path:desktop?root.name+'/'+location:location,relative:location});
      }
      if(!i||performance.now()-last>90){
        refresh();last=performance.now();
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    if(seq===token){scanning=false;refresh()}
  }
  function open(){
    if(pageBusy||switching||pendingSave||composing||box.open||document.querySelector('dialog[open]'))return;
    const root=api.root();
    if(!root&&!desktop){api.choose();return}
    const seq=++token;
    rows=[];history=[];shown=[];limited=failed=false;
    scanning=!!root;pending=desktop;
    if(desktop)box.querySelector('#quick-parent').hidden=!diskChanges.bound();
    document.body.append(box);box.showModal();input.value='';
    filter('all');
    if(desktop)recentDocuments.forPicker(info=>{
      if(seq!==token||!box.open)return;
      pending=false;
      history=historyRows(info);
      refresh();
    });
    if(root)scan(root,seq);
  }
  box.querySelector('button').onclick=close;
  box.oncancel=e=>{e.preventDefault();close()};
  input.oninput=()=>refresh(true);
  box.onkeydown=e=>{
    if(e.target!==input||e.isComposing||e.keyCode===229)return;
    if(!['ArrowUp','ArrowDown','Enter'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='Enter')pick(shown[index]);
    else{navigated=true;highlight(index+(e.key==='ArrowUp'?-1:1))}
  };
  hooks.key.unshift((e,key,mod)=>{
    if(!mod||e.altKey||e.target.closest('dialog'))return false;
    const nativeP=desktop&&!mac&&key==='p'&&!e.shiftKey;
    if(!(key==='o'&&e.shiftKey||nativeP))return false;
    e.preventDefault();open();return true;
  });
  resetHooks.push(()=>{
    if(box.open)close();
    const key=desktop?fileInfo.entryKey:browserFile;
    if(!key)return;
    const prior=recent.indexOf(key);
    if(prior>=0)recent.splice(prior,1);
    recent.unshift(key);
    if(recent.length>24)recent.pop();
  });
  return {open,label,reset(){recent.length=0;if(box.open)close()}};
}
