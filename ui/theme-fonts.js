// An @font-face accepts just one selected file. Neither its original name,
// its URL nor its CSS is passed to the browser as a font resource.
const themeFonts=(()=>{
  const limit=1536*1024;
  function unquote(value){
    if((value.startsWith('"')||value.startsWith("'"))&&value.endsWith(value[0]))return value.slice(1,-1);
    return value;
  }
  function check({family,style,weight}){
    if(typeof family!=='string'||!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,55}$/u.test(family)||
       !['normal','italic'].includes(style)||typeof weight!=='string'||!/^[1-9]00$/.test(weight))
      throw Error('字体名称、字重或字形无效');
  }
  function describe(body){
    const entries=new Map();
    for(const piece of body.split(';')){
      if(!piece.trim())continue;
      const match=/^\s*(font-family|font-weight|font-style|src)\s*:\s*([^;]+?)\s*$/i.exec(piece);
      if(!match||entries.has(match[1].toLowerCase()))throw Error('每条字体声明只可设置名称、单个文件、字重和字形');
      entries.set(match[1].toLowerCase(),match[2]);
    }
    const src=/^url\(\s*([^()]+?)\s*\)(?:\s+format\(\s*['"]?(woff2?|truetype|opentype)['"]?\s*\))?$/i.exec(entries.get('src')||'');
    const path=src&&unquote(src[1]).replace(/^\.\//,'');
    if(!path||path.length>256||!/\.(woff2?|ttf|otf)$/i.test(path)||
        path.split('/').some(s=>!/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u.test(s)||s!==s.trim()||s.endsWith('.')))
      throw Error('请选择主题目录中的 WOFF、WOFF2、TTF 或 OTF 文件');
    const weight=entries.get('font-weight')||'400';
    const face={family:unquote(entries.get('font-family')||''),style:entries.get('font-style')||'normal',
      weight:weight==='normal'?'400':weight==='bold'?'700':weight};
    check(face);
    return {...face,path};
  }
  function valid(faces){
    if(!Array.isArray(faces)||faces.length>8)throw Error('每个主题最多 8 个字体文件');
    const names=new Set();
    let bytes=0;
    for(const face of faces){
      check(face);
      const name=face.family.toLowerCase()+'/'+face.style+'/'+face.weight;
      if(names.has(name))throw Error('同一字形和字重只能选择一个字体文件');
      names.add(name);
      const data=face.data;
      if(typeof data!=='string'||data.length%4||data.length<16||data.length>limit*4/3||
          /[^A-Za-z0-9+/]/.test(data.replace(/={1,2}$/,''))||!/^(?:d09G[RM]|T1RUT|AAEAA)/.test(data))
        throw Error('无法识别的字体文件');
      bytes+=data.length*3/4-(data.endsWith('==')?2:data.endsWith('=')?1:0);
    }
    return bytes;
  }
  function faceFor(name,face){
    return new FontFace(name,readModule(face.data),{weight:face.weight,style:face.style});
  }
  async function parse(raw,file,files){
    if(!/@font-face/i.test(raw))return {text:raw,faces:[]};
    const specs=[];
    const text=raw.replace(/\/\*[\s\S]*?\*\//g,' ').replace(/@font-face\s*\{([^{}]+)\}/gi,(_,body)=>{
      if(specs.length>=8)throw Error('每个主题最多 8 个字体文件');
      specs.push(describe(body));return ' ';
    });
    const dir=(file.webkitRelativePath||file.name).split('/').slice(0,-1);
    const faces=[];
    let total=0;
    for(const {path,...face} of specs){
      const expected=dir.concat(path).join('/');
      const matches=files.filter(f=>(f.webkitRelativePath||f.name)===expected);
      if(matches.length!==1)throw Error('请同时选取本地字体 '+path);
      const target=matches[0];
      if((total+=target.size)>limit)throw Error('本地主题的字体合计最多 1.5 MiB');
      const bytes=new Uint8Array(await target.arrayBuffer());
      let data='';
      for(let i=0;i<bytes.length;i+=16384)data+=String.fromCharCode(...bytes.subarray(i,i+16384));
      faces.push({...face,data:btoa(data)});
    }
    valid(faces);
    for(const font of faces){
      try{await faceFor('RillmarkPreview',font).load()}
      catch{throw Error('字体无法解码，请检查文件')}
    }
    return {text,faces};
  }
  function names(faces=[],slot=0){
    const aliases=new Map();
    for(const face of faces){
      const key=face.family.toLowerCase();
      if(!aliases.has(key))aliases.set(key,'RillmarkLocal'+slot+'Family'+aliases.size);
    }
    return aliases;
  }
  function registry(reflow,error){
    const installed=new Map();
    return sheets=>{
      const keep=new Set();
      for(const [slot,sheet] of sheets.entries()){
        const families=names(sheet.faces,slot);
        for(const face of sheet.faces||[]){
          const family=families.get(face.family.toLowerCase());
          const id=family+face.style+face.weight;
          keep.add(id);
          const old=installed.get(id);
          if(old?.data===face.data)continue;
          if(old)document.fonts.delete(old.font);
          try{
            const font=faceFor(family,face);
            installed.set(id,{font,data:face.data});
            font.load().then(()=>{
              if(installed.get(id)?.font!==font)return;
              reflow(()=>document.fonts.add(font));
            }).catch(()=>{if(installed.get(id)?.font===font)error()});
          }catch{installed.delete(id);error()}
        }
      }
      for(const [id,{font}] of installed)if(!keep.has(id)){
        document.fonts.delete(font);installed.delete(id);
      }
    };
  }
  return {parse,valid,limit,names,registry};
})();
