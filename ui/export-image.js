// Measure a fresh, offline export in isolation. Never rasterize the editor,
// the webview window, or any markup supplied directly by a document.
const documentImageExport=(()=>{
  const defaults={format:'png',width:800,font:18,scale:1,quality:90,theme:'default'};
  let options=defaults,dialog;
  hooks.start.push(()=>resetHooks.push(()=>dialog?.close()));

  function dimensions(settings,height) {
    const {format,width,font,scale,quality,theme}=settings;
    const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
    if (!['png','jpeg'].includes(format) || !['default','reader','book','night'].includes(theme)
        || !int(width,320,2400) || !int(font,12,36) || !int(scale,1,3) || !int(quality,30,100))
      throw Error('请检查图片尺寸、格式和质量');
    const w=width*scale,h=Math.ceil(height)*scale;
    if (!int(h,1,16384) || w*h>24000000)
      throw Error('图片过长或超过 2400 万像素，请降低倍率、减小字号或分段导出');
    return {w,h};
  }
  function presets(){
    return layoutPresets('image',defaults,values=>{
      try{dimensions(values,1);return true}catch{return false}
    });
  }
  function edit(run,request) {
    if (pageBusy||switching||composing||pendingSave!==null||document.querySelector('dialog[open]')) return;
    const store=flow.store;
    const box=dialog=document.createElement('dialog');
    box.id='image-settings';
    box.className='export-settings';
    box.setAttribute('aria-labelledby','image-settings-title');
    box.innerHTML='<form autocomplete="off"><h3 id="image-settings-title">导出为图片</h3>'+
      '<div class="export-row"><label>格式<select name="format">'+
      '<option value="png">PNG</option><option value="jpeg">JPEG</option></select></label>'+
      '<label>主题<select name="theme"><option value="default">简洁</option>'+
      '<option value="reader">跟随编辑器</option><option value="book">书页</option>'+
      '<option value="night">夜间</option></select></label></div>'+
      '<div class="export-row"><label>排版宽度 (px)<input name="width" type="number" min="320" max="2400" required></label>'+
      '<label>字号 (px)<input name="font" type="number" min="12" max="36" required></label></div>'+
      '<div class="export-row"><label>像素倍率<select name="scale">'+
      '<option value="1">1×</option><option value="2">2×</option><option value="3">3×</option></select></label>'+
      '<label>JPEG 质量 (%)<input name="quality" type="number" min="30" max="100" required></label></div>'+
      '<p role="status"></p><p>'+(state.large?
        '可嵌入本地图片和已加载的网络图片，导出时不联网。':
        '仅嵌入已授权的本地图片。')+'长图最高 16,384 像素，文件最大 12 MiB。</p>'+
      '<div class="export-actions"><button type="button" name="defaults">恢复默认</button>'+
      '<button type="button" name="cancel">取消</button><button type="submit">导出图片</button></div></form>';
    const form=box.querySelector('form');
    if(state.large){
      const range=document.createElement('label');
      range.innerHTML='导出范围 <select name="scope"><option value="whole">整篇文稿</option>'+
        '<option value="chapter">选择一个章节及其下级内容</option></select>';
      form.querySelector('.export-row').before(range);
    }
    const {format,width,font,scale,quality,theme}=form.elements;
    const chapter=()=>form.elements.scope?.value==='chapter';
    const submit=form.querySelector('[type=submit]');
    function preview() {
      quality.disabled=format.value!=='jpeg';
      // A number field can trigger change while the button is pressed.
      // Replacing its text node then loses the pending click on WebKit.
      const action=chapter()?'选择章节…':'导出图片';
      if(submit.textContent!==action)submit.textContent=action;
      box.querySelector('[role=status]').textContent=width.validity.valid?
        '导出宽度 '+Number(width.value)*Number(scale.value)+' 像素，高度随文稿自动调整。':'排版宽度可选 320 至 2400 像素。';
    }
    function apply(values) {
      for (const [key,value] of Object.entries(values)) form.elements[key].value=value;
      preview();
    }
    function read(){
      return {format:format.value,width:width.valueAsNumber,font:font.valueAsNumber,scale:Number(scale.value),
        quality:quality.disabled?defaults.quality:quality.valueAsNumber,theme:theme.value};
    }
    const load=presets().attach(form,read,apply);
    apply(options);
    form.oninput=form.onchange=preview;
    form.elements.defaults.onclick=()=>{
      if(form.elements.scope)form.elements.scope.value='whole';
      apply(defaults);
    };
    form.elements.cancel.onclick=()=>box.close();
    form.onsubmit=e=>{
      e.preventDefault();
      if (!box.open||dialog!==box||flow.store!==store||switching||pageBusy||pendingSave!==null) return;
      options=read();
      box.close();
      // A chapter range belongs to the current scan. Never put a heading,
      // offset or scope into a reusable image preset.
      if(chapter()){
        const settings=options;
        selectPrintChapter((range,index)=>run({...settings,chapter:range,ordinal:index+1}),true);
      }else run(options);
    };
    box.onclose=()=>{box.remove();if (dialog===box) dialog=null;};
    document.body.append(box);
    box.showModal();
    load(request);
  }

  function layout(article,base,settings) {
    const {width,font,theme}=settings;
    dimensions(settings,1);
    // includeImages already decoded every allowed raster or replaced it by
    // a label. Recheck the invariant before serializing the SVG image.
    if (article.querySelector('script,style,link,iframe,object,embed,video,audio,foreignObject,[srcset],[data-path]'))
      throw Error('文稿中有不支持的资源');
    for (const img of article.querySelectorAll('[src]')) {
      if (!img.matches('img')||!/^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(img.getAttribute('src')))
        throw Error('文稿中有不支持的图片格式');
    }
    for (const link of article.querySelectorAll('a')) link.removeAttribute('href');
    for (const input of article.querySelectorAll('input[type=checkbox]')) {
      input.closest('li')?.style.setProperty('list-style','none');
      input.replaceWith(document.createTextNode(input.checked?'☑ ':'☐ '));
    }
    const host=document.createElement('div');
    host.setAttribute('aria-hidden','true');
    host.inert=true;
    host.style.cssText='position:fixed;left:-100000px;top:0;opacity:0;pointer-events:none;width:'+width+'px';
    const sheet=document.createElement('div');
    sheet.lang='zh-CN';
    sheet.className='page-image';
    const style=document.createElement('style');
    style.textContent=(base+'\n'+htmlExportOptions.styles({theme})).replace(/\bbody\b/g,'.page-image')+
      (article.querySelector('math')?'\n'+$('#math-typesetting').textContent:'')+
      '\n.page-image{display:flow-root;width:'+width+'px;font-size:'+font+'px}'+
      'article{box-sizing:border-box;margin:0;width:100%;max-width:none;padding:'+Math.round(width*.06)+'px}'+
      'article>:last-child{margin-bottom:0}table{table-layout:fixed}math[display=block]{overflow:visible}'+
      '.markdown-alert{background:transparent!important}';
    sheet.append(style,article);
    host.attachShadow({mode:'closed'}).append(sheet);
    document.body.append(host);
    try {
      if (sheet.scrollWidth>width+1) throw Error('内容超出图片宽度，请加宽排版或减小字号');
      const height=Math.ceil(Math.max(sheet.scrollHeight,sheet.getBoundingClientRect().height));
      const {w,h}=dimensions(settings,height);
      // Fractional line boxes can round down at paint time. Extend the
      // background to the measured integer height before checking opacity.
      sheet.style.minHeight=height+'px';
      const html=new XMLSerializer().serializeToString(sheet);
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+width+' '+height+'">'+
        '<foreignObject width="'+width+'" height="'+height+'">'+html+'</foreignObject></svg>';
      return {w,h,svg};
    } finally {host.remove();}
  }
  async function raster({w,h,svg},{format,quality}) {
    const image=new Image();
    // SVG containing a foreignObject needs a data URL to stay origin-clean.
    image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
    try {await image.decode();} catch {throw Error('无法渲染整篇文稿，可尝试导出 PDF');}
    const canvas=document.createElement('canvas');
    const mime='image/'+format;
    try {
      canvas.width=w;
      canvas.height=h;
      const ctx=canvas.getContext('2d');
      if (!ctx) throw Error('图片空间不足，请降低倍率');
      ctx.drawImage(image,0,0,w,h);
      // Both corners must be opaque in every theme. Some webviews silently
      // skip foreignObject or reject oversized canvases and return blank PNGs.
      if (!ctx.getImageData(0,0,1,1).data[3]||!ctx.getImageData(w-1,h-1,1,1).data[3])
        throw Error('此设备无法完整绘制文稿，可尝试降低倍率或导出 PDF');
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,mime,quality/100));
      if (!blob||blob.type!==mime) throw Error('图片编码失败，请降低倍率或切换格式');
      if (blob.size>12*1024*1024) throw Error('图片超过 12 MiB，请降低倍率或改用 JPEG');
      return blob;
    } catch (error) {
      if (error.name==='SecurityError') throw Error('当前系统不支持整篇图片导出，可改用 PDF');
      throw error;
    } finally {canvas.width=canvas.height=0;}
  }
  async function save(article,base,settings,name,current) {
    if (!current()) return;
    const blob=await raster(layout(article,base,settings),settings);
    if (!current()) return;
    const {format}=settings;
    if (desktop) {
      const data=await diagramBase64(blob);
      if (current()) send('exportImage',{format,data});
      return;
    }
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.download=name+(format==='png'?'.png':'.jpg');
    link.href=url;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  return {edit,presets,dimensions,save};
})();
