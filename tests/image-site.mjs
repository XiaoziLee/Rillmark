import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const source='\ufeff---\r\ntitle: 📷\r\ntypora-root-url: "../静态 图" # 仅限本地\r\n---\r\n\r\n'+
  '![星](/插%20图.png)\r\n\r\n![局部](./局部.png)\r\n\r\n![越界](/../秘密.png)\r\n\r\n'+
  '![编码](/%2e%2e/秘密.png)\r\n\r\n![外部](//host.test/图.png)\r\n\r\n![隐藏](/.隐藏.png)';
const folder=await mkdtemp(join(tmpdir(),'rillmark-image-site-'));
try {
  await test(async (page,keys,field,q)=>{
    const png=await page.evaluate(()=>[1,2,3].map(width=>{
      const c=document.createElement('canvas');c.width=width;c.height=2;
      return c.toDataURL().split(',')[1];
    }));
    for(const name of ['章节','静态 图','新图']) await mkdir(join(folder,name));
    for(const [name,id] of [['章节/局部.png',0],['静态 图/插 图.png',1],['新图/插 图.png',2],
      ['静态 图/.隐藏.png',0],['秘密.png',0]]) await writeFile(join(folder,name),Buffer.from(png[id],'base64'));
    await writeFile(join(folder,'章节/页.md'),source);
    const network=[];
    page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    const parse=values=>page.evaluate(values=>values.map(x=>imageRoot(x)??null),values);
    const headers=["'../静态 图'","../静态%20图/",'./','..','https://host','/tmp',
      'C:\\tmp','..\\tmp','%2e%2e','%2Ftmp','.private','../a//b','|','','&root ../a'];
    assert.deepEqual(await parse(headers.map(x=>'---\ntypora-root-url: '+x+'\n---\n')),
      ['../静态 图','../静态 图','.','..',...Array(headers.length-4).fill(null)]);
    const item='typora-root-url: ..\n';
    assert.deepEqual(await parse(['---\n'+item,'正文\n---\n'+item+'---\n','---\n'+item+item+'---\n',
      '---\n  '+item+'---\n','---\n'+item+'#'.repeat(32768)+'\n---\n']),Array(5).fill(null));
    const pick=page.waitForEvent('filechooser');
    await q('#workspace').click();
    await (await pick).setFiles(folder);
    await q('#workspace-tree').getByTitle('章节',{exact:true}).click();
    await q('#workspace-tree').getByTitle('章节/页.md',{exact:true}).click();
    const wait=width=>page.waitForFunction(width=>document.querySelector('#paper img[alt=星]')?.naturalWidth===width,width);
    await wait(2);
    assert.equal(await q('#paper img').count(),2);
    assert.equal(await q('#paper .image-missing').count(),4);
    assert.equal(await page.evaluate(()=>serialized()),source);
    const download=page.waitForEvent('download');
    await q('#export').click();await q('#export-html').click();
    const html=await readFile(await (await download).path(),'utf8');
    assert.ok(html.includes(png[1])&&!html.includes('host.test')&&!html.includes('静态 图'));
    await q('#source').click();
    await field.fill((await field.inputValue()).replace('静态 图','新图'));
    await q('#source').click();await keys.press('Escape');
    await wait(3);
    await q('#source').click();
    await field.fill((await field.inputValue()).replace('../新图','../../新图'));
    await q('#source').click();await keys.press('Escape');
    assert.equal(await q('#paper img').count(),1);
    assert.deepEqual(network,[]);
  });
} finally {await rm(folder,{recursive:true,force:true});}

await test(async(page,keys,field,q)=>{
  await page.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>{
      const r=JSON.parse(raw);
      if(r.op==='image')requests.push(r);
    }};
  });
  await page.reload();await q('body[data-ready]').waitFor();
  await page.evaluate(()=>rillNative({type:'opened',entryKey:'opaque',name:'页.md',documentId:11,
    text:'---\ntypora-root-url: ..\n---\n\n![图](/插图.png)'}));
  assert.deepEqual(await page.evaluate(()=>requests),
    [{op:'image',path:'/插图.png',siteRoot:'..',entryKey:'opaque',documentId:11}]);
  await page.evaluate(()=>{
    state.text=state.text.replace('..','.');
    draw();
    rillNative({type:'image',path:'/插图.png',siteRoot:'..',message:'上个目录'});
    rillNative({type:'image',path:'/插图.png',siteRoot:'.',message:'当前目录'});
  });
  assert.match(await q('#paper .image-missing').textContent(),/当前目录/);
});
console.log('Local site roots, YAML boundaries, folder permissions, cached edits and offline export OK');
