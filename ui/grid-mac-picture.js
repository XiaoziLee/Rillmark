// The table's input stays focused. Both actions select existing source
// ranges and leave typing, composition, undo and saving to that input.
function macCellPicture(input){
  const bar=document.createElement('div'),thumb=document.createElement('span');
  bar.className='mac-cell-picture';
  bar.hidden=true;
  bar.setAttribute('role','group');
  bar.setAttribute('aria-label','图片预览');
  thumb.className='mac-picture-thumb';
  thumb.setAttribute('aria-hidden','true');
  bar.append(thumb);
  let row,source,selected,timer,shown,inline=false;
  function valid(){
    return bar.isConnected&&input===document.activeElement&&macGridHistory.owns(input)&&
      input.value===source&&input.selectionStart===selected[0]&&input.selectionEnd===selected[1]&&
      !composing&&!pageBusy&&!switching&&!state.readOnly&&!state.raw;
  }
  function action(type,title){
    const el=document.createElement('button');
    el.type='button';
    el.tabIndex=-1;
    el.className='mac-picture-'+type;
    el.onclick=e=>{
      e.stopPropagation();
      if(!valid()||bar.hidden||!el.range)return;
      input.setSelectionRange(...el.range);
      macGridLive.refresh();
    };
    bar.append(el);
    return (value,range)=>{
      el.range=range;
      el.textContent=value;
      el.title=range?title:value;
      el.disabled=!range;
      el.classList.toggle('picked',!!range&&range[0]===selected[0]&&range[1]===selected[1]);
    };
  }
  const caption=action('caption','选择图片说明'),address=action('address','选择图片地址');
  bar.onpointerdown=bar.onmousedown=e=>{e.preventDefault();e.stopPropagation()};
  // A picture alone in a cell can keep its real size while its source
  // is open. Mixed prose and multiline cells keep the small popover.
  thumb.onclick=()=>{if(inline)bar.querySelector('.mac-picture-caption').click()};
  function place(){
    const solo=input.localName==='input'&&row.start===0&&row.end===source.length;
    if(solo===inline&&bar.isConnected)return;
    macInlineFloat.release(bar);
    inline=solo;
    bar.removeAttribute('style');
    bar.className=inline?'mac-cell-picture mac-picture-inline':'mac-cell-picture';
    bar.hidden=!inline;
    (inline?input.parentNode:active.node).append(bar);
    shown=undefined;
  }
  function preview(){
    if(!valid())return;
    const restore=inline&&flow.holdField(input);
    const {path,alt,title}=row.image;
    shown={path,size:inline?JSON.stringify(row.image.size):null};
    thumb.replaceChildren();
    // Only the small floating thumbnail should ignore document sizing.
    thumb.classList.remove('inline-image-percent');
    thumb.style.removeProperty('width');
    thumb.picture=inline?row:{image:{path,alt,title}};
    imageView.project(null,[thumb]);
    if(inline){
      const img=thumb.querySelector('img');
      const ready=()=>{
        if(!valid()||img!==thumb.querySelector('img'))return;
        const hold=flow.holdField(input);
        thumb.style.removeProperty('min-height');
        hold?.();
      };
      if(img&&!img.complete)img.addEventListener('load',ready,{once:true});
      else thumb.style.removeProperty('min-height');
      restore?.();
    }
  }
  function update(next){
    const prior=row;
    const hold=!prior&&flow.holdField(input);
    row=next;
    source=input.value;
    selected=[input.selectionStart,input.selectionEnd];
    place();
    const {path,alt,address:span}=row.image;
    const markdown=source.startsWith('![',row.start);
    const hasCaption=markdown||row.tail!==row.body||/alt\s*=\s*['"]$/i.test(source.slice(row.start,row.body));
    caption(alt||'图片说明',hasCaption?[row.body,row.tail]:null);
    if(/^data:/i.test(path))address('嵌入图片',null);
    else if(span){
      const range=span.map(n=>row.start+n);
      address(source.slice(...range)||'填写图片地址',range);
    }else address(path||'图片地址',null);
    clearTimeout(timer);
    if(!shown||path!==shown.path||inline&&JSON.stringify(row.image.size)!==shown.size){
      // A changing destination should not cause a read on every key.
      if(prior&&prior.start===row.start){
        if(inline&&thumb.firstElementChild)thumb.style.minHeight=thumb.offsetHeight+'px';
        thumb.replaceChildren();
        shown=undefined;
        timer=setTimeout(preview,200);
      }else preview();
    }else if(inline){
      const img=thumb.querySelector('img');
      if(img){img.alt=alt;img.title=row.image.title||''}
    }
    if(!inline)macInlineFloat.watch(bar,input);
    else if(hold)hold();
  }
  return {update,close(){
    clearTimeout(timer);
    macInlineFloat.release(bar);
    bar.remove();
  }};
}
