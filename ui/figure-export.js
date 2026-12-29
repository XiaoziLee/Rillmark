// The input is always a fresh render, never a serialization of the editable
// DOM or of pasted markup. Vector output has no external fonts or assets.
// Bound the image's intrinsic size before the decoder sees the SVG. Using a
// small canvas alone would still allow an oversized intermediate bitmap.
function diagramBitmap(xml){
  const dimensions=/ width="(\d+)" height="(\d+)" viewBox=/;
  const match=dimensions.exec(xml);
  if(!match)throw Error('图表尺寸无效');
  const w=Number(match[1]),h=Number(match[2]);
  if(!w||!h||w>18000||h>18000)throw Error('图表尺寸无效');
  const scale=Math.min(2,8192/w,8192/h,Math.sqrt(12000000/(w*h)));
  const width=Math.max(1,Math.floor(w*scale)),height=Math.max(1,Math.floor(h*scale));
  const sized=xml.replace(dimensions,' width="'+width+'" height="'+height+'" viewBox=');
  return {width,height,svg:new Blob([sized],{type:'image/svg+xml;charset=utf-8'})};
}
async function diagramRaster(xml,mime){
  const {width,height,svg}=diagramBitmap(xml);
  const url=URL.createObjectURL(svg);
  const canvas=document.createElement('canvas');
  try{
    const image=new Image();
    await new Promise((resolve,reject)=>{
      image.onload=resolve;
      image.onerror=()=>reject(Error('图表无法转成图片'));
      image.src=url;
    });
    canvas.width=width;
    canvas.height=height;
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('此设备不支持图片编码');
    // Explicit palettes bring their own background. The automatic palette
    // has a transparent background and needs white behind its dark labels.
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const output=await new Promise(resolve=>canvas.toBlob(resolve,mime,.94));
    if(!output||output.type!==mime)throw Error('图片编码失败，可改用 SVG');
    if(output.size>12*1024*1024)throw Error('图片超过 12 MiB，可改用 SVG');
    return output;
  }finally{
    URL.revokeObjectURL(url);
    canvas.width=canvas.height=0;
  }
}
function diagramBase64(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(Error('无法读取图表'));
    reader.readAsDataURL(blob);
  });
}
async function copyDiagram(xml,current){
  if(desktop&&/Mac/.test(navigator.platform)){
    // The custom WKWebView origin may lack secure-context clipboard APIs.
    // This IPC command can only write a size-checked PNG.
    const png=await diagramRaster(xml,'image/png');
    if(!current())return;
    const data=await diagramBase64(png);
    if(current())send('exportDiagram',{format:'clipboard',data});
    return;
  }
  if(!navigator.clipboard?.write||!window.ClipboardItem)
    throw Error('此环境不支持图像剪贴板，请另存 PNG');
  // Start the write during the trusted click, before awaiting the canvas
  // conversion. A detached diagram cannot supply stale pixels.
  const png=diagramRaster(xml,'image/png').then(blob=>{
    if(!current())throw Error('图表已切换');
    return blob;
  });
  png.catch(()=>{}); // A permission refusal can precede image decoding.
  await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);
  if(current())notify('已复制图表图片');
}
function diagramExportControl(language,source,panel){
  const select=document.createElement('select');
  select.className='diagram-export';
  select.setAttribute('aria-label','导出图表');
  select.title='单独保存当前图表';
  select.add(new Option('导出图片…',''));
  select.firstElementChild.disabled=true;
  select.add(new Option('复制图片','copy'));
  for(const type of ['svg','png','jpeg'])select.add(new Option(type.toUpperCase(),type));
  const current=()=>select.isConnected&&!switching&&!pageBusy&&pendingSave===null;
  async function run(format){
    if(!current()||select.disabled||!format)return;
    select.disabled=true;
    try{
      if(desktop&&format==='svg'){
        send('exportDiagram',{format,language,source,...diagramPreferences.request()});
        return;
      }
      const xml=diagramPreferences.render(language,source);
      if(format==='copy'){await copyDiagram(xml,current);return}
      const blob=format==='svg'?new Blob([xml],{type:'image/svg+xml;charset=utf-8'}):
        await diagramRaster(xml,'image/'+format);
      if(!current())return;
      if(desktop){
        const data=await diagramBase64(blob);
        if(current())send('exportDiagram',{format,data});
        return;
      }
      const link=document.createElement('a');
      const base=state.name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|]/g,'_')||'未命名';
      const url=URL.createObjectURL(blob);
      link.href=url;
      link.download=base+'-图表.'+(format==='jpeg'?'jpg':format);
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(error){
      if(current())notify(format==='copy'?'无法复制图表，请另存 PNG · '+error.message:'无法导出图表 · '+error.message);
    }finally{select.disabled=false}
  }
  select.onchange=()=>{
    const format=select.value;
    select.value='';
    run(format);
  };
  diagramContext(panel,select,run);
  return select;
}
