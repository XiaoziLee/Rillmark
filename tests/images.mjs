// Run with node tests/images.mjs after bash build.sh. All fixtures are local.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { browserType } from './browser.mjs';

const browser = await browserType.launch({headless:true});
try {
  const page = await browser.newPage();
  const errors = [], network = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()); });
  await page.goto(pathToFileURL(process.env.RILLMARK_PREVIEW==='1'?'target/preview/index.html':'dist/index.html').href);
  await page.waitForSelector('body[data-ready=true]');
  // Image replies must not reset an unrelated pending document save.
  assert.deepEqual(await page.evaluate(()=>{
    const received=[];
    imageCopyReply=info=>received.push(info);
    pendingSave='文档原文';
    rillNative({type:'imageCopy',id:1,cancelled:true});
    const current=pendingSave;
    imageCopyReply=undefined;pendingSave=null;
    return [current,received];
  }),['文档原文',[{type:'imageCopy',id:1,cancelled:true}]]);
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 6; c.height = 4;
    c.getContext('2d').fillRect(0, 0, c.width, c.height);
    return c.toDataURL();
  });
  const load = text => page.evaluate(text => {
    resetImages();
    Object.assign(state, {text, saved:text, raw:false, large:false, caret:0});
    status(); draw();
  }, text);
  const contents = () => page.evaluate(() => state.text);

  await load('![示意图](./missing.png "图一")');
  const missing = page.locator('.image-missing');
  assert.match(await missing.innerText(), /示意图/);
  await missing.click();
  const field = page.locator('#paper textarea');
  assert.equal(await field.inputValue(), '![示意图](./missing.png "图一")');
  await field.fill('![新图](' + png + ')');
  await field.press('Escape');
  await page.waitForFunction(() => document.querySelector('img')?.naturalWidth === 6);

  await page.evaluate(() => {
    window.requests = [];
    window.ipc = {postMessage: msg => requests.push(JSON.parse(msg))};
  });
  await load('![甲](./a.png) ![乙](./a.png) ![丙](./b.png) ![外部](https://example.org/p.png)');
  assert.deepEqual(await page.evaluate(() => requests.filter(q=>q.op==='image')), [
    {op:'image', path:'./a.png'}, {op:'image', path:'./b.png'}
  ]);
  await page.evaluate(png => {
    receiveImage('./a.png', png);
    receiveImage('./b.png', null, '图片未找到');
  }, png);
  await page.waitForFunction(() => document.querySelectorAll('img[src]').length === 2);
  assert.equal(await missing.count(),2);
  await page.evaluate(() => draw());
  assert.match(await missing.first().textContent(),/图片未找到/);
  assert.equal(await page.evaluate(() => requests.filter(q=>q.op==='image').length),2);
  await page.waitForFunction(()=>{
    draw();
    return requests.filter(item=>item.op==='image').length===3;
  },null,{polling:200});
  assert.equal(await page.evaluate(()=>requests.at(-1).path),'./b.png');
  await page.evaluate(png=>receiveImage('./b.png',png),png);
  await page.waitForFunction(()=>document.querySelectorAll('#paper img[src]').length===3);
  await load('![甲](./a.png)');
  assert.equal(await page.evaluate(() => requests.filter(q=>q.op==='image').length),4);
  await page.evaluate(() => { receiveImage('./a.png', 'https://example.org/img'); delete window.ipc; });
  assert.equal(await missing.count(),1);
  assert.equal(await contents(), '![甲](./a.png)');

  const pick = async files => {
    const waiting = page.waitForEvent('filechooser');
    await page.locator('#insert-image').click();
    await (await waiting).setFiles(files);
  };
  const bytes = Buffer.from(png.split(',')[1], 'base64');
  const fixture = {name:'蓝[图].png', mimeType:'image/png', buffer:bytes};
  await load('');
  await field.fill('甲乙');
  await field.evaluate(el => el.setSelectionRange(1,1));
  await pick(fixture);
  await page.waitForFunction(() => document.querySelector('img')?.naturalWidth === 6);
  assert.equal(await contents(), '甲![蓝\\[图\\]](' + png + ')乙');
  assert.equal(await page.locator('#paper img').getAttribute('alt'),'蓝[图]');
  await load('');
  await pick([fixture,{...fixture,name:'第二.png'}]);
  await page.waitForFunction(() => document.querySelectorAll('#paper img').length === 2);
  assert.match(await contents(), /\)\n\n!\[第二\]/);

  await load('');
  await pick({...fixture,buffer:Buffer.alloc(1024*1024+1)});
  assert.match(await page.locator('#toast').innerText(), /1 MiB/);
  assert.equal(await contents(),'');
  await pick({...fixture,buffer:Buffer.from('not an image')});
  await page.waitForFunction(() => document.getElementById('toast').innerText.includes('解码失败'));
  assert.equal(await contents(),'');
  await pick({...fixture,mimeType:'image/svg+xml'});
  assert.match(await page.locator('#toast').innerText(),/WebP/);
  assert.equal(await contents(),'');

  // A padded valid PNG exercises the large URI path without a remote fixture.
  const big = Buffer.concat([bytes, Buffer.alloc(256*1024)]);
  await pick({...fixture,buffer:big});
  const img = page.locator('#paper img');
  await img.click();
  const alt = page.getByLabel('图片替代文字');
  assert.equal(await alt.inputValue(), '蓝[图]');
  await alt.fill('月亮');
  await alt.press('Escape');
  assert.equal(await img.getAttribute('alt'),'月亮');
  assert.equal(await contents(),'![月亮](data:image/png;base64,' + big.toString('base64') + ')');
  await page.locator('#source').click();
  assert.ok(await field.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollHeight < 2000));
  await page.locator('#source').click();
  await page.getByRole('button',{name:'移除图片'}).click();
  assert.equal(await contents(),'');

  const sendPixels = (kind, target, delayedReset = false) => page.evaluate(
    async ({kind,target,png,delayedReset}) => {
      const data = new DataTransfer();
      const bytes = Uint8Array.from(atob(png.split(',')[1]), c => c.charCodeAt(0));
      data.items.add(new File([bytes],kind+'.png',{type:'image/png'}));
      const e = kind === 'paste'
        ? new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})
        : new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true});
      // Firefox ignores files in the ClipboardEvent constructor for a synthetic paste.
      if(kind==='paste' && !e.clipboardData?.files.length)
        Object.defineProperty(e,'clipboardData',{value:data});
      document.querySelector(target).dispatchEvent(e);
      if (delayedReset) {
        resetImages();
        state.text = '';
        draw(0);
      }
      return e.defaultPrevented;
    }, {kind,target,png,delayedReset});
  await load('段落一\n\n段落二');
  assert.equal(await sendPixels('drop','#paper section:first-child'),true);
  await page.waitForFunction(() => document.querySelector('img')?.naturalWidth === 6);
  assert.equal(await contents(),'段落一![drop](' + png + ')\n\n段落二');
  await load('甲乙');
  await page.locator('#paper section').click();
  await field.evaluate(el => el.setSelectionRange(1,2));
  assert.equal(await sendPixels('paste','#paper textarea'),true);
  await page.waitForFunction(() => document.querySelector('img')?.naturalWidth === 6);
  assert.equal(await contents(),'甲![paste](' + png + ')');
  await load('');
  assert.equal(await sendPixels('paste','#paper textarea',true),true);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await contents(),'');
  assert.equal(await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain','普通文本');
    return document.querySelector('textarea').dispatchEvent(
      new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  }),true);

  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
  console.log('Offline image rendering OK');
} finally {
  await browser.close();
}
