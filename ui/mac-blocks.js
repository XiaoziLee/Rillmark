// Keep native editing, selection and history in Markdown coordinates. Only
// the visual lines omit their block markers. Never reinterpret a source/code
// fragment as a complete paragraph just because its first byte is '#'.
const macBlocks=(()=>{
  const enabled=desktop&&window.__rillMac===true;
  // The renderer deliberately omits empty paragraphs. Only the writing
  // surface needs caret stops for extra Returns, never the exported HTML.
  // Stream runs own the separators following their last block. A run edge
  // in the middle of the file is not a document edge.
  function paragraphs(parsed,selection=null,start=0,end=state.text.length,first=true,last=true,run=null){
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
      // its editable extent for both soft lines and parent paragraphs.
      if(block.kind==='list'&&block.end-block.start<8192&&state.text[block.end]==='\n'){
        let stop=block.end;
        for(let n=0;n<128&&stop+2<end&&state.text[stop]==='\n';n++){
          let i=state.text[stop+1]==='\n'?stop+2:stop+1;
          if(i>=end||state.text[i]!==' ')break;
          while(i<end&&i-stop<=28&&state.text[i]===' ')i++;
          if(i<end&&state.text[i]!=='\n')break;
          stop=i;
        }
        if(stop>block.end){
          const row=describe(state.text.slice(block.start,stop),block)?.rows.at(-1);
          if(row?.continuation)block.end=stop;
        }
      }
      if(block.kind==='list')result.push(...macLists.sections(block,run,selection));
      else if(block.kind==='quote')result.push(...macQuotes.sections(block,run));
      else result.push(block);
      left=block.end;leading=false;
    }
    gap(end,last&&end===state.text.length);
    return result;
  }
  function typedMarkers(source,typing){
    if(!enabled||state.raw||!active)return;
    // A literal marker typed into an existing child differs from a
    // complete divider inserted as one string. Never guess on file open.
    active.typedChild=typing&&source.length<=8192&&/(?:^|\n)([-*]) \1 \1$/.test(source)&&
      active.end-active.start+1===source.length&&
      state.text.slice(active.start,active.end)===source.slice(0,-1)?source:null;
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
    const marker=/^( {0,12})([-*+]|\d{1,9}[.)]) /;
    const content=row=>source.slice(row.inner,row.end);
    for(let i=0;i<rows.length;){
      const first=rows[i],head=marker.exec(content(first));
      if(!head){i++;continue}
      // A changed marker at the margin starts a separate command
      // range. An indented change can be a child of this list.
      const separate=m=>m[1].length<head[0].length&&m[2].at(-1)!==head[2].at(-1);
      const parts=[],members=[];
      let j=i;
      for(;j<rows.length&&rows[j].depth===first.depth;j++){
        const row=rows[j],text=content(row),m=marker.exec(text);
        if(!text){
          const following=rows[j+1];
          if(!following||following.depth!==row.depth||!content(following))break;
          const next=content(following);
          const upcoming=marker.exec(next);
          if(upcoming?separate(upcoming):!next.startsWith('  '))break;
        }else if(m){
          if(separate(m))break;
        }else if(!text.startsWith('  '))break;
        parts.push(text);
        if(text)members.push(row);
      }
      if(!parts.length||!parts.at(-1)||!/^ {0,3}(?:[-*+]|\d{1,9}[.)]) /.test(parts[0]))return false;
      const plan=describe(parts.join('\n'),block,true);
      if(!plan||plan.rows.length!==members.length)return false;
      const group={start:first.start,end:rows[j-1].end,tag:plan.tag};
      for(let n=0;n<members.length;n++){
        const row=members[n],item=plan.rows[n];
        row.list=group;
        row.body=row.inner+item.body-item.start;
        row.level=item.level;row.number=item.number;row.task=item.task;row.restart=item.restart;
        row.continuation=item.continuation;row.loose=item.loose;
      }
      // Blanks between loose items have no visual line of their own.
      for(let k=i;k<j;k++)if(!rows[k].list)rows[k].listGap=true;
      i=j;
    }
    return true;
  }
  // Rust supplies the same UTF-16 edges for projection, Return and
  // level changes. Reuse the result while only the caret is moving.
  const titleRows=new WeakMap();
  function titleLayout(source,block){
    if(!enabled||state.raw||state.readOnly||block?.kind!=='heading'||block.literal||
       source.length>8192||!(source.includes('\n')||source.startsWith(' ')||/#[ \t]*$/.test(source)))return;
    const cached=titleRows.get(block);
    if(cached?.source===source)return cached.plan;
    const row=call({op:'macHeadingLayout',text:source});
    const plan=row?{tag:'h'+row.level,suffix:row.end<source.length,setext:row.setext,
      rows:[{start:0,body:row.body,end:row.end}]}:undefined;
    titleRows.set(block,{source,plan});
    return plan;
  }
  function describe(source,block,quoted=false){
    if(!enabled||!source||source.length>8192||state.raw||state.readOnly||block.literal)return;
    if(!quoted&&/^ {0,3}\[\^/.test(source)){
      const note=writingNotes.layout(source,block);
      if(note)return note;
    }
    if(!['paragraph','heading','quote','list'].includes(block.kind))return;
    const title=titleLayout(source,block);
    if(title)return title;
    if(/^ {0,3}(?:[-*+]|\d{1,9}[.)]) /.test(source)){
      const rows=[],owners=[];
      let start=0,tag;
      function add(row){
        rows.push(row);
        owners.length=row.level;
        owners.push(row);
      }
      for(const line of source.split('\n')){
        const m=/^( {0,12})([-*+]|\d{1,9}[.)]) /.exec(line);
        if(rows.length>=128)return;
        const prev=rows.at(-1);
        if(!line&&prev&&start===prev.end+1&&start<source.length){start++;continue}
        const loose=prev!=null&&start===prev.end+2;
        if(!m){
          // A soft break has no empty separator. Both types of continuation
          // must match the indentation of the owning marker exactly.
          const width=/^ */.exec(line)[0].length;
          const owner=loose?owners.find(item=>item.width===width):prev;
          if(!owner||owner.width!==width||/[ \t>~#`]/.test(line[width]))return;
          owners.length=owner.level+1;
          rows.push({start,end:start+line.length,body:start+width,level:owner.level,
            width,loose,continuation:true});
          start+=line.length+1;continue;
        }
        // A numbered marker can span three or more columns. The body
        // column of a real parent takes precedence over two-space steps.
        const pad=m[1].length,parent=owners.find(item=>item.width===pad);
        const level=parent?parent.level+1:Math.floor(pad/2);
        const ordered=m[2].length>1,mark=m[2].at(-1);
        tag??=ordered?'ol':'ul';
        // Different list styles may coexist under one parent. A new
        // delimiter starts a separate child list, even at the same depth.
        // Only infer mixed nesting at an actual parent content column.
        if((tag==='ol')!==ordered&&!parent||level>(prev?.level??-1)+1)return;
        const end=start+line.length,number=ordered?parseInt(m[2],10):null;
        // A non-one marker cannot interrupt the parent's paragraph. Keep
        // the digits (including years and decimal punctuation) editable.
        if(ordered&&number!==1&&parent&&prev.level===parent.level&&prev.end>prev.body&&!loose){
          rows.push({start,end,body:start+pad,level:parent.level,width:pad,continuation:true});
          start=end+1;continue;
        }
        const restart=level>0&&owners[level]!=null&&owners[level].mark!==mark;
        if(!quoted&&!level&&!ordered&&m[0].length===2&&/^[-*+] /.test(line.slice(2))){
          // One physical line may contain an empty parent and the first
          // child. The two caret stops share a boundary, not any text.
          if(rows.length>=127||/^([-*]) \1 \1$/.test(line)&&
             !(block===active?.block&&source===active.typedChild))return;
          const task=/^\[([ xX])\] /.exec(line.slice(4));
          add({start,end:start+2,body:start+2,level:0,width:2,mark,loose});
          add({start:start+2,end,body:start+4+(task?4:0),level:1,width:4,
            compact:true,mark:line[2],task:task?.[1]});
          start=end+1;continue;
        }
        const task=/^\[([ xX])\] /.exec(line.slice(m[0].length));
        const body=start+m[0].length+(task?4:0);
        // A blank before the first child is consumed by the parent
        // paragraph in reading mode. It adds no margin to the child.
        add({start,end,body,level,width:m[0].length,loose:loose&&prev!==parent,
          mark,restart,number,task:task?.[1]});
        start=end+1;
      }
      return {tag,rows};
    }
    if(source.startsWith('>')){
      const rows=[],alert=macAlerts.read(source);
      let start=alert?.from??0;
      for(const line of source.slice(start).split('\n')){
        if(rows.length>=128)return;
        const prefix=/^(?:> )*>$/.test(line)?line:/^(?:> )+/.exec(line)?.[0];
        const end=start+line.length;
        if(!prefix)return;
        // An unconfirmed or reverted marker is still editable quote text.
        if(/^>\s*[~`]{3}/.test(line)||line!==source&&/^>\s*\[![A-Za-z]+\]/.test(line))return;
        const depth=Math.ceil(prefix.length/2);
        if(depth>6)return;
        const inner=start+prefix.length;
        const title=/^(#{1,6})[ \t]+/.exec(line.slice(prefix.length));
        const heading=title?.[1].length;
        const body=inner+(title?.[0].length??0);
        const draft=!!title&&block===active?.block&&active.quoteDraft===start;
        const writing=body===end&&block===active?.block&&active?.field?.selectionStart===body;
        rows.push({start,inner,body,end,depth,heading,draft,writing});start=end+1;
      }
      if(!quotedLists(source,rows,block))return;
      return {tag:'blockquote',rows,alert};
    }
    const m=/^(#{1,6})([ \t]+|$)/.exec(source);
    if(m&&!source.includes('\n')){
      const waiting=!m[2];
      const draft=!waiting&&active?.block===block&&!!active?.draftHeading;
      return {tag:'h'+m[1].length,waiting,draft,rows:[{start:0,body:waiting?0:m[0].length,end:source.length}]};
    }
  }
  // A local render may replace words inside a list or quote, never the
  // syntax joining it to its neighbors. Check the source markers, not
  // the rendered labels. A hidden alert header is also part of the range.
  function stableRows(block,before,after,independent){
    const old=describe(before,block),next=describe(after,block);
    if(!old||!next||old.tag!==next.tag||old.rows.length!==next.rows.length||
       before.slice(0,old.rows[0].start)!==after.slice(0,next.rows[0].start))return false;
    for(const [i,row] of old.rows.entries()){
      const fresh=next.rows[i];
      if(before.slice(row.start,row.body)!==after.slice(fresh.start,fresh.body))return false;
      const a=before.slice(row.body,row.end),b=after.slice(fresh.body,fresh.end);
      if(a===b)continue;
      if(!independent(a)||!independent(b)||/^[>#~\x60|]/.test(a)||/^[>#~\x60|]/.test(b))return false;
    }
    return true;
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
    if(enabled&&block.kind==='heading'&&block.end-block.start<=8192){
      const title=titleLayout(state.text.slice(block.start,block.end),block);
      if(title)return block.start+title.rows[0].end;
    }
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
    return plan.rows.filter((r,i,rows)=>r.list||r.heading||r.writing||r.end!==r.body||i===0||i===rows.length-1);
  }
  const quoteAnchors='blockquote :is(p:not(li > p:first-child,.markdown-alert-title),li,h1,h2,h3,h4,h5,h6)';
  // The quote rule and gap have no text node of their own. The next
  // visible line owns this space, including before a nested paragraph.
  function quotePoint(event,root,block){
    const title=event.target?.closest?.('.markdown-alert-title');
    if(!enabled||!title&&!event.target?.matches?.('blockquote,.mac-quote-gap')||
       block&&block.end-block.start>8192)return;
    const source=block?state.text.slice(block.start,block.end):root.layout?.source;
    const plan=describe(source,block??active.block);
    if(plan?.tag!=='blockquote')return;
    if(title)return {node:title,local:0,at:plan.alert?.end??plan.rows[0].end};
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
  function hasEscapes(source){
    return enabled&&/\\[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]|&(?:#x?[\da-f]+|[a-z][a-z0-9]+);/i.test(source);
  }
  // One pointer hit or selection pass gets one detached formula layout.
  // It is discarded before the next event, so mutations and edits always
  // get a fresh check against the actual visible MathML.
  function readerMap(block,source,force=false){
    if(!enabled||state.raw||source.length>8192)return;
    if(!force&&!hasEscapes(source)&&!hasSmartPunctuation(source)&&
       !(source.includes('\x60')&&block.node.querySelector('code'))&&
       !(source.includes(']')&&block.node.querySelector('a,.footnote-ref')))return;
    const plan=describe(source,block);
    if(!plan&&block.kind!=='paragraph')return;
    const math=canLocateInline(block.kind,source,true)?inlineRanges(block,source):undefined;
    const bodies=math?.map(({start,end})=>[start,end]);
    const runs=plan?project(plan,source,syntaxFeatures,bodies):
      projectedInlineRuns(source,syntaxFeatures,bodies);
    return {math,runs};
  }
  // A run after a link can repeat the literal address. The text walker
  // must skip ](destination), even when the link has a formatted label.
  function addresses(projection){
    return projection?.runs?.filter(r=>r.tag==='a'&&r.tail<r.end)
      .map(r=>[projection.display(r.tail),projection.display(r.end)]);
  }
  function project(plan,source,syntax,inlineBodies){
    const runs=plan.note?[plan.note]:[];
    // A list or quote can have many lines. Look up its labels once.
    const catalog={references:inlineReferences(source)};
    for(const {body,end,compact} of plan.rows){
      const text=source.slice(body,end);
      if(!text)continue;
      if(compact&&/^\\[-*+]$/.test(text)){
        // Match the reader while keeping both source characters available
        // to a deliberate caret placement inside the escape.
        runs.push({start:body,body:body+1,tail:end,end,tag:'punctuation',glyph:text[1]});
        continue;
      }
      const spans=inlineBodies?.filter(([a,b])=>a>=body&&b<=end).map(([a,b])=>[a-body,b-body]);
      const items=projectedInlineRuns(text,syntax,spans,catalog);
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
        f.setRangeText(next,at,at+1,'preserve');f.focus({preventScroll:true});
        // The one-byte state change keeps both offsets fixed. Some
        // engines lose the backwards anchor during setRangeText.
        if(caret[0]!==caret[1])f.setSelectionRange(caret[0]-editor.start,caret[1]-editor.start,caret[2]);
        syncField(false);
      });
    };
    return box;
  }
  function mount(plan,view,append,marker,breakEnd){
    const f=active.field;
    const nextBody=breakEnd??(f.selectionEnd>f.selectionStart&&plan.rows.find(row=>row.body===f.selectionEnd));
    if(plan.parts){
      view.classList.add('mac-structured','mac-range');
      for(const part of plan.parts){
        const item=document.createElement('div');
        mount(part,item,append,marker,nextBody);view.append(item);
      }
      return;
    }
    const container=plan.alert?.shell.cloneNode(true)??document.createElement(plan.tag);
    view.classList.add('mac-structured');
    if(plan.waiting)container.className='mac-prefix';
    if(plan.draft){
      container.className='mac-heading-draft';
      marker(container,0,plan.rows[0].body);
    }
    view.append(container);
    if(plan.note){
      container.className='mac-definition';
      append(container,0,plan.rows.at(-1).end);
      writingNotes.returns(container,plan.note);
      return;
    }
    // Give an otherwise invisible selected break a highlight without a
    // text node. Its prefix stays out of both the display and native IME.
    function appendLabel(element,row){
      if(row.softBreak)element.append(document.createElement('br'));
      append(element,row.body,row.end);
      if(nextBody&&row.end===f.selectionStart&&nextBody.start>=row.end){
        const marker=document.createElement('span');
        marker.className='mac-text-selection '+(row.depth&&!row.list?'mac-quote-break':'mac-list-break');
        element.append(marker);
      }
    }
    function appendItem(row,levels){
      while(levels.length>row.level+(row.restart?0:1))levels.pop();
      if(levels.length===row.level){
        const sub=document.createElement(row.number==null?'ul':'ol');
        if(row.number!=null)sub.start=row.number;
        levels.at(-1).lastElementChild.append(sub);levels.push(sub);
      }
      if(row.continuation){
        const text=document.createElement('div');
        text.className=row.loose?'mac-list-follow':'mac-list-soft';levels.at(-1).lastElementChild.append(text);
        appendLabel(text,row);
        return;
      }
      const item=document.createElement('li');
      if(row.loose)item.className='mac-list-loose';
      levels.at(-1).append(item);
      if(row.task!=null)item.append(taskBox(row));
      appendLabel(item,row);
    }
    const levels=[container];
    let listLevels;
    if(plan.tag==='ol')container.start=active.block.listStart??active.block.listPart?.number??plan.rows[0].number;
    for(const row of plan.rows){
      if(row.listGap)continue;
      if(row.level!=null&&!row.list){
        appendItem(row,levels);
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
          appendItem(row,listLevels);
          continue;
        }
        const line=document.createElement(row.heading?'h'+row.heading:'div');
        const gap=!row.heading&&!row.writing&&row.start>0&&row.end<plan.rows.at(-1).end&&row.end===row.body;
        line.className=gap?'mac-quote-gap':'mac-quote-line';
        levels.at(-1).append(line);
        if(row.heading)line.classList.add('mac-quote-heading');
        if(row.draft){
          line.classList.add('mac-heading-draft');
          marker(line,row.inner,row.body);
        }
        if(!gap)appendLabel(line,row);
      }else appendLabel(container,row);
    }
  }
  function current(event,range=false,arrows=false){
    const f=event.target;
    if(!enabled||f!==active?.field||composing||event.isComposing||event.keyCode===229||
       state.readOnly||state.raw||pageBusy||switching||event.defaultPrevented||streamSelection.current||
       !range&&f.selectionStart!==f.selectionEnd)return;
    const plan=arrows?macRanges.layout(active.block,f.value):describe(f.value,active.block);
    if(!plan||plan.waiting||plan.note)return;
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
    if(enabled&&active?.block?.listPart?.previous&&action==='nest'&&
       !active.field.value.slice(0,active.field.selectionStart).includes('\n')&&
       current({target:active.field},true))return skip||macLists.change(null,'edit',action);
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
    if(!event.shiftKey&&row.number!=null&&!row.level&&active.block.listPart?.after&&
       macLists.change(event,'macListBreak'))return true;
    const closing=row.level>0&&row.body===row.end;
    if(!event.shiftKey&&!row.compact&&!row.continuation&&!closing&&(row.number==null||row.end===f.value.length))return false;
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
    if(at!==row.end)return false;
    if(active.block.listPart?.after&&(at===f.value.length||row.number!=null)&&
       macLists.change(event,'macListDelete'))return true;
    if(at===f.value.length&&row.depth===1&&macQuotes.join(event,false))return true;
    if(at===f.value.length)return false;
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
  // Removing the final visible glyph (or a selected title) must not
  // manufacture a horizontal rule or leave a pair of empty hash runs.
  function clearTitle(event,backwards){
    if(!event.cancelable||active?.block?.kind!=='heading')return false;
    const info=current(event,true);
    if(!info?.plan.suffix)return false;
    const {row,f,at}=info,end=f.selectionEnd;
    if(at===end){
      if(at!==(backwards?row.end:row.body)||row.end<=row.body)return false;
      const glyph=graphemeAt(f.value,row.body);
      if(!glyph||glyph[0]!==row.body||glyph[1]!==row.end)return false;
    }else if(at!==row.body||end!==row.end)return false;
    event.preventDefault();
    const base=active.start;
    editCommands.record([base+at,base+end,f.selectionDirection],[base,base,'none'],()=>replaceActive(''));
    draw(base);
    return true;
  }
  function unstyle(event,info){
    if(!info||!event.cancelable)return false;
    const {f,row,at}=info;
    if(info.plan.draft||row.draft||at!==row.body)return false;
    if(info.plan.suffix){
      event.preventDefault();
      updateSelection({op:'edit',action:'heading',value:'0'},true);
      return true;
    }
    if(row.body===row.start)return false;
    if(!row.start&&row.depth===1&&at===2&&(macQuotes.join(event,true)||macQuotes.unquote(event)))return true;
    if(active.block.listPart&&(!row.start&&active.block.listPart.previous||
       row.end===f.value.length&&active.block.listPart.after)&&macLists.change(event,'macListBackspace'))return true;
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
        if(!info&&!event.shiftKey&&event.cancelable&&!composing&&!event.isComposing&&
           !state.raw&&!state.readOnly&&!pageBusy&&!switching&&!streamSelection.current&&
           active?.field===event.target&&active.block.kind==='paragraph'&&!sourceFragment(active.block)&&
           active.field.selectionStart===active.field.value.length&&/^([-*]) \1 \1$/.test(active.field.value)){
          event.preventDefault();finish(true);return true;
        }
        if(info?.row.list)return quoteListEdit(event,info,event.shiftKey?'soft':'enter');
        if(info?.row.level!=null){
          const {row,at}=info;
          if(!event.shiftKey&&row.number!=null&&!row.level&&row.end>row.body)
            return lineEndings.insert(active.start+at,()=>
              event.cancelable&&macListStarts.split(event)||listBreak(event,info));
          return listBreak(event,info);
        }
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
      if(key==='arrowright'||key==='end'||key==='arrowleft'||key==='home'){
        const info=current(event,true,event.shiftKey);
        if(event.shiftKey&&!event.altKey&&!event.ctrlKey&&(key==='arrowleft'||key==='arrowright')){
          const left=key==='arrowleft';
          if(event.metaKey?macRanges.line(event,info,left):macRanges.extend(event,info,left))return true;
        }
        if(info?.plan.suffix&&info.at>=info.row.body&&info.f.selectionEnd<=info.row.end){
          const {f,row,at}=info;
          const left=key==='arrowleft'||key==='home';
          if(key==='end'||key==='home'||event.metaKey){
            event.preventDefault();
            const anchor=f.selectionDirection==='backward'?f.selectionEnd:at;
            if(left)f.setSelectionRange(row.body,event.shiftKey?anchor:row.body,'backward');
            else f.setSelectionRange(event.shiftKey?anchor:row.end,row.end,'forward');
            markCaret();styleField();showCaret();return true;
          }
          if(left&&at===row.body&&event.shiftKey&&f.selectionDirection!=='forward'){
            event.preventDefault();return true;
          }
          if(!left&&f.selectionEnd===row.end&&(event.shiftKey||event.altKey||mod||
             at===row.end&&!state.dense&&!state.large&&active.block===blocks.at(-1))){
            event.preventDefault();return true;
          }
        }
      }
      if(event.shiftKey||event.altKey)return false;
      if(key==='delete'&&!mod)return clearTitle(event,false)||forwardDelete(event,current(event));
      if(key==='backspace'&&!mod)return clearTitle(event,true)||unstyle(event,current(event));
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
      if(index>0){
        const prev=p[index-1].end;
        event.preventDefault();f.setSelectionRange(prev,prev);markCaret();styleField();return true;
      }
      if(index===0){
        const i=blocks.indexOf(active.block);
        if(active.start===0&&(!state.large||flow.store.pieces[0].page===0)||i<=0&&!state.large&&!state.dense){event.preventDefault();return true}
        f.setSelectionRange(0,0);
      }
      return false;
    });
    paper.addEventListener('beforeinput',event=>{
      if(event.inputType==='deleteContentForward'&&!clearTitle(event,false))forwardDelete(event,current(event));
      if(event.inputType==='deleteContentBackward'&&!clearTitle(event,true))unstyle(event,current(event));
    });
  }
  return {listCommand,paragraphs,textRows,addresses,readerMap,hasEscapes,describe,titleLayout,clearTitle,stableRows,typedMarkers,first,last,equationEdge,visible,project,mount,quotePoint};
})();
