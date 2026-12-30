// A repeated header has no source coordinates in its fragment. Navigate
// by physical rows, using the parser's block boundaries as the authority.
const streamGridPath=(()=>{
  function line(text,start,stop){
    const nl=text.indexOf('\n',start);
    return text.slice(start,nl<0?stop:Math.min(stop,nl));
  }
  function locate(text,at,{source,col,step=0,selection,select,append,wholeRow},context){
    if(at==null||at<0||at>=text.length||at&&text[at-1]!=='\n')return;
    // A complete grid uses its own Markdown block as the anchor. A row
    // number alone cannot identify the table after repagination.
    if(wholeRow!=null){
      if(text.slice(at,at+source.length)===source)return {pos:at+1,row:wholeRow,col};
      return;
    }
    const plan=call({op:'streamRanges',text,...context,limit:4096});
    const ranges=splitStreamTables(plan.ranges,text,context.meta);
    const current=ranges.find(r=>at<r.end);
    if(current?.kind!=='table'||!current.partial)return;
    const {blockStart,blockEnd,carried}=current;
    if(line(text,at,blockEnd)!==source)return;
    let row=at;
    if(step>0){
      row+=source.length+1;
      if(!carried&&at===blockStart)row+=line(text,row,blockEnd).length+1;
    }
    if(step<0){
      if(row===blockStart)return;
      row=text.lastIndexOf('\n',row-2)+1;
      // The separator is never a data row, including when a large
      // header consumed the preceding run by itself.
      if(!carried&&row===blockStart+line(text,blockStart,blockEnd).length+1)row=blockStart;
    }
    // The last DOM row is often just the last row of a visible fragment.
    // Only an exact parser boundary with a complete following line or
    // physical EOF is evidence that a new row may be inserted.
    if(append&&step>0&&row>=blockEnd){
      const ended=row===blockEnd||context.last&&blockEnd===text.length&&row===blockEnd+1;
      if(ended&&(context.last||text.indexOf('\n',blockEnd)>=0))return {append:true};
      return;
    }
    if(row<blockStart||row>=blockEnd)return;
    const owner=ranges.find(r=>row<r.end);
    if(owner?.kind!=='table'||owner.blockStart!==blockStart)return;
    const part=streamContext(text,owner,context.meta,context.last)?.gridPart;
    if(!part)return;
    if(row===blockStart&&!part.repeated){
      if(owner.start!==row)return;
    }else if(row<owner.start+part.rowsAt||row>=owner.start+part.rowsEnd)return;
    const raw=line(text,row,blockEnd);
    const cell=call({op:'grid',action:'fragmentCell',text:raw,col});
    // Only the verified destination row knows the decoded length. A
    // repeated heading or the escaped Markdown may have a different size.
    return {pos:row+cell.start,fragmentRow:row,col,selection:select?[0,cell.value.length]:selection};
  }
  function step(input,direction,col,{extend=false,selection,select=false,quiet=false}={}){
    if(active?.fragmentCell?.input!==input||document.activeElement!==input)return;
    const owner=active,request=owner.fragmentCell.capture();
    const [start,end]=request.selection;
    const valid=()=>owner===active&&input.isConnected&&input===document.activeElement&&
      input.value===request.value&&input.selectionStart===start&&input.selectionEnd===end;
    const move={source:request.source,col,step:direction,selection,select};
    if(extend&&direction>0&&pendingSave===null)
      move.append=()=>{
        if(valid()&&pendingSave===null&&!document.querySelector('dialog[open]'))
          streamGridRows.apply(input,'After',col);
      };
    flow.focusCell(request.point,move,valid).then(ok=>{
      if(!ok&&!quiet&&valid()&&!composing&&!pageBusy)notify('已到可编辑表格边界');
    });
  }
  function capture(whole=false){
    if(composing||state.raw||state.readOnly)return;
    if(whole&&window.__rillMac===true&&active?.block.kind==='table'&&!active.fragmentCell){
      const input=document.activeElement;
      if(input.matches('.grid-editor :is(input,textarea.mac-grid-lines)[data-row][data-col]')&&active.node.contains(input)){
        return {point:flow.store.point(active.start),source:state.text.slice(active.start,active.end),
          wholeRow:Number(input.dataset.row),col:Number(input.dataset.col),value:input.value,
          selection:[input.selectionStart,input.selectionEnd,input.selectionDirection]};
      }
    }
    return active?.fragmentCell?.capture();
  }
  function restore(snapshot,point=snapshot?.point){
    if(!snapshot||!point||!flow.store)return Promise.resolve(false);
    const owner=active,focus=document.activeElement;
    return flow.focusCell(point,snapshot,()=>active===owner&&document.activeElement===focus&&
      !document.querySelector('dialog[open]'));
  }
  function cancelled(snapshot){
    if(!snapshot||composing||pageBusy||switching)return;
    if(snapshot.wholeRow!=null){
      if(active?.block.kind!=='table'||state.text.slice(active.start,active.end)!==snapshot.source)return;
      const input=active.node.querySelector('.grid-editor :is(input,textarea.mac-grid-lines)[data-row="'+snapshot.wholeRow+'"][data-col="'+snapshot.col+'"]');
      if(input?.value!==snapshot.value)return;
      input.focus({preventScroll:true});input.setSelectionRange(...snapshot.selection);
      return;
    }
    const cell=active?.fragmentCell;
    if(!cell?.input.isConnected||cell.input.value!==snapshot.value)return;
    const {point,source,col}=cell.capture();
    if(source!==snapshot.source||col!==snapshot.col||streamSpan.compare(point,snapshot.point))return;
    cell.input.focus({preventScroll:true});
    cell.input.setSelectionRange(...snapshot.selection);
  }
  function saved(snapshot,anchor){
    if(!state.large||!flow.store||!anchor||anchor.from!==snapshot.point.page||
       anchor.page!==flow.store.pieces[0].page||!Number.isSafeInteger(anchor.offset)||anchor.offset<0)return;
    return restore({...snapshot,remapped:true},{page:anchor.page,offset:anchor.offset+snapshot.point.offset});
  }
  return {locate,step,capture,restore,saved,cancelled};
})();
