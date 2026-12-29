import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async (p,k,f,q)=>{
  // The first hidden link straddles a 64 KiB boundary. Its CR and the
  // second link's LF surround untouched lines with different separators.
  const intro='\ufeff🌏\r\n'+('填充'.repeat(50)+'\n\n').repeat(213);
  const pad=65535-Buffer.byteLength(intro+'\r\n[甲](a');
  const source=intro+'x'.repeat(pad)+'\r\n[甲](a.md)\r保留首行\n保留次行\r\n[乙](b.md)\n同\r同\n结尾';
  for(const large of [false,true]){
    await p.evaluate(({source,large})=>webOpen(new File(
      [source,large?('\n\n'+'x'.repeat(700)).repeat(3000):''],'混合换行.md')),{source,large});
    const query=q(large?'#page-search input[type=search]':'#find-query');
    const value=q(large?'#page-search input[type=text]':'#find-value');
    const all=large?q('#page-replace-all'):p.getByRole('button',{name:'全部替换',exact:true});
    const bytes=async expected=>{
      const same=await p.evaluate(async({expected,offset})=>{
        if(!state.large)return serialized()===expected;
        const data=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
        const originalTail=await browserFile.slice(offset).text();
        return new TextDecoder('utf-8',{ignoreBOM:true}).decode(data)===expected+originalTail;
      },{expected,offset:Buffer.byteLength(source)});
      assert.ok(same,'unexpected bytes in '+(large?'large':'ordinary')+' Markdown');
    };
    await k.press('Control+f');
    await (large?q('#page-regex'):p.getByRole('button',{name:'正则表达式'})).click();
    const edit=async(pattern,template,expected,count)=>{
      await query.fill(pattern);
      if(!large)await q('#find-mirror mark').waitFor({state:'attached'});
      await value.fill(template);
      await all.click();
      await p.waitForFunction(message=>document.querySelector('#find-count,#page-search output')?.textContent.includes(message),
        count?'已替换 '+count+' 处':'替换内容未变');
      await bytes(expected);
      assert.equal(await p.evaluate(()=>dirty),!!count);
      if(!count)return;
      await k.press('Control+z');await bytes(source);
      await k.press('Control+Shift+z');await bytes(expected);
      await k.press('Control+z');await bytes(source);
    };
    const links=String.raw`\]\([ab]\.md\)\n`;
    await edit(links,'$0',source,0);
    await edit(links,'](hidden.md) ',source.replace('](a.md)\r','](hidden.md) ').replace('](b.md)\n','](hidden.md) '),2);
    await edit('(a\\.md\\)\\n)(保留首行\\n)','$2$1$1',source.replace('a.md)\r保留首行\n','保留首行\na.md)\ra.md)\r'),1);
    // The textarea still says "同\n同\n". Only the saved bytes change.
    await edit('(同\\n)(同\\n)','$2$1',source.replace('同\r同\n','同\n同\r'),1);
    const template='[$0·$&·$$&·$1·$$0]';
    // In JavaScript replace() interprets dollar references too. A callback
    // keeps this expectation independent of JavaScript's template syntax.
    await edit('(a)\\.md',template,source.replace('a.md',()=>'[a.md·$&·$&·a·$0]'),1);
    await (large?q('#page-regex'):p.getByRole('button',{name:'正则表达式'})).click();
    await edit('a.md',template,source.replace('a.md',()=>template),1);
    await k.press('Escape');
  }
});
console.log('Mixed line endings, repeated and reordered captures, exact undo and redo OK');
