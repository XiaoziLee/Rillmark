// A rendered block owns one source range. Switch that range back to its
// regular textarea so the same history, IME and paged-save code still apply.
function installMacHTML(highlight){
  if(!desktop||window.__rillMac!==true)return;
  const eligible=b=>b.kind==='html'&&!b.literal&&!state.raw&&!state.readOnly&&
    b.end-b.start<=65536&&b.html?.startsWith('<div class="static-html">');
  function button(label,action){
    const b=document.createElement('button');
    b.type='button';b.className='mac-html-action';b.title=label;
    b.setAttribute('aria-label',label);b.textContent='HTML';
    b.onmousedown=e=>e.preventDefault();
    b.onclick=e=>{
      e.preventDefault();e.stopPropagation();
      if(!composing&&!switching&&!pageBusy&&!state.readOnly&&!state.raw)action();
    };
    return b;
  }
  // Match visible text runs, never coincidental text in a title, URL or tag.
  // If entities changed their length, fall back to the start of the run.
  function position(e,content,b){
    const hit=document.caretPositionFromPoint?.(e.clientX,e.clientY)??
      document.caretRangeFromPoint?.(e.clientX,e.clientY);
    const target=hit?.offsetNode??hit?.startContainer;
    if(target?.nodeType!==3||!content.contains(target)||!target.data.trim())return b.end;
    const walker=document.createTreeWalker(content,NodeFilter.SHOW_TEXT);
    let index=0;
    while(walker.nextNode()&&walker.currentNode!==target){
      if(walker.currentNode.data.trim())index++;
    }
    const raw=state.text.slice(b.start,b.end);
    for(const m of raw.matchAll(/<[^>]*>|[^<]+/g)){
      const text=m[0];
      if(text.startsWith('<')||!text.trim()||index-- > 0)continue;
      const at=hit.offset??hit.startOffset;
      let offset=text===target.data?at:text.length-text.trimStart().length;
      if(/[\uDC00-\uDFFF]/.test(text.charAt(offset)))offset--;
      return b.start+m.index+offset;
    }
    return b.end;
  }
  hooks.mount.push((node,b)=>{
    if(!eligible(b))return;
    const content=node.querySelector(':scope > .static-html');
    if(!content)return;
    function edit(at){
      if(!node.isConnected)return;
      draw(at,at,{still:true});
    }
    const badge=button('编辑 HTML',()=>edit(b.start));
    node.classList.add('mac-html-preview');
    node.append(badge);
    // This block edits all picture sources together, not just the fallback.
    for(const img of content.querySelectorAll('img,.image-missing')){
      const original=img.restoreImage??img;
      original.onclick=null;original.classList.remove('sizable-image');
    }
    content.addEventListener('mousedown',e=>{
      if(document.activeElement===badge&&e.target.closest('img,.image-missing'))e.preventDefault();
    });
    content.addEventListener('click',e=>{
      if(e.defaultPrevented||state.readOnly||composing||pageBusy||switching||
        !getSelection().isCollapsed||e.target.closest('summary')&&!e.altKey)return;
      e.preventDefault();e.stopPropagation();
      const picture=e.target.closest('img,.image-missing');
      if(picture&&e.detail<2&&document.activeElement!==badge){
        badge.focus({preventScroll:true});
        return;
      }
      edit(picture?b.start:position(e,content,b));
    });
    badge.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.stopPropagation();badge.blur()}
    });
  });
  hooks.update.push(field=>{
    if(field!==active?.field||composing||!active.htmlSource&&!eligible(active.block))return;
    const node=active.node;
    if(!active.htmlSource){
      active.htmlSource=true;
      node.classList.add('mac-html-source');
      field.setAttribute('aria-label','编辑 HTML 源码');
      node.append(button('返回 HTML 预览',()=>{if(active?.field===field)finish(false)}));
      field.addEventListener('compositionstart',()=>node.classList.add('mac-html-marked'));
      field.addEventListener('compositionend',()=>node.classList.remove('mac-html-marked'));
    }
    let layer=node.querySelector('.mac-html-layer');
    if(!field.value||field.value.length>65536){layer?.remove();return}
    if(layer?.source===field.value)return;
    if(!layer){
      layer=document.createElement('pre');layer.className='mac-html-layer';
      layer.setAttribute('aria-hidden','true');field.before(layer);
    }
    const code=document.createElement('code');
    code.textContent=field.value;
    highlight(code,'html',{chars:65536,spans:4096});
    layer.replaceChildren(code);layer.source=field.value;
  });
  hooks.key.push((e,key,mod)=>{
    if(!active?.htmlSource||e.target!==active.field||key!=='enter'||mod||e.altKey||
       state.raw||state.readOnly||composing||e.isComposing||pageBusy||switching)return false;
    const field=active.field,start=field.selectionStart,base=active.start;
    const line=field.value.slice(field.value.lastIndexOf('\n',start-1)+1,start);
    const value='\n'+line.match(/^[ \t]*/)[0],next=base+start+value.length;
    e.preventDefault();
    editCommands.record([base+start,base+field.selectionEnd,field.selectionDirection],
      [next,next,'none'],()=>format('insert',value));
    return true;
  });
}

// An indented blank line temporarily splits a CommonMark HTML block. Do not
// switch the writer to a new empty paragraph when undoing text on that line.
function restoreHTMLChange(previous,at,removed,inserted,span){
  const {field,block,start,end}=active;
  const next=end+inserted-removed,a=span?.start??at+inserted,b=span?.end??a;
  if(state.raw||state.dense||state.large||composing||switching||pageBusy||
     !field?.isConnected||field.value!==previous.slice(start,end)||!blocks.includes(block)||
     block.start!==start||block.end!==end||at<start||at+removed>end||a<start||b>next||b<a)return false;
  paragraphView=null;
  for(const item of blocks){
    if(item!==block&&item.start>=end){item.start+=next-end;item.end+=next-end}
  }
  active.end=block.end=next;
  field.value=state.text.slice(start,next);
  field.focus({preventScroll:true});
  field.setSelectionRange(a-start,b-start,span?.direction??'none');
  markCaret();styleField();showCaret();
  return true;
}
