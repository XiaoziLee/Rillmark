import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(p,k,f,q)=>{
  const line='🌷 ==甲 < 乙==，==a < b==, ==c > d==！';
  const text=line+'\n\n==A &amp; B==。==&lt;script&gt;==，\\==不标==。';
  await p.evaluate(text=>{
    syntaxFeatures.highlight=true;loadFile({name:'比较.md',text});
  },text);
  const highlights=['甲 < 乙','a < b','c > d','A & B','<script>'];
  const marks=q('#paper p mark');
  assert.deepEqual(await marks.allTextContents(),highlights);
  assert.equal(await q('#paper script').count(),0);
  const [x,y]=await marks.nth(1).evaluate(mark=>{
    const range=new Range();
    range.setStart(mark.firstChild,2);range.setEnd(mark.firstChild,3);
    const b=range.getBoundingClientRect();return [b.x+1,b.y+b.height/2];
  });
  await p.mouse.click(x,y);
  const sheet=q('.inline-sheet');await sheet.waitFor();
  assert.equal(await f.evaluate(x=>x.selectionStart),line.indexOf('a < b')+2);
  assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),['==','==']);
  await k.insertText('1');
  assert.equal(await f.inputValue(),line.replace('a < b','a 1< b'));
  assert.equal(await sheet.locator('mark').nth(1).textContent(),'a 1< b');
  await k.press('Control+z');
  await p.waitForFunction(()=>document.querySelectorAll('.inline-sheet mark')[1]?.textContent==='a < b');
  await k.press('Escape');
  assert.deepEqual(await marks.allTextContents(),highlights);
  const download=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.ok(html.includes('<mark>甲 &lt; 乙</mark>，<mark>a &lt; b</mark>'));
  assert.ok(html.includes('<mark>A &amp; B</mark>。<mark>&lt;script&gt;</mark>'));
  assert.equal(await p.evaluate(()=>serialized()),text);
});
console.log('Highlights wrap comparisons and decoded punctuation without turning escaped markup into elements');
