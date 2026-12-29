import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const result=await p.evaluate(async()=>{
    const read=['aa','','a','🪐a',''];
    const scan=(page,start,reverse=false,match='',empty=false)=>scanRegexWindows({
      id:1,query:'a*',page,start,reverse,resumeMatch:!!match,resumeEmpty:empty
    },read.length,i=>read[i]);
    const first=await scan(0,0);
    const next=await scan(2,1,false,'aaa');
    const back=await scan(3,2,true,'a');
    const wrap=await scan(3,3,false,'a');
    const reverseWrap=await scan(0,0,true,'aaa');
    return [first,next,back,wrap,reverseWrap].map(({hit,wrapped})=>
      [hit.page,hit.start,hit.endPage,hit.end,hit.matched,wrapped]);
  });
  assert.deepEqual(result,[
    [0,0,2,1,'aaa',false],[3,2,3,3,'a',false],[0,0,2,1,'aaa',false],
    [0,0,2,1,'aaa',true],[3,2,3,3,'a',true]
  ]);
  const pre='\ufeffAA\r\n🪐乙\n',lead=pre+'b'.repeat(65536-Buffer.byteLength(pre)-1);
  const body='y'.repeat(2130000);
  const original=lead+'AA\r\n'+body+'\nA';
  const chooser=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await chooser).setFiles({name:'可选匹配.md',mimeType:'text/markdown',buffer:Buffer.from(original)});
  await q('#paper.continuous .flow-run').first().waitFor();
  const verify=async expected=>{
    const pending=p.waitForEvent('download');
    await q('#save').click();
    assert.ok((await readFile(await (await pending).path())).equals(Buffer.from(expected)));
  };
  const query=q('#page-search input[type=search]'),value=q('#page-search input[type=text]');
  const wait=text=>p.waitForFunction(t=>document.querySelector('#page-search output').textContent.includes(t),text);
  const selected=(page,offset,word)=>p.waitForFunction(([page,offset,word])=>{
    const field=document.querySelector('#paper textarea:focus'),point=flow.cursor();
    return field&&point.page===page&&point.offset===offset&&field.value.slice(field.selectionStart,field.selectionEnd)===word;
  },[page,offset,word]);
  await k.press('Control+Home');await k.press('Control+f');await q('#page-regex').click();
  await query.fill('A{1,2}|$');await query.press('Enter');
  await selected(0,0,'AA');
  await k.press('Control+g');await selected(0,6,'');
  await k.press('Control+g');await selected(0,lead.slice(1).replace('\r\n','\n').length,'AA');
  await k.press('Control+Shift+g');await selected(0,6,'');
  await value.fill('<$0>');await q('#page-replace-all').click();await wait('已替换 5 处');
  await verify(lead.replace('AA','<AA>').replace('乙','乙<>')+'<AA>\r\n'+body+'<>\n<A>');
  await k.press('Control+z');await verify(original);
});
console.log('Mixed empty and nonempty regex matches across disk seams, captures, reverse and global undo OK');
