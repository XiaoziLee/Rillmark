import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const body='# 离线演示\n\n正文中的 [链接](#离线演示)\n\n> [!TIP]\n> 提示\n\n'+
  '|距离|时间|\n|---|---|\n|甲|1|\n|乙|2|\n\n$$\n\\frac{1}{2}\n$$';
const inspect=p=>p.evaluate(()=>{
  const css=sel=>getComputedStyle(document.querySelector(sel));
  return {
    ink:css('article').color,
    paper:css('body').backgroundColor,
    headings:css('article th').backgroundColor,
    tint:css('article tbody tr:nth-child(2)').backgroundColor,
    accent:css('article a').color,
    note:css('article .markdown-alert-title').color,
    math:css('article math').color,
    line:css('article').lineHeight,
    gap:css('article .paragraph,article>p').marginBottom,
    width:css('article').width
  };
});
await test(async(p,k,f,q)=>{
  const reader=await p.context().browser().newPage({viewport:{width:1280,height:750}});
  const requests=[];
  reader.on('request',r=>{if (/^https?:/.test(r.url())) requests.push(r.url());});
  await p.evaluate(text=>loadFile({name:'稿件.md',text}),body);
  await q('#view').click();
  for (const id of ['appearance-dark','theme-dark-ocean','measure-narrow','leading-loose','spacing-tight']) {
    await q('#'+id).click();
  }
  await k.press('Escape');
  await q('#export').click();
  await q('#html-options').click();
  await q('#html-settings [name=theme]').selectOption('reader');
  await q('#html-settings [type=submit]').click();
  async function download(id) {
    const pending=p.waitForEvent('download');
    await q('#export').click();
    await q('#'+id).click();
    return readFile(await (await pending).path());
  }
  const first=await inspect(p);
  await reader.setContent((await download('export-html')).toString('utf8'));
  assert.deepEqual(await inspect(reader),first);
  await reader.emulateMedia({media:'print'});
  assert.equal(await reader.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(255, 255, 255)');
  await reader.emulateMedia({media:'screen'});
  await q('#view').click();
  await q('#appearance-light').click();
  await q('#theme-light-paper').click();
  await k.press('Escape');
  const next=await inspect(p);
  assert.notEqual(next.paper,first.paper);
  assert.deepEqual(await inspect(reader),first);
  await reader.setContent((await download('export-html')).toString('utf8'));
  assert.deepEqual(await inspect(reader),next);
  await reader.setContent((await download('export-plain')).toString('utf8'));
  assert.equal(await reader.locator('style,[style],script,link').count(),0);
  assert.deepEqual(requests,[]);
  await reader.close();
  await q('#export').click();
  await q('#export-image').click();
  await q('#image-settings [name=theme]').selectOption('reader');
  await q('#image-settings [name=width]').fill('480');
  const pending=p.waitForEvent('download');
  await q('#image-settings [type=submit]').click();
  const bytes=await readFile(await (await pending).path());
  const pixel=await p.evaluate(async src=>{
    const image=new Image();
    image.src=src;await image.decode();
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.drawImage(image,0,0);
    return [image.width,...ctx.getImageData(0,0,1,1).data];
  },'data:image/png;base64,'+bytes.toString('base64'));
  assert.deepEqual(pixel,[480,251,246,235,255]);
  assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,body));
},{width:1280,height:750});
