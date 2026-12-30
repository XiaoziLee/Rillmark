// Locate an explicit inline reference in its owning block, not in the
// document as a whole. If examples or reference definitions make the match
// ambiguous, leave the existing Markdown editor in charge.
function openImageSize(img, block, index, count, span) {
  if (state.readOnly || pageBusy || switching || composing || state.raw) return false;
  const source=state.text.slice(block.start,block.end);
  let before,offset;
  if(span){
    if(source.slice(span.start,span.end)!==span.raw)return false;
    before=span.raw;offset=span.start;
  }else{
    const refs=source.matchAll(/<img[ \t][^<>\r\n]*>|!\[(?:\\.|[^\]\\\n])*\]\([ \t]*(?:<[^<>\r\n]*>|[^\s)]+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?[ \t]*\)/gi);
    const candidates=Array.from(refs);
    if (candidates.length!==count || !candidates[index]) return false;
    const hit=candidates[index];
    before=hit[0];offset=hit.index;
    if (source[offset-1]==='\\') return false;
  }
  const start=block.start+offset;
  const html=before[0]==='<';
  const path=img.dataset.path;
  // A browser preview can be a data URL even when this is a relative path.
  // Write the original reference back, never the resolved file content.
  function quote(value) {
    return value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  const width=img.getAttribute('width')||'', height=img.getAttribute('height')||'';
  const zoom=/zoom:(\d+)%/.exec(img.getAttribute('style')||'')?.[1];
  const dialog=document.createElement('dialog');
  dialog.id='image-size';
  dialog.setAttribute('aria-labelledby','image-size-title');
  // Static markup only. User content is assigned through DOM properties.
  dialog.innerHTML='<form><h3 id="image-size-title">图片尺寸</h3>'+
    '<figure></figure><output></output>'+
    '<select aria-label="尺寸模式"><option value="percent">相对正文宽度</option>'+
    '<option value="pixels">指定像素</option><option value="zoom">相对原图缩放</option></select>'+
    '<div class="size-inputs"><label>比例<input type="number" min="1" name="ratio">%</label>'+
    '<label>宽<input type="number" min="1" max="16384" name="w" placeholder="自动">px</label>'+
    '<label>高<input type="number" min="1" max="16384" name="h" placeholder="自动">px</label></div>'+
    '<div class="size-actions"><button type="button" name="restore">还原尺寸</button>'+
    '<button type="button" name="source">源码</button><button type="button" name="cancel">取消</button>'+
    '<button type="submit">应用</button></div></form>';
  const form=dialog.querySelector('form');
  const mode=form.querySelector('select');
  const {ratio,w,h,restore,cancel}=form.elements;
  const preview=img.cloneNode(false);
  preview.removeAttribute('data-path');
  preview.removeAttribute('style');
  preview.removeAttribute('width');
  preview.removeAttribute('height');
  form.querySelector('figure').append(preview);
  form.querySelector('output').textContent=img.naturalWidth ?
    '原图 '+img.naturalWidth+' × '+img.naturalHeight+' px' : img.alt;
  mode.value=zoom?'zoom':width.endsWith('%')?'percent':width||height?'pixels':'percent';
  ratio.value=zoom || (width.endsWith('%')?width.slice(0,-1):'100');
  w.value=width.endsWith('%')?'':width;
  h.value=height;
  function update() {
    const pixel=mode.value==='pixels';
    ratio.max=mode.value==='zoom'?'500':'100';
    ratio.required=!pixel;
    for (const input of [ratio,w,h]) {
      input.disabled=input.parentElement.hidden=input===ratio?pixel:!pixel;
    }
    w.setCustomValidity(pixel && !w.value && !h.value?'请输入宽度或高度':'');
    if (!form.matches(':valid')) return;
    preview.style.width=pixel?(w.value?w.valueAsNumber+'px':'auto'):mode.value==='percent'?ratio.valueAsNumber+'%':'auto';
    preview.style.height=pixel && h.value?h.valueAsNumber+'px':'auto';
    preview.style.zoom=mode.value==='zoom'?ratio.valueAsNumber+'%':'';
  }
  const owner=fileInfo;
  function current() {
    return fileInfo===owner && img.isConnected && !state.readOnly && !pageBusy && !switching && !state.raw &&
      state.text.slice(start,start+before.length)===before;
  }
  function commit(size) {
    dialog.close();
    if (!current()) return notify('图片位置已改变，请重新选择');
    if (!size && (!html || !width && !height && !zoom)) return;
    const title=img.title?' title="'+quote(img.title)+'"':'';
    const next='<img src="'+quote(path)+'" alt="'+quote(img.alt)+'"'+title+size+' />';
    // The same Rust parser must accept the result before we replace text.
    const rendered=call({op:'render',text:next,inline:false});
    if (rendered.length!==1 || !rendered[0].html.includes('<img data-path=')) {
      return notify('该图片引用不支持调整尺寸');
    }
    // Preserve untouched pages of an embedded URL on subsequent resizes.
    let left=0,right=0;
    const n=Math.min(before.length,next.length);
    while(left<n && before[left]===next[left]) left++;
    while(right<n-left && before.at(-1-right)===next.at(-1-right)) right++;
    if (left===before.length && left===next.length) return;
    replaceRange(start+left,start+before.length-right,next.slice(left,next.length-right));
    state.caret=start;
    draw();
  }
  form.oninput=update;
  form.onsubmit=e=>{
    e.preventDefault();
    if (mode.value==='percent') return commit(' width="'+ratio.valueAsNumber+'%"');
    if (mode.value==='zoom') return commit(' style="zoom:'+ratio.valueAsNumber+'%;"');
    commit((w.value?' width="'+w.valueAsNumber+'"':'')+(h.value?' height="'+h.valueAsNumber+'"':''));
  };
  restore.onclick=()=>commit('');
  form.elements.source.onclick=()=>{
    dialog.close();
    if (current()) draw(start+1,start+1,{imageSource:true});
  };
  cancel.onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  imageCopyControls(dialog,img,before,start,current);
  document.body.append(dialog);
  update();
  dialog.showModal();
  return true;
}
