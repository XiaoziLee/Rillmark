import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const key='rillmark.image-presets.v1',box=q('#image-settings'),field=id=>box.locator('[name="'+id+'"]');
  const preset=box.locator('.convert-presets');
  const open=async()=>{
    await q('#export').click();await q('#export-image').click();
    await preset.locator('summary').click();
  };
  await f.fill('测试图片 $x^2$');
  await open();await field('format').selectOption('jpeg');
  await field('width').fill('416');await field('scale').selectOption('2');
  await field('quality').fill('85');await field('theme').selectOption('book');
  await preset.locator('input').fill('双倍');
  await preset.locator('[data-preset=add]').click();
  const rows=await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  assert.deepEqual(rows,[{name:'双倍',format:'image',settings:{format:'jpeg',width:416,scale:2,quality:85,font:18,theme:'book'}}]);
  await field('cancel').click();
  await p.evaluate(({key,rows})=>{
    const extra=patch=>({...rows[0],name:'不合规',settings:{...rows[0].settings,...patch}});
    localStorage.setItem(key,JSON.stringify([extra({src:'a'}),extra({width:10000}),extra({scale:1.5}),...rows]));
  },{key,rows});
  await open();const list=preset.locator('.preset-list button');
  assert.equal(await list.count(),1);await list.click();
  assert.equal(await field('format').inputValue(),'jpeg');
  assert.equal(await field('quality').inputValue(),'85');
  assert.match(await box.locator('[role=status]').textContent(),/832/);
  assert.ok(await box.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  const saved=p.waitForEvent('download');await box.locator('[type=submit]').click();
  const image=await readFile(await (await saved).path());
  assert.equal(image.subarray(0,3).toString('hex'),'ffd8ff');
  assert.equal(await p.evaluate(async data=>{
    const img=new Image();img.src='data:image/jpeg;base64,'+data;
    await img.decode();return img.width;
  },image.toString('base64')),832);
  assert.equal(await f.inputValue(),'测试图片 $x^2$');
},{width:360,height:640});
console.log('Persisted JPEG preset controls exported pixels at narrow width and rejects invalid storage');
