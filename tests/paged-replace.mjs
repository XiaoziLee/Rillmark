import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  // Pure scanner with a lazy fixture: abort after a change was staged, then
  // exhaust the memory budget with only one match per page.
  const errors=await p.evaluate(async()=>{
    const result=[],edits=new Map();
    for(const cancel of [true,false]){
      let running=true;
      const store={total:cancel?8:1000,async fetch(first,n){
        if(n>4||first>72)throw Error('读取超出限额');
        return Array.from({length:n},(_,i)=>({page:first+i,text:'xx'+'z'.repeat(65534)}));
      }};
      try{
        await prepareReplacements({store,edits,query:'xx',value:'y',valid:()=>running,
          progress:()=>{running=!cancel}});
      }catch(error){result.push(error.message)}
    }
    return [...result,edits.size];
  });
  assert.match(errors[0],/已取消/);
  assert.match(errors[1],/8 MiB/);
  assert.equal(errors[2],0);
  const open=async source=>{
    const pick=p.waitForEvent('filechooser');
    await q('#open').click();
    await (await pick).setFiles({name:'长文.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
    await q('#paper.continuous .flow-run').first().waitFor();
  };
  const downloaded=async expected=>{
    const pending=p.waitForEvent('download');
    await q('#save').click();
    const chunks=[];
    for await(const chunk of await (await pending).createReadStream())chunks.push(chunk);
    assert.ok(Buffer.concat(chunks).equals(Buffer.from(expected)),'BOM, line endings or edits changed');
  };
  const search=q('#page-search input[type=search]'),replace=q('#page-search input[type=text]');
  const all=q('#page-replace-all');
  const status=text=>p.waitForFunction(text=>
    document.querySelector('#page-search output')?.textContent.includes(text),text);
  const word='甲🪐中文',value='新🌍$1',head='\ufeff开头\r\n\r\n';
  const source=head+'x'.repeat(65536-Buffer.byteLength(head+'甲'))+word+'\r文中\n\n'+
    '远方文稿'.repeat(180000)+'\r\n\r\n'+word+'末尾。\n';
  await open(source);
  await k.press('Control+Home');
  await k.insertText('编辑'+word);
  const edited=source.replace('开头','编辑'+word+'开头');
  await k.press('Control+f');
  await search.fill(word);
  await replace.fill(value);
  // Cancel before the first read can finish. No partial edits, and the prior
  // unsaved document remains downloadable with all its original separators.
  await p.evaluate(()=>{
    document.querySelector('#page-replace-all').click();
    document.querySelector('#page-replace-cancel').click();
  });
  await status('已取消替换');
  await downloaded(edited);
  await all.click();
  await status('已替换 3 处');
  const changed=edited.replaceAll(word,()=>value);
  await downloaded(changed);
  await k.press('Control+z');
  await downloaded(edited);
  await k.press('Control+Shift+z');
  await downloaded(changed);
  await k.press('Control+z');
  await k.press('Control+z');
  await downloaded(source);
  assert.doesNotMatch(await q('#name').textContent(),/•/);

  // Exhaust the global match budget after the first page already staged a
  // change. A failed batch cannot create undo entries or set the dirty flag.
  await search.fill('远');
  await replace.fill('近');
  await all.click();
  await status('超过 100000');
  await downloaded(source);
  await search.fill('稿'.repeat(1400));
  await all.click();
  await status('4096 字节');
  assert.doesNotMatch(await q('#name').textContent(),/•/);
  await k.press('Control+Shift+z');
  await downloaded(edited);
});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.failRead=true;
    window.records=Array.from({length:40},(_,page)=>{
      const text=page===0?'首段\r\n\r\n'+'x'.repeat(65525)+'a':
        page===1?'界\r\n'+'z'.repeat(65531):
        page===39?'a界\n'+'z'.repeat(65531):'z'.repeat(65536);
      return {page,offset:page*65536,next:(page+1)*65536,text};
    });
    window.ipc={postMessage:s=>{
      const message=JSON.parse(s);
      requests.push(message);
      if(message.op!=='readWindow')return;
      const {first,count,id,documentId}=message;
      const result=failRead&&first>=8?{message:'读取失败'}:{pages:records.slice(first,first+count)};
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,...result}));
    }};
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  await p.evaluate(()=>rillNative({...records[0],type:'opened',name:'文稿.md',large:true,
    size:65536*40,documentId:12}));
  await k.press('Control+f');
  await q('#page-search input[type=search]').fill('a界');
  await q('#page-search input[type=text]').fill('替换');
  await q('#page-replace-all').click();
  await p.waitForFunction(()=>document.querySelector('#page-search output').textContent==='读取失败');
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  assert.ok(await q('#save').isEnabled());
  await p.evaluate(()=>{failRead=false});
  await q('#page-replace-all').click();
  await p.waitForFunction(()=>requests.some(r=>r.op==='draftPages'));
  assert.ok(await p.evaluate(()=>{
    const draft=requests.find(r=>r.op==='draftPages');
    return draft.documentId===12&&draft.patches.length===3&&draft.active.join(',')==='0,1,39'&&
      draft.patches.every(({page,text,original})=>original===records[page].text&&
        text===(page===0?original.slice(0,-1)+'替换':page===1?original.slice(1):'替换'+original.slice(2)))&&
      !requests.some(r=>r.op==='savePages'||r.op==='save');
  }));
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='dirty').at(-1).dirty),false);
  // Advanced search uses the same Rust matcher as the browser, with native
  // readWindow requests as its bounded input instead of a browser File.
  await p.getByRole('button',{name:'区分大小写'}).click();
  await q('#page-search input[type=search]').fill('A界');
  await q('#page-search input[type=search]').press('Enter');
  await p.waitForFunction(()=>document.querySelector('#page-search output').textContent.includes('找到匹配'));
  assert.ok(await p.getByRole('button',{name:'替换当前匹配'}).isEnabled());
  assert.equal(await p.evaluate(()=>requests.some(r=>r.op==='findPages')),false);
});
console.log('Replace all handles UTF-8 boundary, prior edits, undo/redo, cancel and match limits');
