import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(p,k,f,q)=>{
  const first='🌏 ==**甲乙**、*丙* 和 $x^2$==。';
  const text=[first,'==读 `==代码==` 和 [链接](#abc)==！','\\==原样 **边界**==。'].join('\r\n\r\n');
  await p.evaluate(text=>{
    syntaxFeatures.highlight=true;state.inline=true;loadFile({name:'混排.md',text});
  },text);
  const marks=q('#paper p mark');
  const check=async()=>{
    assert.equal(await marks.count(),2);
    assert.equal(await marks.locator('strong').textContent(),'甲乙');
    assert.equal(await marks.locator('em').textContent(),'丙');
    assert.equal(await marks.locator('msup').count(),1);
    assert.equal(await marks.locator('code').textContent(),'==代码==');
    assert.equal(await marks.locator('a').textContent(),'链接');
    assert.equal(await marks.locator('a[href]').count(),0);
  };
  await check();
  const point=await marks.locator('strong').evaluate(el=>{
    const r=new Range();r.setStart(el.firstChild,1);r.setEnd(el.firstChild,2);
    const b=r.getBoundingClientRect();return [b.left+1,b.top+b.height/2];
  });
  await p.mouse.click(...point);
  const sheet=q('.inline-sheet');await sheet.waitFor();
  assert.equal(await f.evaluate(f=>f.selectionStart),first.indexOf('乙'));
  assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),['==','**','**','==']);
  await k.insertText('新');
  assert.equal(await f.inputValue(),first.replace('甲乙','甲新乙'));
  assert.equal(await sheet.locator('mark strong').textContent(),'甲新乙');
  await k.press('Control+z');
  await p.waitForFunction(()=>document.querySelector('.inline-sheet mark strong')?.textContent==='甲乙');
  await k.press('Escape');
  await check();
  for(const format of ['html','plain']){
    const dl=p.waitForEvent('download');
    await q('#export').click();await q('#export-'+format).click();
    const html=await readFile(await (await dl).path(),'utf8');
    assert.match(html,/<mark><strong>甲乙<\/strong>、<em>丙<\/em> 和 [\s\S]*?<msup>[\s\S]*?<\/mark>。/);
    assert.match(html,/<mark>读 <code>==代码==<\/code> 和 <a [^>]*>链接<\/a><\/mark>！/);
  }
  assert.equal(await p.evaluate(()=>serialized()),text);
});
console.log('Mixed highlights retain Markdown, TeX and source offsets through edits, undo and HTML export');
