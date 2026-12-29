// Run with node tests/stream-images.mjs after bash build.sh.
import assert from 'node:assert/strict';
import {test} from './browser.mjs';

async function pngBytes(page, padding) {
  const uri = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 6;
    canvas.height = 4;
    canvas.getContext('2d').fillRect(0,0,6,4);
    return canvas.toDataURL();
  });
  return Buffer.concat([Buffer.from(uri.split(',')[1],'base64'), Buffer.alloc(padding)]);
}

async function pick(page, buffer) {
  const dialog = page.waitForEvent('filechooser');
  await page.locator('#insert-image').click();
  await (await dialog).setFiles({name:'蓝[图].png', mimeType:'image/png', buffer});
}

await test(async (page, keys, field, q) => {
  // The exact original text is a partition of the result. Surrounding paragraphs
  // retain their own editor, and examples cannot turn into embedded images.
  const details = await page.evaluate(() => {
    const ref = '![蓝\\[图\\]](data:image/png;base64,'+'ABCD'.repeat(2600)+')';
    const text = '开头🙂\n\n左'+ref+'和'+ref+'右\n\n结尾';
    const fold = text => foldStreamImages(call({
      op:'streamRanges', text, first:true, last:true, limit:4096
    }).ranges,text);
    const runs = fold(text);
    const examples = ['~~~md\n'+ref+'\n~~~', '\x60'+ref+'\x60', '\\'+ref,
      ref.replace('png','svg+xml'), ref.replace('ABCD','\n'),ref.slice(0,-1)];
    return {
      same:runs.map(r=>text.slice(r.start,r.end)).join('')===text,
      units:runs.filter(r=>r.imageUnits).map(r=>r.imageUnits),
      isolated:runs.filter(r=>r.imageUnits).every(r=>text.slice(r.start,r.end)===ref),
      examples:examples.some(t=>fold(t).some(r=>r.imageUnits))
    };
  });
  assert.deepEqual(details,{same:true,units:[10400,10400],isolated:true,examples:false});

  // Ordinary documents keep the original size guard. A paged document writes
  // the delta to its owning page only and preserves the rest of the file.
  const buffer = await pngBytes(page,256*1024);
  await page.evaluate(() => loadFile({name:'接近上限.md',text:'a'.repeat(LIMIT-128)}));
  await pick(page,buffer);
  await page.waitForFunction(() => document.querySelector('#toast').innerText.includes('2 MiB'));
  assert.ok(await page.evaluate(()=>state.text===state.saved));
  await page.evaluate(async () => {
    const source = '甲乙\r\n\r\n'+'小段落\n\n'.repeat(220000)+'尾行';
    await webOpen(new File([source],'长篇.md'));
  });
  assert.ok(await page.evaluate(()=>state.large));
  await page.evaluate(()=>lockPage(true));
  assert.ok(await q('#insert-image').isDisabled());
  await page.evaluate(()=>lockPage(false));
  await q('#paper .paragraph').first().click();
  await field.evaluate(el=>el.setSelectionRange(1,1));
  await pick(page,buffer);
  await page.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth===6);
  assert.ok(await page.evaluate(()=>!paper.textContent.includes('AAAA')));
  await q('#paper img').click();
  const alt=page.getByLabel('图片替代文字');
  assert.equal(await alt.inputValue(),'蓝[图]');
  await alt.fill('月亮');
  await alt.fill('图[一]🙂');
  await alt.press('Escape');
  assert.equal(await q('#paper img').getAttribute('alt'),'图[一]🙂');
  await q('#paper .paragraph').first().click();
  assert.equal(await field.inputValue(),'甲');
  await field.press('Escape');
  const uri = 'data:image/png;base64,'+buffer.toString('base64');
  assert.deepEqual(await page.evaluate(async uri=>{
    const text = await patchedWebDocument(browserFile,sortedPatches()).text();
    const expected = '甲\r\n\r\n![图\\[一\\]🙂]('+uri+')\r\n\r\n乙\r\n\r\n'+'小段落\n\n'.repeat(220000)+'尾行';
    return {same:text===expected, pages:[...pageEdits.keys()]};
  },uri),{same:true,pages:[0]});
});

