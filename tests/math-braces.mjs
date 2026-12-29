import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const formulas=['a','xy','d+e+f','x+y+z+w+u+v','\\frac{r^2}{s}+\\frac{x^2}{y}'];
const source=formulas.map(x=>'$$\\overbrace{'+x+'}^{n=3}=\\underbrace{'+x+'}_{k=3}$$').join('\n\n');
await test(async(page,key,field,q)=>{
  await page.evaluate(text=>loadFile({name:'braces.md',text}),source);
  const check=async(root,count)=>{
    const metrics=await root.locator('.rm-brace').evaluateAll(async marks=>{
      await document.fonts.ready;
      return marks.map(mark=>{
        const box=el=>el.getBoundingClientRect();
        const stroke=mark.querySelector('mtext');
        const m=box(stroke),base=box(mark.previousElementSibling);
        const top=mark.textContent==='⏞';
        const tag=box(mark.parentNode.nextElementSibling);
        const em=parseFloat(getComputedStyle(stroke).fontSize);
        if(!getComputedStyle(stroke).clipPath.startsWith('shape('))throw Error('Brace outline absent');
        return [m.width-Math.max(1.8*em,base.width),(m.left+m.right-base.left-base.right)/2,top?base.top-m.bottom:m.top-base.bottom,
          top?m.top-tag.bottom:tag.top-m.bottom];
      });
    });
    assert.equal(metrics.length,count);
    for(const [width,start,gap,label] of metrics){
      assert.ok(Math.abs(width)<1&&Math.abs(start)<1&&gap>=-1&&label>=-1,
        JSON.stringify({width,start,gap,label}));
    }
  };
  await check(q('#paper'),10);
  await page.setViewportSize({width:370,height:780});
  await page.emulateMedia({colorScheme:'dark'});
  await q('#equation-tags').selectOption('all');
  await check(q('#paper'),10);
  await q('munder .rm-brace').nth(2).click();
  await check(q('.equation-preview'),2);
  await key.press('Escape');
  assert.deepEqual(await page.evaluate(()=>[state.text,dirty]),[source,false]);
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const output=await page.context().browser().newPage();
  await output.setContent(html);
  await check(output.locator('body'),10);
  await output.close();
});
console.log('Full-span top and bottom braces, annotation gaps, mobile numbering, editor and HTML OK');
