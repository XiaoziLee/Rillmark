import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

for(const large of [false,true])await test(async(p,k,f,q)=>{
  const line='🪐 H~2~O、CO~2~。x~n~+y~m~, ~~旧~~ 和 O~2~';
  const text=line+'\r\n\r\n下一段\n';
  const want=['2','2','n','m','2'];
  await q('#view').click();await q('#syntax-subscript').click();await k.press('Escape');
  await p.evaluate(async({large,text})=>{
    if(large)await webOpen(new File([text,'长文\n\n'.repeat(300000)],'分子式.md'));
    else loadFile({name:'分子式.md',text});
  },{large,text});
  await q('#paper p sub').first().waitFor();
  assert.deepEqual(await q('#paper p sub').allTextContents(),want);
  assert.equal(await q('#paper p del').first().textContent(),'旧');
  const click=async node=>{
    const point=await node.evaluate(el=>{
      const r=new Range();r.selectNodeContents(el);
      const rect=r.getBoundingClientRect();
      return [rect.left+1,rect.top+rect.height/2];
    });
    await p.mouse.click(...point);
  };
  const sheet=q('.inline-sheet');
  await click(q('#paper p sub').nth(1));
  await sheet.waitFor();
  assert.equal(await f.evaluate(x=>x.selectionStart),line.indexOf('CO~')+3);
  assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),['~','~']);
  await k.insertText('1');
  assert.equal(await f.inputValue(),line.replace('CO~2~','CO~12~'));
  assert.deepEqual(await sheet.locator('sub').allTextContents(),['2','12','n','m','2']);
  await k.press('Control+z');
  await p.waitForFunction(()=>document.querySelectorAll('.inline-sheet sub')[1]?.textContent==='2');
  await click(sheet.locator('sub').last());
  assert.equal(await f.evaluate(x=>x.selectionStart),line.length-2);
  await k.insertText('3');
  assert.equal(await f.inputValue(),line.slice(0,-2)+'32~');
  await k.press('Control+z');
  await p.waitForFunction(()=>document.querySelector('.inline-sheet sub:last-of-type')?.textContent==='2');
  await k.press('Escape');
  assert.deepEqual(await q('#paper p sub').allTextContents(),want);
  assert.ok(await p.evaluate(text=>state.large?flow.store.pieces[0].raw.startsWith(text):serialized()===text,text));
  if(large)return;
  const download=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.ok(html.includes('H<sub>2</sub>O、CO<sub>2</sub>。x<sub>n</sub>+y<sub>m</sub>, <del>旧</del> 和 O<sub>2</sub>'));
  await q('#view').click();await q('#syntax-subscript').click();
  assert.equal(await q('#paper p sub').count(),0);
  assert.ok((await q('#paper p').first().textContent()).includes('CO~2~。'));
  assert.equal(await p.evaluate(()=>serialized()),text);
});
console.log('Subscripts at punctuation, spaces and line ends preserve UTF-16 source positions, undo and offline HTML');