await test(async (page, keys, field, q) => {
  const sampled = await page.evaluate(async () => {
    const head='![蓝\\[图\\]](data:image/jpeg;base64,';
    const parts=[head.slice(0,5),head.slice(5,19),head.slice(19)+'ABCD','==)'+'.'.repeat(5000)];
    const records=parts.map((text,page)=>({text,page}));
    const seen=[];
    const store={total:records.length, fetch:async (i,n)=>{
      seen.push([i,n]);
      return records.slice(i,i+n);
    }};
    const first=[records[0]];
    const edited=new Map([[0,{text:'已删除图片'}]]);
    const untouched=await extendStreamImages(store,first,edited);
    const afterEdit=seen.length;
    const full=await extendStreamImages(store,first,new Map());
    const invalid=['![x](https://example.com/', '![x](data:image/svg+xml;base64,AA',
      head+'AAAA)', head+'A B', head+'A\n', '\\'+head, head+'A'.repeat(1500000)];
    const requests=[];
    const bounded=await extendStreamImages({total:100000,fetch:async (i,n)=>{
      requests.push(n);
      return Array.from({length:n},(_,j)=>({page:i+j,text:'A'}));
    }},[{page:0,text:head}],new Map());
    return {untouched:untouched===first,afterEdit,seen,
      pages:full.map(r=>r.page),original:first.length,
      invalid:invalid.some(needStreamImages),truncated:bounded.length,
      max:Math.max(...requests),total:requests.reduce((a,b)=>a+b,0)};
  });
  assert.deepEqual(sampled,{untouched:true,afterEdit:0,seen:[[1,1],[2,2]],pages:[0,1,2,3],
    original:1,invalid:false,truncated:1,max:4,total:24});

  const uri='data:image/png;base64,'+(await pngBytes(page,256*1024)).toString('base64');
  await page.evaluate(async uri=>{
    const source='\ufeff![天蓝]('+uri+')\r\n\r\n'+'正文🙂\n\n'.repeat(220000)+'尾行';
    await webOpen(new File([source],'跨页.md'));
  },uri);
  await page.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth===6);
  assert.equal(await page.evaluate(()=>flow.store.pieces.length),6);
  assert.ok(await page.evaluate(()=>!paper.textContent.includes('AAAA')));
  await q('#paper img').click();
  const alt=page.getByLabel('图片替代文字');
  assert.equal(await alt.inputValue(),'天蓝');
  await alt.fill('图🙂');
  await alt.press('Control+Enter');
  assert.equal(await field.inputValue(),'正文🙂');
  await field.press('Escape');
  assert.deepEqual(await page.evaluate(async uri=>{
    const expected='\ufeff![图🙂]('+uri+')\r\n\r\n'+'正文🙂\n\n'.repeat(220000)+'尾行';
    const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
    const text=new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes);
    return {same:text===expected,pages:[...pageEdits.keys()]};
  },uri),{same:true,pages:[0]});
});

await test(async (page, keys, field, q) => {
  const uri='data:image/png;base64,'+(await pngBytes(page,256*1024)).toString('base64');
  await page.evaluate(async uri=>{
    const source='<img src="'+uri+'" alt="天蓝" width="125" />\n\n'+'图例\n\n'.repeat(300000);
    await webOpen(new File([source],'大图尺寸.md'));
  },uri);
  await page.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth===6);
  assert.equal(await q('#paper img').evaluate(img=>img.width),125);
  assert.equal(await page.evaluate(()=>flow.store.pieces.length),6);
  assert.ok(await page.evaluate(()=>!paper.textContent.includes('AAAA')));
});

console.log('Virtualized image runs, paged insertion and on-demand image reads OK');
