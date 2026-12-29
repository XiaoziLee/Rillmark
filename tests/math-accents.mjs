import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(page,key,field,q)=>{
  await q('#inline').click();
  const source='变量 $\\widetilde{xy}$ 与 $\\tilde{a}$\n\n'+
    '$$\\widetilde{a+b+c}+\\widecheck{ABC}+\\utilde{x_i}$$';
  await page.evaluate(text=>loadFile({name:'accents.md',text}),source);
  const verify=async target=>{
    const marks=await target.locator('math .rm-wide > mtext').evaluateAll(async strokes=>{
      await document.fonts.ready;
      return strokes.map((stroke,i)=>{
        const rect=stroke.getBoundingClientRect(),base=stroke.parentElement.previousElementSibling;
        const target=base.getBoundingClientRect(),css=getComputedStyle(stroke);
        const width=i<2?[1,2.333][i]*parseFloat(css.fontSize):target.width;
        return Math.abs(rect.left+rect.right-target.left-target.right)<1&&Math.abs(rect.width-width)<1&&
          (stroke.closest('munder') ? rect.top>=target.bottom : rect.bottom<=target.top)&&
          css.clipPath!=='none'&&parseFloat(css.borderTopWidth)>0&&
          css.borderTopColor===getComputedStyle(base).color;
      });
    });
    assert.deepEqual(marks,[true,true,true,true]);
  };
  await verify(q('#paper'));
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(()=>document.documentElement.dataset.palette==='dark');
  await verify(q('#paper'));
  await page.emulateMedia({media:'print'});
  await verify(q('#paper'));
  await page.emulateMedia({media:'screen'});
  const download=async id=>{
    const saved=page.waitForEvent('download');
    await q('#export').click();await q(id).click();
    return readFile(await (await saved).path(),'utf8');
  };
  const copy=await page.context().browser().newPage();
  try{
    await copy.setContent(await download('#export-html'));
    await verify(copy);
    const plain=await download('#export-plain');
    assert.match(plain,/<mo>˜<\/mo>/);assert.match(plain,/<mo>ˇ<\/mo>/);
    assert.doesNotMatch(plain,/<style>/);
  }finally{await copy.close()}
  assert.equal(await page.evaluate(()=>state.text),source);
  await page.evaluate(()=>{loadFile({name:'new.md',text:'$$\n\n$$'});draw(3)});
  await key.type('\\widet');await key.press('Tab');
  assert.equal(await field.inputValue(),'$$\n\\widetilde{xy}\n$$');
  assert.equal(await q('.equation-preview .rm-wave').count(),1);
});
console.log('Wide tildes and checks, narrow fallback, coverage, dark color, print, export and completion OK');
