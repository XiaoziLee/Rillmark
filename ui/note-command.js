// Group both edits in a single local replacement. Keeping the definition
// beside its paragraph avoids copying the intervening text of a large file.
function annotationTarget(){
  if(state.readOnly||switching||pageBusy||composing||streamSelection.current||
      document.querySelector('dialog[open],#find-panel,#page-search'))return;
  if(!active)draw(state.caret);
  const owner=active,f=owner?.field,doc=fileInfo,source=state.text;
  if(!f||owner.inlineEquation||!state.raw&&!['paragraph','heading','quote','list'].includes(owner.block.kind))
    return notify('请将光标放在正文中');
  const [a,b]=selection().map(x=>owner.start+x),direction=f.selectionDirection;
  let left=owner.start,right=owner.end;
  if(state.raw){
    try{
      const plan=call({op:'scopeEdit',action:'select',value:'block',scope:{},
        text:f.value,start:b-left,end:b-left});
      right=left+plan.end;left+=plan.start;
    }catch(e){return notify(e.message)}
  }
  if(a<left||b>right||right-left>256*1024)return notify('请在同一段文字中操作');
  const text=source.slice(left,right),store=flow.store;
  const valid=()=>!state.readOnly&&!switching&&!pageBusy&&!composing&&doc===fileInfo&&owner===active&&
    f.isConnected&&source===state.text&&store===flow.store&&owner.start+f.selectionStart===a&&owner.start+f.selectionEnd===b;
  function apply(plan,definition){
    if(!valid())throw Error('编辑位置已改变，请重新选择');
    let next=plan.text;
    if(definition){
      const following=source.slice(right,right+2);
      const last=right===source.length&&(!state.large||store.pieces.at(-1).page===store.total-1);
      if(!last&&!text.endsWith('\n')&&!following.startsWith('\n'))throw Error('请在完整段落中插入定义');
      if(!last&&!(next.slice(-2)+following).includes('\n\n'))next+='\n';
    }
    const start=left+plan.start,end=left+plan.end;
    editCommands.record([a,b,direction],[start,end,'none'],()=>replaceRange(left,right,next));
    draw(start,end);
  }
  return {text,start:a-left,end:b-left,valid,apply,point:state.large?flow.store.point(b):{page:0,offset:b},
    restore(){if(valid())f.focus({preventScroll:true})}};
}

function insertFootnote(){
  const target=annotationTarget();
  if(!target)return;
  const box=document.createElement('dialog');
  box.id='note-command';box.className='annotation-dialog';box.setAttribute('aria-label','插入脚注');
  box.innerHTML='<form><strong>插入脚注</strong>'+
    '<label>标识<input id="note-label" required maxlength="64" autocomplete="off"></label>'+
    '<label>说明<textarea id="note-body" rows="4" placeholder="可写 Markdown。复用已有脚注时留空"></textarea></label>'+
    '<output role="status"></output><footer><button type="button">取消</button><button type="submit">插入</button></footer></form>';
  const form=box.querySelector('form'),label=form.querySelector('input'),body=form.querySelector('textarea');
  const [cancel,insert]=form.querySelectorAll('button'),info=form.querySelector('output');
  const rows=call({op:'scanNotes',text:state.text,inline:state.inline}),used=new Set(rows.map(row=>row.label));
  let next=1;while(used.has(String(next)))next++;
  label.value=String(next);
  const alive=()=>box.open&&target.valid();
  function close(restore){
    box.close();box.remove();
    if(restore)target.restore();
  }
  cancel.onclick=()=>close(true);
  box.oncancel=e=>{e.preventDefault();close(true)};
  box.onkeydown=e=>e.stopPropagation();
  form.onsubmit=async e=>{
    e.preventDefault();
    if(insert.disabled)return;
    if(!alive())return close(false);
    const id=label.value.trim(),key=id.toLowerCase(),description=body.value.trim();
    if(!/^[\p{L}\p{N}_.-]{1,64}$/u.test(id)){
      info.textContent='标识只能包含文字、数字、点、连字符和下划线';return;
    }
    insert.disabled=label.readOnly=body.readOnly=true;
    try{
      let existing;
      if(state.large||state.dense){
        info.textContent='正在检查文稿中的同名脚注，可随时取消…';
        const result=await footnoteIndex.lookup(key,target.point,alive);
        if(!result)throw Error('未能完成脚注检查，请重试');
        existing=!!result.entry?.definition;
      }else existing=rows.some(r=>r.definition&&r.label.toLowerCase()===key);
      if(!alive())return close(false);
      const plan=call({op:'edit',action:existing?'reuse-note':'add-note',value:id+'\n'+description,
        text:target.text,start:target.start,end:target.end});
      target.apply(plan,!existing);close(false);
      active?.field?.focus({preventScroll:true});
    }catch(error){
      if(box.open)info.textContent=error.message;
      insert.disabled=label.readOnly=body.readOnly=false;
    }
  };
  document.body.append(box);box.showModal();body.focus();
}
