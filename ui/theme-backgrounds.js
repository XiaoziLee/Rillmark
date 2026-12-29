// A theme can name one bitmap from this exact file selection. Its CSS URL
// is never assigned to an Image or copied into a browser stylesheet.
const themeBackgrounds=(()=>{
  const limit=512*1024,maxInput=8*1024*1024;
  const invalid=()=>{throw Error('请选择完整的静态 PNG、JPEG 或 WebP 背景图')};
  function inspect(bytes,type){
    if(bytes.length<24)invalid();
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=(i,le=false)=>view.getUint16(i,le),u32=(i,le=false)=>view.getUint32(i,le);
    const size=(w,h)=>{
      if(!w||!h||w>8192||h>8192||w*h>8*1024*1024)throw Error('背景图最长边为 8192 像素，总像素最多 8,388,608');
      return [w,h];
    };
    if(type==='png'){
      if(u32(0)!==0x89504e47||u32(4)!==0x0d0a1a0a||u32(8)!==13||u32(12)!==0x49484452)invalid();
      const shape=size(u32(16),u32(20));
      let frame=false;
      for(let i=8;i+12<=bytes.length;){
        const end=i+12+u32(i),tag=u32(i+4);
        // acTL, fcTL and fdAT are APNG-only chunks.
        if([0x6163544c,0x6663544c,0x66644154].includes(tag)||end>bytes.length)invalid();
        if(tag===0x49444154)frame=true;
        if(tag===0x49454e44&&frame&&end===bytes.length&&end===i+12)return shape;
        i=end;
      }
    }else if(type==='webp'){
      if(u32(0)!==0x52494646||u32(4,true)+8!==bytes.length||u32(8)!==0x57454250)invalid();
      let shape;
      for(let i=12;i+8<=bytes.length;){
        const tag=u32(i),n=u32(i+4,true),start=i+8;
        if(start+n>bytes.length||tag===0x414e494d||tag===0x414e4d46)invalid();
        if(tag===0x56503858){ // VP8X canvas and animation flag
          if(n!==10||bytes[start]&2)invalid();
          size((u32(start+4,true)&0xffffff)+1,(u32(start+6,true)>>>8)+1);
        }
        if(tag===0x56503820){ // VP8
          if(shape||n<10)invalid();
          shape=size(u16(start+6,true)&0x3fff,u16(start+8,true)&0x3fff);
        }
        if(tag===0x5650384c){ // VP8L
          if(shape||n<5||bytes[start]!==0x2f)invalid();
          const bits=u32(start+1,true);
          shape=size((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1);
        }
        i=start+n+(n%2);
      }
      if(shape)return shape;
    }else if(type==='jpeg'){
      if(u16(0)!==0xffd8||u16(bytes.length-2)!==0xffd9)invalid();
      for(let i=2;i+4<=bytes.length;){
        if(bytes[i++]!==0xff)invalid();
        while(bytes[i]===0xff)i++;
        const marker=bytes[i++];
        if(i+2>bytes.length||marker===0xda)invalid();
        const n=u16(i);
        if(n<2||i+n>bytes.length)invalid();
        if([0xc0,0xc1,0xc2].includes(marker)&&n>=8)return size(u16(i+5),u16(i+3));
        i+=n;
      }
    }
    invalid();
  }
  function valid(data){
    if(data===undefined)return 0;
    if(typeof data!=='string'||data.length>4*Math.ceil(limit/3)||data.length%4||
       !/^[A-Za-z0-9+/]+={0,2}$/.test(data))invalid();
    const bytes=readModule(data);
    if(bytes.length>limit||inspect(bytes,'png').some(n=>n>1600))invalid();
    return bytes.length;
  }
  async function normalize(file,type){
    if(!file.size||file.size>maxInput)throw Error('每张背景原图最大 8 MiB');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const [w,h]=inspect(bytes,type);
    const image=new Image(),url=URL.createObjectURL(new Blob([bytes],{type:'image/'+type}));
    try{
      image.src=url;
      await image.decode();
    }catch{invalid()}
    finally{URL.revokeObjectURL(url)}
    const width=image.naturalWidth,height=image.naturalHeight;
    if(!(width===w&&height===h||width===h&&height===w))invalid();
    // Bake orientation and transparency into a bounded, static pixel copy.
    // Do not retain the original JPEG metadata, filename or folder.
    const canvas=document.createElement('canvas');
    let scale=Math.min(1,1600/Math.max(width,height));
    for(let pass=0;pass<5;pass++){
      canvas.width=Math.max(1,Math.round(width*scale));
      canvas.height=Math.max(1,Math.round(height*scale));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const uri=canvas.toDataURL('image/png');
      if(!uri.startsWith('data:image/png;base64,'))invalid();
      const data=uri.slice(22);
      if(data.length*3/4<=limit){valid(data);return data}
      scale*=Math.min(.8,.9*Math.sqrt(limit/(data.length*.75)));
    }
    throw Error('请先缩小背景图');
  }
  async function parse(raw,file,files){
    if(!/url\s*\(/i.test(raw))return {text:raw};
    let path;
    const text=raw.replace(/\/\*[\s\S]*?\*\//g,' ').replace(
      /([;{]\s*)background(?:-image)?\s*:\s*url\(\s*(?:"([^"]{1,256})"|'([^']{1,256})'|([^()'";{}\s]{1,256}))\s*\)\s*(?=[;}])/gi,
      (_,prefix,double,single,plain)=>{
        const name=(double||single||plain).normalize('NFC').replace(/^\.\//,'');
        if(!/\.(?:png|jpe?g|webp)$/i.test(name)||name.split('/').some(part=>
           !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} _.-]*$/u.test(part)||part!==part.trim()||part.endsWith('.')))
          throw Error('背景图请使用主题目录内的相对路径');
        if(path&&path!==name)throw Error('每份样式只支持一张背景图');
        path=name;
        return prefix+'background-image:local';
      });
    if(!path)return {text};
    const relative=f=>(f.webkitRelativePath||f.name).normalize('NFC');
    const expected=relative(file).split('/').slice(0,-1).concat(path).join('/');
    const matches=files.filter(f=>relative(f)===expected);
    if(matches.length!==1)throw Error('请同时选择唯一匹配的本地背景图 '+path);
    const type=path.split('.').pop().toLowerCase();
    const background=await normalize(matches[0],type==='jpg'?'jpeg':type);
    return {text,background};
  }
  function registry(){
    let url,image,style;
    return spec=>{
      if(image!==spec?.image){
        if(url)URL.revokeObjectURL(url);
        url=image=null;
        if(spec){
          image=spec.image;
          url=URL.createObjectURL(new Blob([readModule(image)],{type:'image/png'}));
        }
      }
      if(!spec){style?.remove();style=null;return}
      if(!style){
        style=document.createElement('style');style.id='local-document-background';
        document.head.append(style);
      }
      // Paint the viewport instead of an unbounded, multi-million-pixel
      // manuscript. Two paper tints leave <4% of the image under prose.
      const viewport='#scroll:has(> #paper > .block:not(.source),> #paper > .flow-run > .block:not(.source)):not(:has(#raw))';
      const wash='color-mix(in srgb,var(--paper) 76%,transparent)';
      style.textContent='@media screen{'+viewport+'{background-image:linear-gradient('+wash+','+wash+'),url("'+url+'");'+
        'background-size:100% 100%,'+spec.size+';background-position:center,'+spec.position+';background-repeat:no-repeat,'+spec.repeat+'}'+
        viewport+'>#paper{background-color:color-mix(in srgb,var(--paper) 85%,transparent)}'+
        viewport+'>#paper .block.editing{background-color:var(--paper)}}';
    };
  }
  return {parse,valid,limit,registry};
})();
