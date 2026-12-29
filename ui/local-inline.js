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
    if(!field||field!==active?.field||!plan&&active.block.kind!=='paragraph'||state.raw||state.readOnly||
       composing||switching||pageBusy||!preview&&field!==document.activeElement||drag||
       !mac&&field.selectionStart!==field.selectionEnd||
       !draft&&!source||source.length>8192||
       field.getAttribute('aria-controls')==='emoji-list')return false;
    if(plan||draft)return true;
    if(syntaxFeatures.foldBreaks&&source.includes('\n'))return false;
    return syntaxFeatures.smart&&/["']|--|\.\.\./.test(source)||/[*_~`\[<]/.test(source)||syntaxFeatures.highlight&&source.includes('==')||
      syntaxFeatures.superscript&&source.includes('^')||state.inline&&(source.includes('$')||source.includes('\\('));
  }
  function project(field){
    const source=field?.value;
    const plan=source&&field===active?.field?macBlocks.describe(source,active.block):null;
    // The table picker temporarily owns focus. Keep the paragraph in
    // reading form without changing the real selection or its direction.
    const preview=mac&&field!==document.activeElement&&!!$('#new-table[open]');
    const draft=macStyle.current(field);
    if(!supported(field,source,plan,preview,draft))return false;
    const at=preview?source.length:field.selectionStart,row=plan?.rows.find(r=>at>=r.start&&at<=r.end);
    // A source-mode or history position may explicitly address markup.
    // Never display a caret on a different byte than the next insertion.
    const until=preview?at:field.selectionEnd,selecting=at!==until;
    if(!plan?.draft&&(row&&at<row.body||selecting&&plan?.rows.some(r=>until>=r.start&&until<r.body)))return false;
    const pos=selecting?null:at;
    const inside=(a,b)=>at>a&&at<b||until>a&&until<b;
    const selected=(node,a,b)=>{
      if(selecting&&at<=a&&until>=b)node.classList.add('mac-text-selection');
    };
    const {highlight,subscript,superscript,legacy,emoji,smart}=syntaxFeatures;
    let cache=active.inlineLayout;
    if(cache?.source!==source||cache.draft!==draft||cache.smart!==smart||cache.inline!==state.inline||cache.highlight!==highlight||
       cache.subscript!==subscript||cache.superscript!==superscript||cache.legacy!==legacy||cache.emoji!==emoji){
      const syntax={highlight,subscript,superscript,legacy,smart};
      // Parenthesized and legacy delimiters are recognized by the full
      // renderer. Keep its UTF-16 body ranges even when the TeX contains
      // asterisks or underscores meaningful to Markdown.
      const custom=state.inline&&(source.includes('\\(')||(legacy||mac)&&source.includes('$'));
      const located=custom?activeInlineRanges(field):null;
      const inlineBodies=located?.map(({start,end})=>[start,end]);
      cache=active.inlineLayout={source,draft,inline:state.inline,...syntax,emoji,
        runs:plan?macBlocks.project(plan,source,syntax,inlineBodies):call({op:'inlineProjection',text:source,inline:state.inline,syntax,inlineBodies})};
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
      if(plan||draft||cache.runs?.length)cache.aliases=emojiLocations(source);
    }
    if(!plan&&!draft&&!cache.runs?.length)return false;
    const node=active.node;
    if(node.querySelector('.inline-sheet')?.layout===cache&&cache.caret===pos&&
        cache.start===at&&cache.end===until)return true;
    const view=document.createElement('div');
    view.setAttribute('aria-hidden','true');view.className='inline-sheet';
    // Preserve the end-of-paragraph style hook. Unlike the legacy preview
    // this layout retains source offsets, so a click can reopen one run.
    if(pos===source.length)view.classList.add('typeset');
    const caret=document.createElement('span');caret.className='inline-caret';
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
            span.innerHTML=r.html;
            selected(span,r.start,r.end);offsets.set(span,r.tail);
            parent.append(span);
          }
        }else{
          const tag=document.createElement(r.tag);
          append(tag,r.body,r.tail);
          parent.append(tag);
        }
        if(open&&r.tag==='a'&&desktop&&window.__rillMac===true){
          marker(parent,r.tail,r.tail+2);
          const url=document.createElement('span');
          url.className='mac-link-address';range(url,r.tail+2,r.end-1);parent.append(url);
          marker(parent,r.end-1,r.end);
        }else if(open)marker(parent,r.tail,r.end,r.tag);
        from=r.end;
      }
      prose(parent,from,to);
    }
    if(plan)macBlocks.mount(plan,view,append,marker);
    else append(view,0,source.length);
    if(selecting?!view.querySelector('.mac-text-selection'):!caret.parentNode)return false;
    if(mac&&view.querySelector('.inline-typeset-math'))macMathPhrases(view,offsets);
    macStyle.preview(caret,draft);
    clear(field);node.querySelector('.typeset')?.remove();
    node.classList.remove('live');node.classList.add('local-format');
    cache.caret=pos;cache.start=at;cache.end=until;view.layout=cache;
    // Preserve the text row above the preview on every projection. A
    // completion or diagnostic can change height without moving the line.
    const bar=mac?node.querySelector(':scope > .inline-math-tools'):null;
    node.insertBefore(view,bar);
    return true;
  }
  function refresh(){
    if(drag||leaving&&leaving.field===active?.field)return;
    const f=active?.field;
    if(!f||composing&&active.node.querySelector('.mac-marked-text'))return;
    if(!project(f))clear(f);
  }
  function schedule(){
    if(pending)return;
    pending=requestAnimationFrame(()=>{pending=0;refresh()});
  }
  function point(sheet,e){
    const quote=macBlocks.quotePoint(e,sheet);
    if(quote)return quote;
    // Never interpret offsets inside a built-up fraction as source
    // offsets. Ordinary point queries use the end, direct Mac clicks
    // may select the verified source between the delimiters.
    if(sheet.layout?.aliases.length||sheet.querySelector('.inline-typeset-math,.inline-punctuation')){
      const hit=document.elementFromPoint(e.clientX,e.clientY);
      const atom=hit?.closest('.inline-typeset-math,.inline-alias,.inline-punctuation')??
        (mac?hitMacInline(hit,e.clientX,e.clientY)?.closest('.inline-typeset-math'):null);
      if(atom&&sheet.contains(atom)&&offsets.has(atom)){
        const position=offsets.get(atom);
        if(!Array.isArray(position))return {node:atom,local:0,at:position};
        // A click edits the spelling. Selection and drop gestures should
        // address entire tokens, never the middle of a joined glyph.
        const [start,end]=position,r=atom.getBoundingClientRect(),left=e.clientX<r.left+r.width/2;
        return {node:atom.firstChild,local:left?0:atom.firstChild.length,at:left?start:end,edit:end-start>1?end-1:undefined};
      }
    }
    // A hit in the blank area after the final word would otherwise map
    // to the inside of a hidden closing delimiter.
    if(sheet.classList.contains('typeset')){
      const end=sheet.querySelector('.inline-caret').getBoundingClientRect();
      if(e.clientY>=end.top&&e.clientY<=end.bottom&&e.clientX>end.right+1)
        return {node:sheet,local:sheet.childNodes.length,at:active.field.value.length};
    }
    const hit=document.caretPositionFromPoint?.(e.clientX,e.clientY)??document.caretRangeFromPoint?.(e.clientX,e.clientY);
    const target=hit?.offsetNode??hit?.startContainer;
    if(!target||target.nodeType!==3||!sheet.contains(target)||!offsets.has(target))return;
    let local=hit.offset??hit.startOffset;
    if(/[\uDC00-\uDFFF]/.test(target.data[local]))local--;
    return {node:target,local,at:offsets.get(target)+local};
  }
  // Changing from reader to editor can move a word by the width of the
  // newly visible delimiters. WebKit reports the system click count even
  // across this DOM replacement. Use the *first* caret in source space.
  function multiClick(field,count,at){
    const text=field.value;
    const plan=macBlocks.describe(text,active.block);
    const row=plan?.rows.find(r=>r.body<=at&&at<=r.end);
    const from=row?.body??(at?text.lastIndexOf('\n',at-1)+1:0);
    const next=text.indexOf('\n',at);
    const to=row?.end??(next<0?text.length:next);
    if(to<=from)return;
    if(count>=3)return [from,to];
    if(!globalThis.Intl?.Segmenter)return;
    const runs=active.inlineLayout?.runs??[];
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
  paper.addEventListener('pointerdown',e=>{
    // WebKit can deliver selectionchange between mousedown and mouseup.
    // Unwrapping an unfocused line here can shift the next paragraph out
    // from under the pointer, turning a click on it into a background click.
    if(e.button===0&&active?.node?.classList.contains('local-format')&&!active.node.contains(e.target))
      leaving={id:e.pointerId,field:active.field};
    const sheet=e.target.closest('.inline-sheet');
    if(!sheet||e.target.closest('.mac-live-task')||e.button!==0||e.isComposing||!active?.node.contains(sheet))return;
    const field=active.field;
    const multiple=mac&&!e.shiftKey&&!e.metaKey&&!e.altKey&&!e.ctrlKey&&e.detail>=2?
      multiClick(field,e.detail,field.selectionStart):null;
    const origin=point(sheet,e)??(multiple&&{node:sheet,local:0,at:field.selectionStart});
    if(!origin){clear(field);return}
    e.preventDefault();
    const start=e.shiftKey?(field.selectionDirection==='backward'?field.selectionEnd:field.selectionStart):origin.at;
    drag={id:e.pointerId,sheet,origin,field,multiple,start,end:origin.at,shift:e.shiftKey};
    sheet.setPointerCapture(e.pointerId);
  },true);
  document.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const {sheet,origin}=drag,next=point(sheet,e);
    if(!next||next.at===drag.end)return;
    drag.end=next.at;
    getSelection().setBaseAndExtent(origin.node,origin.local,next.node,next.local);
  },true);
  function release(e){
    if(leaving?.id===e.pointerId){leaving=null;schedule()}
    if(!drag||e.pointerId!==drag.id)return;
    let {sheet,field,start,end,origin,shift,multiple}=drag;drag=null;
    if(!sheet.isConnected||field!==active?.field)return;
    getSelection().removeAllRanges();
    if(e.type==='pointercancel'){clear(field);return}
    const formula=mac&&!shift&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&start===end&&origin.node.classList?.contains('inline-typeset-math');
    if(formula){
      const row=sheet.layout?.source===field.value&&sheet.layout.runs.find(r=>r.tag==='math'&&r.tail===end);
      if(row)start=row.body;
    }else if(multiple&&start===end)[start,end]=multiple;
    else if(!shift&&start===end&&origin.edit!=null)start=end=origin.edit;
    field.focus({preventScroll:true});
    field.setSelectionRange(Math.min(start,end),Math.max(start,end),start>end?'backward':'forward');
    markCaret();
    if(formula)styleField();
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
      return active.start+drag.origin.at;
  }
  function handoff(event){
    if(drag?.id===event.pointerId)drag=null;
  }
  // Use the offsets attached while painting this exact editor. Only walk
  // the rest of the current line and its neighbour, even in a long block.
  function* arrowRuns(sheet,up,limit,anchor){
    const walk=document.createTreeWalker(sheet,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{
      acceptNode(node){
        if(node.parentElement?.classList.contains('inline-typeset-math'))return NodeFilter.FILTER_REJECT;
        return node.nodeType===3||node.classList.contains('inline-typeset-math')?
          NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP;
      }
    });
    walk.currentNode=anchor??sheet.querySelector('.inline-caret');
    for(let i=0;i<512;i++){
      const node=up?walk.previousNode():walk.nextNode();
      if(!node)return;
      const from=offsets.get(node);
      if(node.nodeType===1){
        const run=sheet.layout.runs.find(r=>r.tag==='math'&&r.tail===from);
        if(!run||(up?run.end<=limit:run.start>=limit))return;
        yield {node,from:run.start,to:run.end,body:run.body};
        continue;
      }
      if(from==null)return; // An atom does not have per-character offsets.
      if(up?from+node.length<=limit:from>=limit)return;
      yield {node,from,start:0,end:node.length};
    }
  }
  return {clear,project,schedule,origin,handoff,point,arrowRuns};
})();
