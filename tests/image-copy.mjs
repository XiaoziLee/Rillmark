import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const ref='![日月](./图库/图.png "注解")';
const source='🙂 '+ref+' 或 '+ref;

await test(async(page,keys,field,q)=>{
  const result=await page.evaluate(ref=>{
    const next='./文 件/图.png';
    return [imageCopyTarget(ref,next),
      imageCopyTarget('<img alt="src=\'not a path\'" src="原.png" width="80" />',next),
      ...['./../其他.png','/外部.png','https://example.org/图.png','./%2e%2e/图.png'].map(
        path=>imageCopyTarget(ref,path)??null)];
  },ref);
  assert.deepEqual(result,['![日月](<./文 件/图.png> "注解")',
    '<img alt="src=\'not a path\'" src="./文 件/图.png" width="80" />',null,null,null,null]);
  const text='![图片🌏]('+png+')';
  await page.evaluate(text=>loadFile({name:'网页.md',text}),text);
  await page.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth);
  await q('#paper img').click();
  const saved=page.waitForEvent('download');
  await q('#image-size .image-copy button').click();
  const dl=await saved;
  assert.equal(dl.suggestedFilename(),'图片.png');
  assert.equal((await readFile(await dl.path())).toString('base64'),png.split(',')[1]);
  assert.equal(await page.evaluate(()=>state.text),text);
});

await test(async(page,keys,field,q)=>{
  await page.addInitScript(png=>{
    window.copies=[];
    window.ipc={postMessage:raw=>{
      const packet=JSON.parse(raw);
      if (packet.op==='image') rillNative({type:'image',path:packet.path,url:png});
      if (packet.op==='copyImage') copies.push(packet);
    }};
  },png);
  await page.reload();await q('body[data-ready]').waitFor();
  const open=text=>page.evaluate(text=>rillNative({type:'opened',text,name:'文档.md',documentId:9}),text);
  const show=async()=>{
    await page.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth);
    await q('#paper img').last().click();
  };
  const dialog=q('#image-size'),copy=dialog.getByRole('button',{name:'复制图片到文件夹…'}),option=dialog.locator('.image-copy input');
  const text=()=>page.evaluate(()=>state.text);
  const reply=info=>page.evaluate(info=>rillNative({type:'imageCopy',id:copies.at(-1).id,...info}),info);
  const success={name:'图-2.png',relative:'./素材/图-2.png'};
  await open(source);
  await show();
  assert.ok(!await option.isChecked());
  await copy.click();
  assert.deepEqual(await page.evaluate(()=>copies[0]),{op:'copyImage',id:1,name:'图.png',data:png,documentId:9});
  await reply({cancelled:true});
  assert.equal(await text(),source);
  assert.ok(await copy.isEnabled());
  await copy.click();
  await reply({message:'目标只读'});
  assert.match(await dialog.innerText(),/目标只读/);
  await copy.click();
  await reply(success);
  assert.equal(await text(),source);
  await show();
  await option.check();
  await copy.click();
  await reply({...success,id:1});
  assert.ok(await copy.isDisabled());
  await reply(success);
  assert.equal(await text(),'🙂 '+ref+' 或 ![日月](./素材/图-2.png "注解")');
  await keys.press('Control+z');
  assert.equal(await text(),source);
  await keys.press('Escape');
  await show();await option.check();await copy.click();
  await reply({...success,relative:null});
  assert.equal(await text(),source);
  const embedded='![星]('+png+')';
  await open(embedded);await show();await option.check();await copy.click();
  await reply(success);
  assert.equal(await text(),'![星](./素材/图-2.png)');
  await show();await option.check();await copy.click();
  await open('另一个文档');await reply(success);
  assert.equal(await text(),'另一个文档');
},{width:375,height:650});
console.log('Image copies, offline bytes, only the selected reference, cancellation and stale replies OK');
