import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {test} from './browser.mjs';

const code=await readFile(new URL('../ui/web-recovery.js',import.meta.url),'utf8');
const api=runInNewContext(code+'\nwebRecovery',{Blob,crypto:webcrypto,PAGE:65536,LIMIT:2097152});
const size=4*1024**3+12,first={page:0,original:'\ufeffA\r\n',text:'\ufeff改变🪐\r\n'};
const last={page:65536,original:'最后一段',text:''};
function unpack(bytes){
  const pos=bytes.indexOf(10),header=JSON.parse(bytes.subarray(0,pos)),rest=bytes.subarray(pos+1);
  assert.equal(header.format,'rillmark-edits-1');
  assert.equal(header.sha256,createHash('sha256').update(rest).digest('hex'));
  return rest.toString('utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
}
const backup=await api.encode(size,[{...first,offset:999,path:'不可包含此路径'},last]);
assert.deepEqual(unpack(Buffer.from(await backup.arrayBuffer())),[{sourceBytes:size,count:2},first,last]);
for(const entries of [[last,first],[first,first],[{...first,page:-1}],[{...last,page:65537}],
  [{...first,original:''}],[{...first,text:'\ud800'}],[{...first,text:first.original}]]){
  await assert.rejects(api.encode(size,entries),/无效|不完整/);
}
await assert.rejects(api.encode(size,[]),/没有/);
await assert.rejects(api.encode(size,[{...first,text:'x'.repeat(32*1024*1024)}]),/超过/);

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await q('#export').click();
  assert.equal(await q('#web-edit-backup').isVisible(),false);
  await k.press('Escape');
  const data=await p.evaluate(async()=>{
    const file=new File(['\ufeff旧稿\r\n\r\n','xyz\n\n'.repeat(500000)],'合并稿.md');
    await webOpen(file);
    return file.size;
  });
  const show=async()=>{await q('#export').click();await q('#web-edit-backup').click()};
  await show();
  assert.ok(await q('#web-recovery-save').isDisabled());
  await q('#web-recovery-close').click();
  await k.press('Control+Home');await f.fill('新内容🍏');
  const edits=await p.evaluate(()=>{
    const entries=sortedPatches().map(({page,original,text})=>({page,original,text}));
    // The source has disappeared. A stale Blob must not be consulted.
    Object.defineProperty(browserFile,'slice',{value(){throw Error('source unavailable')}});
    return entries;
  });
  assert.equal(edits.length,1);assert.ok(edits[0].text.startsWith('\ufeff新内容🍏\r\n'));
  await q('#save').click();
  assert.match(await q('#toast').innerText(),/无法下载/);
  await show();
  const waiting=p.waitForEvent('download');
  await q('#web-recovery-save').click();
  const dl=await waiting;
  assert.match(dl.suggestedFilename(),/合并稿-修改备份\.rillmark-edits$/);
  assert.deepEqual(unpack(await readFile(await dl.path())),[{sourceBytes:data,count:1},...edits]);
  assert.equal(await p.evaluate(()=>dirty),true);
  await k.press('Escape');await q('#web-recovery').waitFor({state:'detached'});
  await k.press('Control+z');await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
  console.log('A missing source does not prevent a verified backup of the exact edit map or undo');
},{width:370,height:620});
