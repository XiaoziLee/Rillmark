// Find a Markdown block, not the current rendered fragment. A cell editor
// contains a decoded value and a virtual code field may only span one run.
function adjacentParagraphPlan(text,pos,before,first=true,last=true,meta){
  if(pos>0&&/[\udc00-\udfff]/.test(text[pos]))pos--;
  let left=0,right=text.length,partial=false,carried=false;
  if(state.large||state.dense){
    const ranges=call({op:'streamRanges',text,first,last,limit:4096,meta}).ranges;
    const r=ranges.find(r=>pos<r.end)??ranges.at(-1);
    if(!r)throw Error('请先选择段落');
    partial=r.partial;carried=r.carried;
    left=partial?r.blockStart:r.start;
    right=partial?r.blockEnd:r.end;
  }
  if(partial){
    const tail=text.slice(right);
    // Do not cut a block at the storage boundary. A missing edge asks the
    // caller for more source in just the direction of the command.
    if(before&&!first&&(carried||left===0)||
      !before&&!last&&!tail.trim()&&!tail.includes('\n'))return;
    while(right>left&&text[right-1]==='\n')right--;
  }else{
    const start=pos-left;
    const plan=call({op:'scopeEdit',action:'select',value:'block',scope:{},
      text:text.slice(left,right),start,end:start});
    right=left+plan.end;left+=plan.start;
  }
  const block=text.slice(left,right);
  if(!before){
    const marker=carried?meta?.fence:null;
    const fenced=marker?/^[~\x60]/.test(marker):/^ {0,3}(?:~{3,}|\x60{3,})/.test(block);
    if(fenced){
      const end=block.slice(block.lastIndexOf('\n')+1);
      const closed=marker?/^ {0,3}(?:~+|\x60+)[ \t]*$/.test(end)&&
        end.trim().startsWith(marker)&&end.trim().length>=meta.fenceLength:completeFence(block);
      if(!closed)throw Error('请先闭合代码围栏');
    }
  }
  const at=before?left:right;
  // Keep existing line endings untouched, including the final newline.
  // A single line break between adjacent headings still needs another
  // one so that the new text can never become part of either block.
  const prefix=!before?'\n\n':at===0||text.endsWith('\n\n',at)?'':text[at-1]==='\n'?'\n':'\n\n';
  const suffix=before?'\n\n':at===text.length||text.startsWith('\n\n',at)||
    at===text.length-1&&text[at]==='\n'?'':text[at]==='\n'?'\n':'\n\n';
  return {at,value:prefix+suffix,goal:at+prefix.length};
}

// Plan against a private page map. Failed or cancelled reads must not
// dismount the user's selection, rewrite a page or create an undo record.
async function insertStreamParagraph(before,span,valid){
  const store=flow.store,edits=new Map(),stage=createStreamStore(fileInfo,edits);
  const records=new Map(),originals=new Map(),encoder=new TextEncoder();
  const limit=2*1024*1024;
  const large=()=>Error('段落超出 16 个区段或 2 MiB，请在段落'+(before?'开头':'末尾')+'重试');
  let bytes=0;
  async function read(first,end){
    if(end-first>16)throw large();
    for(let page=first;page<end;){
      if(records.has(page)){page++;continue}
      const start=page;
      while(page<end&&!records.has(page))page++;
      if(records.size+page-start>16)throw large();
      const batch=await store.fetch(start,page-start);
      if(!valid())return;
      for(const record of batch){
        const edit=pageEdits.get(record.page);
        if(edit&&edit.original!==record.text)throw Error('文稿内容已变化，请重新选择段落');
        const text=edit?.text??record.text;
        if(text.length>limit||(bytes+=encoder.encode(text).length)>limit)throw large();
        if(edit)edits.set(record.page,edit);
        originals.set(record.page,edit);
        records.set(record.page,record);
      }
    }
    return Array.from({length:end-first},(_,i)=>records.get(first+i));
  }
  const context=page=>page&&(flow.cachedContext(page)??flow.readContext(page));
  let first=Math.max(0,span.start.page-1),end=Math.min(store.total,span.end.page+2);
  while(valid()){
    const entries=await read(first,end);
    if(!entries||!valid())return;
    const meta=first?await context(first):null;
    if(!valid())return;
    if(first&&!meta)throw Error('尚未读到段落上下文，请稍后重试');
    const text=stage.bind(entries);
    const plan=adjacentParagraphPlan(text,stage.local(span.start),before,first===0,end===store.total,meta);
    if(!plan){
      const room=Math.min(4,16-entries.length);
      if(!room)throw large();
      if(before)first=Math.max(0,first-room);
      else end=Math.min(store.total,end+room);
      continue;
    }
    const transaction=stage.edit(plan.at,plan.at,plan.value,false);
    const target=stage.point(plan.goal);
    const [head,count]=streamWindow.range(target.page,store.total);
    const visible=await read(head,head+count);
    if(!visible||!valid())return;
    if(head&&!await context(head))throw Error('尚未读到段落上下文，请稍后重试');
    if(!valid())return;
    for(const [page,original] of originals){
      if(pageEdits.get(page)!==original)throw Error('文稿内容已变化，请重新选择段落');
    }
    transaction.selection={before:span,after:{start:target,end:target,direction:'none'}};
    restoreEdits(pageEdits,transaction.changes,'after');
    pageChanged.forEach(fn=>fn(transaction));
    flow.afterSpan(target,visible);
    status();return;
  }
}

async function insertAdjacentParagraph(before){
  const blocked=()=>state.readOnly||composing||pageBusy||switching||document.querySelector('dialog[open]');
  if(blocked())return;
  if(streamSelection.current)return notify('请将光标放在单个段落中');
  if(state.large&&(pendingSave||flow.reading))return notify('正在读取或保存文稿，请稍后重新插入');
  if(!state.text){draw(0);return}
  try{
    const field=active?.field;
    const [a,b]=field?selection().map(i=>active.start+i):Array(2).fill(
      active?.fragmentCell?state.caret:active?.start??state.caret);
    const direction=field?.selectionDirection??'none';
    if(state.large){
      const store=flow.store,owner=active,source=state.text,caret=state.caret;
      const span={start:store.point(a),end:store.point(b),direction};
      const valid=()=>!blocked()&&!pendingSave&&!flow.reading&&store===flow.store&&active===owner&&
        state.text===source&&state.caret===caret&&!streamSelection.current&&
        (!field||a===owner.start+field.selectionStart&&b===owner.start+field.selectionEnd);
      return await insertStreamParagraph(before,span,valid);
    }
    const {at,value,goal}=adjacentParagraphPlan(state.text,a,before);
    editCommands.record([a,b,direction],[goal,goal,'none'],()=>replaceRange(at,at,value));
    draw(goal);
  }catch(error){notify(error.message)}
}
