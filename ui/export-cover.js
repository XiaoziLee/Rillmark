// Document settings and saved presets can never supply a path or cover.
// Re-rasterize a single file explicitly chosen for this open dialog.
function pandocCover(form,block){
  const row=document.createElement('div');
  row.className='convert-cover';
  row.innerHTML='<img hidden alt="电子书封面预览"><div>'+
    '<input type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="选择封面文件">'+
    '<button type="button">选择封面…</button><button type="button" hidden>移除封面</button>'+
    '<p role="status"></p></div>';
  form.querySelector('.convert-toc').after(row);
  const image=row.querySelector('img'),input=row.querySelector('input');
  const [choose,remove]=row.querySelectorAll('button'),note=row.querySelector('p');
  const dialog=form.closest('dialog'),type=form.elements.format;
  let revision=0,png;
  function clear(){
    revision++;png=undefined;input.value='';
    block(false);remove.hidden=image.hidden=true;
    image.removeAttribute('src');choose.textContent='选择封面…';
    note.textContent='可选 PNG、JPEG 或 WebP，最大 16 MiB。只用于本次导出。';
  }
  function update(){
    row.hidden=input.disabled=type.value!=='epub';
    if(row.hidden)clear();
  }
  clear();update();
  choose.onclick=()=>input.click();
  remove.onclick=()=>{clear();choose.focus()};
  dialog.addEventListener('close',clear);
  input.onchange=async()=>{
    const file=input.files?.[0];
    if(!file||row.hidden||!dialog.open)return;
    clear();
    const id=revision,current=()=>revision===id&&dialog.open&&type.value==='epub';
    note.textContent='正在准备封面…';
    block(true);remove.hidden=false;
    let url;
    try{
      if(file.size>16*1024*1024)throw Error('请使用不超过 16 MiB 的图片');
      const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
      if(!current())return;
      const sig=(...bytes)=>bytes.every((v,i)=>header[i]===v);
      let mime;
      if(sig(137,80,78,71,13,10,26,10))mime='image/png';
      else if(sig(255,216,255))mime='image/jpeg';
      else if(sig(82,73,70,70)&&String.fromCharCode(...header.slice(8))==='WEBP')mime='image/webp';
      else throw Error('请选择 PNG、JPEG 或 WebP 图片');
      const source=new Image();
      url=URL.createObjectURL(new Blob([file],{type:mime}));
      source.src=url;
      try{await source.decode()}catch{throw Error('无法解码封面，请选择其他图片')}
      if(!current())return;
      const w=source.naturalWidth,h=source.naturalHeight;
      if(!w||!h||w*h>32_000_000)throw Error('封面尺寸过大，请先缩小到 3200 万像素以内');
      const scale=Math.min(1,1600/w,2400/h);
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingQuality='high';ctx.drawImage(source,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/png');
      if(!data.startsWith('data:image/png;base64,')||data.length-22>12*1024*1024)
        throw Error('封面编码过大，请缩小图片后重试');
      png=data.slice(22);
      image.src=data;image.hidden=false;
      choose.textContent='更换封面…';block(false);
      note.textContent=file.name+' · '+canvas.width+' × '+canvas.height+' · 只用于本次导出';
    }catch(err){
      if(current())note.textContent=err.message+'，或移除封面后继续';
    }finally{
      if(url)URL.revokeObjectURL(url);
    }
  };
  return {update,clear,read:()=>type.value==='epub'?png:undefined};
}
