import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async (page,keys,field,q)=>{
  const network=[];
  page.on('request',r=>{if (/^https?:/.test(r.url())) network.push(r.url());});
  const paragraph='🌙 <U>星 **亮** <kbd>⌘ K</kbd></u><BR/>H<sub>2</sub>O · x<sup>2</sup>';
  const text=[
    paragraph,
    '说明 <mark>重点</mark> <small>附加</small> <var>x</var> <samp>终端</samp>',
    '禁止 <u onclick="window.executed=1">事件</u> 和 <kbd style="position:fixed">样式</kbd>',
    '禁止 <u><kbd>错序</u></kbd> <br onmouseover="window.executed=1">',
    '<script>window.executed=1</script>',
    '<style>body{display:none}</style>',
    '<img src="https://example.org/image.png">',
    '代码 \x60<kbd>未执行</kbd>\x60',
    '~~~html\n<u>字面值</u>\n~~~'
  ].join('\n\n');
  await page.evaluate(text=>loadFile({name:'行内标记.md',text}),text);
  assert.equal(await q('#paper u').count(),1);
  assert.equal(await q('#paper u strong').innerText(),'亮');
  assert.equal(await q('#paper u kbd').innerText(),'⌘ K');
  assert.equal(await q('#paper kbd').evaluate(el=>getComputedStyle(el).borderBottomWidth),'2px');
  assert.equal(await q('#paper .paragraph br').count(),1);
  assert.equal(await q('#paper :is(mark,small,var,samp,sub,sup)').count(),6);
  assert.equal(await q('#paper :is(script,style,img,[onclick],[onmouseover])').count(),0);
  assert.match(await q('#paper').textContent(),/错序/);
  await q('#paper kbd').click();
  assert.equal(await field.inputValue(),paragraph);
  await field.press('Escape');
  assert.equal(await page.evaluate(()=>serialized()),text);
  for (const format of ['#export-html','#export-plain']) {
    const saved=page.waitForEvent('download');
    await q('#export').click();
    await q(format).click();
    const html=await readFile(await (await saved).path(),'utf8');
    const result=await page.evaluate(html=>{
      const body=new DOMParser().parseFromString(html,'text/html').body;
      return [body.querySelectorAll('u kbd').length,body.querySelector('u kbd').textContent,
        body.querySelectorAll('script,style,img,iframe,[onclick],[onmouseover]').length];
    },html);
    assert.deepEqual(result,[1,'⌘ K',0]);
  }
  assert.deepEqual(network,[]);
  assert.equal(await page.evaluate(()=>window.executed),undefined);
});
console.log('Balanced inline HTML, inert invalid/active tags, literal code and offline export OK');
