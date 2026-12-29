import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Place the first byte of a CJK path component just before the disk seam.
// Neither the URL nor the delimiter is visible in the formatted paragraph.
const url='https://example.invalid/资料🌊?a=1&b=2';
const heading='\ufeff开头 🪐 **粗体** [站点](https://example.invalid/首页)\r\n\r\n';
const body=heading+('这是没有格式的过渡段落。'.repeat(8)+'\n\n').repeat(200);
const before='\r\r[手册](';
const pad=65535-Buffer.byteLength(body+before+url.split('资')[0]);
const sample=body+'x'.repeat(pad)+before+url+' "说明")\r\n后续\n\r\n完';
assert.equal(Buffer.from(sample).indexOf('资'),65535);

await test(async(p,k,f,q)=>{
  // Exercise a real browser download for each replace command. Inspect the
  // same save payload directly on undo/redo. In Chromium the eleventh
  // successive request sometimes produced no download event.
  const download=async expected=>{
    const pending=p.waitForEvent('download');
    await q('#save').click();
    const chunks=[];
    for await(const chunk of await (await pending).createReadStream())chunks.push(chunk);
    assert.ok(Buffer.concat(chunks).equals(Buffer.from(expected)),'unexpected bytes in Markdown download');
  };
  const bytes=async expected=>{
    assert.ok(await p.evaluate(async expected=>{
      const saved=state.large?patchedWebDocument(browserFile,sortedPatches()):new Blob([serialized()]);
      const actual=new Uint8Array(await saved.arrayBuffer());
      const wanted=new TextEncoder().encode(expected);
      return actual.length===wanted.length&&actual.every((byte,i)=>byte===wanted[i]);
    },expected),'unexpected Markdown bytes after history replay');
  };
  for(const large of [false,true]){
    const text=sample+(large?'\r\n\r\n'+('长稿'.repeat(100)+'\n\n').repeat(3500):'');
    const query=q(large?'#page-search input[type=search]':'#find-query');
    const value=q(large?'#page-search input[type=text]':'#find-value');
    const one=p.getByRole('button',{name:large?'替换当前匹配':'替换',exact:true});
    const all=large?q('#page-replace-all'):p.getByRole('button',{name:'全部替换',exact:true});
    const find=async needle=>{
      await k.press('Control+f');
      await query.fill(needle);
      if(large)await query.press('Enter');
      await p.waitForFunction(term=>{
        const el=active?.field;
        return el&&el.value.slice(el.selectionStart,el.selectionEnd)===term&&
          (state.large?document.querySelector('#page-search output')?.textContent.includes('找到匹配内容'):
            document.querySelector('#find-mirror mark')?.textContent===term);
      },needle);
      assert.equal(await one.isEnabled(),true);
    };
    const close=async raw=>{
      await k.press('Escape');
      await query.waitFor({state:'detached'});
      assert.equal(await p.evaluate(()=>state.raw),raw);
    };
    for(const raw of [false,true]){
      await p.evaluate(source=>webOpen(new File([source],'标记.md')),text);
      assert.equal(await p.evaluate(()=>state.large),large);
      await q('#paper strong').first().waitFor();
      assert.equal(await q('#paper strong').first().textContent(),'粗体');
      assert.doesNotMatch(await q('#paper').textContent(),/\*\*|https:/);
      if(raw)await q('#source').click();
      await find('**');
      await value.fill('__');
      await all.click();
      await p.waitForFunction(()=>document.querySelector('#find-count,#page-search output')?.textContent.includes('已替换 2 处'));
      await close(raw);
      await download(text.replaceAll('**','__'));
      await k.press('Control+z');
      await bytes(text);
      await find(url);
      await value.fill('docs/新🪐.md');
      await one.click();
      await p.waitForFunction(()=>dirty);
      await close(raw);
      const updated=text.replace(url,'docs/新🪐.md');
      await download(updated);
      await k.press('Control+z');
      await bytes(text);
      await k.press('Control+Shift+z');
      await bytes(updated);
      await k.press('Control+z');
      await p.waitForFunction(()=>!dirty);
      await bytes(text);
    }
  }
});
console.log('Hidden Markdown search, cross-page URL replacement and mixed-EOL byte history OK');
