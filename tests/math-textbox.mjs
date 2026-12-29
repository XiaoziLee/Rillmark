import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(page,key,field,q)=>{
  await q('#inline').click();
  const source='平均值 $x_{\\mbox{样本}}+x_{\\textnormal{样本}}$\n\n'+
    '$$x_{\\mbox{max}}+x_{\\textnormal{max}}$$\n\n'+
    '$$a_{b_{\\mbox{原文}}} + \\textnormal{<img>}$$';
  await page.evaluate(text=>loadFile({name:'text.md',text}),source);
  assert.equal(await q('#paper img').count(),0);
  const sizes=await q('#paper math').evaluateAll(async formulae=>{
    const em=e=>parseFloat(getComputedStyle(e).fontSize);
    await document.fonts.ready;
    return formulae.map(f=>[...f.querySelectorAll('mtext')].map(t=>em(t)/em(f)));
  });
  assert.equal(sizes.length,3);
  for(const [label,script] of sizes.slice(0,2)){
    assert.equal(label,1);
    assert.ok(script<.85&&script>.6);
  }
  assert.deepEqual(sizes[2],[1,1]);
  const save=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await save).path(),'utf8');
  assert.match(html,/scriptlevel="0"><mtext>样本<\/mtext>/);
  assert.match(html,/<mtext>&lt;img&gt;<\/mtext>/);
  assert.equal(await page.evaluate(()=>state.text),source);
  await page.evaluate(()=>{loadFile({name:'new.md',text:'$$\nx_{}\n$$'});draw(6)});
  await key.type('\\mbo');await key.press('Tab');
  assert.equal(await field.inputValue(),'$$\nx_{\\mbox{文本}}\n$$');
  await key.insertText('最大值');
  assert.equal(await q('.equation-preview mtext').textContent(),'最大值');
});
console.log('AMS normal text and full-size labels, CJK scripts, text escaping, export and completion OK');
