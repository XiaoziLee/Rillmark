import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const root=await mkdtemp(join(tmpdir(),'rillmark-root-'));
const bytes=await readFile('docs/media/Rillmark.png');
const text='![图](../素材/图%20片.png)\n\n![越界](../../素材/图%20片.png)\n\n![隐藏](../素材/.私有.png)';
try{
  for(const name of ['章节','素材'])await mkdir(join(root,name));
  await writeFile(join(root,'素材/图 片.png'),bytes);
  await writeFile(join(root,'素材/.私有.png'),bytes);
  await writeFile(join(root,'章节/正文.md'),text);
  await test(async(p,k,f,q)=>{
    const pick=p.waitForEvent('filechooser');
    await q('#workspace').click();await (await pick).setFiles(root);
    await q('.workspace-folder[title="章节"]').click();
    await q('.workspace-file').click();
    await p.waitForFunction(()=>document.querySelector('#paper img')?.naturalWidth===128);
    assert.equal(await q('#paper img').getAttribute('data-path'),'../素材/图%20片.png');
    assert.equal(await q('#paper .image-missing').count(),2);
    assert.equal(await p.evaluate(()=>state.text),text);
    const paths=['../素材/图 片.png','../../图.png','../.隐藏.png','../%2e%2e/图.png','..//主机/图.png'];
    assert.deepEqual(await p.evaluate(paths=>paths.map(x=>imageDestination(x)??null),paths),
      ['../素材/图%20片.png',null,null,null,null]);
    const download=p.waitForEvent('download');
    await q('#export').click();await q('#export-html').click();
    const html=await readFile(await (await download).path(),'utf8');
    assert.ok(html.includes(bytes.toString('base64')));
    assert.ok(!html.includes('../素材'));
    const single=p.waitForEvent('filechooser');
    await q('#open').click();await (await single).setFiles(join(root,'章节/正文.md'));
    await p.waitForFunction(()=>document.querySelectorAll('#paper .image-missing').length===3);
    assert.equal(await p.evaluate(()=>imageDestination('../素材/图 片.png')),undefined);
  });
}finally{await rm(root,{recursive:true,force:true})}
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];window.ipc={postMessage:s=>{const m=JSON.parse(s);if(m.op==='image')requests.push(m)}};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'正文.md',entryKey:'doc',documentId:2,
    text:'![图](../../素材/图%20片.png)'}));
  const [req]=await p.evaluate(()=>requests);
  assert.deepEqual(req,{op:'image',entryKey:'doc',documentId:2,siteRoot:'../..',path:'/素材/图%20片.png'});
  await p.evaluate(m=>rillNative({...m,type:'image',message:'超出已选目录'}),req);
  assert.match(await q('.image-missing').textContent(),/超出已选目录/);
});
