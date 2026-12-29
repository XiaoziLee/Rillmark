// Explicit offline proofing is independent from the optional host dictionary.
const offlineProof=(()=>{
  let list,box;
  const ignored=new Set();
  resetHooks.push(()=>{ignored.clear();box?.close()});
  pageChanged.push(()=>box?.close());
  function open(){
    if(composing||switching||pageBusy||document.querySelector('dialog[open]'))return;
    list??=wordList(()=>localStorage);
    const owner=fileInfo,f=active?.field,source=f?.value;
    const allowed=!state.raw&&!state.readOnly&&f?.tagName==='TEXTAREA'&&!active.inlineEquation&&
      ['paragraph','heading','quote','list','footnote'].includes(active.block?.kind);
    const view=box=document.createElement('dialog');
    view.id='proof';view.setAttribute('aria-label','离线校对与词典');
    view.innerHTML='<strong>离线校对</strong>'+
      '<small>检查当前段落中的拉丁字母单词。单独使用本地词表，系统拼写设置不受影响。</small>'+
      '<div><input type="file" accept=".txt,text/plain" hidden>'+
      '<button id="proof-import">打开词表…</button><span id="proof-size"></span>'+
      '<button id="proof-clear">移除词表</button></div>'+
      '<label><input type="checkbox" id="proof-store"> 在此设备记住词表</label>'+
      '<small>UTF-8 文本，每行一个单词。最多 2 MiB、20 万个词。</small>'+
      '<section><p id="proof-context"></p><div id="proof-candidates"></div>'+
      '<div><input type="text" id="proof-fix" aria-label="更正为" placeholder="输入更正" spellcheck="false" autocomplete="off" maxlength="64">'+
      '<button id="proof-replace">替换</button></div>'+
      '<div><button id="proof-skip">跳过一次</button><button id="proof-ignore">本稿忽略</button>'+
      '<button id="proof-learn">加入个人词典</button></div></section>'+
      '<details><summary>管理个人词典</summary><div><select aria-label="个人词典"></select>'+
      '<button id="proof-forget">移除单词</button><button id="proof-reset">清空本稿忽略</button></div>'+
      '<small>个人词典单独保存在本机。关闭文稿后清空本稿忽略列表。</small></details>'+
      '<footer><output role="status"></output><button id="proof-close">完成</button></footer>';
    const get=id=>view.querySelector('#proof-'+id);
    const pick=view.querySelector('[type=file]'),store=get('store'),personal=view.querySelector('select');
    const fix=get('fix'),choices=get('candidates'),context=get('context'),status=view.querySelector('output');
    let words,issue,index=0;
    const message=s=>status.textContent=s;
    const saved=ok=>message(ok?'':'未能更新本机存储，重新打开时请核对词表');
    function show(){
      choices.replaceChildren();context.replaceChildren();issue=null;
      get('size').textContent=list.size()?list.size()+' 个词':'未载入词表';
      store.checked=list.stored();store.disabled=get('clear').disabled=!list.size();
      get('reset').disabled=!ignored.size;
      personal.replaceChildren(...list.entries().map(term=>new Option(term,term)));
      personal.disabled=get('forget').disabled=!personal.options.length;
      if(!allowed)context.textContent='请先在可编辑的正文段落中放置光标。';
      else if(!list.size())context.textContent='打开词表后开始检查当前段落。';
      else try{
        words??=call({op:'spellWords',text:source});
        for(;index<words.length;index++){
          const [a,z]=words[index],s=source.slice(a,z);
          if(!list.valid(s)||list.known(s)||ignored.has(list.fold(s)))continue;
          issue={a,z,s};
          const mark=document.createElement('mark');mark.textContent=s;
          context.append(source.slice(Math.max(0,a-32),a),mark,source.slice(z,z+32));
          for(const value of list.suggest(s)){
            const b=document.createElement('button');b.textContent=value;
            b.onclick=()=>{fix.value=value;fix.focus();fix.select()};
            choices.append(b);
          }
          break;
        }
        if(!issue)context.textContent='当前段落已检查完毕。';
      }catch(err){context.textContent=err.message}
      fix.value=choices.firstChild?.textContent||'';
      for(const el of view.querySelectorAll('section :is(input,button)'))el.disabled=!issue;
    }
    get('import').onclick=()=>pick.click();
    pick.onchange=async()=>{
      const file=pick.files[0];pick.value='';if(!file)return;
      const action=get('import');action.disabled=true;
      try{
        if(file.size>2*1024*1024)throw Error('词表超过 2 MiB');
        const bytes=await file.arrayBuffer();
        if(!view.open)return;
        let text;
        try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
        catch{throw Error('请选择 UTF-8 编码的词表')}
        saved(list.use(text));index=0;show();
      }catch(e){message(e.message)}
      finally{action.disabled=false}
    };
    get('clear').onclick=()=>{saved(list.clear());index=0;show()};
    store.onchange=()=>{saved(list.save(store.checked));store.checked=list.stored()};
    get('skip').onclick=()=>{index++;show()};
    get('ignore').onclick=()=>{ignored.add(list.fold(issue.s));show()};
    get('learn').onclick=()=>{try{saved(list.learn(issue.s));show()}catch(e){message(e.message)}};
    get('forget').onclick=()=>{saved(list.forget(personal.value));index=0;show()};
    get('reset').onclick=()=>{ignored.clear();index=0;show()};
    get('replace').onclick=()=>{
      if(!issue||!view.open)return;
      const value=fix.value.trim();
      if(!list.valid(value)||value===issue.s)return message('请填写不同的单词');
      if(fileInfo!==owner||active?.field!==f||!f.isConnected||f.value!==source||state.raw||
          pageBusy||state.readOnly||switching||composing||state.text.slice(active.start,active.end)!==source)
        return message('段落已改变，请重新校对');
      const {a,z}=issue,at=active.start+a;
      view.close();f.focus({preventScroll:true});
      editCommands.record([at,active.start+z,'forward'],[at,at+value.length,'forward'],()=>{
        f.setRangeText(value,a,z,'select');syncField(false);
      });
      showCaret();
    };
    editorDismissal(view,get('close'),f,()=>{if(box===view)box=null});
    view.onkeydown=e=>{
      e.stopPropagation();
      if(e.key==='Enter'&&e.target===fix&&!e.isComposing){e.preventDefault();get('replace').click()}
    };
    show();document.body.append(view);view.showModal();
  }
  return {open};
})();
