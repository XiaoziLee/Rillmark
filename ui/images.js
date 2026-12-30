// The host delivers local files as data URLs. Never set src to document text
// until the scheme and raster MIME have passed the same check on both routes.
function receiveImage(path, url, message, root) { imageView.receive(path, url, message, root); }
function resetImages() { imageView.reset(); }

// Treat a rendered picture as one source range, even when a placeholder
// replaces the image. Neither the alt text nor the filename is visible
// prose. A matching word after the picture must be found after its closer.
function macPictureSpans(block,text,projection){
  if(!desktop||window.__rillMac!==true||state.raw||!['paragraph','quote','heading','list','footnote'].includes(block.kind)||
     !text.includes('![')&&!text.includes('<'))return [];
  const nodes=[...block.node.querySelectorAll('img[data-path],.image-missing')];
  if(!nodes.length)return [];
  let rows;
  try{
    rows=call({op:'imageRanges',action:'display',text,inline:state.inline,
      references:inlineReferences(text)});
  }catch{return null}
  if(nodes.length!==rows.length)return null;
  const display=at=>projection?.display(at)??at;
  return rows.map(([a,b],i)=>({node:nodes[i],from:display(a),to:display(b),body:display(a)}));
}

function projectedInlineRuns(text,syntax,inlineBodies,catalog){
  const mac=desktop&&window.__rillMac===true;
  const references=mac&&text.includes('[')?(catalog?catalog.references:inlineReferences(text)):undefined;
  return call({op:'inlineProjection',text,inline:state.inline,syntax,inlineBodies,
    action:mac?'macInline':undefined,references});
}

function macPictureRange(source,r){
  return source[r.start]==='<'?[r.start,r.end]:[r.body,r.tail];
}
function macWholePictureTag(source,r,start,end){
  return start===r.start&&end===r.end&&source[start]==='<';
}
function macSoloPicture(text,r){
  return !text.slice(0,r.start).trim()&&!text.slice(r.end).trim();
}

