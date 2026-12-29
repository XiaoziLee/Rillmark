// File System Access fixtures with deterministic external changes. Use the
// writer itself so no browser-specific file picker is needed for fault paths.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const writer=runInNewContext(readFileSync('ui/stream-web-writer.js','utf8')+'\nstreamWebWriter',
  {TextEncoder,Uint8Array,Error,crypto:webcrypto});
const block=65536;
const fileName='微光.html';
async function run(stage,parts){
  const chunks=[],stats={events:[],slices:[],reads:0};
  const expected=Buffer.from(parts.join(''));
  let cancelled=false,result=null;
  const handle={
    name:fileName,
    async getFile(){
      const n=++stats.reads;
      if(n===2&&stage==='missing')throw new DOMException('moved','NotFoundError');
      if(n===2&&stage==='rename')this.name='新名字.html';
      if(n===2&&stage==='cancel')cancelled=true;
      const name=n===2&&stage==='renamedFile'?'新名字.html':fileName;
      const source=result??((n===2&&stage==='race')||stage==='existing'?Buffer.from('别的程序写入'):Buffer.alloc(0));
      const modified=n===2&&stage==='touch'||n===4&&stage==='late';
      return {name,size:source.length,lastModified:modified?200:100,
        slice(start,end){
          assert.ok(start>=0&&end<=source.length&&end-start<=9*block);
          stats.slices.push([start,end]);
          const bytes=source.subarray(start,end-Number(stage==='short-read'));
          return new Blob([bytes]);
        }
      };
    },
    async createWritable(options){
      stats.events.push(options?.mode);
      if(stage==='locked')throw new DOMException('write lock','NoModificationAllowedError');
      return {
        async write(bytes){
          if(stage==='write')throw Error('空间不足');
          if(stage==='interrupted')throw new DOMException('interrupted','AbortError');
          chunks.push(Buffer.from(bytes));
        },
        async close(){
          stats.events.push('close');
          if(stage==='close')throw new DOMException('close failed','AbortError');
          result=Buffer.concat(chunks);
          if(stage==='short')result=result.subarray(0,result.length-1);
          if(stage==='middle')result[block*10+3]^=1;
          if(stage==='head')result[0]^=1;
          if(stage==='tail')result[result.length-1]^=1;
          if(stage==='wrap')result[result.length-block]^=1;
        },
        async abort(){stats.events.push('abort')}
      };
    }
  };
  const check=()=>{if(cancelled)throw new DOMException('已取消','AbortError')};
  let sink;
  try{
    sink=await writer(handle,'.html',check);
    for(const part of parts)await sink.write(part);
    stats.progress=[];
    stats.message=await sink.finish(()=>stats.events.push('commit'),(bytes,total)=>stats.progress.push([bytes,total]));
    assert.deepEqual(result,expected);
  }catch(error){
    if(sink){
      stats.closing=sink.closing;
      await sink.abort();
    }
    stats.message=error.message;
    stats.error=error.name;
  }
  return stats;
}

const parts=['起点🌙','零'.repeat(400000),'字'.repeat(25000),'a'.repeat(block*2+71),'月'.repeat(49),'🪐'];
const aborted=['exclusive','abort'],closed=['exclusive','commit','close'];
for(const [stage,description,events] of [
  ['existing',/以免覆盖/,[]],['locked',/正被写入/,['exclusive']],['write',/空间不足/,aborted],
  ['interrupted',/中断了文件写入/,aborted],['touch',/已变化/,aborted],
  ['race',/已变化/,aborted],['rename',/改名/,aborted],
  ['renamedFile',/改名/,aborted],['missing',/移动/,aborted],['cancel',/取消/,aborted],
  ['close',/未确认/,[...closed,'abort']],['short',/已写入.*长度不符/,closed],
  ['middle',/已写入.*第 589825 至 1114112 字节校验不符/,closed],
  ['head',/已写入.*第 1 字节不符/,closed],['tail',/已写入.*字节不符/,closed],
  ['wrap',/已写入.*字节不符/,closed],['short-read',/未读全/,closed],['late',/校验期间/,closed]
]){
  const stats=await run(stage,parts);
  assert.match(stats.message,description,stage);
  assert.deepEqual(stats.events,events,stage);
  if(stats.closing!==undefined)assert.equal(stats.closing,events.includes('commit'),stage);
  assert.equal(stats.error,stage==='cancel'?'AbortError':'Error');
}
for(const input of [parts,...[0,1,block-1,block,block+1,2*block-1,2*block,2*block+1,10*block-1,10*block,10*block+1,18*block,33*block+3]
  .map(n=>['a'.repeat(n)]),Array.from({length:311},(_,n)=>'🌕'.repeat(n)+n)]){
  const stats=await run('retry',input);
  assert.equal(stats.error,undefined,stats.message);
  assert.deepEqual(stats.events,closed);
  assert.equal(stats.reads,4);
  assert.match(stats.message,/已分块校验全文/);
  const total=Buffer.byteLength(input.join(''));
  let offset=0;
  for(const [start,end] of stats.slices){
    assert.equal(start,offset);
    offset=end;
  }
  assert.equal(offset,total);
  assert.deepEqual(stats.progress.at(0),[0,total]);
  assert.deepEqual(stats.progress.at(-1),[total,total]);
  assert.ok(stats.progress.every(([n,t],i)=>t===total&&(!i||n>=stats.progress[i-1][0])));
}
console.log('Exclusive stream writer protects changed targets and verifies all UTF-8 blocks, including middle corruption');
