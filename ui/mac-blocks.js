// Keep native editing, selection and history in Markdown coordinates. Only
// the visual lines omit their block markers. Never reinterpret a source/code
// fragment as a complete paragraph just because its first byte is '#'.
const macBlocks=(()=>{
  const enabled=desktop&&window.__rillMac===true;
  // The renderer deliberately omits empty paragraphs. Only the writing
  // surface needs caret stops for extra Returns, never the exported HTML.
  // Stream runs own the separators following their last block. A run edge
  // in the middle of the file is not a document edge.
  function paragraphs(parsed,start=0,end=state.text.length,first=true,last=true){
    if(!enabled||state.raw||state.readOnly||end-start<2)return parsed;
    const result=[];
    let left=start,leading=first&&start===0;
    function gap(right,trailing){
      const from=left+(leading?0:2),to=right-(trailing?0:2);
      if(to<from||right-left<2||/[^\n]/.test(state.text.slice(left,right)))return;
      // A huge pasted run of line breaks should never allocate one DOM
      // node per pair. Retain both ends. draw() can still target any offset.
      const count=Math.floor((to-from)/2)+1;
      for(let i=0;i<count;i++){
        if(i===64&&count>128)i=count-64;
        const at=from+i*2;
        result.push({start:at,end:at,kind:'paragraph',html:'<p></p>'});
      }
    }
    for(const block of parsed){
      gap(block.start,false);
      // Markdown omits a trailing whitespace-only continuation. Restore
      // its editable extent when redoing Shift-Return before typing text.
      if(block.kind==='list'&&block.end-block.start<8192&&state.text[block.end]==='\n'&&state.text[block.end+1]===' '){
        let stop=block.end;
        for(let n=0;n<128&&stop+2<end&&state.text[stop]==='\n'&&state.text[stop+1]===' ';n++){
          let i=stop+1;
          while(i<end&&i-stop<=28&&state.text[i]===' ')i++;
          if(i<end&&state.text[i]!=='\n')break;
          stop=i;
        }
        if(stop>block.end){
          const row=describe(state.text.slice(block.start,stop),block)?.rows.at(-1);
          if(row?.continuation&&!row.loose)block.end=stop;
        }
      }
      result.push(block);
      left=block.end;leading=false;
    }
    gap(end,last&&end===state.text.length);
    return result;
  }
  function typedHeading(source){
    if(!enabled||state.raw||!active)return;
    if(source.startsWith('>')&&source.length<=8192){
      const at=active.field.selectionStart;
      const start=source.lastIndexOf('\n',at-1)+1;
      const marker=/^(?:> )+#{1,6}[ \t]/;
      const here=marker.test(source.slice(start,at));
      if(!here)active.quoteDraft=undefined;
      else if(!marker.test(state.text.slice(active.start+start,Math.min(active.end,active.start+start+19))))
        active.quoteDraft=start;
    }
    if(active.block.kind!=='paragraph')return;
    const title=/^#{1,6}[ \t]/;
    if(!title.test(source))active.draftHeading=false;
    else if(!title.test(state.text.slice(active.start,active.start+7)))active.draftHeading=true;
  }
  // Project a quoted list with the same parser as a top-level list.
  // The referenced range contains exactly its source rows, never the
  // heading, paragraph or different quote depth on either side.
  function quotedLists(source,rows,block){
    const marker=/^ {0,12}([-*+]|\d{1,9}[.)]) /;
    const content=row=>source.slice(row.inner,row.end);
    for(let i=0;i<rows.length;){
      const first=rows[i],head=marker.exec(content(first));
      if(!head){i++;continue}
      const parts=[],members=[];
      let j=i;
      for(;j<rows.length&&rows[j].depth===first.depth;j++){
        const row=rows[j],text=content(row),m=marker.exec(text);
        if(!text){
          const following=rows[j+1];
          if(!following||following.depth!==row.depth||!content(following))break;
          const next=content(following);
          const upcoming=marker.exec(next);
          if(upcoming?(upcoming[1].length===1)!==(head[1].length===1):!next.startsWith('  '))break;
        }else if(m){
          if((m[1].length===1)!==(head[1].length===1))break;
        }else if(!text.startsWith('  '))break;
        parts.push(text);
        if(text)members.push(row);
      }
      if(!parts.length||!parts.at(-1)||!/^ {0,3}(?:[-*+]|\d{1,9}[.)]) /.test(parts[0]))return false;
      const plan=describe(parts.join('\n'),block);
      if(!plan||plan.rows.length!==members.length)return false;
      const group={start:first.start,end:rows[j-1].end,tag:plan.tag};
      for(let n=0;n<members.length;n++){
        const row=members[n],item=plan.rows[n];
        row.list=group;
        row.body=row.inner+item.body-item.start;
        row.level=item.level;row.number=item.number;row.task=item.task;
        row.continuation=item.continuation;row.loose=item.loose;
      }
      // Blanks between loose items have no visual line of their own.
      for(let k=i;k<j;k++)if(!rows[k].list)rows[k].listGap=true;
      i=j;
    }
    return true;
  }
  function describe(source,block){
    if(!enabled||!source||source.length>8192||state.raw||state.readOnly||block.literal||
        !['paragraph','heading','quote','list'].includes(block.kind))return;
    if(/^ {0,3}(?:[-*+]|\d{1,9}[.)]) /.test(source)){
      const rows=[];
      let start=0,tag;
      for(const line of source.split('\n')){
        const m=/^( {0,12})([-*+]|\d{1,9}[.)]) /.exec(line);
        if(rows.length>=128)return;
        const prev=rows.at(-1);
        if(!line&&prev&&start===prev.end+1&&start<source.length){start++;continue}
        const loose=prev!=null&&start===prev.end+2;
        if(!m){
          // A soft break has no empty separator. Both types of continuation
          // must match the indentation of the owning marker exactly.
          if(!prev||!line.startsWith(' '.repeat(prev.width))||loose&&!line[prev.width]||
             /[ \t>~#`]/.test(line[prev.width]))return;
          rows.push({start,end:start+line.length,body:start+prev.width,level:prev.level,
            width:prev.width,loose,continuation:true});
          start+=line.length+1;continue;
        }
        const level=Math.floor(m[1].length/2);
        const ordered=m[2].length>1;
        tag??=ordered?'ol':'ul';
        if((tag==='ol')!==ordered||level>(rows.at(-1)?.level??-1)+1)return;
        const end=start+line.length;
        const task=/^\[([ xX])\] /.exec(line.slice(m[0].length));
        const body=start+m[0].length+(task?4:0);
        rows.push({start,end,body,level,width:m[0].length,loose,number:ordered?parseInt(m[2],10):null,task:task?.[1]});
        start=end+1;
      }
      return {tag,rows};
    }
    if(source.startsWith('>')){
      const rows=[];
      let start=0;
      for(const line of source.split('\n')){
        if(rows.length>=128)return;
        const prefix=/^(?:> )*>$/.test(line)?line:/^(?:> )+/.exec(line)?.[0];
        const end=start+line.length;
        if(!prefix)return;
        if(/^>\s*(?:\[![A-Za-z]+\]|[~`]{3})/.test(line))return;
        const depth=Math.ceil(prefix.length/2);
        if(depth>6)return;
        const inner=start+prefix.length;
        const title=/^(#{1,6})[ \t]+/.exec(line.slice(prefix.length));
        const heading=title?.[1].length;
        const body=inner+(title?.[0].length??0);
        const draft=!!title&&block===active?.block&&active.quoteDraft===start;
        rows.push({start,inner,body,end,depth,heading,draft});start=end+1;
      }
      if(!quotedLists(source,rows,block))return;
      return {tag:'blockquote',rows};
    }
    const m=/^(#{1,6})([ \t]+|$)/.exec(source);
    if(m&&!source.includes('\n')){
      const waiting=!m[2];
      const draft=!waiting&&active?.block===block&&!!active?.draftHeading;
      return {tag:'h'+m[1].length,waiting,draft,rows:[{start:0,body:waiting?0:m[0].length,end:source.length}]};
    }
  }
  // A typeset formula has a source range as well as an editable TeX body.
  // Only normal navigation should enter the body. An explicit history or
  // source-mode selection may intentionally address the delimiters.
  function equationEdge(block,backwards){
    if(!enabled||state.raw||state.readOnly||block?.kind!=='math'||block.literal)return;
    const bounds=equationBounds(state.text.slice(block.start,block.end));
    if(bounds)return block.start+(backwards?bounds.end:bounds.start);
  }
  function codeEdge(block,backwards){
    if(!enabled||state.raw||state.readOnly||block?.kind!=='code'||block.literal||
        block.end-block.start>65536)return;
    const fence=completeFence(state.text.slice(block.start,block.end));
    if(fence)return block.start+(backwards?fence.bodyEnd:fence.body);
  }
  function last(block){
    return equationEdge(block,true)??codeEdge(block,true)??block.end;
  }
  function first(block){
    if(block.kind==='math')return equationEdge(block,false)??block.start;
    if(block.kind==='code')return codeEdge(block,false)??block.start;
    if(!enabled||state.raw||block.end-block.start>8192)return block.start;
    const plan=describe(state.text.slice(block.start,block.end),block);
    return block.start+(plan?.rows[0].body??0);
  }
  // A single > between two quoted paragraphs is spacing, not a line
  // to type into. Empty list items, including tasks, remain reachable.
  function visible(plan){
    if(plan.tag!=='blockquote')return plan.rows;
    return plan.rows.filter((r,i,rows)=>r.list||r.heading||r.end!==r.body||i===0||i===rows.length-1);
  }
  const quoteAnchors='blockquote :is(p:not(li > p:first-child),li,h1,h2,h3,h4,h5,h6)';
  // The quote rule and gap have no text node of their own. The next
  // visible line owns this space, including before a nested paragraph.
  function quotePoint(event,root,block){
    if(!enabled||!event.target?.matches?.('blockquote,.mac-quote-gap')||
       block&&block.end-block.start>8192)return;
    const source=block?state.text.slice(block.start,block.end):root.layout?.source;
    const plan=describe(source,block??active.block);
    if(plan?.tag!=='blockquote')return;
    const rows=visible(plan),lines=root.querySelectorAll(block?quoteAnchors:'.mac-quote-line,blockquote li,.mac-list-follow,.mac-list-soft');
    // A soft break can share a rendered paragraph. Never guess if the
    // visible rows and their source offsets do not map one-to-one.
    if(lines.length!==rows.length)return;
    for(const [i,node] of lines.entries()){
      if(node.getBoundingClientRect().bottom>event.clientY)
        return {node,local:0,at:rows[i].body};
    }
  }
  // The HTML renderer adds newlines around list and quote elements and
  // after checkboxes. They must not consume any Markdown in the search for
  // the next text run. Pair row anchors in DOM order, including child lists.
  function textRows(block,raw,projection){
    if(!enabled||!['list','quote'].includes(block.kind))return;
    const plan=describe(raw,block);
    if(!plan)return;
    const rows=visible(plan),list=block.kind==='list';
    const anchors=block.node.querySelectorAll(list?'li,li > p:not(:first-child),li br':quoteAnchors+',blockquote br');
    // A trailing empty quotation has a caret stop in the live editor,
    // but no paragraph node in the rendered block. Earlier rows still
    // have a one-to-one mapping. Ignore only missing *empty* tail rows.
    if(!list)while(rows.length>anchors.length&&rows.at(-1).body===rows.at(-1).end)rows.pop();
    if(anchors.length!==rows.length)return;
    const display=i=>projection?.display(i)??i;
    let i=-1;
    return node=>{
      while(i+1<anchors.length&&(anchors[i+1].compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING))i++;
      if(i>=0)return [display(rows[i].body),display(rows[i].end)];
    };
  }
  // A run after a link can repeat the literal address. The text walker
  // must skip ](destination), even when the link has a formatted label.
  function addresses(block,source,projection){
    if(!enabled||state.raw||source.length>8192||!source.includes('](')||!block.node.querySelector('a'))return;
    const plan=describe(source,block);
    if(!plan&&block.kind!=='paragraph')return;
    const runs=plan?project(plan,source,syntaxFeatures):
      call({op:'inlineProjection',text:source,inline:state.inline,syntax:syntaxFeatures});
    const display=i=>projection?.display(i)??i;
    return runs?.filter(r=>r.tag==='a').map(r=>[display(r.tail),display(r.end)]);
  }
  function project(plan,source,syntax,inlineBodies){
    const runs=[];
    for(const {body,end} of plan.rows){
      const text=source.slice(body,end);
      if(!text)continue;
      const spans=inlineBodies?.filter(([a,b])=>a>=body&&b<=end).map(([a,b])=>[a-body,b-body]);
      const items=call({op:'inlineProjection',text,inline:state.inline,syntax,inlineBodies:spans});
      if(items)for(const r of items)runs.push({...r,start:r.start+body,body:r.body+body,tail:r.tail+body,end:r.end+body});
    }
    return runs;
  }
  function taskBox(row){
    const box=document.createElement('input'),editor=active,f=editor.field;
    const at=row.body-3;
    box.type='checkbox';box.tabIndex=-1;box.className='mac-live-task';
    box.checked=row.task!==' ';
    box.onmousedown=e=>e.preventDefault();
    box.onclick=e=>{
      e.stopPropagation();
      if(!box.isConnected||editor!==active||composing||switching||state.readOnly||pageBusy||state.raw||
         streamSelection.current||f.value[at]!==row.task||f.value!==state.text.slice(editor.start,editor.end))
        return e.preventDefault();
      const next=box.checked?'x':' ';
      const caret=[editor.start+f.selectionStart,editor.start+f.selectionEnd,f.selectionDirection];
      editCommands.record(caret,caret,()=>{
        f.setRangeText(next,at,at+1,'preserve');f.focus({preventScroll:true});syncField(false);
      });
    };
    return box;
  }
  function mount(plan,view,append,marker){
    const container=document.createElement(plan.tag);
    view.classList.add('mac-structured');
    if(plan.waiting)container.className='mac-prefix';
    if(plan.draft){
      container.className='mac-heading-draft';
      marker(container,0,plan.rows[0].body);
    }
    view.append(container);
    function appendItem(row,tag,levels){
      while(levels.length>row.level+1)levels.pop();
      if(levels.length===row.level){
        const sub=document.createElement(tag);
        if(tag==='ol')sub.start=row.number;
        levels.at(-1).lastElementChild.append(sub);levels.push(sub);
      }
      if(row.continuation){
        const text=document.createElement('div');
        text.className=row.loose?'mac-list-follow':'mac-list-soft';levels.at(-1).lastElementChild.append(text);
        append(text,row.body,row.end);
        return;
      }
      const item=document.createElement('li');
      if(row.loose)item.className='mac-list-loose';
      levels.at(-1).append(item);
      if(row.task!=null)item.append(taskBox(row));
      append(item,row.body,row.end);
    }
    const levels=[container];
    let listLevels;
    if(plan.tag==='ol')container.start=plan.rows[0].number;
    for(const row of plan.rows){
      if(row.listGap)continue;
      if(row.level!=null&&!row.list){
        appendItem(row,plan.tag,levels);
      }else if(plan.tag==='blockquote'){
        // Reuse the same rule through soft breaks and paragraph gaps.
        while(levels.length>row.depth)levels.pop();
        while(levels.length<row.depth){
          const nested=document.createElement('blockquote');
          levels.at(-1).append(nested);levels.push(nested);
        }
        if(row.list){
          if(row.start===row.list.start){
            const list=document.createElement(row.list.tag);
            if(row.list.tag==='ol')list.start=row.number;
            levels.at(-1).append(list);listLevels=[list];
          }
          appendItem(row,row.list.tag,listLevels);
          continue;
        }
        const line=document.createElement(row.heading?'h'+row.heading:'div');
        const gap=!row.heading&&row.start>0&&row.end<plan.rows.at(-1).end&&row.end===row.body;
        line.className=gap?'mac-quote-gap':'mac-quote-line';
        levels.at(-1).append(line);
        if(row.heading)line.classList.add('mac-quote-heading');
        if(row.draft){
          line.classList.add('mac-heading-draft');
          marker(line,row.inner,row.body);
        }
        append(line,row.body,row.end);
      }else append(container,row.body,row.end);
    }
  }
  function current(event,range=false){
    const f=event.target;
    if(!enabled||f!==active?.field||composing||event.isComposing||event.keyCode===229||
       state.readOnly||state.raw||pageBusy||switching||event.defaultPrevented||streamSelection.current||
       !range&&f.selectionStart!==f.selectionEnd)return;
    const plan=describe(f.value,active.block);
    if(!plan||plan.waiting)return;
    const at=f.selectionStart,row=plan.rows.find(r=>r.start<=at&&r.end>=at);
    if(row)return {f,row,at,plan};
  }
  function quoteListEdit(event,{f,row,at},action){
    const {start,end}=row.list,base=active.start;
    if(at<row.body||f.selectionEnd>(event?row.end:end)||event&&!event.cancelable)return false;
    const text=f.value.slice(start,end);
    const edit=call({op:'macQuoteList',action,text,value:listEditMode(),
      start:at-start,end:f.selectionEnd-start});
    if(!edit)return false;
    event?.preventDefault();
    if(text===edit.text)return true;
    const direction=event?'none':f.selectionDirection;
    const to=[base+start+edit.start,base+start+edit.end,direction];
    editCommands.record([base+at,base+f.selectionEnd,f.selectionDirection],to,()=>{
      f.setRangeText(edit.text,start,end,'end');
      f.setSelectionRange(edit.start+start,edit.end+start,direction);
      syncField(false);
    });
    showCaret();
    return true;
  }
  function listCommand(action,skip=false){
    if(!enabled||!active?.field||!active.field.value.startsWith('>'))return false;
    const info=current({target:active.field},true);
    if(!info?.row.list)return false;
    // Never let a command that crosses groups fall through to an edit
    // that would treat the outer quote marker as part of a list item.
    if(!skip)quoteListEdit(null,info,action);
    return true;
  }
  function listBreak(event,{f,row,at}){
    if(!event.cancelable||at<row.body||f.selectionEnd>row.end)return false;
    if(!event.shiftKey&&!row.continuation&&(row.number==null||row.end===f.value.length))return false;
    const base=active.start,end=f.selectionEnd;
    const edit=call({op:'macListBreak',text:f.value,start:at,end,action:event.shiftKey?'soft':''});
    if(!edit)return false;
    event.preventDefault();
    const to=base+edit.start;
    editCommands.record([base+at,base+end,f.selectionDirection],[to,to,'none'],()=>{
      // An unfinished continuation contains only spaces. Keep this editor
      // alive even though the Markdown renderer may trim that line.
      f.value=edit.text;f.setSelectionRange(edit.start,edit.end);syncField(false);
    });
    showCaret();
    return true;
  }
  function headingEnter(event,{f,row,at}){
    if(!event.cancelable||at<row.body)return false;
    const base=active.start,stop=active.end,end=f.selectionEnd;
    // Pass only line breaks, never a slice through a surrogate pair.
    const left=base>1&&state.text[base-1]==='\n'&&state.text[base-2]!=='\n'?'\n':'';
    const right=stop+1<state.text.length&&state.text[stop]==='\n'&&state.text[stop+1]!=='\n'?'\n':'';
    const edit=call({op:'macHeadingEnter',text:f.value,start:at,end,left,right,
      action:active.block.kind==='heading'?'existing':'typing'});
    if(!edit)return false;
    event.preventDefault();
    const to=base+edit.start;
    editCommands.record([base+at,base+end,f.selectionDirection],[to,to,'none'],()=>replaceActive(edit.text));
    draw(to);
    return true;
  }
  function forwardDelete(event,info){
    if(!info||!event.cancelable)return false;
    const {f,row,at,plan}=info;
    if(at!==row.end||at===f.value.length)return false;
    const rows=visible(plan),index=rows.indexOf(row),next=rows[index+1];
    if(index<0||!next)return false;
    event.preventDefault();
    if(row.list&&next.list===row.list){
      quoteListEdit(event,info,'delete');
      return true;
    }
    // A quote's next visible paragraph may follow a hidden marker line.
    // Reuse the reverse join only when it lands on this exact line end.
    const edit=row.depth!=null?
      call({op:'macQuoteBackspace',text:f.value,start:next.body}):
      call({op:'macListDelete',text:f.value,start:at});
    if(!edit||edit.start!==at)return true;
    const pos=active.start+at,point=[pos,pos,'none'];
    editCommands.record(point,point,()=>replaceActive(edit.text));
    draw(pos);
    return true;
  }
  function unstyle(event,info){
    if(!info||!event.cancelable)return false;
    const {f,row,at}=info;
    if(info.plan.draft||row.draft||at!==row.body||row.body===row.start)return false;
    event.preventDefault();
    if(row.list){
      quoteListEdit(event,info,'backspace');
      return true;
    }
    if(row.depth!=null||row.level!=null){
      const op=row.depth!=null?'macQuoteBackspace':'macListBackspace';
      const edit=call({op,text:f.value,start:at});
      if(!edit)return true;
      const from=active.start+at,to=active.start+edit.start;
      editCommands.record([from,from,'none'],[to,to,'none'],()=>replaceActive(edit.text));
      draw(to);
      return true;
    }
    const start=active.start+row.start,end=active.start+row.body;
    editCommands.record([end,end,'none'],[start,start,'none'],()=>{
      f.setRangeText('',row.start,row.body,'start');syncField(false);
    });
    draw(start);
    return true;
  }
  if(enabled){
    hooks.key.unshift((event,key,mod)=>{
      if(key==='enter'&&!mod&&!event.altKey){
        const info=current(event,true);
        if(info?.row.list)return quoteListEdit(event,info,event.shiftKey?'soft':'enter');
        if(info?.row.level!=null)return listBreak(event,info);
        if(info&&/^h[1-6]$/.test(info.plan.tag))return headingEnter(event,info);
        if(info?.row.heading&&info.at>=info.row.body&&info.f.selectionEnd<=info.row.end){
          const {at,f}=info,base=active.start;
          const edit=call({op:'macQuoteEnter',text:f.value,start:at,end:f.selectionEnd});
          event.preventDefault();
          const pos=base+edit.start;
          editCommands.record([base+at,base+f.selectionEnd,f.selectionDirection],[pos,pos,'none'],()=>replaceActive(edit.text));
          draw(pos);
          return true;
        }
        if(info?.plan.tag==='blockquote'&&info.at===info.f.selectionEnd&&info.at>=info.row.body){
          event.preventDefault();
          updateSelection({op:'macQuoteEnter',action:event.shiftKey?'soft':''},true);
          return true;
        }
      }
      if(event.shiftKey||event.altKey)return false;
      if(key==='delete'&&!mod)return forwardDelete(event,current(event));
      if(key==='backspace'&&!mod)return unstyle(event,current(event));
      if(key!=='arrowleft'&&key!=='arrowright'&&key!=='home')return false;
      const info=current(event);
      if(!info)return false;
      if(info.plan.draft)return false;
      const {f,row,at}=info;
      const p=visible(info.plan),index=p.indexOf(row);
      if(index<0)return false;
      if(key==='arrowright'){
        if(mod||at!==row.end||index===p.length-1)return false;
        const next=p[index+1].body;
        event.preventDefault();f.setSelectionRange(next,next);markCaret();styleField();return true;
      }
      if(key==='home'||event.metaKey){
        // Scope Command-Left to the current visual row. A long list can
        // contain many short rows. On a wrapped continuation let WebKit
        // handle the physical line boundary as before.
        const caret=active.node.querySelector('.mac-structured .inline-caret');
        const parent=caret?.closest('.mac-list-follow,.mac-list-soft,li,.mac-quote-line,h1,h2,h3,h4,h5,h6');
        if(at>row.body&&parent){
          const y=caret.getBoundingClientRect().top-parent.getBoundingClientRect().top;
          if(y>=parseFloat(getComputedStyle(parent).lineHeight))return false;
        }
        event.preventDefault();f.setSelectionRange(row.body,row.body);markCaret();styleField();return true;
      }
      if(mod||at!==row.body)return false;
      // Hand off the left edge to normal cross-block navigation.
      if(row.start){
        const prev=p[index-1].end;
        event.preventDefault();f.setSelectionRange(prev,prev);markCaret();styleField();return true;
      }
      if(!row.start){
        const i=blocks.indexOf(active.block);
        if(active.start===0&&(!state.large||flow.store.pieces[0].page===0)||i<=0&&!state.large&&!state.dense){event.preventDefault();return true}
        f.setSelectionRange(0,0);
      }
      return false;
    });
    paper.addEventListener('beforeinput',event=>{
      if(event.inputType==='deleteContentForward')forwardDelete(event,current(event));
      if(event.inputType==='deleteContentBackward')unstyle(event,current(event));
    });
  }
  return {listCommand,paragraphs,textRows,addresses,describe,typedHeading,first,last,equationEdge,visible,project,mount,quotePoint};
})();
