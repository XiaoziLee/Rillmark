// One explicit export only. The preset reader and the source YAML never
// supply a complete object to the native writer.
function epubFields(form){
  const panel=document.createElement('details');
  panel.className='epub-fields';
  panel.innerHTML='<summary>书籍信息（选填）</summary>'+
    '<p>这些内容会随电子书分享。只用于本次导出，切换格式或载入预设后清空。</p>'+
    '<button type="button">从文首补全</button> <button type="button">清空书籍信息</button>'+
    '<p role="status">可用文首 YAML 中的单行文字补全空白字段。请核对后再导出。</p>';
  const [load,reset]=panel.querySelectorAll('button');
  const status=panel.querySelector('[role=status]'),format=form.elements.format;
  const controls=new Map();
  const rows=[
    [['title','书名','留空取首个标题'],['subtitle','副标题']],
    [['author','作者'],['publisher','出版社']],
    [['language','语言标签','zh-Hans'],['date','出版日期','YYYY-MM-DD']],
    [['identifier','标识符（ISBN 或其他编号）']],
    [['subject','主题']],[['description','简介']],[['rights','版权说明']]
  ];
  function validate(key,input){
    const text=input.value.trim();
    let message='';
    if(input.value.length>512||/[\p{Cc}\ufffe\uffff]/u.test(input.value))
      message='请填写不超过 512 个字符的单行文字';
    else if(text&&key==='language'&&(text.length>35||!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(text)))
      message='请检查语言标签，例如 zh-Hans 或 en-US';
    else if(text&&key==='date'){
      const date=new Date(text+'T00:00:00Z');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||text.startsWith('0000')||
        !Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==text)
        message='请按 YYYY-MM-DD 填写有效的出版日期';
    }
    input.setCustomValidity(message);
  }
  for(const fields of rows){
    const row=document.createElement('div');row.className='export-row';
    for(const [key,caption,hint] of fields){
      const label=document.createElement('label'),input=document.createElement('input');
      input.name='epub-'+key;input.autocomplete='off';input.maxLength=512;
      if(hint)input.placeholder=hint;
      input.oninput=()=>validate(key,input);
      input.oninvalid=()=>{panel.open=true;status.textContent=input.validationMessage};
      controls.set(key,input);label.append(caption,input);row.append(label);
    }
    panel.append(row);
  }
  form.querySelector('.convert-cover').after(panel);
  const fallback={author:'creator',language:'lang',rights:'copyright'};
  load.onclick=()=>{
    const data=printDocumentFields.scalars(state.text);
    let count=0;
    for(const [key,input] of controls){
      const text=data.get(key)||data.get(fallback[key]);
      if(!text||input.value.trim())continue;
      input.value=text;validate(key,input);count++;
    }
    status.textContent=count?'已补全 '+count+' 项，请核对后导出。':'没有可补全的单行字段。';
  };
  function clear(){
    for(const input of controls.values()){input.value='';input.setCustomValidity('')}
    status.textContent='可用文首 YAML 中的单行文字补全空白字段。请核对后再导出。';
  }
  reset.onclick=clear;
  function update(){
    const hidden=format.value!=='epub';
    if(hidden&&!panel.hidden){panel.open=false;clear()}
    panel.hidden=hidden;
    for(const input of controls.values())input.disabled=hidden;
  }
  function include(settings){
    if(format.value!=='epub')return settings;
    const values={};
    for(const [key,input] of controls){
      const text=input.value.trim();
      if(text)values[key]=text;
    }
    if(Object.keys(values).length)settings.epub=values;
    return settings;
  }
  return {update,include,clear};
}
