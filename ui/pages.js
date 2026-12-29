const PAGE=65536;
let requestSerial=0;
// Each boundary belongs to both adjacent pages. Pull it back when it
// falls in a UTF-8 scalar or between the CR and LF in a Windows line ending.
async function readWebPages(file,first,count,frames){
  const pos=first*PAGE;
  if(!Number.isSafeInteger(file.size)||!Number.isSafeInteger(first)||!Number.isSafeInteger(count)||count<1||count>16||
     !Number.isSafeInteger(pos)||pos<0||first+count>Math.ceil(file.size/PAGE))
    throw Error('页码超出文档范围');
  // A boundary can move three bytes left. Keep a byte beyond either
  // actual edge. Adjacent pages share one read and the same seam, even
  // when a long-distance seek is scanning many batches in the background.
  const base=Math.max(0,pos-4),end=Math.min(file.size,pos+count*PAGE);
  const bytes=new Uint8Array(await file.slice(base,end+1).arrayBuffer());
  // Even a missing look-ahead byte can split CRLF and make two windows
  // disagree on the same byte offset. Reject before publishing any pages.
  if(bytes.length!==Math.min(file.size,end+1)-base)throw Error('读取的文档范围不完整，请重试');
  function edge(anchor){
    let i=anchor-base;
    if(anchor===0||anchor===file.size)return i;
    if(bytes[i]===10&&bytes[i-1]===13)return i-1;
    const stop=Math.max(0,i-3);
    while(i>stop&&(bytes[i]&192)===128)i--;
    return i;
  }
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),rows=[];
  let i=edge(pos);
  for(let page=first;page<first+count;page++){
    const j=edge(Math.min((page+1)*PAGE,file.size));
    if(i>=j||j>bytes.length)throw Error('无有效文字');
    const body=bytes.subarray(i,j),text=decoder.decode(body);
    // A scan can reuse this validated view until its synchronous WASM
    // call returns. Never retain the batch buffer on cached page objects.
    frames?.set(page,{text,body});
    rows.push({name:file.name,large:true,text,size:file.size,page,offset:base+i,next:base+j,
      leftCR:bytes[i-1]===13,rightLF:bytes[j]===10});
    i=j;
  }
  return rows;
}
async function readWebPage(file,page){
  return (await readWebPages(file,page,1))[0];
}
async function webPage(file,page,opening=false){
  const id=++requestSerial;
  try{
    const info=await readWebPage(file,page);
    if(id!==requestSerial)return;
    if(opening&&(!await discard('打开其他文件')||!canReplaceDocument()))return;
    if(id!==requestSerial)return;
    pageBusy=false;
    browserFile=file;
    loadFile({...info,paged:!opening});
  }catch(e){
    if(id!==requestSerial)return;
    // Opening a new file never owns the lock of the current manuscript.
    if(!opening)lockPage(false);
    notify('无法读取 UTF-8 文本 · '+e.message);
  }
}
// All offsets and original byte ranges refer to the file at open time.
// Changing page length never shifts the address of another unsaved edit.
const pageEdits=new Map(), pageReset=[], pageChanged=[];
let pageBusy=false;
function resetPageState(){
  pageEdits.clear();pageBusy=false;requestSerial++;
  pageReset.forEach(fn=>fn());
}
function pagePlain(raw,page){
  if(page===0&&raw.startsWith('\ufeff'))raw=raw.slice(1);
  return raw.replace(/\r\n?/g,'\n');
}
// Preserve the original line separators in the unchanged prefix and suffix.
// Textareas expose LF only, even in a file mixing LF, CR and CRLF.
function mergePage(raw,page,before,after){
  let a=0,z=0;
  const n=Math.min(before.length,after.length);
  while(a<n&&before[a]===after[a])a++;
  while(z<n-a&&before.at(-1-z)===after.at(-1-z))z++;
  const start=page===0&&raw.startsWith('\ufeff')?1:0;
  const ending=raw.match(/\r\n?|\n/)?.[0]||fileInfo.ending||'\n';
  let i=start,k=0;
  const advance=stop=>{
    while(k<stop){
      if(raw[i]==='\r'&&raw[i+1]==='\n')i++;
      k++;i++;
    }
    return i;
  };
  const head=raw.slice(0,advance(a)),tail=raw.slice(advance(before.length-z));
  const middle=after.slice(a,after.length-z).replace(/\n/g,ending);
  const join=(left,right)=>left+(left.endsWith('\r')&&right.startsWith('\n')?'\r':'')+right;
  return join(join(head,middle),tail);
}
function pageStatus(){
  documentStats.pageStatus();
}
function lockPage(busy){
  pageBusy=busy;
  paper.inert=busy;
  if(active?.field)active.field.readOnly=busy||state.readOnly;
  if(!busy)flow.schedule();
  status();
}
function sortedPatches(){
  return Array.from(pageEdits.values()).sort((a,b)=>a.page-b.page);
}
function savePages(asNew){
  if(pageBusy||!state.large)return;
  if(desktop){
    if(!pageEdits.size&&!asNew){notify('当前文件没有修改');return}
    const cell=streamGridPath.capture();
    if(pendingSave)pendingSave.cell=cell;
    lockPage(true);
    sendWrite('savePages',{asNew,page:cell?.point.page??flow.cursor().page,
      patches:sortedPatches().map(({page,text,original})=>({page,text,original}))});
    return;
  }
  if(!browserFile)return notify('请重新选择原文件');
  try{downloadMarkdown(patchedWebDocument(browserFile,sortedPatches()))}
  catch(error){notify('无法下载副本 · '+error.message)}
}
// The edited document may be assembled from ranges larger than memory.
// Verify their extents without reading the unmodified bytes into JS.
function webCopySlice(file,start,end){
  const part=file.slice(start,end);
  if(part.size!==end-start)throw Error('读取的文件范围不完整，请重试');
  return part;
}
function patchedWebDocument(file,patches){
  // Blob slices reference the original file. Unvisited text is never decoded,
  // reformatted or pulled into JavaScript memory.
  const parts=[];
  let cursor=0,endsCR=false,nextLF=false;
  function append(part,startsLF,lastCR){
    // The original reader never splits CRLF. New neighbours containing
    // CR and LF are separate breaks, even across several deleted pages.
    if(endsCR&&startsLF)parts.push('\r');
    parts.push(part);
    endsCR=lastCR;
  }
  for(const {offset,next,text,leftCR,rightLF} of patches){
    if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(next)||offset<cursor||next<=offset||next>file.size)
      throw Error('原文件与修改区段不一致');
    if(cursor<offset)append(webCopySlice(file,cursor,offset),nextLF,leftCR);
    if(text)append(text,text.startsWith('\n'),text.endsWith('\r'));
    cursor=next;
    nextLF=rightLF;
  }
  if(cursor<file.size)append(webCopySlice(file,cursor,file.size),nextLF,false);
  return new Blob(parts,{type:'text/markdown;charset=utf-8'});
}
