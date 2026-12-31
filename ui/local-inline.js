// Keep the real textarea and its undo/IME history. A second, aria-hidden
// layout contains only source slices and elements from a fixed allowlist.
const localInline=(()=>{
  const offsets=new WeakMap();
  const mac=desktop&&window.__rillMac===true;
  let pending,drag,leaving;
  function clear(field){
    const node=field?.parentElement;
    if(!node?.classList.contains('local-format'))return;
    node.classList.remove('local-format');
    node.querySelector('.inline-sheet')?.remove();
    if(drag?.field===field)drag=null;
  }
  function supported(field,source,plan,preview,draft){
    if(!field||field!==active?.field||!plan&&active.block.kind!=='paragraph'&&
       !(mac&&active.block.kind==='html'&&active.block.html?.startsWith('<p><img '))||state.raw||state.readOnly||
       composing||switching||pageBusy||!preview&&field!==document.activeElement||drag||
       !mac&&field.selectionStart!==field.selectionEnd||
       !draft&&!source||source.length>8192||
       !mac&&field.getAttribute('aria-controls')==='emoji-list')return false;
    if(plan||draft)return true;
    if(syntaxFeatures.foldBreaks&&source.includes('\n'))return false;
    return mac&&(source.includes('://')||macBlocks.hasEscapes(source)||mayHaveEmoji(source))||
      hasSmartPunctuation(source)||/[*_~\x60\[<]/.test(source)||syntaxFeatures.highlight&&source.includes('==')||
      syntaxFeatures.superscript&&source.includes('^')||state.inline&&(source.includes('$')||source.includes('\\('));
  }
  function project(field){
    const source=field?.value;
    const plan=source&&field===active?.field?(active.block.macRange?
      macRanges.layout(active.block,source):macBlocks.describe(source,active.block)):null;
    // The table picker temporarily owns focus. Keep the paragraph in
    // reading form without changing the real selection or its direction.
    const preview=mac&&field!==document.activeElement&&!!$('#new-table[open]');
    const draft=macStyle.current(field);
    if(!supported(field,source,plan,preview,draft))return false;
    const at=preview?source.length:field.selectionStart,row=plan?.rows.find(r=>at>=r.start&&at<=r.end);
    // A source-mode or history position may explicitly address markup.
    // Never display a caret on a different byte than the next insertion.
    const until=preview?at:field.selectionEnd,selecting=at!==until;
    if(plan?.alert&&at<plan.rows[0].body||plan?.suffix&&!preview&&until>plan.rows[0].end)return false;
    if(!plan?.draft&&!plan?.note&&(row&&at<row.body||selecting&&plan?.rows.some(r=>until>=r.start&&until<r.body)))return false;
    const pos=selecting?null:at;
    const {highlight,subscript,superscript,legacy,emoji,smart}=syntaxFeatures;
    let cache=active.inlineLayout;
    if(cache?.source!==source||cache.draft!==draft||cache.smart!==smart||cache.inline!==state.inline||cache.highlight!==highlight||
       cache.subscript!==subscript||cache.superscript!==superscript||cache.legacy!==legacy||cache.emoji!==emoji){
      const syntax={highlight,subscript,superscript,legacy,smart,emoji};
      // Parenthesized and legacy delimiters are recognized by the full
      // renderer. Keep its UTF-16 body ranges even when the TeX contains
      // asterisks or underscores meaningful to Markdown.
      const custom=state.inline&&(source.includes('\\(')||(legacy||mac)&&source.includes('$'));
      const located=custom?activeInlineRanges(field):null;
      const inlineBodies=located?.map(({start,end})=>[start,end]);
      cache=active.inlineLayout={source,draft,inline:state.inline,...syntax,
        runs:plan?macBlocks.project(plan,source,syntax,inlineBodies):projectedInlineRuns(source,syntax,inlineBodies)};
      if(located?.length&&!cache.runs?.some(r=>r.tag==='math'))cache.runs=null;
      const math=cache.runs?.filter(r=>r.tag==='math');
      if(math?.length){
        // Reuse the same located MathML and macro context as the equation
        // editor. A price, a missing brace or a mismatched range stays raw.
        const rows=located??activeInlineRanges(field);
        // An incomplete command has a confirmed pair of delimiters but
        // no MathML yet. Keep just that run literal and editable.
        if(rows.length!==math.length||rows.some((row,i)=>!row.html&&!(mac&&(row.issue||row.commandStart))||
            row.start!==math[i].body||row.end!==math[i].tail))cache.runs=null;
        else rows.forEach((row,i)=>math[i].html=row.html);
      }
      if((plan||draft)&&!cache.runs)cache.runs=[];
      if(cache.runs)cache.aliases=emojiLocations(source);
      referenceIndex.editing(active,cache);
    }
    if(!plan&&!draft&&!cache.runs?.length&&!cache.aliases?.length)return false;
    const node=active.node;
    if(node.querySelector('.inline-sheet')?.layout===cache&&cache.caret===pos&&
        cache.start===at&&cache.end===until)return true;
    const nodes=contents(cache,at,until,plan);
    if(!nodes)return false;
    const {view,caret,formulas,pictures}=nodes;
    const boxes=[];
    if(formulas.size)macMathPhrases(view,offsets,box=>boxes.push(box),formulas.keys());
    macStyle.preview(caret,draft);
    cache.caret=pos;cache.start=at;cache.end=until;view.layout=cache;
    if((boxes.length||pictures.length)&&boxes.length===formulas.size&&!plan?.draft&&!draft&&
       retainMacInline(node.querySelector('.inline-sheet'),view,boxes,pictures,offsets,formulas)){
      const strip=caret.closest('.mac-math-strip');
      if(strip)watchMacMathStrip.reveal?.(strip);
      return true;
    }
    for(const [span,html] of formulas)span.innerHTML=html;
    if(pictures.length)imageView.project(node.querySelector('.inline-sheet'),pictures);
    boxes.forEach(watchMacMathStrip);
    clear(field);node.querySelector('.typeset')?.remove();
    node.classList.remove('live');node.classList.add('local-format');
    // Preserve the text row above the preview on every projection. A
    // completion or diagnostic can change height without moving the line.
    const bar=mac?node.querySelector(':scope > .inline-math-tools'):null;
    node.insertBefore(view,bar);
    return true;
  }
  // Paragraphs and table cells share the parser's ranges and hit map.
  // The owner chooses where to mount the view and keeps native focus.
  function contents(cache,at,until,plan,cell=false,exposure){
    const source=cache.source,selecting=at!==until,pos=selecting?null:at;
    const [first,last]=exposure??[at,until];
    const inside=(a,b)=>first>a&&first<b||last>a&&last<b;
    const selected=(node,a,b)=>{
      if(selecting&&at<=a&&until>=b)node.classList.add('mac-text-selection');
    };
    const view=document.createElement('div');
    view.setAttribute('aria-hidden','true');view.className=cell?'mac-cell-sheet':'inline-sheet';
    // Preserve the end-of-paragraph style hook. Unlike the legacy preview
    // this layout retains source offsets, so a click can reopen one run.
    if(!cell&&pos===source.length)view.classList.add('typeset');
    const caret=document.createElement('span');caret.className='inline-caret';
    const pictures=[],links=new Map(),formulas=new Map();
    let i=0,alias=0;
    function literal(parent,a,b){
      if(a>=b)return;
      const text=document.createTextNode(source.slice(a,b));
      offsets.set(text,a);parent.append(text);
    }
    function range(parent,a,b){
      if(selecting&&a<until&&at<b){
        const left=Math.max(a,at),right=Math.min(b,until);
        literal(parent,a,left);
        if(left<right){
          const span=document.createElement('span');
          span.className='mac-text-selection';literal(span,left,right);parent.append(span);
        }
        literal(parent,right,b);
      }else if(!selecting&&!caret.parentNode&&pos>=a&&pos<=b){
        literal(parent,a,pos);parent.append(caret);literal(parent,pos,b);
      }else literal(parent,a,b);
    }
    function marker(parent,a,b,tag){
      const span=document.createElement('span');
      span.className=mac&&tag==='math'?'inline-mark mac-tex-marker':'inline-mark';
      range(span,a,b);parent.append(span);
    }
    // Consume only aliases wholly contained in prose. A marker, TeX
    // body or code span always keeps its own syntax and source offsets.
    function prose(parent,a,b){
      while(alias<cache.aliases.length&&cache.aliases[alias][0]<b){
        const [start,end,glyph]=cache.aliases[alias++];
        if(start<a||end>b||glyph===':'||parent.localName==='code'||inside(start,end))continue;
        range(parent,a,start);
        const span=document.createElement('span');
        span.className='inline-alias';span.textContent=glyph;
        selected(span,start,end);offsets.set(span,[start,end]);parent.append(span);
        a=end;
      }
      range(parent,a,b);
    }
    function append(parent,from,to){
      while(i<cache.runs.length&&cache.runs[i].start<to){
        const r=cache.runs[i++];
        prose(parent,from,r.start);
        const open=inside(r.start,r.end)||r.tag==='math'&&!r.html;
        if(r.tag==='note-head'){
          const head=document.createElement('span'),key=document.createElement('span');
          head.className='mac-note-head';key.className='mac-note-key';
          range(head,r.start,r.body);range(key,r.body,r.tail);head.append(key);
          range(head,r.tail,r.end);parent.append(head);
          from=r.end;continue;
        }
        if(r.tag==='note'){
          const note=document.createElement('sup');
          note.className='mac-note';
          if(open)marker(note,r.start,r.body);
          range(note,r.body,r.tail);
          if(open)marker(note,r.tail,r.end);
          if(!cell)writingNotes.live(note,source.slice(r.body,r.tail),r.start);
          parent.append(note);
          from=r.end;continue;
        }
        if(r.tag==='image'){
          const solo=!cell&&!plan&&cache.runs.length===1&&macSoloPicture(source,r);
          const editing=open||macWholePictureTag(source,r,first,last);
          if(editing){
            const host=document.createElement('span');
            host.className='mac-picture-source';
            parent.append(host);
            if(!cell){
              // Keep the literal order of HTML attributes. The address
              // can precede the label, contain entities, or match a title.
              const parts=[[r.body,r.tail,'mac-picture-label']];
              const addr=r.image.address;
              if(addr&&!/^data:/i.test(r.image.path))
                parts.push([r.start+addr[0],r.start+addr[1],'mac-link-address']);
              let pos=r.start;
              for(const [a,b,needed] of parts.sort((a,b)=>a[0]-b[0])){
                marker(host,pos,a);
                const part=document.createElement('span');
                part.className=needed;
                if(a!==b)part.pictureRange=[a,b];
                range(part,a,b);host.append(part);
                pos=b;
              }
              marker(host,pos,r.end);
            }else if(source.startsWith('](',r.tail)){
              marker(host,r.start,r.body);
              range(host,r.body,r.tail);
              marker(host,r.tail,r.tail+2);
              const url=document.createElement('span');url.className='mac-link-address';
              range(url,r.tail+2,r.end-1);host.append(url);
              marker(host,r.end-1,r.end);
            }else{
              marker(host,r.start,r.body);
              range(host,r.body,r.tail);
              marker(host,r.tail,r.end);
            }
          }
          if(!editing||!cell){
            const span=document.createElement('span');
            span.className='inline-typeset-image';
            span.picture=r;
            if(solo||!r.start&&r.end===source.length)view.classList.add('mac-picture-only');
            if(!editing)selected(span,r.start,r.end);
            offsets.set(span,[r.start,r.end]);
            pictures.push(span);parent.append(span);
          }
          from=r.end;continue;
        }
        if(r.tag==='punctuation'){
          if(open)range(parent,r.start,r.end);
          else{
            const span=document.createElement('span');
            span.className='inline-punctuation';span.textContent=r.glyph;
            selected(span,r.start,r.end);offsets.set(span,[r.start,r.end]);parent.append(span);
          }
          from=r.end;continue;
        }
        if(open)marker(parent,r.start,r.body,r.tag);
        if(r.tag==='math'){
          if(open&&mac&&at>=r.body&&until<=r.tail){
            const code=document.createElement('span');
            code.className='mac-inline-tex';parent.append(code);
            range(code,r.body,r.tail);
          }else if(open)range(parent,r.body,r.tail);
          else{
            const span=document.createElement('span');
            span.className='inline-typeset-math';
            // Keep the candidate lightweight until we know whether the
            // displayed formula and its horizontal scroll can stay put.
            if(mac)formulas.set(span,r.html);
            else span.innerHTML=r.html;
            selected(span,r.start,r.end);offsets.set(span,r.tail);
            parent.append(span);
          }
        }else{
          const tag=document.createElement(r.tag);
          if(mac&&r.tag==='a'&&r.target){
            const {kind,value,tip}=r.target;
            const index=links.get(kind)??0;
            links.set(kind,index+1);
            tag.dataset[kind]=value;tag.title=tip;
            if(!cell)writingLinks.get(kind)?.(tag,index,active.block);
            // This visual layer is aria-hidden. Keep keyboard focus with
            // the native editor, even when a link is displayed inside it.
            tag.removeAttribute('tabindex');tag.onkeydown=null;
          }
          append(tag,r.body,r.tail);
          parent.append(tag);
        }
        if(open&&r.tag==='a'&&mac&&r.end-r.tail>=3){
          marker(parent,r.tail,r.tail+2);
          const url=document.createElement('span');
          url.className='mac-link-address';range(url,r.tail+2,r.end-1);parent.append(url);
          marker(parent,r.end-1,r.end);
        }else if(open)marker(parent,r.tail,r.end,r.tag);
        from=r.end;
      }
      prose(parent,from,to);
    }
    if(plan)macBlocks.mount(plan,view,append,marker,selecting?undefined:false);
    else append(view,0,source.length);
    if(selecting?!view.querySelector('.mac-text-selection'):!caret.parentNode)return false;
    return {view,caret,formulas,pictures};
  }
  // Project a replacement once, before the first preedit update. The
  // candidate is literal text at the seam, never part of a Markdown parse.
  // The real layout stays intact for cancellation, including its hit map.
  function markedRange(sheet){
    const {source,start,end,runs,aliases}=sheet.layout;
    if(start>=end||sheet.querySelector('.mac-picture-source,.inline-typeset-image,.mac-definition,.markdown-alert'))return;
    const text=source.slice(0,start)+source.slice(end),delta=end-start;
    const range=active.block.macRange;
    const plan=(range&&macRanges.marked(range,start,end,text))??macBlocks.describe(text,active.block);
    if(!plan&&text.includes('\n')||plan?.note||plan?.alert||plan?.waiting||plan?.draft||
       plan?.rows.some(r=>r.start<=start&&start<r.body))return;
    // Keep complete inline tokens in the two surviving slices. If either
    // edge cuts a delimiter pair, use the native field for this session.
    const kept=[];
    for(const r of runs){
      if(r.end<=start)kept.push(r);
      else if(r.start>=end)kept.push({...r,start:r.start-delta,body:r.body-delta,tail:r.tail-delta,end:r.end-delta});
      else if(r.start<start||r.end>end)return;
    }
    const glyphs=[];
    for(const [a,b,glyph] of aliases){
      if(b<=start)glyphs.push([a,b,glyph]);
      else if(a>=end)glyphs.push([a-delta,b-delta,glyph]);
      else if(a<start||b>end)return;
    }
    const nodes=contents({source:text,runs:kept,aliases:glyphs},start,start,plan);
    if(!nodes||nodes.pictures.length)return;
    const {view,caret,formulas}=nodes;
    for(const [box,html] of formulas)box.innerHTML=html;
    if(formulas.size)macMathPhrases(view,offsets);
    const span=document.createElement('span');span.className='mac-marked-text';
    caret.before(span);sheet.replaceWith(view);
    return {span,sheet,view};
  }
  // Retain the actual decoded image and MathML nodes, not just their
  // strings. Detaching and reinserting an image can restart decoding.
  function retainCell(sheet,{view,pictures,formulas}){
    if(!sheet||!pictures.length&&!formulas.size)return;
    const selector='.inline-typeset-image,.inline-typeset-math';
    const old=sheet.querySelectorAll(selector);
    if(old.length!==pictures.length+formulas.size)return;
    const next=view.querySelectorAll(selector);
    if(next.length!==old.length)return;
    for(const [i,box] of next.entries()){
      const prior=old[i];
      if(box.picture){
        const a=box.picture.image,b=prior.picture?.image;
        if(!b||a.path!==b.path||a.alt!==b.alt||a.title!==b.title||
           a.size?.width!==b.size?.width||a.size?.height!==b.size?.height||a.size?.zoom!==b.size?.zoom)return;
      }else if(!formulas.has(box)||sheet.equations?.get(prior)!==formulas.get(box)||
               prior.firstElementChild?.localName!=='math')return;
    }
    const replace=inlineContainers(sheet,view,old,next);
    if(!replace)return;
    for(const [i,box] of next.entries()){
      const prior=old[i];
      if(box.picture)prior.picture=box.picture;
      offsets.set(prior,offsets.get(box));
      prior.classList.toggle('mac-text-selection',box.classList.contains('mac-text-selection'));
    }
    replace();
    sheet.className=view.className;
    sheet.layout=view.layout;
    return true;
  }
  function cellView(cache,at,until,draft,exposure,prior){
    const nodes=contents(cache,at,until,null,true,exposure);
    if(!nodes)return;
    const {view,caret,formulas,pictures}=nodes;
    view.layout=cache;
    if(!draft&&retainCell(prior,nodes))return prior;
    if(pictures.length)imageView.project(prior,pictures);
    const old=prior?.equations?.entries();
    for(const [span,html] of formulas){
      const previous=old?.next().value;
      if(previous?.[1]===html&&previous[0].firstElementChild)span.append(previous[0].firstElementChild);
      else span.innerHTML=html;
    }
    view.equations=formulas;
    if(draft)macStyle.preview(caret,draft);
    return view;
  }
  function refresh(){
    if(drag||leaving&&leaving.field===active?.field)return;
    const f=active?.field;
    if(!f||composing&&active.node.querySelector('.mac-marked-text'))return;
    if(macRanges.restore(f))return;
    if(mac&&f!==document.activeElement&&$('#web-action[open]')&&
       active.node.querySelector('.inline-sheet a[data-external]'))return;
    // A picture menu retains its exact DOM target until it closes. Focus
    // changes alone must not turn the editor back into a raw textarea.
    if(mac&&f!==document.activeElement&&active.node.querySelector('.inline-typeset-image')&&
       document.querySelector('#picture-menu[open],#image-size[open]'))return;
    if(!project(f))clear(f);
  }
  function schedule(){
    if(pending)return;
    pending=requestAnimationFrame(()=>{pending=0;refresh()});
  }
  function point(sheet,e,field=active.field){
    const quote=macBlocks.quotePoint(e,sheet);
    if(quote)return quote;
    // Never interpret offsets inside a built-up fraction as source
    // offsets. Ordinary point queries use the end, direct Mac clicks
    // may select the verified source between the delimiters.
    if(sheet.layout?.aliases.length||sheet.querySelector('.inline-typeset-math,.inline-typeset-image,.inline-punctuation')){
      const hit=document.elementFromPoint(e.clientX,e.clientY);
      const atom=hit?.closest('.inline-typeset-math,.inline-typeset-image,.inline-alias,.inline-punctuation')??
        (mac?hitMacInline(hit,e.clientX,e.clientY)?.closest('.inline-typeset-math'):null);
      if(atom&&sheet.contains(atom)&&offsets.has(atom)){
        const position=offsets.get(atom);
        if(!Array.isArray(position))return {node:atom,local:0,at:position};
        // A click edits the spelling. Selection and drop gestures should
        // address entire tokens, never the middle of a joined glyph.
        const [start,end]=position,r=atom.getBoundingClientRect(),left=e.clientX<r.left+r.width/2;
        if(atom.picture)return {node:atom,local:left?0:atom.childNodes.length,at:left?start:end,picture:atom.picture};
        return {node:atom.firstChild,local:left?0:atom.firstChild.length,at:left?start:end,edit:end-start>1?end-1:undefined};
      }
    }
    // A hit in the blank area after the final word would otherwise map
    // to the inside of a hidden closing delimiter.
    if(sheet.classList.contains('typeset')){
      const end=sheet.querySelector('.inline-caret').getBoundingClientRect();
      if(e.clientY>=end.top&&e.clientY<=end.bottom&&e.clientX>end.right+1)
        return {node:sheet,local:sheet.childNodes.length,at:field.value.length};
    }
    const hit=document.caretPositionFromPoint?.(e.clientX,e.clientY)??document.caretRangeFromPoint?.(e.clientX,e.clientY);
    const target=hit?.offsetNode??hit?.startContainer;
    const edge=macMathEdge(e,sheet,target,hit?.offset??hit?.startOffset);
    if(edge&&sheet.layout?.source===field.value){
      const atom=edge.math.closest('.inline-typeset-math');
      const run=sheet.layout.runs.find(r=>r.tag==='math'&&r.tail===offsets.get(atom));
      if(!run||run.html!==sourceMathHTML(edge.math))return;
      const at=macMathEdgeOffset(edge,sheet.layout.source,run,sheet.layout.runs);
      if(at!=null)return {node:target,local:hit.offset??hit.startOffset,at};
      return;
    }
    if(!target||target.nodeType!==3||!sheet.contains(target)||!offsets.has(target))return;
    let local=hit.offset??hit.startOffset;
    if(/[\uDC00-\uDFFF]/.test(target.data[local]))local--;
    return {node:target,local,at:offsets.get(target)+local,
      part:target.parentElement?.closest('.mac-picture-label,.mac-link-address')?.pictureRange};
  }
  // Changing from reader to editor can move a word by the width of the
  // newly visible delimiters. WebKit reports the system click count even
  // across this DOM replacement. Use the *first* caret in source space.
  function multiClick(field,count,at,layout=active.inlineLayout){
    const text=field.value;
    const plan=macBlocks.describe(text,active.block);
    const row=plan?.rows.find(r=>r.body<=at&&at<=r.end);
    const from=row?.body??(at?text.lastIndexOf('\n',at-1)+1:0);
    const next=text.indexOf('\n',at);
    const to=row?.end??(next<0?text.length:next);
    if(to<=from)return;
    if(count>=3)return [from,to];
    if(!globalThis.Intl?.Segmenter)return;
    const runs=layout?.runs??[];
    let a=from,b=to;
    for(const run of runs){
      if(at>=run.body&&at<=run.tail&&run.tag!=='math'){
        a=Math.max(a,run.body);b=Math.min(b,run.tail);
      }
    }
    if(b<=a)return;
    const segments=new Intl.Segmenter('zh',{granularity:'word'}).segment(text.slice(a,b));
    let previous;
    for(const {segment,index,isWordLike} of segments){
      const left=a+index,right=left+segment.length;
      if(right<at)continue;
      if(right===at&&isWordLike){previous=[left,right];continue}
      if(left===at&&previous&&!isWordLike)return previous;
      if(right===at&&at!==b)continue;
      if(isWordLike&&graphemeAt(text,left)?.[0]===left&&graphemeAt(text,right-1)?.[1]===right)
        return [left,right];
      return graphemeAt(text,Math.min(b-1,at));
    }
    return previous;
  }
  // Keep the TeX body for direct editing, but move selections across both
  // delimiters. A selection can also start here and leave this sheet.
  function gesture(sheet,e){
    const hit=point(sheet,e);
    if(!mac||!hit?.node.classList?.contains('inline-typeset-math'))return hit;
    const math=hit.node.querySelector('math');
    const edge=math&&macRanges.formulaHit(active.block,math,e.clientX);
    if(!edge)return;
    return {...edge,at:edge.at-active.start,math};
  }
  paper.addEventListener('pointerdown',e=>{
    // WebKit can deliver selectionchange between mousedown and mouseup.
    // Unwrapping an unfocused line here can shift the next paragraph out
    // from under the pointer, turning a click on it into a background click.
    if(e.button===0&&active?.node?.classList.contains('local-format')&&!active.node.contains(e.target))
      leaving={id:e.pointerId,field:active.field};
    const sheet=e.target.closest('.inline-sheet');
    if(!sheet||composing||e.target.closest('.mac-live-task,.footnote-back')||e.button!==0||e.isComposing||!active?.node.contains(sheet))return;
    const field=active.field;
    // Preserve the trusted click on the chosen link. Capturing the
    // pointer here would instead deliver that click to the whole sheet.
    if(mac&&(e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey&&
       e.target.closest('a[role=link],sup.mac-note')&&sheet.layout?.source===field.value){
      e.preventDefault();return;
    }
    const plain=mac&&!e.shiftKey&&!e.metaKey&&!e.altKey&&!e.ctrlKey;
    const multiple=plain&&e.detail>=2?multiClick(field,e.detail,field.selectionStart):null;
    const origin=gesture(sheet,e)??(multiple&&{node:sheet,local:0,at:field.selectionStart});
    if(!origin){clear(field);return}
    // Some engines supply the system click count only on mousedown.
    // Cancel that event instead so it is delivered before pointerup.
    const mouseCount=plain&&!e.detail&&e.pointerType==='mouse';
    if(!mouseCount)e.preventDefault();
    const start=e.shiftKey?(field.selectionDirection==='backward'?field.selectionEnd:field.selectionStart):origin.at;
    drag={id:e.pointerId,sheet,origin,field,multiple,mouseCount,start,end:origin.at,shift:e.shiftKey};
    const link=plain&&e.target.closest('a');
    if(link)drag.link=macRanges.linkHit(active.block,link,e.clientX,e.clientY)?.at;
    sheet.setPointerCapture(e.pointerId);
  },true);
  paper.addEventListener('mousedown',e=>{
    if(!drag?.mouseCount||e.button!==0||!drag.sheet.contains(e.target)||drag.field!==active?.field)return;
    e.preventDefault();
    drag.mouseCount=false;
    if(e.detail>=2)drag.multiple=multiClick(drag.field,e.detail,drag.field.selectionStart);
  },true);
  document.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const {sheet,origin}=drag,next=gesture(sheet,e);
    if(!next){
      const hit=mac&&!state.large&&macRanges.readerHit(e);
      if(hit){
        drag.outside=true;
        getSelection().setBaseAndExtent(origin.node,origin.local,hit.node,hit.local);
      }
      return;
    }
    if(next.at===drag.end&&!drag.outside)return;
    drag.outside=false;drag.end=next.at;
    getSelection().setBaseAndExtent(origin.node,origin.local,next.node,next.local);
  },true);
  function release(e){
    if(leaving?.id===e.pointerId){leaving=null;schedule()}
    if(!drag||e.pointerId!==drag.id)return;
    let {sheet,field,start,end,origin,shift,multiple,outside,link}=drag;drag=null;
    if(!sheet.isConnected||field!==active?.field)return;
    getSelection().removeAllRanges();
    if(e.type==='pointercancel'){clear(field);return}
    if(outside){
      // Resolve the release point again after any scroll or reflow.
      // An uncertain hit must not replace the last partial local range.
      const hit=e.type==='pointerup'&&macRanges.readerHit(e);
      if(hit&&sheet.layout?.source===field.value&&field.value===state.text.slice(active.start,active.end)&&
         macRanges.take(e,link??active.start+start,hit.at))return;
      refresh();return;
    }
    const click=mac&&!shift&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&start===end;
    const formula=click&&origin.math;
    const picture=click&&origin.picture&&sheet.layout?.source===field.value&&origin.picture;
    if(picture){
      [start,end]=macPictureRange(field.value,picture);
    }else if(click&&origin.part&&sheet.layout?.source===field.value&&
             (field.selectionStart!==origin.part[0]||field.selectionEnd!==origin.part[1])){
      [start,end]=origin.part;
    }else if(formula){
      const row=mathRange(formula);
      if(!row){refresh();return}
      start=row.body;end=row.tail;
    }else if(multiple&&start===end)[start,end]=multiple;
    else if(!shift&&start===end&&origin.edit!=null)start=end=origin.edit;
    field.focus({preventScroll:true});
    field.setSelectionRange(Math.min(start,end),Math.max(start,end),start>end?'backward':'forward');
    markCaret();
    if(formula||picture||origin.part)styleField();
    else refresh();
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(event,release,true);
  paper.addEventListener('keyup',e=>{
    if(e.target===active?.field&&/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key))refresh();
    else schedule();
  },true);
  for(const event of ['focusin','select'])paper.addEventListener(event,schedule,true);
  document.addEventListener('selectionchange',schedule);
  window.addEventListener('blur',()=>{drag=leaving=null});
  hooks.start.push(()=>resetHooks.push(()=>{drag=leaving=null}));
  // A pointer can leave this paragraph and continue into a virtual window.
  // Share the exact source offset, including any hidden Markdown markers.
  function origin(event){
    if(drag&&drag.id===event.pointerId&&drag.field===active?.field)
      return drag.link??active.start+drag.origin.at;
  }
  function handoff(event){
    if(drag?.id===event.pointerId)drag=null;
  }
  // Projected math can survive a redraw for horizontal scrolling. Match
  // both its current source offsets and its exact MathML before a drag.
  function mathRange(math){
    const atom=math.closest('.inline-typeset-math'),sheet=atom?.closest('.inline-sheet');
    if(!sheet||!active?.node.contains(sheet)||sheet.layout?.source!==active.field?.value||
       active.field.value!==state.text.slice(active.start,active.end))return;
    const run=sheet.layout.runs.find(r=>r.tag==='math'&&r.tail===offsets.get(atom));
    if(run?.html===sourceMathHTML(math))return run;
  }
  // Only a painted token is a single Shift-arrow stop. The same source
  // can be visible as literal text inside code or in a TeX editing field.
  function glyphStep(field,at,left){
    const sheet=active.node.querySelector('.inline-sheet');
    if(!sheet||sheet.layout?.source!==field.value)return;
    const math=sheet.layout.runs.find(r=>r.tag==='math'&&r.html&&(left?r.end:r.start)===at);
    for(const node of sheet.querySelectorAll('.inline-typeset-math,.inline-typeset-image,.inline-alias,.inline-punctuation')){
      // While the label or address is being edited the same preview
      // remains visible beside its source. Keep native text selection.
      if(node.picture&&node.previousSibling?.classList?.contains('mac-picture-source')&&
         !macWholePictureTag(field.value,node.picture,field.selectionStart,field.selectionEnd))continue;
      const offset=offsets.get(node);
      if(Array.isArray(offset)){
        if(offset[left?1:0]===at)return offset[left?0:1];
      }else if(math&&offset===math.tail)return left?math.start:math.end;
    }
  }
  // Use the offsets attached while painting this exact editor. Only walk
  // the rest of the current line and its neighbour, even in a long block.
  // Return the requested boundary on normal exhaustion. An unknown
  // offset or a walk cut short by the budget cannot establish that edge.
  function* arrowRuns(sheet,up,limit,anchor){
    // A displayed entity, escape, smart mark or emoji is a single stop
    // with two source edges. Its inner text has no independent offset.
    const atom=node=>node?.classList.contains('inline-typeset-math')||Array.isArray(offsets.get(node));
    const walk=document.createTreeWalker(sheet,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{
      acceptNode(node){
        if(atom(node.parentElement))return NodeFilter.FILTER_REJECT;
        return node.nodeType===3||atom(node)?
          NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP;
      }
    });
    walk.currentNode=anchor??sheet.querySelector('.inline-caret');
    for(let i=0;i<512;i++){
      const node=up?walk.previousNode():walk.nextNode();
      if(!node)return limit;
      const from=offsets.get(node);
      if(node.nodeType===1){
        if(Array.isArray(from)&&!node.picture){
          const [start,end]=from;
          if(up?end<=limit:start>=limit)return limit;
          yield {node,from:start,to:end,glyph:true};
          continue;
        }
        const run=node.picture??sheet.layout.runs.find(r=>r.tag==='math'&&r.tail===from);
        if(!run)return;
        if(up?run.end<=limit:run.start>=limit)return limit;
        yield {node,from:run.start,to:run.end,body:run.body};
        continue;
      }
      if(from==null)return; // An atom does not have per-character offsets.
      if(up?from+node.length<=limit:from>=limit)return limit;
      yield {node,from,start:0,end:node.length};
    }
  }
  // Keep a text glyph on the focus line when an offscreen list or
  // quote loses its surrounding disk window. Look only once per park.
  function focusGlyph(owner){
    const {field}=owner,sheet=owner.node.querySelector('.inline-sheet'),source=field.value;
    const {selectionStart:a,selectionEnd:b,selectionDirection:dir}=field;
    if(sheet?.layout?.source!==source||sheet.layout.start!==a||sheet.layout.end!==b)return;
    const focus=a===b||dir==='backward'?a:b-1;
    const start=source.lastIndexOf('\n',focus-1)+1,end=source.indexOf('\n',focus);
    const walk=document.createTreeWalker(sheet,NodeFilter.SHOW_TEXT);
    let best;
    while(walk.nextNode()){
      const node=walk.currentNode,from=offsets.get(node);
      if(!Number.isInteger(from)||!node.length||from+node.length<=start||end>=0&&from>=end||
         node.parentElement.closest('.inline-mark'))continue;
      const at=Math.max(from,Math.min(focus,from+node.length-1)),distance=Math.abs(at-focus);
      if(!best||distance<best.distance)best={node,from,at,distance};
      if(!distance)break;
    }
    if(!best)return;
    const {node,from}=best;
    let at=best.at;
    if(at>from&&/[\udc00-\udfff]/.test(source[at]))at--;
    const size=source.codePointAt(at)>65535?2:1;
    if(at+size>from+node.length||source[at]==='\n')return;
    const range=document.createRange();
    range.setStart(node,at-from);range.setEnd(node,at-from+size);
    return {at,size,range};
  }
  return {clear,project,markedRange,schedule,origin,handoff,point,mathRange,arrowRuns,glyphStep,focusGlyph,cellView,multiClick};
})();
