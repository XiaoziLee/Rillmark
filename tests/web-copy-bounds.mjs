import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const code=['pages','web-copy'].map(name=>
  readFileSync(new URL('../ui/'+name+'.js',import.meta.url),'utf8')).join('\n');
const page=65536,chunk=512*1024;
const original=new Blob(['\ufeff','x'.repeat(page-4),'\r','y'.repeat(page),
  '\n','a'.repeat(35*page-1),new Uint8Array([0xff,0x0d,0x0a])]);
const edits=[
  {page:1,offset:page,next:2*page,text:'',leftCR:true,rightLF:true},
  {page:32,offset:32*page,next:33*page,text:'新字🌏\r\n'}
];
// Deleting a page must not merge two separate line breaks, nor transcode
// malformed, unvisited UTF-8 in the last partial page.
const expected=new Blob([original.slice(0,page),'\r',original.slice(2*page,32*page),
  edits[1].text,original.slice(33*page)]);

// Use only extent descriptors for a source larger than the 32-bit limit.
// No read method is available. Building the plan must not touch its bytes.
{
  class Parts{
    constructor(parts){this.parts=Array.from(parts)}
  }
  const plan=runInNewContext(code+'\n;patchedWebDocument',
    {Blob:Parts,resetHooks:[],hooks:{changes:[]}});
  const huge={size:2**33+14,slice:(start,end)=>({start,end,size:end-start})};
  const span={offset:2**32-3,next:2**32+page-1,text:'边界🌏'};
  assert.deepEqual(plan(huge,[span]).parts,
    [huge.slice(0,span.offset),span.text,huge.slice(span.next,huge.size)]);
  for(const stale of [[span,span],[{...span,next:huge.size+1}],[{...span,offset:-1}],[{...span,next:NaN}]])
    assert.throws(()=>plan(huge,stale),/修改区段/);
}

async function attempt(fault=''){
  let copy,download,notice='',closed=false,aborted=false,started=false;
  let writers=0,reads=0,peak=0,peakBytes=0,inflight=0,removed=false;
  const writes=[],parts=[],events=[],cancel={};
  const file=new Blob([original]);
  if(fault==='middle'||fault==='tail'){
    const slice=file.slice.bind(file);
    file.slice=(start,end=file.size)=>slice(start,end-Number(start===(fault==='middle'?2:33)*page));
  }
  class TracedBlob extends Blob{
    // A streamed write of an unchecked Blob could report success after a
    // short source read. Supply bytes explicitly, with bounded allocation.
    slice(a,b){
      const part=super.slice(a,b);
      const writing=!closed&&a===chunk;
      if(writing&&fault==='slice')return part.slice(1);
      const read=part.arrayBuffer.bind(part);
      part.arrayBuffer=async()=>{
        assert.ok(part.size<=chunk);
        reads++;
        inflight+=part.size;
        peak=Math.max(peak,reads);peakBytes=Math.max(peakBytes,inflight);
        try{
          const buffer=await read();
          if(writing&&fault==='cancel')cancel.onclick();
          if(writing&&fault==='read'||closed&&this===copy&&fault==='verify')return buffer.slice(1);
          return buffer;
        }finally{reads--;inflight-=part.size}
      };
      return part;
    }
  }
  const destination={
    name:'另存.md',
    async getFile(){return copy??new Blob()},
    async createWritable({mode}){
      assert.equal(mode,'exclusive');
      started=true;
      return {
        async write(data){
          assert.ok(data instanceof Uint8Array,'only verified bytes may be written');
          assert.ok(data.byteLength>0&&data.byteLength<=chunk);
          assert.equal(++writers,1);
          await Promise.resolve();
          writes.push(data.byteLength);
          parts.push(fault==='sink'&&writes.length===1?data.slice(1):data);
          writers--;
        },
        async close(){closed=true;copy=new TracedBlob(parts)},
        async abort(){aborted=true}
      };
    }
  };
  const document={
    createElement:()=>({querySelector:s=>s==='button'?cancel:{setAttribute(){}},remove(){removed=true}}),
    body:{insertBefore(){}}
  };
  const context={
    window:{showSaveFilePicker:async()=>destination},document,$:()=>null,dirty:true,
    desktop:false,composing:false,switching:false,resetHooks:[],hooks:{changes:[]},
    state:{large:true,name:'大稿.md'},browserFile:file,DOMException,Blob:TracedBlob,Uint8Array,
    notify:message=>{notice=message;events.push(message)},downloadMarkdown:data=>{download=data}
  };
  const {pageEdits,webCopy,savePages}=runInNewContext(code+'\n;({pageEdits,webCopy,savePages})',context);
  for(const edit of edits)pageEdits.set(edit.page,edit);
  if(!fault||fault==='middle'||fault==='tail'){
    savePages(false);
    if(fault){
      assert.equal(download,undefined,'a short source slice must not start a download');
      assert.match(notice,/不完整/);
    }else assert.deepEqual(await download.arrayBuffer(),await expected.arrayBuffer());
  }
  await webCopy.save();
  assert.equal(webCopy.busy,false);
  assert.equal(removed,true);
  assert.equal(context.browserFile,file);
  assert.equal(pageEdits.size,2);
  assert.equal(reads,0,fault+': outstanding read after cleanup');assert.equal(writers,0);
  if(!fault){
    assert.match(notice,/已逐字节校验/);
    assert.equal(peak,2);assert.equal(peakBytes,2*chunk);
    assert.equal(writes.length,Math.ceil(expected.size/chunk));
    assert.deepEqual(await copy.arrayBuffer(),await expected.arrayBuffer());
    return;
  }
  assert.ok(!events.some(message=>message.includes('已逐字节校验')));
  if(fault==='sink'||fault==='verify'){
    assert.match(notice,/已写入.*校验失败/);
    assert.equal(closed,true);assert.equal(aborted,false);
  }else{
    assert.equal(closed,false);
    assert.equal(aborted,started);
    assert.match(notice,fault==='cancel'?/已取消/:/不完整/);
    assert.equal(writes.length,started?1:0);
  }
}
for(const fault of ['middle','tail','slice','read','cancel','sink','verify',''])await attempt(fault);
console.log('Markdown download and direct save reject silent short reads; writes are serial and verification reads at most 2 × 512 KiB');
