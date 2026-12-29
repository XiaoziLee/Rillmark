import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const folder=await mkdtemp(join(tmpdir(),'rill-frame-'));
try{
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
  const embed='<embed type="image/png" width=128 src="./素材/A&amp;B.png" alt="一 &amp; 二" />';
  const frame='<iframe title="第二张" src="素材/A&amp;B.png" width="64"></iframe>';
  const source=[embed,frame,'# 末尾'].join('\r\n\r\n');
  await mkdir(join(folder,'素材'));
  await writeFile(join(folder,'素材','A&B.png'),Buffer.from(png,'base64'));
  await writeFile(join(folder,'示例.md'),source);
  await test(async(p,k,f,q)=>{
    p.setDefaultTimeout(15000);
    const requests=[];
    p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
    const choose=p.waitForEvent('filechooser');
    await q('#workspace').click();
    await (await choose).setFiles(folder);
    await q('.workspace-file').click();
    await p.waitForFunction(()=>{
      const images=Array.from(paper.querySelectorAll('img'));
      return images.length===2&&images.every(img=>img.naturalWidth===1);
    });
    const imgs=q('#paper img');
    assert.equal(await q('embed,iframe,object').count(),0);
    assert.deepEqual(await imgs.evaluateAll(nodes=>nodes.map(el=>[el.alt,el.width])),[['一 & 二',128],['第二张',64]]);
    await imgs.last().click();
    assert.equal(await f.inputValue(),frame);
    await k.press('Escape');
    assert.equal(await p.evaluate(()=>serialized()),source);
    const pending=p.waitForEvent('download');
    await q('#export').click();
    await q('#export-html').click();
    const html=await readFile(await (await pending).path(),'utf8');
    assert.equal(html.split(png).length,3);
    assert.doesNotMatch(html,/<(?:embed|iframe|object)\b|data-path=|素材\//i);
    const save=p.waitForEvent('download');await q('#save').click();
    assert.ok((await readFile(await (await save).path())).equals(Buffer.from(source)));

    const unsupported=[
      '<iframe src="https://example.org/图.png"></iframe>',
      '<embed src="../图.png">',
      '<iframe src="图.svg"></iframe>',
      '<iframe src="图.png" srcdoc="test"></iframe>',
      '<embed src="图.png" type="image/jpeg">',
      '<iframe src="图.png">备用文字</iframe>'
    ].join('\n\n');
    await p.evaluate(text=>loadFile({name:'其他嵌入.md',text}),unsupported);
    assert.equal(await q('iframe,embed,object,#paper img,#paper .image-missing').count(),0);
    assert.equal(await p.evaluate(()=>serialized()),unsupported);
    assert.deepEqual(requests,[]);
  });
}finally{await rm(folder,{recursive:true,force:true})}
console.log('Local raster embeds keep literal tags and CRLF, export selected bytes twice, and never create frames or plug-ins');
