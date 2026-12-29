import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(p,k,f,q)=>{
  // The first character of the second line is astral. A collapsed match
  // must skip both surrogate units and never split CRLF in the saved file.
  const model=await p.evaluate(async()=>{
    const pages=['🪐\n','','乙\n',''];
    const next=async(start,reverse,resumeEmpty=false)=>{
      const result=await scanRegexWindows({id:1,query:'^',page:start[0],start:start[1],
        reverse,resumeEmpty},pages.length,i=>pages[i]);
      return [result.hit.page,result.hit.start,result.wrapped];
    };
    return [await next([0,0],false),await next([0,0],false,true),await next([2,0],false,true),
      await next([3,0],false,true),await next([3,0],true,true),await next([0,0],true,true)];
  });
  assert.deepEqual(model,[[0,0,false],[2,0,false],[3,0,false],[0,0,true],[2,0,false],[3,0,true]]);
  const first='\ufeff🪐甲\r\n',last='尾声';
  const raw=first+'x'.repeat(65536-Buffer.byteLength(first)-1)+'\r乙\n'+'z'.repeat(2200000)+'\r\n'+last;
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'边界.md',mimeType:'text/markdown',buffer:Buffer.from(raw)});
  await q('#paper.continuous .flow-run').first().waitFor();
  const query=q('#page-search input[type=search]'),value=q('#page-search input[type=text]');
  const wait=text=>p.waitForFunction(t=>document.querySelector('#page-search output').textContent.includes(t),text);
  const match=async (page,offset)=>p.waitForFunction(([page,offset])=>{
    const n=document.querySelector('#paper textarea:focus');
    return n&&n.selectionStart===n.selectionEnd&&flow.cursor().page===page&&flow.cursor().offset===offset;
  },[page,offset]);
  const verify=async text=>{
    const output=p.waitForEvent('download');
    await q('#save').click();
    assert.ok((await readFile(await (await output).path())).equals(Buffer.from(text)),'byte-exact save');
  };
  await k.press('Control+Home');
  await k.press('Control+f');await q('#page-regex').click();
  await query.fill('^');await query.press('Enter');await match(0,0);
  await k.press('Control+g');await match(0,4);
  await k.press('Control+Shift+g');await match(0,0);
  await value.fill('前缀');
  await p.getByRole('button',{name:'替换当前匹配'}).click();
  await wait('已替换 1 处');await verify(raw.replace('🪐','前缀🪐'));
  await k.press('Control+z');await verify(raw);
  await value.fill('>');
  await q('#page-replace-all').click();await wait('已替换 5 处');
  await verify('\ufeff>'+raw.slice(1).replace(/\r\n|\r|\n/g,line=>line+'>'));
  await k.press('Control+z');await verify(raw);
  await query.fill('\\z');await query.press('Enter');await wait('找到匹配内容');
  await k.press('Control+g');await wait('已循环');
  await value.fill('。');
  await p.getByRole('button',{name:'替换当前匹配'}).click();
  await wait('已替换 1 处');await verify(raw+'。');
  await k.press('Control+z');await verify(raw);
});
