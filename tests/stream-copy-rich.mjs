import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const markdown='**茶** 🌿\n\n[地址](https://example.invalid) ![图](../private.png)';
const simple='茶 🌿\n\n地址 图';
for(const mode of ['rendered','source','code'])await test(async(p,k,f,q)=>{
  await p.evaluate(async({mode,markdown})=>{
    const a='**茶** 🌿\r\n\r\n',b=markdown.split('\n\n')[1];
    const before='\n\n'+(mode==='code'?'~~~md\n':'');
    const head='\ufeff'+'a'.repeat(65536-new TextEncoder().encode('\ufeff'+before+a).length)+before;
    const suffix='\n'+(mode==='code'?'~~~\n':'')+'\n'+'后'.repeat(720000);
    const raw=head+a+b+suffix;
    const start={page:0,offset:pagePlain(head,0).length},end={page:1,offset:b.length};
    await webOpen(new File([raw],'跨段复制.md'));
    window.copyAcross=async (action='copy',blocked=false)=>{
      await flow.jump(end);
      streamSelection.select(end,start);
      const item=streamSelection.current;
      if(item?.data?.text!==markdown)throw Error('wrong selection');
      const e=new ClipboardEvent(action,{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
      const clip=e.clipboardData,write=clip.setData.bind(clip);
      if(blocked)clip.setData=(type,data)=>{
        if(type==='text/plain')return write(type,data);
        throw Error('unsupported');
      };
      document.activeElement.dispatchEvent(e);
      if(!e.defaultPrevented)throw Error('missed clipboard event');
      if(action==='copy'&&(dirty||item!==streamSelection.current||item.span.direction!=='backward'))throw Error('changed document');
      return Object.fromEntries([...clip.types].map(type=>[type,clip.getData(type)]));
    };
    window.originalBytes=async()=>{
      const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      return new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)===raw;
    };
  },{mode,markdown});
  if(mode==='rendered'){
    const data=await p.evaluate(()=>copyAcross());
    assert.equal(data['text/plain'],markdown);
    assert.equal(data['text/markdown'],markdown);
    assert.match(data['text/html'],/<strong>茶<\/strong>/);
  }
  await q('#view').click();await q('#clipboard-markdown').click();await k.press('Escape');
  if(mode==='source')await k.press('Control+/');
  const data=await p.evaluate(()=>copyAcross());
  assert.equal(data['text/markdown'],markdown);
  assert.equal(data['text/plain'],mode==='rendered'?simple:markdown);
  if(mode==='rendered'){
    assert.match(data['text/html'],/href="https:\/\/example.invalid\/"/);
    assert.doesNotMatch(data['text/html'],/private|data-/);
    assert.ok(data['text/rtf'].startsWith('{\\rtf1'));
    assert.deepEqual(await p.evaluate(()=>copyAcross('copy',true)),{'text/plain':simple});
    assert.deepEqual(await p.evaluate(()=>['字'.repeat(524289),'段\n'.repeat(4096)].map(
      source=>copyAs.writeSelection(new DataTransfer(),source))),[false,false]);
  }else assert.equal(data['text/html'],undefined);
  assert.ok(await p.evaluate(()=>originalBytes()));
  const cut=await p.evaluate(()=>copyAcross('cut'));
  assert.equal(cut['text/plain'],markdown);
  await k.press('Control+z');
  await p.waitForFunction(()=>streamSelection.current?.data&&!dirty);
  assert.ok(await p.evaluate(()=>originalBytes()));
});
console.log('Cross-page copy respects the Markdown preference and leaves source, literal text and recoverable cuts intact');
