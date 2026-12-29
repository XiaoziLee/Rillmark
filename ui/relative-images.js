// Bind a selection to File identity. Opening another folder must not
// silently replace the current document's pictures with same-name files.
const workspaceImages = new WeakMap();

// Read only a top-level, one-line local directory. Do not interpret YAML
// tags, aliases, expressions, a missing closing line or a second value.
function imageRoot(text,kind='site') {
  const head=text.slice(0,32768).replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
  if (!/^---[ \t]*\n/.test(head)) return;
  const lines=head.split('\n');
  let value;
  for (let i=1;i<lines.length;i++) {
    const line=lines[i];
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) {
      if (!value || i===lines.length-1 && text.length>32768) return;
      return value;
    }
    const field=kind==='copy'?/^typora-copy-images-to[ \t]*:[ \t]*(.*)$/i.exec(line):/^typora-root-url[ \t]*:[ \t]*(.*)$/i.exec(line);
    if (!field) continue;
    if (value!==undefined) return;
    const scalar=/^(?:"([^"]*)"|'([^']*)'|([^"'#]+?))(?:[ \t]+#.*)?[ \t]*$/.exec(field[1]);
    if (!scalar) return;
    const raw=scalar[1]??scalar[2]??scalar[3].trim();
    if (!raw||raw.length>4096||raw.startsWith('/')||/^[!&*[{>|~]/.test(raw)) return;
    const parts=[];
    for (const segment of raw.replace(/\/$/,'').split('/')) {
      if (segment==='.' || segment==='..') {parts.push(segment);continue;}
      const name=decodePicturePath(segment);
      if (!name || name.startsWith('.') || /[ .]$|[\\/:?#\p{Cc}]/u.test(name)) return;
      parts.push(name);
    }
    value=parts.join('/');
  }
}

// The active page may be far from the header after a save or reopen.
// Bind the immutable prefix to fileInfo, overlay only this generation's
// unsaved first page, and never use the current viewport as a fallback.
let lastImagePrefix;
function documentImageHeader(){
  if(!state.large)return state.text.slice(0,32769);
  const first=pageEdits.get(0)?.text??(fileInfo.offset===0?fileInfo.text:fileInfo.imageHeader);
  if(typeof first!=='string')return null;
  const prefix=first.slice(0,32769);
  const modified=pageEdits.has(0);
  if(lastImagePrefix?.text===prefix&&lastImagePrefix.modified===modified)return lastImagePrefix.result;
  const result=checkedImagePrefix(prefix,modified);
  lastImagePrefix={text:prefix,modified,result};
  return result;
}
function checkedImagePrefix(prefix,modified){
  const head=prefix.slice(0,32768).replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
  // A shortened first page or an oversized header may cut off a field
  // or its terminator. Do not treat either case as unset preferences.
  const marker=/^---[ \t]*\n/.exec(head);
  if(marker){
    const tail=head.slice(marker[0].length);
    const end=/^(?:---|\.\.\.)[ \t]*(\n|$)/m.exec(tail);
    if(!end||!end[1])return null;
  }else if(/^(?:-{0,2}|---[ \t]*)$/.test(head)&&modified)return null;
  return prefix;
}
let imageHeader, imageBase;
function currentImageRoot() {
  const prefix=documentImageHeader()??'';
  if (imageHeader!==prefix) {
    imageHeader=prefix;
    imageBase=imageRoot(prefix);
  }
  return imageBase;
}

// Translate leading parent components into the same scoped lookup used for
// a local site root. Keep the original address on the image and in Markdown.
function pictureParent(ref){
  const prefix=/^(?:\.\.\/)+/.exec(ref)?.[0];
  if(!prefix||prefix.length>=ref.length||ref[prefix.length]==='/')return;
  if(desktop){
    if(!fileInfo?.entryKey)return;
  }else{
    if(!workspaceImages.has(browserFile))return;
    const levels=browserFile.webkitRelativePath.split('/').length-2;
    if(prefix.length/3>levels)return;
  }
  return {root:prefix.slice(0,-1),path:ref.slice(prefix.length-1)};
}
// Firefox can supply folder entries without a MIME type. Read only a
// referenced file's header. Never label arbitrary data by suffix alone.
async function workspaceRaster(file) {
  if(file.type)return file;
  const head=String.fromCharCode(...new Uint8Array(await file.slice(0,12).arrayBuffer()));
  let type;
  if(/\.png$/i.test(file.name)&&head.startsWith('\x89PNG\r\n\x1a\n'))type='png';
  if(/\.jpe?g$/i.test(file.name)&&head.startsWith('\xff\xd8\xff'))type='jpeg';
  if(/\.gif$/i.test(file.name)&&/^GIF8[79]a/.test(head))type='gif';
  if(/\.webp$/i.test(file.name)&&head.slice(0,4)==='RIFF'&&head.slice(8)==='WEBP')type='webp';
  if(!type)throw Error('图片类型与内容不匹配');
  return file.slice(0,file.size,'image/'+type);
}
function relativePicture(doc, ref, root) {
  const catalog=workspaceImages.get(doc);
  if(!catalog)return;
  const path=doc.webkitRelativePath;
  const parents=path.split('/').slice(0,-1);
  if (root) {
    if (!ref.startsWith('/') || ref.startsWith('//')) return;
    ref=ref.slice(1);
    for (const segment of root.split('/')) {
      if (segment==='.') continue;
      if (segment==='..') {
        if (parents.length<=1) return;
        parents.pop();
      } else {
        if (!segment || segment.startsWith('.') || /[\\:?#\p{Cc}]/u.test(segment)) return;
        parents.push(segment);
      }
    }
  }
  const directory=parents.join('/')+'/';
  for(const name of [ref,decodePicturePath(ref)]){
    if(!name || /^[\/\\]/.test(name) || /[\\:\p{Cc}]/u.test(name)) continue;
    if(root && (name.split('/').length!==ref.split('/').length || /[?#]/.test(name)))continue;
    const parts=name.split('/').filter(s=>s!=='.');
    if(parts.some(part=>!part||part.startsWith('.')))continue;
    const file=catalog.get(directory+parts.join('/'));
    if(file && file.size<=8*1024*1024)return file;
  }
}
function decodePicturePath(path){
  try{return decodeURIComponent(path)}catch{return null}
}
