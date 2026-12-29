import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const md='前向 $\\text{见}\\ref{a}+\\eqref{b}+\\ref{a}+\\ref{missing}$。\r\n\r\n'+
  '$$x\\tag{(A)}\\label{a}$$\n\n$$y\\tag{2}\\label{b}$$\n\n'+
  '后向 $\\eqref{a}-\\ref{b}$。';
const labels=['(A)','(2)','(A)','??','((A))','2'];
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'交叉引用.md',text})},md);
  const refs=q('#paper math a[data-equation]');
  assert.deepEqual(await refs.allTextContents(),labels);
  assert.equal(await q('#paper math a[href]').count(),0);
  assert.ok((await q('#paper p math').first().textContent()).startsWith('见(A)'));
  const reader=await p.context().browser().newPage();
  try{
    for(const target of ['#export-html','#export-plain']){
      const download=p.waitForEvent('download');
      await q('#export').click();await q(target).click();
      const html=await readFile(await (await download).path(),'utf8');
      await reader.setContent(html);
      const links=reader.locator('article math a[href]');
      assert.deepEqual(await links.allTextContents(),labels.filter(label=>label!=='??'));
      assert.deepEqual(await links.evaluateAll(items=>items.map(link=>link.getAttribute('href'))),
        ['#rm-eq-a','#rm-eq-b','#rm-eq-a','#rm-eq-a','#rm-eq-b']);
      assert.ok((await reader.locator('article p').first().textContent()).includes('??'));
    }
  }finally{await reader.close()}
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[md,false]);
  await p.evaluate(()=>{loadFile({name:'命令.md',text:'$$\n\n$$'});draw(3)});
  await k.type('\\ref');
  assert.ok((await q('.math-completions [aria-selected=true]').textContent()).startsWith('\\ref'));
  await k.press('Tab');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'eq');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'$$\n\\ref\n$$');
});
console.log('Mixed reference expressions preserve tag parentheses, forward links, completion, undo and offline HTML');
