// Only an explicitly enabled print preset may read document fields. Keep
// both extracted and manually entered text out of saved visual preferences.
const printDocumentFields=(()=>{
  const names=['title','author','subject','creator','keywords'];
  const empty={heading:'',author:'',subject:'',creator:'',keywords:'',note:'',yaml:false,cover:false};
  let local=empty,restoreTitle;
  const fields=new WeakMap();
  hooks.start.push(()=>resetHooks.push(()=>{local=empty}));

  // A deliberately small front matter reader for presentation text. No
  // tags, aliases, multi-line scalars, URL resolution or recursive expansion.
  function scalars(text){
    const lines=text.slice(0,32769).split('\n');
    if(!/^---[ \t]*$/.test(lines[0]))return new Map();
    const result=new Map(),seen=new Set(),parents=[];
    const scalar=raw=>{
      const quoted=/^(?:"([^"]*)"|'([^']*)')(?:\s+#.*)?\s*$/.exec(raw);
      if(quoted)return quoted[1]??quoted[2];
      if(/^["'!&*[{>|%`@]/.test(raw))return null;
      const value=raw.replace(/(?:^|\s+)#.*$/,'').trim();
      return /^(?:null|~)$/i.test(value)?'':value;
    };
    for(let i=1;i<lines.length;i++){
      const line=lines[i];
      if(/^(?:---|\.\.\.)[ \t]*$/.test(line)){
        if(i===lines.length-1&&text.length>32769)return new Map();
        if(!seen.has('keywords')&&result.has('tags'))result.set('keywords',result.get('tags'));
        return result;
      }
      if(/^\s*(?:#|$)/.test(line))continue;
      const indent=line.match(/^ */)[0].length;
      while(parents.length&&parents.at(-1).indent>=indent)parents.pop();
      const field=/^ *([\p{L}_][\p{L}\p{N}_-]{0,63})[ \t]*:[ \t]*(.*)$/u.exec(line);
      if(!field||indent&&!parents.length||parents.length>5)continue;
      const key=[...parents.map(x=>x.name),field[1]].join('.');
      if(seen.has(key)){result.delete(key);continue}
      seen.add(key);
      let raw=field[2].trim(),value;
      if(key==='keywords'||key==='tags'){
        let list;
        if(raw.startsWith('[')&&raw.endsWith(']'))list=raw.slice(1,-1).split(',');
        else if(!raw){
          list=[];
          while(i+1<lines.length&&/^ +-\s+/.test(lines[i+1]))list.push(lines[++i].trim().slice(1));
        }
        if(list){
          const items=list.map(x=>scalar(x.trim()));
          if(items.some(x=>x==null))continue;
          value=items.filter(Boolean).join('、');
        }
      }
      if(!raw&&value==null)parents.push({name:field[1],indent});
      value??=scalar(raw);
      if(value!=null&&value.length<=512)result.set(key,value);
    }
    return new Map();
  }

  function mount(form){
    const panel=document.createElement('details');
    panel.id='print-fields';
    panel.innerHTML='<summary>文稿信息与封面</summary>'+
      '<label>标题<input name="heading" maxlength="512" placeholder="首个一级标题或文件名"></label>'+
      '<div class="export-row"><label>作者<input name="author" maxlength="512"></label>'+
      '<label>制作人<input name="creator" maxlength="512"></label></div>'+
      '<label>主题<input name="subject" maxlength="512"></label>'+
      '<label>关键词<input name="keywords" maxlength="512"></label>'+
      '<label class="export-check"><input name="yaml" type="checkbox">打印时用文首 YAML 覆盖手填信息</label>'+
      '<label class="export-check"><input name="cover" type="checkbox">添加独立封面</label>'+
      '<label>封面附言<input name="note" maxlength="512"></label>'+
      '<p>仅当前文稿有效。预设只记住 YAML 开关，不保存文稿信息。PDF 文件属性以打印引擎实际写入为准。</p>';
    const pdf=printPdf.mount(panel);
    form.querySelector('.export-actions').before(panel);
    function fill(data){
      for(const key of Object.keys(empty)){
        const el=form.elements[key];
        if(el.type==='checkbox')el.checked=data[key];
        else el.value=data[key];
      }
    }
    fill(local);
    return {
      reset(){fill(empty);pdf?.reset()},
      apply(){
        const next={};
        for(const key of Object.keys(empty)){
          const el=form.elements[key];
          next[key]=el.type==='checkbox'?el.checked:el.value.trim().slice(0,512);
        }
        local=next;
        pdf?.apply();
      }
    };
  }

  function collect(article,source){
    const heading=article.querySelector('h1');
    const stem=state.name.replace(/\.[^.]+$/,'')||'未命名';
    const values=new Map(names.map(key=>[key,local[key]||'']));
    values.set('title',local.heading||(heading&&headingCaption(heading))||stem);
    if(local.yaml)for(const [key,value] of scalars(source))values.set(key,value);
    values.set('currentFileFullName',state.name);
    values.set('currentFileName',stem);
    const date=new Date();
    values.set('today',[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-'));
    return values;
  }
  function snapshot(article,source=state.text){
    const data=collect(article,source);
    fields.set(article,data);
    if(!local.cover)return;
    const cover=document.createElement('section');
    cover.className='rm-print-cover';
    const row=(type,label,value)=>{
      if(!value)return;
      const block=document.createElement('div');
      block.className='rm-cover-'+type;
      if(label){
        const key=document.createElement('span');key.textContent=label;block.append(key);
      }
      block.append(document.createTextNode(value));
      cover.append(block);
    };
    row('title','',data.get('title')||data.get('currentFileName'));
    row('subject','',data.get('subject'));
    row('author','作者',data.get('author'));
    row('creator','制作人',data.get('creator'));
    row('keywords','关键词',data.get('keywords'));
    row('note','',local.note);
    article.prepend(cover);
  }
  function activate(article){
    const data=fields.get(article);
    if(!data)return;
    printPdf.prepare(article,Object.fromEntries(names.map(name=>[name,data.get(name)||''])));
    const title=data.get('title');
    if(title){
      const previous=document.title;
      document.title=title;
      restoreTitle=()=>{if(document.title===title)document.title=previous};
    }
    for(const name of names.slice(1)){
      if(!data.get(name))continue;
      const tag=document.createElement('meta');
      tag.name=name;tag.content=data.get(name);tag.className='rm-print-info';
      document.head.append(tag);
    }
  }
  function clear(){
    restoreTitle?.();restoreTitle=null;
    document.head.querySelectorAll('meta.rm-print-info').forEach(meta=>meta.remove());
  }
  return {mount,scalars,snapshot,activate,clear,values:article=>fields.get(article)};
})();
