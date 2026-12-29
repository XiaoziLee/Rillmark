import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {settings,printPDF,pdfTool} from './print-pdf.js';

function verifyBackground(pdf,page,rgb){
  const image=pdfTool('pdftoppm',['-f',String(page),'-l',String(page),'-singlefile','-scale-to','400','-'],pdf);
  if(!image)return;
  const header=/^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(image.subarray(0,50).toString('ascii'));
  assert.ok(header);
  const [width,height]=header.slice(1).map(Number);
  for(const [x,y] of [[3,3],[18,Math.floor(height/2)],[width-5,height-6],[width>>1,height-65]]){
    const start=header[0].length+3*(x+y*width);
    const actual=[...image.subarray(start,start+3)];
    assert.ok(actual.every((n,i)=>Math.abs(n-rgb[i])<=2),JSON.stringify({x,y,actual,rgb}));
  }
}
await test(async(page,k,f,q)=>{
  const source=['# 春日随笔','沿河走过柳树。','> [!NOTE]\n> 记下了河流的速度。',
    '~~~rust\nfn flow() { let minutes = 3; }\n~~~','$$\\sqrt{x^2+y^2}$$',
    '<!-- pagebreak -->','## 另一条河','|时间|水位|\n|---|---|\n|12:00|三尺|\n|13:00|四尺|',
    '~~~mermaid\ngraph LR; A --> B\n~~~'].join('\n\n');
  const apply=()=>q('#print-settings [type=submit]').click();
  const preview=async()=>{
    await page.emulateMedia({media:'print'});
    await page.evaluate(()=>{dispatchEvent(new Event('beforeprint'));return document.fonts.ready});
  };
  const after=async()=>{
    await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await page.emulateMedia({media:'screen'});
    assert.equal(await q('#print-layout').count(),0);
  };
  const load=()=>page.evaluate(text=>loadFile({name:'调色.md',text}),source);
  await page.emulateMedia({colorScheme:'light'});
  await load();
  const screen=await q('body').evaluate(el=>getComputedStyle(el).backgroundColor);
  let field=await settings(q);
  assert.equal(await field('palette').inputValue(),'light');
  await field('palette').selectOption('dark');
  assert.ok(await q('.print-background').isVisible());
  await q('#print-margins summary').click();
  await field('header').fill('${title}');
  await field('pageNumbers').click();
  await apply();
  await preview();
  const color=(selector,property)=>q(selector).first().evaluate((el,key)=>getComputedStyle(el)[key],property);
  assert.equal(await color('#print-document','backgroundColor'),'rgb(32, 34, 35)');
  assert.equal(await color('#print-document math','color'),'rgb(226, 229, 230)');
  assert.equal(await color('#print-document pre','backgroundColor'),'rgb(44, 48, 49)');
  assert.equal(await color('#print-document>svg','backgroundColor'),'rgb(255, 255, 255)');
  const dark=await printPDF(page,'night',2);
  for(const no of [1,2])verifyBackground(dark.pdf,no,[32,34,35]);
  if(dark.body)assert.match(dark.body[1],/2\s*\/\s*2/);
  await after();
  assert.equal(await color('body','backgroundColor'),screen);
  assert.ok(await page.evaluate(text=>!dirty&&serialized()===text,source));
  await page.reload();await q('body[data-ready]').waitFor();
  await load();
  field=await settings(q);
  assert.equal(await field('palette').inputValue(),'dark');
  await field('resetOptions').click();await apply();
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(()=>document.documentElement.dataset.palette==='dark');
  await preview();
  assert.equal(await color('body','backgroundColor'),'rgb(255, 255, 255)');
  const light=await printPDF(page,'day',2);
  for(const no of [1,2])verifyBackground(light.pdf,no,[255,255,255]);
  await after();
  await q('#view').click();
  await q('#theme-dark-ocean').click();await k.press('Escape');
  field=await settings(q);await field('palette').selectOption('reader');await apply();
  await preview();
  assert.equal(await color('#print-document','backgroundColor'),'rgb(22, 33, 49)');
  await after();
});
console.log('Independent light, dark and reader print palettes, physical PDF backgrounds and cleanup OK');
