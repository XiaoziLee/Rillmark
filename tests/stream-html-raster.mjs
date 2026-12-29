import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  const data=await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=10;c.height=3;
    return c.toDataURL();
  });
  const png=Buffer.concat([Buffer.from(data.split(',')[1],'base64'),Buffer.alloc(256*1024)]);
  const url='data:image/png;base64,'+png.toString('base64');
  const ref='![屏幕]('+url+')',html='<img alt="缩放" src="'+url+'" width="42" />';
  const lengths=await p.evaluate(([ref,html])=>{
    const {imageLength}=streamExport;
    const open=ref.slice(0,-1);
    return [imageLength(open,false),imageLength(open,true),imageLength(ref,false),
      imageLength(ref,true),imageLength(ref+'\n\n尾',false),imageLength(html,true),
      imageLength(ref+'正文\n\n',true),imageLength('\x60'+ref+'\x60',true),
      imageLength('~~~md\n'+ref+'\n~~~\n',true),
      imageLength(open+'A'.repeat(streamImageLimit)+')',true)];
  },[ref,html]);
  assert.deepEqual(lengths,[0,-1,0,ref.length,ref.length+2,html.length,-1,-1,-1,-1]);
  const text='# 头\n\n'+ref+'\n\n'+'正文段落。\n\n'.repeat(91000)+html;
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'大图.md',mimeType:'text/markdown',buffer:Buffer.from(text)});
  await q('#paper.continuous').waitFor({timeout:12000});
  const download=async id=>{
    const pending=p.waitForEvent('download',{timeout:24000});
    await q('#export').click();await q('#'+id).click();
    return readFile(await (await pending).path(),'utf8');
  };
  const simple=await download('export-stream-html');
  assert.ok(!simple.includes('data:image/png')&&!simple.includes('<pre class="stream-source">'));
  assert.match(simple,/class="image-missing">屏幕</);
  assert.match(simple,/class="image-missing">缩放</);
  const full=await download('export-stream-images');
  assert.equal(full.split(url).length,3);
  assert.ok(!full.includes('data-path')&&!full.includes('stream-source"><code>'));
  const reader=await p.context().browser().newPage();
  // Decode the exact serialized elements without laying out 91k paragraphs.
  await reader.setContent([...full.matchAll(/<img [^>]+>/g)].map(m=>m[0]).join(''));
  assert.deepEqual(await reader.locator('img').evaluateAll(nodes=>Promise.all(nodes.map(async n=>{
    n.loading='eager';await n.decode();return [n.alt,n.naturalWidth,n.getAttribute('width')];
  }))),[['屏幕',10,null],['缩放',10,'42']]);
  await reader.close();
});
