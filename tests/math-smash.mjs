import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const frac='\\frac{A}{g}';
const text=['', '\\smash','\\smash[t]','\\smash[b]'].map(c=>'$$X+'+(c?c+'{'+frac+'}':frac)+'+Y$$').concat('$$\\smash{'+frac+'}$$').join('\n\n');

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'零高度.md',text}),text);
  await p.evaluate(()=>document.fonts.ready);
  const displays=q('#paper math[display=block]');
  assert.equal(await displays.count(),5);
  const [normal,zero,top,bottom,alone]=await displays.evaluateAll(nodes=>nodes.map(el=>{
    const frac=el.querySelector('mfrac').getBoundingClientRect();
    const container=el.closest('.math').getBoundingClientRect();
    const box=el.querySelector('.rm-smash')?.getBoundingClientRect()||frac;
    return {width:box.width,h:box.height,b:box.top-frac.top,ink:frac.height,
      left:frac.left-box.left,inside:frac.top>=container.top-1&&frac.bottom<=container.bottom+1};
  }));
  const msg=JSON.stringify([normal,zero,top,bottom,alone]);
  if(process.env.RILLMARK_MATH_METRICS==='1')console.log('smash',msg);
  assert.ok(normal.h>12&&zero.h<.1&&alone.h<.1&&alone.inside,msg);
  assert.ok(top.h>2&&bottom.h>2&&Math.abs(top.h+bottom.h-normal.h)<.5,msg);
  assert.ok(Math.abs(top.b-bottom.h)<.5&&Math.abs(bottom.b)<.5,msg);
  for(const d of [zero,top,bottom,alone]){
    assert.ok(d.inside&&Math.abs(d.width-normal.width)<.5&&Math.abs(d.ink-normal.h)<.5&&Math.abs(d.left)<.5,msg);
  }
  const box=await displays.nth(1).locator('mfrac').boundingBox();
  await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
  assert.equal(await f.inputValue(),text.split('\n\n')[1]);
  await f.fill('$$X+\\smash[b]{\\oops}+Y$$');
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\oops');
  await k.insertText(frac);
  assert.equal(await q('.equation-preview .rm-smash[depth="0"]:not([height])').count(),1);
  await k.press('Escape');
  await k.press('Control+z');await k.press('Control+z');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),text);
  const dl=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await dl).path(),'utf8');
  assert.equal(html.match(/class="rm-smash"/g)?.length,4);
  assert.ok(!html.includes('0.000031em'));
});
console.log('TeX smash keeps fraction ink and width while cancelling only selected height or depth');