// A picture and its missing-file badge represent the same source token.
// Verify all occurrences in order before moving a selection endpoint.
function verifiedMacPictures(block,source){
  if(source.length>8192||source.length>4096&&/data:image\//i.test(source))return;
  const plan=macBlocks.describe(source,block);
  let rows;
  try{
    const math=canLocateInline(block.kind,source)?inlineRanges(block,source).map(r=>[r.start,r.end]):undefined;
    const runs=plan?macBlocks.project(plan,source,syntaxFeatures,math):projectedInlineRuns(source,syntaxFeatures,math);
    rows=runs?.filter(r=>r.image);
  }catch{return}
  const slots=block.node.querySelectorAll('img[data-path],.image-missing');
  if(rows?.length!==slots.length)return;
  const pictures=[];
  for(const [i,slot] of slots.entries()){
    const row=rows[i],img=slot.restoreImage??slot;
    if(row.image.path!==img.dataset.path||row.image.alt!==img.alt)return;
    pictures.push({node:slot,run:row});
  }
  return pictures;
}

// Use the same verified token as the writing view. Neither an identical
// filename in a title nor an earlier code sample is a selection target.
function pickMacPicture(event,node,block){
  if(event.defaultPrevented||event.button||event.shiftKey||event.metaKey||event.altKey||event.ctrlKey||
     composing||switching||pageBusy||state.readOnly||state.raw||sourceFragment(block)||
     !node.isConnected||block.node!==node||active?.node===node||!getSelection().isCollapsed||
     block.end-block.start>8192)return false;
  const source=state.text.slice(block.start,block.end);
  if(event.currentTarget.closest('a,button'))return false;
  const target=verifiedMacPictures(block,source)?.find(p=>p.node===event.currentTarget)?.run;
  if(!target)return false;
  const [start,end]=macPictureRange(source,target);
  event.preventDefault();event.stopPropagation();
  draw(block.start+start,block.start+end,{still:true});
  return true;
}

const imageView = (() => {
  const raster = /^data:image\/(?:png|gif|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;
  const cache = new Map();
  const pending = new Map();
  let epoch = 0,base = 0;

  // The original data-path stays intact for sizing, copying and saving.
  // Variants only select which local bytes to ask the existing loader for.
  function choose(img) {
    const dark=document.documentElement.dataset.palette==='dark';
    const reduce=reduced.matches;
    return img.variants.find(v=>(v.dark==null||v.dark===dark)&&(v.reduce==null||v.reduce===reduce)
      &&(v.min==null||innerWidth>=v.min)&&(v.max==null||innerWidth<=v.max))?.path;
  }
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function refreshVariants(){
    for(const node of paper.querySelectorAll('img.adaptive-image,.image-missing')){
      const img=node.restoreImage??node;
      if(!img.variants)continue;
      const path=choose(img);
      if(path===img.chosenPath)continue;
      // Ignore replies for the previous width/theme, even when they arrive
      // after the new request. Another image may still need the same reply.
      pending.get(img.requestKey)?.delete(img);
      img.chosenPath=img.variantPath=path;
      if(node!==img)node.replaceWith(img);
      img.onerror=null;
      img.removeAttribute('src');
      mount(img);
    }
  }
  hooks.start.push(()=>{
    document.documentElement.addEventListener('reader-theme-change',refreshVariants);
    reduced.addEventListener('change',refreshVariants);
    window.addEventListener('resize',refreshVariants);
  });

  function unavailable(img, reason) {
    if(img.variantPath&&img.variantPath!==img.dataset.path){
      img.variantPath=undefined;
      img.onerror=null;
      img.removeAttribute('src');
      return mount(img);
    }
    const badge = document.createElement('span');
    badge.className = 'image-missing';
    badge.textContent = reason + ' · ' + (img.alt || '无替代文字');
    badge.title = (/^data:/i.test(img.dataset.path) ? '嵌入图片' : img.dataset.path)
      + (state.readOnly ? '' : ' · 点按修改引用');
    badge.restoreImage=img;
    if(img.pickSource)badge.onclick=img.pickSource;
    img.replaceWith(badge);
    img.finishPreview?.();
  }

  function show(img, url, message) {
    if (!url || !raster.test(url)) return unavailable(img, message || '图片不可用');
    img.onerror = () => unavailable(img, '无法解码');
    img.decoding = 'async';
    img.draggable = false;
    img.src = url;
  }

  // Move loaded elements instead of requesting or decoding them on each
  // keystroke. The pending loader still owns the same node if a reply is
  // in flight. Two copies of one path always get distinct elements.
  function project(previous,boxes){
    const saved=new Map();
    const editing=previous?.classList.contains('inline-sheet')&&
      previous.querySelector('.mac-picture-source + .inline-typeset-image');
    // Match repeated paths by their label, title and size too. Pop in
    // document order so pending replies stay with the original occurrence.
    const key=box=>JSON.stringify(box.picture.image);
    const slots=previous?.querySelectorAll('.inline-typeset-image');
    for(let i=(slots?.length??0)-1;i>=0;i--){
      const id=key(slots[i]);
      if(!saved.has(id))saved.set(id,[]);
      saved.get(id).push(slots[i].firstElementChild);
    }
    for(const box of boxes){
      const {path,alt,title,size}=box.picture.image;
      const {width,height,zoom}=size??{};
      // An inline-block has its own containing width. Resolve percentages
      // against the writing column only once, on its outer box.
      if(width?.endsWith('%')){
        box.style.width=width;box.classList.add('inline-image-percent');
      }
      const old=saved.get(key(box))?.pop();
      const img=old?.restoreImage??old;
      if(img&&img.alt===alt&&img.title===title&&img.getAttribute('width')===(width??null)&&
         img.getAttribute('height')===(height?String(height):null)&&img.style.zoom===(zoom?zoom+'%':'')){
        box.append(old);
        continue;
      }
      const next=document.createElement('img');
      next.alt=alt;next.dataset.path=path;
      if(title)next.title=title;
      if(width)next.setAttribute('width',width);
      if(height){next.height=height;next.style.height=height+'px'}
      if(zoom)next.style.zoom=zoom+'%';
      box.append(next);
      // A filename is rarely valid halfway through typing. Keep the
      // original line height and read only the settled local destination.
      if(editing&&box.previousSibling?.classList?.contains('mac-picture-source')&&
         editing.picture.start===box.picture.start&&editing.picture.image.path!==path){
        const owner=fileInfo;
        box.style.minHeight=editing.style.minHeight||editing.offsetHeight+'px';
        const finish=next.finishPreview=()=>{
          next.finishPreview=null;
          const hold=active?.node.contains(box)&&flow.holdField();
          box.style.removeProperty('min-height');
          if(hold)hold();
        };
        next.addEventListener('load',finish,{once:true});
        setTimeout(()=>{
          if(owner===fileInfo&&next.isConnected&&active?.node.contains(next))mount(next);
        },200);
      }else mount(next);
    }
  }

  function mount(img) {
    let path = img.variantPath??img.dataset.path;
    if (/^data:/i.test(path)) return show(img, path);
    if(/^https:/i.test(path)){
      const data=remotePictures.cached(path);
      return data?show(img,data):unavailable(img,'未加载外部图片');
    }
    const parent=pictureParent(path);
    if(parent)path=parent.path;
    if(!parent&&path?.startsWith('/')&&documentImageHeader()===null)
      return unavailable(img,'无法确认文首图片目录');
    const root=parent?.root??(/^\/[^/\\]/.test(path)?currentImageRoot():undefined);
    const local=!root&&absolutePicture(path)&&(picturePaths.absolute||explicitPicturePreviews.has(path));
    if (!path || path.length > 4096 || !root && !local && /^(?:[\\/]|[a-z][\w+.-]*:)/i.test(path.trim())) {
      return unavailable(img, '未加载外部图片');
    }
    // The same site path can refer to a new asset after a YAML edit.
    const key=root?root+'\0'+path:path;
    if(img.variants)img.requestKey=key;
    if (cache.has(key)) return show(img, ...cache.get(key));
    if (pending.has(key)) {
      pending.get(key).add(img);
      return;
    }
    if (!window.ipc?.postMessage) {
      const file = typeof relativePicture === 'function' && relativePicture(browserFile, path, root);
      if (!file) return unavailable(img, '无法读取本地图片');
      const targets = new Set([img]);
      pending.set(key,targets);
      const reader = new FileReader();
      reader.onloadend = () => {
        if (pending.get(key) === targets) receiveImage(path, reader.result, undefined, root);
      };
      workspaceRaster(file).then(blob=>{
        if(pending.get(key)===targets)reader.readAsDataURL(blob);
      }).catch(()=>{
        if(pending.get(key)===targets)receiveImage(path,null,'无法读取本地图片',root);
      });
      return;
    }
    pending.set(key, new Set([img]));
    try {
      const packet=root?{path,siteRoot:root,entryKey:fileInfo.entryKey}:{path};
      if(local)packet.localPath=true;
      if(base)packet.base=base;
      send('image',packet);
    } catch {
      receiveImage(path, null, '图片读取请求失败',root);
    }
  }

  function prepare(img,node,block,index,items){
    if(img.dataset.variants){
      if(block.kind!=='export'){
        img.variants=JSON.parse(img.dataset.variants);
        img.classList.add('adaptive-image');
        img.chosenPath=img.variantPath=choose(img);
      }
      delete img.dataset.variants;
    }
    // CSS :only-child ignores text nodes. Centre a stand-alone image, but
    // keep an image with plain text on either side on the same line.
    if (img.matches('p > img:only-child') && img.parentElement.textContent.trim()) {
      img.style.display='inline';
      img.style.margin='0';
    }
    if(desktop&&window.__rillMac===true&&!img.variants&&!block.html?.startsWith('<div class="static-html">')&&
       ['paragraph','html','heading','quote','list'].includes(block.kind)){
      img.pickSource=event=>pickMacPicture(event,node,block);
      img.onclick=img.pickSource;
    }
    if (['paragraph','html'].includes(block.kind)) {
      img.onclick = event => {
        if (state.readOnly || pageBusy || active?.node === node) return;
        if(img.pickSource?.(event))return;
        // Keep the single-line label editor for a standalone large image.
        // Its button opens the same sizing dialog as a small inline image.
        if (img.dataset.path.length > 4096 && state.text.startsWith('![',block.start) &&
            state.text[block.end-1] === ')' && items.length === 1) {
          event.preventDefault();
          draw(block.start+2);
        } else if (openImageSize(img,block,index,items.length)) event.preventDefault();
      };
      img.classList.add('sizable-image');
    }
    mount(img);
  }
  hooks.mount.push((node, block) => node.querySelectorAll('img[data-path]').forEach((img,index,items) =>
    prepare(img,node,block,index,items)));

  // A table rebuilt from Markdown is in a detached template. Prepare only
  // the affected cells, through the same image policy as a reading block.
  function cell(previous,source){
    const images=source.querySelectorAll('img[data-path]');
    if(!images.length)return;
    const old=previous.querySelectorAll('img[data-path],.image-missing');
    images.forEach((img,index)=>{
      if(img.hasAttribute('src')||img.variants)return;
      const prior=old[index];
      if(prior?.localName==='img'&&!prior.variants&&!img.dataset.variants&&
         prior.dataset.path===img.dataset.path&&prior.style.cssText===img.style.cssText&&
         ['width','height'].every(name=>prior.getAttribute(name)===img.getAttribute(name))){
        prior.alt=img.alt;prior.title=img.title;
        img.replaceWith(prior);
      }else prepare(img,source,{kind:'table'},index,images);
    });
  }

  const types = ['image/png','image/jpeg','image/gif','image/webp'];
  const MiB = 1024 * 1024;

  function altMarkup(value) {
    return value.replace(/[\r\n]/g,' ').replace(/[\\[\]_*~<>&$!]/g, '\\$&');
  }

  async function encode(file) {
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reader.onabort = () => reject(new Error('图片读取失败'));
      reader.readAsDataURL(file);
    });
    if (!raster.test(url)) throw new Error('图片格式无效');
    const preview = new Image();
    preview.src = url;
    try { await preview.decode(); }
    catch { throw new Error('图片解码失败，未插入'); }
    const label = file.name.replace(/\.[^.]+$/, '') || '图片';
    return '![' + altMarkup(label) + '](' + url + ')';
  }

  let embedding;
  function confirmEmbed(count) {
    if (embedding) return false;
    const box=embedding=document.createElement('dialog');
    box.id='image-embed-once';
    box.setAttribute('aria-labelledby','image-embed-title');
    box.innerHTML='<strong id="image-embed-title">文稿还没有保存位置</strong><p></p>'+
      '<div><button autofocus>取消</button><button>仅本次嵌入</button></div>';
    box.querySelector('p').textContent='可以直接把这 '+count+' 张图片嵌入正文。保存后可用“整理本文图片”提取副本。插入偏好保持不变。';
    return new Promise(resolve=>{
      const [cancel,agree]=box.querySelectorAll('button');
      cancel.onclick=()=>box.close();
      agree.onclick=()=>box.close('embed');
      box.onclose=()=>{
        if(embedding===box)embedding=null;
        box.remove();
        resolve(box.returnValue==='embed');
      };
      document.body.append(box);box.showModal();
    });
  }

  // Finder file URLs are read asynchronously by the native menu. Never apply
  // them to a new caret, tab, upload preference or a newly saved document.
  let finderRequest;
  function finder(info) {
    if(!desktop)return;
    if(info.type==='picturePasteError')return notify(info.message);
    if(info.documentId!==documentId)return;
    const enabled=active?.field&&document.activeElement===active.field&&!pageBusy&&!switching&&
      !state.readOnly&&!composing&&pendingSave===null;
    const [start,end]=selection();
    if(info.type==='picturePasteBegin'){
      finderRequest=null;
      if(!enabled)return notify('请先在可编辑的正文中定位光标');
      finderRequest={ticket:info.ticket,epoch,fileInfo,active,start,end,text:state.text,
        publish:imageHost.active,copy:copyOnInsert,absolute:absoluteCopyRequested()};
      return;
    }
    const old=finderRequest;
    if(!old||old.ticket!==info.ticket)return;
    finderRequest=null;
    if(info.message)return notify(info.message);
    if(!enabled||old.epoch!==epoch||fileInfo!==old.fileInfo||active!==old.active||
       state.text!==old.text||old.start!==start||old.end!==end||old.publish!==imageHost.active||
       old.copy!==copyOnInsert||old.absolute!==absoluteCopyRequested())
      return notify('文稿、插入位置或图片设置已变化，请重新粘贴');
    let files;
    try {
      files=info.pictures.map(({name,mime,bytes})=>{
        const raw=atob(bytes),data=new Uint8Array(raw.length);
        for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
        return new File([data],name,{type:mime});
      });
    } catch {return notify('无法读取图片，未更新文稿')}
    return insert(files);
  }

  async function insert(files,target=imageInsertionTarget()) {
    if (!files.length || pageBusy || switching || state.readOnly || composing) return;
    if(!target.current())return notify('插入位置已改变，请重新选择图片');
    if (files.some(file => !types.includes(file.type))) {
      return notify('请选择 PNG、JPEG、GIF 或 WebP 图片');
    }
    const publish=desktop&&imageHost.active;
    const needsLocation=!publish&&desktop&&copyOnInsert&&!diskChanges.bound();
    const copy=!publish&&desktop&&copyOnInsert&&!needsLocation;
    const folder=copy?imageCopyFolder():null,absolute=copy&&absoluteCopyRequested(),previews=[];
    if(copy&&documentImageHeader()===null)return notify('无法完整读取文首图片目录，请检查文稿开头的 YAML 或保存后重试');
    if(copy&&!folder)return notify('请在 typora-copy-images-to 中填写文稿目录内的有效子目录');
    if(copy&&(files.length>16||files.reduce((n,f)=>n+f.size,0)>8*MiB))return notify('每次最多复制 16 张图片，合计不超过 8 MiB');
    if (!copy&&(files.length > 16 || files.reduce((n, file) => n + file.size, 0) > MiB)) {
      return notify(needsLocation?'请先保存文稿再复制图片，临时嵌入最多 16 张、合计 1 MiB':'每次最多嵌入 16 张图片，合计不超过 1 MiB');
    }
    const doc = epoch, original = state.text;
    let copied=0,job;
    const {cell,start,end,current}=target;
    if(needsLocation){
      if(!await confirmEmbed(files.length)||doc!==epoch||switching||pageBusy||state.readOnly||composing)return;
      if(diskChanges.bound()||!current())
        return notify('文稿或插入位置已变化，请重新选择图片');
    }
    try {
      const refs = [];
      if(publish||copy)job=imageTransfer.begin(publish,files.length);
      for (const file of files){
        refs.push(await encode(file));
        if(job&&!job.current)return;
      }
      if(publish)for(let i=0;i<refs.length;i++){
        if(doc!==epoch||switching||state.readOnly||pageBusy||!imageHost.active)return;
        if(!current()||composing)
          throw Error('插入位置已变化，未更新文稿');
        job.update(i+1);
        try{
          refs[i]=await imageHost.inserted(refs[i]);
        }catch(error){
          if(!i)throw error;
          // Never retry a remote operation automatically. Only explicitly
          // accepted, validated URLs can participate in this single edit.
          if(!await job.partial(i,error.message)||!job.current)return;
          refs.length=i;break;
        }
        if(!job.current)return;
      }
      if(publish&&(!imageHost.active||!job.current))return;
      if(publish&&pendingSave!==null)throw Error('文稿正在保存，已上传图片，未更新正文');
      if(copy)for(let i=0;i<refs.length;i++){
        if(doc!==epoch||switching||state.readOnly||pageBusy)return;
        if(!copyOnInsert||absolute!==absoluteCopyRequested()||!current()||composing||folder!==imageCopyFolder())
          throw Error('插入位置或设置发生变化，请重试');
        job.update(i+1);
        try{
          refs[i]=await localImageLink(refs[i],folder,absolute,previews);copied++;
        }catch(error){
          if(!copied||pendingSave!==null)throw error;
          if(!await job.partial(copied,error.message)||!job.current)return;
          refs.length=copied;break;
        }
        if(!job.current)return;
      }
      if (epoch !== doc || pageBusy || switching || state.readOnly || composing) return;
      if(copy&&pendingSave!==null)throw Error('文稿正在保存，请稍后再插入');
      if(copy&&(!copyOnInsert||absolute!==absoluteCopyRequested()||folder!==imageCopyFolder()))
        throw Error('插入设置发生变化，请重试');
      if (!current()) {
        return notify(copied?'副本已保存，插入位置已改变，未更新正文':'插入位置已改变，请重新选择图片');
      }
      let value = refs.join(cell?' ':'\n\n');
      if (!state.large && new Blob([original,value]).size + 4 > 2*MiB) {
        return notify('嵌入后将超过 2 MiB 编辑上限，请缩小图片');
      }
      job?.finish();
      for(const path of previews)explicitPicturePreviews.add(path);
      if(cell)return cell.command('insert',value);
      if (!active?.field) {
        insertBlock(value, 0);
      } else if (value.length <= 4096) {
        format('insert', value);
      } else {
        // Do not assign a megabyte of unbroken text to a wrapped paragraph.
        const text = active.field.value;
        if (!state.raw) {
          if (start && !text.slice(0,start).endsWith('\n\n')) value = '\n\n' + value;
          if (end < text.length && !text.slice(end).startsWith('\n\n')) value += '\n\n';
        }
        const base = active.start;
        replaceRange(base+start,base+end,value);
        if (state.raw) draw(base+start+value.length);
      }
      if (!state.raw) finish(false);
    } catch (err) {
      if (epoch === doc&&(!job||job.current)) notify(err.message+(copied?' · 已保留 '+copied+' 份副本，未更新正文':''));
    } finally {
      job?.finish();
    }
  }

  hooks.start.push(() => {
    const picker = document.createElement('input');
    picker.id = 'image-files';
    picker.type = 'file';
    picker.accept = types.join(',');
    picker.multiple = true;
    picker.hidden = true;
    document.body.append(picker);
    let target;
    picker.oncancel=()=>{target=undefined};
    picker.onchange = () => {
      const files = Array.from(picker.files);
      picker.value = '';
      const captured=target;
      target=undefined;
      insert(files,captured);
    };
    const tool = button('#tools','图片','嵌入本地图片，合计不超过 1 MiB',()=>{
      if(pageBusy||switching||state.readOnly||composing||streamSelection.rejectCommand())return;
      target=imageInsertionTarget();
      picker.click();
    },'insert-image');
    imageAddressTool(altMarkup);
    hooks.status.push(() => {
      // Invalidate pending decodes even if the user immediately unlocks.
      if ((state.readOnly || pageBusy) && !tool.disabled) {epoch++;imageTransfer.stop()}
      tool.disabled = pageBusy || state.readOnly;
    });

    document.addEventListener('dragover', e => {
      if (!Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = !pageBusy && !state.readOnly && scrollPane.contains(e.target) ? 'copy' : 'none';
    });
    document.addEventListener('drop', e => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      if (pageBusy || switching || composing || state.readOnly || !scrollPane.contains(e.target)) return;
      const files=Array.from(e.dataTransfer.files);
      if(files.some(file=>!types.includes(file.type)))return notify('请选择 PNG、JPEG、GIF 或 WebP 图片');
      if(!placeImageDrop(e))return notify('无法确认拖入位置，请在文字处放下图片或使用图片按钮');
      insert(files);
    });
    document.addEventListener('paste', e => {
      if (e.defaultPrevented || !(e.target === document.body || paper.contains(e.target))) return;
      const files = Array.from(e.clipboardData?.files || []);
      if (!files.some(file => file.type.startsWith('image/'))) return;
      e.preventDefault();
      insert(files);
    });
  });

  // In mixed view only the alt text of a standalone, large embedded image
  // needs a text field. The full Markdown is always available in source mode.
  hooks.activate.push((node, block, text, opt) => {
    if (text.length <= 4096 || !/data:image\//i.test(text)) return false;
    node.classList.add('embedded-source');
    if (state.raw || opt.imageSource || block.kind !== 'paragraph' || !text.startsWith('![')) return false;
    const split = text.search(/\]\(data:image\//i);
    if (split < 2 || !text.endsWith(')') || !raster.test(text.slice(split+2,-1))) return false;
    let labelLength = split-2;
    const owner = active;
    const preview = document.createElement('img');
    preview.dataset.path = text.slice(split+2,-1);
    const bar = document.createElement('div');
    bar.className = 'image-editor';
    const alt = document.createElement('input');
    alt.setAttribute('aria-label','图片替代文字');
    alt.placeholder = '图片替代文字';
    alt.value = text.slice(2,split).replace(/\\([\\[\]_*~<>&$!])/g,'$1');
    preview.alt = alt.value;
    alt.oninput = () => {
      if (owner !== active || pageBusy || state.readOnly) return;
      preview.alt = alt.value;
      // Commit just the label. The URL may span many original file pages.
      const next = altMarkup(alt.value);
      const at = owner.start+2;
      active = {start:at, end:at+labelLength};
      try { replaceActive(next,true); }
      finally { active = owner; }
      owner.end += next.length-labelLength;
      block.end = owner.end;
      labelLength = next.length;
      state.caret = at+labelLength;
    };
    alt.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        if (owner !== active || pageBusy || state.readOnly) return;
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return finish(false);
        const at = owner.end;
        if (!state.text.startsWith('\n\n',at)) {
          replaceRange(at,at,state.text[at] === '\n' ? '\n' : '\n\n');
        }
        draw(at+2);
      }
    };
    bar.append(alt);
    for (const [label,action] of [
      ['调整尺寸', () => openImageSize(preview,block,0,1)],
      ['移除图片', () => { replaceActive(''); finish(false); }],
      ['完成', () => finish(false)]
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.onclick = action;
      bar.append(btn);
    }
    node.append(preview, bar);
    mount(preview);
    alt.focus({preventScroll:true});
    alt.select();
    bar.scrollIntoView({block:'nearest'});
    return true;
  });

  return {
    finder,project,cell,
    refreshRemote(path){
      for(const node of paper.querySelectorAll('.image-missing,img[data-path]')){
        const img=node.restoreImage??node;
        if(img.dataset.path!==path)continue;
        if(img!==node)node.replaceWith(img);
        img.onerror=null;
        img.removeAttribute('src');
        mount(img);
      }
    },
    async resolve(path){
      const host=document.createElement('div'),img=document.createElement('img');
      img.dataset.path=path;host.append(img);mount(img);
      if(host.contains(img)&&!img.hasAttribute('src')){
        await new Promise(resolve=>{
          const done=()=>{clearTimeout(timer);observer.disconnect();resolve()};
          const observer=new MutationObserver(done);
          const timer=setTimeout(done,4000);
          observer.observe(host,{subtree:true,attributes:true,childList:true});
        });
      }
      if(!img.hasAttribute('src'))throw Error('无法读取此图片');
      await img.decode();return img.getAttribute('src');
    },
    receive(path, url, message, root) {
      const key=root?root+'\0'+path:path;
      const targets = pending.get(key);
      if (!targets) return;
      pending.delete(key);
      if (cache.size >= 32) cache.delete(cache.keys().next().value);
      const reply=[url,message];
      cache.set(key, reply);
      // A missing file or a denied read can become available after the user
      // restores the file or grants access. Never retain a failure indefinitely.
      if (!url) setTimeout(()=>{
        if (cache.get(key)===reply)cache.delete(key);
      },1000);
      for (const target of targets) show(target, url, message);
    },
    get base(){return base},
    rebind(){
      this.reset(true);
      for(const item of paper.querySelectorAll('img[data-path],.image-missing')){
        const img=item.restoreImage||item;
        if(!img.dataset.path||/^data:/i.test(img.dataset.path))continue;
        if(img!==item)item.replaceWith(img);
        img.onerror=null;
        img.removeAttribute('src');
        mount(img);
      }
    },
    reset(changed=false) {
      finderRequest=null;
      imageTransfer.stop(true);
      embedding?.close();
      if(changed||base)base++;
      epoch++;
      cache.clear();
      pending.clear();
    }
  };
})();
