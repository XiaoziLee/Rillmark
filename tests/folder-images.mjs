import {test} from './browser.mjs';
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const folder = await mkdtemp(join(tmpdir(), 'rillmark-images-'));
try{
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
  await mkdir(join(folder,'素材'));
  await writeFile(join(folder,'素材','插 图.png'),Buffer.from(png,'base64'));
  await writeFile(join(folder,'素材','.私有.png'),Buffer.from(png,'base64'));
  await writeFile(join(folder,'图例.md'),[
    '![能量](./素材/插%20图.png)',
    '![重复](<素材/插 图.png>)',
    '![不可见](素材/.私有.png)',
    '![目录外](../其他.png)',
    '![远程](https://example.org/图.png)'
  ].join('\n\n'));
  await test(async(p,k,f,q)=>{
    const remote=[];
    p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())});
    const choose=p.waitForEvent('filechooser');
    await q('#workspace').click();
    await (await choose).setFiles(folder);
    await q('.workspace-file').click();
    await p.waitForFunction(()=>document.querySelectorAll('#paper img').length===2&&
      [...document.querySelectorAll('#paper img')].every(img=>img.naturalWidth===1));
    assert.equal(await q('#paper .image-missing').count(),3);
    assert.equal(await q('.workspace-file').count(),1);
    const dl=p.waitForEvent('download');
    await q('#export').click();
    await q('#export-html').click();
    const html=await readFile(await (await dl).path(),'utf8');
    assert.equal(html.split(png).length,3);
    assert.ok(!html.includes('example.org')&&!html.includes('私有.png'));
    assert.deepEqual(remote,[]);
    const open=p.waitForEvent('filechooser');
    await q('#open').click();
    await (await open).setFiles(join(folder,'图例.md'));
    await p.waitForFunction(()=>document.querySelectorAll('#paper .image-missing').length===5);
    assert.equal(await q('#paper img').count(),0);
  });
}finally{await rm(folder,{recursive:true,force:true})}
console.log('Web folder image preview and self-contained export honor the selected document directory OK');
