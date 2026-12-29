import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from './browser.mjs';

const folder=await mkdtemp(join(tmpdir(),'rillmark-pictures-'));
try{
  await test(async(p,k,f,q)=>{
    p.setDefaultTimeout(12000);
    const data=await p.evaluate(()=>{
      const c=document.createElement('canvas');c.width=7;c.height=2;
      c.getContext('2d').fillRect(0,0,7,2);
      return c.toDataURL();
    });
    await writeFile(join(folder,'原 图.png'),Buffer.from(data.split(',')[1],'base64'));
    const source='![嵌入]('+data+' "图一")\n\n'+'A'.repeat(2200000)+
      '\n\n<img src="./原%20图.png" alt="局部" width="70" />\n\n'+
      '![缺失](./不存在.png)\n\n![站外](https://invalid.example/path.png)\n\n![损坏](data:image/png;base64,QUJD)';
    await writeFile(join(folder,'草稿.md'),source);
    const net=[];
    p.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});
    const pick=p.waitForEvent('filechooser');
    await q('#workspace').click();await (await pick).setFiles(folder);
    await q('#workspace-tree').getByTitle('草稿.md',{exact:true}).click();
    await q('#paper.continuous .flow-run').first().waitFor();
    const pending=p.waitForEvent('download',{timeout:24000});
    await q('#export').click();await q('#export-stream-images').click();
    await q('#stream-source-continue').click({timeout:20000});
    const html=await readFile(await (await pending).path(),'utf8');
    assert.ok(html.includes('img-src data:')&&!/data-path|原%20图|原 图|不存在|invalid\.example|QUJD"|<script\b/.test(html));
    const reader=await p.context().browser().newPage();
    reader.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});
    await reader.setContent(html);
    assert.equal(await reader.locator('img').count(),2);
    assert.deepEqual(await reader.locator('img').evaluateAll(nodes=>Promise.all(nodes.map(async n=>{
      n.loading='eager';await n.decode();return [n.naturalWidth,n.alt,n.getAttribute('width'),n.title];
    }))),[[7,'嵌入',null,'图一'],[7,'局部','70','']]);
    assert.deepEqual(await reader.locator('.image-missing').allTextContents(),['缺失','站外','损坏']);
    assert.deepEqual(net,[]);
    await reader.close();
    assert.equal(await p.evaluate(()=>pageEdits.size),0);

    // Keep only a bounded number of resolvers, across multiple flushes.
    const counts=await p.evaluate(async()=>{
      const original=imageView.resolve;
      let n=0,stopped=false,out='';
      try{
        imageView.resolve=async()=>{n++;return 'data:image/png;base64,AA=='};
        const html=streamHtml('图片','',chunk=>out+=chunk,true);
        const block={text:'![x](a.png)\n\n'.repeat(130)};
        await html.project(block);await html.project(block);
        const result=[n,html.included,html.images];
        out='';
        const late=streamHtml('取消','',chunk=>out+=chunk,true,()=>{
          if(stopped)throw new DOMException('已取消','AbortError');
        });
        imageView.resolve=async()=>{stopped=true;return 'data:image/png;base64,AA=='};
        try{await late.project(block)}catch(e){result.push(e.name,out)}
        return result;
      }finally{imageView.resolve=original}
    });
    assert.deepEqual(counts,[256,256,4,'AbortError','']);
  });
}finally{await rm(folder,{recursive:true,force:true})}

