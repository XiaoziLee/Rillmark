// Only build known inline nodes, never parse user text as an HTML document.
// Variable expansion happens after tokenization so values cannot add markup.
const htmlTemplate=(()=>{
  const labels={before:'页首模板',after:'页末模板',meta:'网页元数据模板'};
  const tags=['strong','b','em','i','u','s','code','kbd','mark','small','sup','sub'];
  // No URL, refresh, resource, viewport or policy fields. The user chooses
  // only a key and its literal value, never HTML attributes or raw head tags.
  const properties=['og:title','og:description','og:site_name','og:locale'];
  const names=['twitter:title','twitter:description','dc.title','dc.creator','dc.description',
    'dc.publisher','dc.language','dc.subject','dc.rights'];
  function check(source){
    if(typeof source!=='string'||source.length>2048||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(source))
      throw Error('模板内容无效或超过 2,048 个字符');
  }
  function records(source){
    check(source);
    const fields=new Map();
    for(const [index,line] of source.split('\n').entries()){
      if(!line.trim())continue;
      const split=line.indexOf('=');
      const key=line.slice(0,split).trim().toLowerCase();
      const value=line.slice(split+1).trim();
      const row='第 '+(index+1)+' 行';
      if(split<=0||!value||/[<>]/.test(value))throw Error(row+'请填写字段名 = 文字，不能写标签');
      if(!properties.includes(key)&&!names.includes(key))throw Error(row+'仅支持列出的元数据字段');
      if(fields.has(key))throw Error(row+'重复设置了 '+key);
      fields.set(key,value);
    }
    return fields;
  }
  function head(doc,source,expand){
    let remaining=65536;
    for(const [key,raw] of records(source)){
      const value=expand(raw);
      if((remaining-=value.length)<0)throw Error('网页元数据模板展开结果过长，请减少变量');
      if(!value.trim())continue;
      const meta=doc.createElement('meta');
      meta.setAttribute(properties.includes(key)?'property':'name',key);
      meta.content=value;
      doc.head.append(meta);
    }
  }
  function parse(source){
    check(source);
    const stack=[],tokens=[];
    let count=0;
    for(const [token] of source.matchAll(/<[^<>\n]{1,20}>|[^<\n]+|[<\n]/g)){
      if(token[0]!=='<'&&token!=='\n'){
        tokens.push({text:token.replace(/&(lt|gt|amp);/g,(_,name)=>({lt:'<',gt:'>',amp:'&'})[name])});
        continue;
      }
      if(++count>128)throw Error('换行和标签合计最多 128 个');
      if(token==='\n'||/^<br\s*\/?>$/i.test(token)){tokens.push({tag:'br'});continue}
      const match=/^<(\/?)([a-z]+)>$/i.exec(token);
      const tag=match?.[2].toLowerCase();
      if(!tags.includes(tag))throw Error('仅支持列出的标签，不能添加属性。文字中的 < 请写成 &lt;');
      if(match[1]){
        if(stack.pop()!==tag)throw Error('请检查标签的配对顺序');
        tokens.push({close:true});
      }else{
        if(stack.length>=8)throw Error('标签嵌套最多 8 层');
        stack.push(tag);
        tokens.push({tag});
      }
    }
    if(stack.length)throw Error('请补全结束标签 </'+stack.at(-1)+'>');
    return tokens;
  }

  function append(node,source,expand){
    const stack=[node];
    let remaining=65536;
    for(const {tag,close,text} of parse(source)){
      const parent=stack.at(-1);
      if(close)stack.pop();
      else if(tag){
        const el=node.ownerDocument.createElement(tag);
        parent.append(el);
        if(tag!=='br')stack.push(el);
      }else{
        const value=expand(text);
        if((remaining-=value.length)<0)throw Error('模板展开结果过长，请缩短标题或减少变量');
        parent.append(value);
      }
    }
  }

  function validate(key,source){
    if(key==='meta')records(source);
    else parse(source);
  }
  // Treat restored presets as untrusted input, just like the settings form.
  const scopes=['styled','plain'];
  function applies(template,styled){
    return !Object.hasOwn(template,'scope')||template.scope===(styled?'styled':'plain');
  }
  function valid(value){
    if(!value||typeof value!=='object'||Array.isArray(value)||!Object.keys(value).some(key=>Object.hasOwn(labels,key)))return false;
    try{
      for(const [key,source] of Object.entries(value)){
        if(key==='scope'&&scopes.includes(source))continue;
        if(!Object.hasOwn(labels,key)||typeof source!=='string'||!source.trim()||source.includes('\r'))return false;
        validate(key,source);
      }
      return true;
    }catch{return false}
  }
  function attach(form,initial){
    const panel=document.createElement('details');
    panel.className='html-template';
    panel.innerHTML='<summary>页首、页末与元数据模板</summary>'+
      '<p>模板显示在页首说明之前和页末说明之后，仅当前文稿生效。可在「导出预设」中选择保存模板原文。</p>'+
      '<p>换行会保留。可用 '+tags.join('、')+' 和 br 标签，不支持属性。可插入 {{title}}、{{author}}、{{description}}、{{today}}、{{currentFileName}}、{{currentFileFullName}}。</p>';
    const target=document.createElement('label');
    target.innerHTML='模板适用范围<select name="templateScope"><option value="both">两种 HTML</option>'+
      '<option value="styled">仅带样式 HTML</option><option value="plain">仅无样式 HTML</option></select>';
    panel.append(target);
    const scope=target.querySelector('select');
    const inputs={};
    for(const [key,label] of Object.entries(labels)){
      const row=document.createElement('label'),field=document.createElement('textarea');
      row.textContent=label;
      field.name='template-'+key;
      field.maxLength=2048;
      field.rows=3;field.spellcheck=false;
      field.placeholder=key==='before'?'<strong>{{title}}</strong> · <em>{{author}}</em>':'<small>© {{author}} · {{today}}</small>';
      if(key==='meta'){
        field.placeholder='og:title = {{title}}\ndc.creator = {{author}}';
        const guide=document.createElement('p');
        guide.textContent='每行填写一组「字段名 = 文字」，可使用相同变量。将写入网页 head，仅支持 '+
          [...properties,...names].join('、')+'。';
        panel.append(guide);
      }
      row.append(field);panel.append(row);
      inputs[key]=field;
    }
    const error=document.createElement('p');
    error.id='html-template-invalid';
    error.className='print-invalid';error.setAttribute('role','alert');
    panel.append(error);
    function clearError(){
      const input=panel.querySelector('[aria-invalid]');
      input?.removeAttribute('aria-invalid');
      input?.removeAttribute('aria-describedby');
      error.textContent='';
    }
    panel.addEventListener('input',e=>{
      if(e.target.hasAttribute('aria-invalid'))clearError();
    });
    form.querySelector('.html-yaml').after(panel);
    const save=document.createElement('label');
    save.className='export-check';
    save.innerHTML='<input type="checkbox" name="saveTemplate">新增或更新时，将模板原文一并存到本机。请先移除私人信息。';
    const checkbox=save.querySelector('input');
    function attachPresetChoice(){
      form.querySelector('.preset-name').before(save);
    }
    function read(){
      const template={};
      clearError();
      for(const [key,input] of Object.entries(inputs)){
        const source=input.value.trim();
        if(!source)continue;
        try{validate(key,source)}
        catch(reason){
          panel.open=true;
          input.closest('label').after(error);
          input.setAttribute('aria-invalid','true');
          input.setAttribute('aria-describedby',error.id);
          error.textContent=labels[key]+' · '+reason.message;
          input.focus();
          input.scrollIntoView({block:'center'});
          error.scrollIntoView({block:'nearest'});
          return false;
        }
        template[key]=source;
      }
      if(!Object.keys(template).length)return null;
      if(scopes.includes(scope.value))template.scope=scope.value;
      return template;
    }
    function reset(values,restored=false){
      checkbox.checked=!!values&&restored;
      scope.value=values?.scope??'both';
      clearError();
      for(const [key,input] of Object.entries(inputs))input.value=values?.[key]??'';
      panel.open=!!values;
    }
    reset(initial);
    return {read,reset,attachPresetChoice};
  }
  return {attach,append,head,valid,applies};
})();
