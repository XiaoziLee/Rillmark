import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

await test(async(page,keys,field,q)=>{
  const text=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=18;canvas.height=12;
    const image='![圆点]('+canvas.toDataURL()+')';
    const text=[image,'甲'+image+'乙',image+'在前','在后'+image].join('\n\n');
    loadFile({name:'图文.md',text});
    return text;
  });
  async function check(article) {
    const geometry=await article.evaluate(async root=>{
      const images=Array.from(root.querySelectorAll('p>img'));
      await Promise.all(images.map(img=>img.decode()));
      const [single,mixed]=images;
      const centered=el=>{
        const {left,width}=el.getBoundingClientRect();
        return left+width/2;
      };
      const line=document.createRange();
      line.selectNodeContents(mixed.parentElement);
      return {
        centered:Math.abs(centered(single)-centered(single.parentElement))<1,
        display:images.map(el=>getComputedStyle(el).display),
        oneLine:line.getBoundingClientRect().height<parseFloat(getComputedStyle(mixed.parentElement).lineHeight)*1.35
      };
    });
    assert.deepEqual(geometry,{centered:true,display:['block','inline','inline','inline'],oneLine:true});
  }
  await check(q('#paper'));
  await page.emulateMedia({media:'print'});
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  await check(q('#print-document'));
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({media:'screen'});
  const download=page.waitForEvent('download');
  await q('#export').click();
  await q('#export-html').click();
  const html=await readFile(await (await download).path(),'utf8');
  const reader=await page.context().browser().newPage();
  await reader.setContent(html);
  await check(reader.locator('article'));
  await reader.close();
  assert.equal(await page.evaluate(()=>serialized()),text);
});
console.log('Standalone image centring and true inline pictures in preview, print and offline HTML OK');
