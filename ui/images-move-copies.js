// Moving an existing file and creating a new copy have different undo
// semantics. Never remove extracted images when a user undoes a move.
function reviewedPictureCopies(list,items,update){
  if(!items.length)return ()=>[];
  const panel=document.createElement('details'),title=document.createElement('summary');
  const local=items.filter(item=>!item.remote).length;
  title.textContent='另存嵌入图 '+local+' 张、网络图 '+(items.length-local)+' 张';
  panel.append(title);list.append(panel);
  panel.ontoggle=()=>{
    if(!panel.open||panel.children.length!==1)return;
    const tip=document.createElement('small');
    tip.textContent='仅复制勾选项。提交移动前会先保存副本，取消移动或撤销后副本仍保留。'+
      (items.length>local?'下载 HTTPS 图片会向该网站透露你的 IP 地址，不携带 Cookie，不跟随重定向。':'');
    panel.append(tip);
    for(const item of items){
      const row=document.createElement('label'),check=item.check=document.createElement('input');
      check.type='checkbox';check.onchange=update;
      row.append(check,(item.remote?.href||'嵌入 · '+item.label)+' · '+item.refs.length+' 处');
      panel.append(row);
    }
    update();
  };
  return running=>{
    const chosen=items.filter(item=>item.check?.checked);
    for(const item of items)if(item.check)item.check.disabled=running;
    title.textContent='另存嵌入图 '+local+' 张、网络图 '+(items.length-local)+' 张'+
      (chosen.length?'（已选 '+chosen.length+' 张）':'');
    return chosen;
  };
}

// Rewrite the verified ranges in source order across both resource types.
function pictureBatchText(source,edits){
  const sorted=edits.slice().sort((a,b)=>a.start-b.start);
  let text='',at=0;
  for(const edit of sorted){
    if(!edit.text||edit.start<at||edit.start>=edit.end||edit.end>source.length||
       source.slice(edit.start,edit.end)!==edit.raw)throw Error('引用已变化，请重新选择');
    text+=source.slice(at,edit.start)+edit.text;at=edit.end;
  }
  text+=source.slice(at);
  if(new Blob([text]).size+4>LIMIT)throw Error('修改后文稿会超过 2 MiB');
  return {text,caret:sorted[0].start};
}
