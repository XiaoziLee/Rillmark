function insertReference(){
  const target=annotationTarget();
  if(!target)return;
  const box=document.createElement('dialog');
  box.id='reference-command';box.className='annotation-dialog';box.setAttribute('aria-label','插入引用链接');
  box.innerHTML='<form><strong>插入引用链接</strong>'+
    '<label>链接文字<input name="caption" maxlength="2048"></label>'+
    '<label>引用标识<input name="label" required maxlength="96" autocomplete="off"></label>'+
    '<label>地址<input name="dest" maxlength="8192" placeholder="网址、相对路径或 #标题，复用时留空"></label>'+
    '<label>悬停标题（可选）<input name="title" maxlength="2048"></label>'+
    '<label class="only"><input type="checkbox" name="only">只在段后添加定义</label>'+
    '<output role="status"></output><footer><button type="button">取消</button><button type="submit">插入</button></footer></form>';
  const form=box.querySelector('form'),fields=form.elements;
  const [caption,label,dest,title,only]=form.querySelectorAll('input');
  const [cancel,submit]=form.querySelectorAll('button'),output=form.querySelector('output');
  const value=target.text.slice(target.start,target.end);
  caption.value=value;caption.readOnly=!!value;
  if(/^[\p{L}\p{N}_. -]{1,96}$/u.test(value))label.value=value.trim().replace(/ +/g,' ');
  only.onchange=()=>{caption.disabled=only.checked};
  const alive=()=>box.open&&target.valid();
  const close=restore=>{
    box.close();box.remove();
    if(restore)target.restore();
  };
  cancel.onclick=()=>close(true);
  box.oncancel=e=>{e.preventDefault();close(true)};
  box.onkeydown=e=>e.stopPropagation();
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    if(!alive())return close(false);
    const data={label:label.value.trim(),caption:caption.value,dest:dest.value.trim(),title:title.value,only:only.checked};
    if(!data.only&&!data.caption.trim()){output.textContent='请填写链接文字';return}
    if(!data.label){output.textContent='请填写引用标识';return}
    for(const item of fields)if(item!==cancel)item.disabled=true;
    try{
      let entry;
      if(state.large||state.dense){
        output.textContent='正在检查文稿中的定义，可随时取消…';
        const row=await referenceIndex.find(data.label,alive);
        if(!row)throw Error('文稿已变化，请重新选择');
        entry=row.entry;
      }else{
        const definitions=referenceDefinitions();
        definitions.collect(state.text);entry=definitions.get(data.label);
      }
      if(!alive())return close(false);
      if(entry){
        if(data.dest||data.title||data.only)throw Error('该标识已定义。请留空地址和标题后复用，或更换标识');
        data.dest=entry.dest;data.title=entry.title;data.existing=true;
      }else if(!data.dest)throw Error('未找到该标识，请填写新地址');
      const plan=call({op:'edit',action:'reference-link',value:JSON.stringify(data),text:target.text,
        start:target.start,end:target.end});
      target.apply(plan,!entry);close(false);
      active?.field?.focus({preventScroll:true});
    }catch(error){
      if(box.open)output.textContent=error.message;
      for(const item of fields)item.disabled=false;
      caption.disabled=only.checked;
    }
  };
  document.body.append(box);box.showModal();
  (value?label.value?dest:label:caption).focus();
}
