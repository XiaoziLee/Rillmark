import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async (page,keys,field,q)=>{
  const network=[];
  page.on('request',r=>{if (/^https?:/.test(r.url())) network.push(r.url());});
  const uri=await page.evaluate(()=>{
    const c=document.createElement('canvas');
    c.width=80;c.height=40;
    c.getContext('2d').fillRect(0,0,80,40);
    return c.toDataURL();
  });
  const load=text=>page.evaluate(text=>loadFile({name:'插图.md',text}),text);
  const text=()=>page.evaluate(()=>state.text);
  const img=q('#paper img'), dialog=q('#image-size');
  const open=async target=>{
    await target.click();
    await dialog.waitFor({state:'visible'});
  };
  const mode=dialog.getByLabel('尺寸模式');
  const apply=dialog.getByRole('button',{name:'应用'});
  const ratio=dialog.getByLabel('比例');
  const ref='![月亮]('+uri+' "图一")';
  const source='左侧 '+ref+' 之间 '+ref+' 右侧';
  await load(source);
  await open(img.nth(1));
  await ratio.fill('101');
  await apply.click();
  assert.ok(await dialog.isVisible());
  assert.equal(await text(),source);
  await ratio.fill('55');
  await apply.click();
  assert.equal(await text(),'左侧 '+ref+' 之间 <img src="'+uri+'" alt="月亮" title="图一" width="55%" /> 右侧');
  assert.equal(await img.nth(1).getAttribute('width'),'55%');
  await open(img.nth(1));
  await mode.selectOption('pixels');
  await dialog.locator('[name=w]').fill('122');
  await dialog.locator('[name=h]').fill('98');
  await apply.click();
  assert.deepEqual(await img.nth(1).evaluate(img=>[img.width,img.height]),[122,98]);
  await keys.press('Control+z');
  await field.press('Escape');
  assert.equal(await img.nth(1).getAttribute('width'),'55%');
  await open(img.nth(1));
  await mode.selectOption('zoom');
  await ratio.fill('50');
  await apply.click();
  assert.equal(await img.nth(1).evaluate(img=>img.getBoundingClientRect().width),40);
  await open(img.nth(1));
  await dialog.getByRole('button',{name:'还原尺寸'}).click();
  assert.equal(await img.nth(1).evaluate(img=>img.width),80);
  await open(img.nth(1));
  await keys.press('Escape');
  assert.ok(!(await dialog.isVisible()));

  // A relative path must remain a path after sizing. The HTML export embeds
  // its decoded pixels and preserves the numeric width and height instead.
  await page.evaluate(uri=>{
    window.ipc={postMessage(msg){
      const {op,path}=JSON.parse(msg);
      if (op==='image') receiveImage(path,uri);
    }};
  },uri);
  await load('![图&例](<资料/插 图.png> "注解")');
  await open(img);
  await mode.selectOption('pixels');
  await dialog.locator('[name=w]').fill('140');
  await dialog.locator('[name=h]').fill('80');
  await apply.click();
  const resized='<img src="资料/插 图.png" alt="图&amp;例" title="注解" width="140" height="80" />';
  assert.equal(await text(),resized);
  const saving=page.waitForEvent('download');
  await q('#export').click();
  await q('#export-html').click();
  const exported=await readFile(await (await saving).path(),'utf8');
  assert.ok(exported.includes(uri)&&!exported.includes('资料/插 图.png'));
  assert.match(exported,/width="140" height="80"/);
  await open(img);
  await dialog.getByRole('button',{name:'源码'}).click();
  assert.equal(await field.inputValue(),resized);
  await field.press('Escape');

  await load('<img src="https://example.org/a.png" width="50%">\n\n'+
    '<img src="x.jpg" onerror="window.executed=true">\n\n'+
    '<img src="x.jpg" style="zoom:50%;background:url(https://example.org/a.png)">');
  assert.equal(await img.count(),0);
  assert.ok(!(await page.evaluate(()=>window.executed)));
  assert.deepEqual(network,[]);
});

await test(async (page,keys,field,q)=>{
  await page.evaluate(async ()=>{
    const c=document.createElement('canvas');
    c.width=60;c.height=30;
    const bytes=Uint8Array.from(atob(c.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
    const padded=new Uint8Array(bytes.length+256*1024);
    padded.set(bytes);
    const uri='data:image/png;base64,'+btoa(Array.from(padded,b=>String.fromCharCode(b)).join(''));
    await webOpen(new File(['![蓝]('+uri+')\r\n\r\n'+'正文\n\n'.repeat(300000)],'多页图.md'));
  });
  await page.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth===60);
  await q('#paper img').click();
  await page.getByLabel('图片替代文字').fill('海面');
  await page.getByRole('button',{name:'调整尺寸'}).click();
  await q('#image-size').getByLabel('比例').fill('60');
  await q('#image-size').getByRole('button',{name:'应用'}).click();
  assert.equal(await q('#paper img').getAttribute('width'),'60%');
  assert.ok(await page.evaluate(async ()=>{
    const original=await browserFile.text();
    const expected='<img src="'+original.slice(5,original.indexOf(')'))+'" alt="海面" width="60%" />'+original.slice(original.indexOf(')')+1);
    return (await patchedWebDocument(browserFile,sortedPatches()).text())===expected;
  }));
}, {width:390,height:760});

console.log('Local image sizing, reset, undo, safe export and paged edits OK');
