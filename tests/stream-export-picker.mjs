import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const begin=p.waitForEvent('filechooser');
  await q('#open').click();
  const source='# 第一行\n\n'+'a'.repeat(16*1024*1024)+'\n\n# 末尾';
  await (await begin).setFiles({name:'长文.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await q('#paper.continuous .flow-run').first().waitFor();
  await p.evaluate(()=>{
    window.stage='existing';
    window.events=[];
    window.showSaveFilePicker=async ({suggestedName})=>({
      name:suggestedName,
      reads:0,
      async getFile(){
        if(++this.reads===2){
          if(stage==='race')return new File(['外部程序'],suggestedName,{lastModified:2});
          if(stage==='late-stop')document.querySelector('#stream-export-progress button').click();
        }
        return this.file??new File(stage==='existing'?['existing']:[],suggestedName,{lastModified:1});
      },
      async createWritable({mode}){
        events.push(mode);
        const handle=this,chunks=[];
        return {
          async write(bytes){
            chunks.push(bytes);
            events.push(bytes.length);
            if(stage==='stop')document.querySelector('#stream-export-progress button').click();
          },
          async close(){
            events.push('close');
            if(stage==='uncertain')throw new DOMException('close failed','AbortError');
            if(stage==='short')chunks.pop();
            if(stage==='middle')chunks[Math.floor(chunks.length/2)][0]^=1;
            if(stage==='corrupt')chunks.at(-1)[0]^=1;
            handle.file=new File(chunks,suggestedName,{lastModified:2});
          },
          async abort(){events.push('abort')}
        };
      }
    });
  });
  const launch=async stage=>{
    await p.evaluate(value=>{events.length=0;window.stage=value},stage);
    await q('#export').click();
    await q('#export-text').click();
    if(!['existing','stop'].includes(stage))await q('#stream-source-continue').click({timeout:20000});
    await q('#stream-export-progress').waitFor({state:'detached',timeout:20000});
    assert.equal(await p.evaluate(()=>pageBusy||dirty),false);
    return p.evaluate(()=>events);
  };
  assert.deepEqual(await launch('existing'),[]);
  assert.match(await q('#toast').textContent(),/以免覆盖/);
  const interrupted=await launch('stop');
  assert.equal(interrupted[0],'exclusive');
  assert.equal(interrupted.at(-1),'abort');
  for(const [stage,warning,expected] of [
    ['late-stop',/已取消导出/,['exclusive','abort']],
    ['race',/已变化/,['exclusive','abort']],
    ['uncertain',/^未确认导出文件/,['exclusive','close','abort']],
    ['short',/^文件已写入.*长度不符/,['exclusive','close']],
    ['middle',/^文件已写入.*字节校验不符/,['exclusive','close']],
    ['corrupt',/^文件已写入.*字节不符/,['exclusive','close']]
  ]){
    const result=await launch(stage);
    assert.deepEqual(result.filter(event=>typeof event==='string'),expected,stage);
    assert.match(await q('#toast').textContent(),warning,stage);
  }
  const events=await launch('finish');
  assert.equal(events.shift(),'exclusive');
  assert.equal(events.pop(),'close');
  assert.ok(events.every(n=>n>0&&n<=512*1024));
  assert.equal(events.reduce((a,b)=>a+b,0),Buffer.byteLength('第一行\n'+'a'.repeat(16*1024*1024)+'\n\n末尾\n'));
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  assert.match(await q('#toast').textContent(),/已分块校验全文/);
});
console.log('Large web file picker streams bounded chunks, protects existing files and aborts cleanly');
