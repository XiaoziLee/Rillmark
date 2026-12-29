import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async (p,k,f,q)=>{
  const urls=[];
  p.on('request',request=>{if(request.url().startsWith('https:'))urls.push(request.url())});
  const rich='<h2>阅读</h2><p><b>重点</b>，<em>说明</em> <a href="https://example.org/a b">链接</a></p><ul><li>第一</li><li>第二</li></ul>';
  const paste=html=>f.evaluate((el,html)=>{
    // Firefox supplies its own data store for constructed clipboard events.
    const e=new ClipboardEvent('paste',{clipboardData:new DataTransfer(),cancelable:true,bubbles:true});
    e.clipboardData.setData('text/html',html);
    e.clipboardData.setData('text/plain','兜底文本');
    if(e.clipboardData.getData('text/html')!==html)throw Error('test clipboard lost its HTML');
    return el.dispatchEvent(e);
  },html);
  assert.equal(await paste(rich),false);
  assert.equal(await p.evaluate(()=>state.text),'## 阅读\n\n**重点**，*说明* [链接](https://example.org/a%20b)\n\n- 第一\n- 第二');
  await k.press('Escape');
  assert.equal(await q('h2').textContent(),'阅读');
  assert.equal(await q('li').count(),2);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'');
  await paste('<p><script>window.injected=true</script><img src="https://example.org/x" alt="图"><a href="javascript:alert(1)">文本</a></p>');
  assert.equal(await f.inputValue(),'图文本');
  assert.equal(await p.evaluate(()=>window.injected),undefined);
  assert.deepEqual(urls,[]);
  await k.press('Control+/');
  assert.equal(await paste(rich),true);
  await k.press('Control+/');
  await f.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'v',ctrlKey:true,shiftKey:true,bubbles:true})));
  assert.equal(await paste(rich),true);
});
console.log('inert rich paste converts inline styles, headings and lists with one undo and native plain-text fallback');
